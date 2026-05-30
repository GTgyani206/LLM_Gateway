import DodoPayments from 'dodopayments';
import type { Plan } from '@prisma/client';
import { DODO_PRICE_IDS, PLAN_LIMITS, type PlanName } from '../../config/constants.js';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import { GatewayError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

type PaidPlan = 'BUILDER' | 'SCALE' | 'ENTERPRISE';

function getDodoClient() {
  const env = getEnv();
  return new DodoPayments({
    bearerToken: env.DODO_API_KEY,
    webhookKey: env.DODO_WEBHOOK_SECRET,
  });
}

function extractSessionCustomerId(session: unknown): string | undefined {
  if (!session || typeof session !== 'object') return undefined;
  const record = session as Record<string, unknown>;
  if (typeof record.customer_id === 'string') return record.customer_id;
  if (record.customer && typeof record.customer === 'object') {
    const customer = record.customer as Record<string, unknown>;
    if (typeof customer.customer_id === 'string') return customer.customer_id;
    if (typeof customer.id === 'string') return customer.id;
  }
  return undefined;
}

export async function createCheckoutSession(
  tenantId: string,
  targetPlan: PaidPlan,
  successUrl: string,
  cancelUrl: string,
): Promise<{ checkoutUrl: string }> {
  const prisma = getPrisma();

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, email: true, name: true, dodoCustomerId: true, plan: true },
  });

  if (!tenant) throw new Error('Tenant not found');

  if (tenant.plan === targetPlan) {
    throw new BillingError(
      'ALREADY_ON_PLAN',
      `You are already on the ${targetPlan} plan.`,
      400,
    );
  }

  const priceId = DODO_PRICE_IDS[`${targetPlan}_MONTHLY`];
  if (!priceId) {
    throw new BillingError('INVALID_PLAN', `Plan ${targetPlan} is not available.`, 400);
  }

  const session = await getDodoClient().checkoutSessions.create({
    product_cart: [{ product_id: priceId, quantity: 1 }],
    customer: tenant.dodoCustomerId
      ? { customer_id: tenant.dodoCustomerId }
      : { email: tenant.email, name: tenant.name },
    metadata: {
      tenantId,
      targetPlan,
    },
    return_url: successUrl,
    cancel_url: cancelUrl,
  });

  const checkoutUrl = session.checkout_url;
  if (!checkoutUrl) {
    throw new BillingError(
      'CHECKOUT_SESSION_FAILED',
      'Dodo did not return a checkout URL.',
      502,
    );
  }

  const dodoCustomerId = extractSessionCustomerId(session);
  if (dodoCustomerId && !tenant.dodoCustomerId) {
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { dodoCustomerId },
    });
  }

  return { checkoutUrl };
}

export async function cancelSubscription(tenantId: string): Promise<void> {
  const prisma = getPrisma();

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { dodoSubscriptionId: true, subscriptionStatus: true },
  });

  if (!tenant?.dodoSubscriptionId) {
    throw new BillingError('NO_SUBSCRIPTION', 'No active subscription found.', 400);
  }

  await getDodoClient().subscriptions.update(tenant.dodoSubscriptionId, {
    cancel_at_next_billing_date: true,
  });

  await prisma.tenant.update({
    where: { id: tenantId },
    data: { cancelAtPeriodEnd: true },
  });
}

export function getPlanLimits(plan: Plan) {
  return PLAN_LIMITS[plan as PlanName];
}

export async function assertCanAddKey(tenantId: string): Promise<void> {
  const prisma = getPrisma();

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true },
  });

  if (!tenant) throw new Error('Tenant not found');

  const limits = getPlanLimits(tenant.plan);
  if (limits.maxKeys === Infinity) return;

  const keyCount = await prisma.apiKey.count({
    where: { tenantId, isEnabled: true },
  });

  if (keyCount >= limits.maxKeys) {
    throw new BillingError(
      'PLAN_LIMIT_EXCEEDED',
      `Your ${tenant.plan} plan allows up to ${limits.maxKeys} keys. Upgrade to add more.`,
      403,
    );
  }
}

export async function assertCanAddCustomProvider(tenantId: string): Promise<void> {
  const prisma = getPrisma();

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true },
  });

  if (!tenant) throw new Error('Tenant not found');

  const limits = getPlanLimits(tenant.plan);

  if (limits.maxCustomProviders === 0) {
    throw new BillingError(
      'PLAN_LIMIT_EXCEEDED',
      `Your ${tenant.plan} plan does not include custom providers. Upgrade to BUILDER or higher.`,
      403,
    );
  }

  if (limits.maxCustomProviders === Infinity) return;

  const providerCount = await prisma.providerConfig.count({
    where: { tenantId, isActive: true },
  });

  if (providerCount >= limits.maxCustomProviders) {
    throw new BillingError(
      'PLAN_LIMIT_EXCEEDED',
      `Your ${tenant.plan} plan allows up to ${limits.maxCustomProviders} custom providers. Upgrade to SCALE for unlimited.`,
      403,
    );
  }
}

export async function assertCanUseDetection(tenantId: string): Promise<void> {
  const prisma = getPrisma();

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true },
  });

  if (!tenant) throw new Error('Tenant not found');

  const limits = getPlanLimits(tenant.plan);
  if (!limits.canUseDetection) {
    throw new BillingError(
      'PLAN_LIMIT_EXCEEDED',
      'Provider auto-detection requires the BUILDER plan or higher.',
      403,
    );
  }
}

export async function applyGracePeriodDowngrades(): Promise<void> {
  const prisma = getPrisma();

  const overdue = await prisma.tenant.findMany({
    where: {
      gracePeriodEnd: { lte: new Date() },
      plan: { not: 'HOBBY' },
    },
    select: { id: true, plan: true },
  });

  for (const tenant of overdue) {
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: {
        plan: 'HOBBY',
        gracePeriodEnd: null,
        subscriptionStatus: 'cancelled',
      },
    });
    logger.info(
      { tenantId: tenant.id, previousPlan: tenant.plan },
      'Tenant downgraded to HOBBY after grace period',
    );
  }
}

export class BillingError extends GatewayError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'BillingError';
  }
}
