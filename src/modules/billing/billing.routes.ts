import { Hono } from 'hono';
import { z } from 'zod';
import { getPrisma } from '../../db/client.js';
import type { AppEnv } from '../../types.js';
import { authMiddleware } from '../auth/auth.middleware.js';
import {
  BillingError,
  cancelSubscription,
  createCheckoutSession,
  getPlanLimits,
} from './billing.service.js';
import { handleDodoWebhook } from './billing.webhook.js';

const billing = new Hono<AppEnv>();

billing.post('/webhook', async (c) => handleDodoWebhook(c));

billing.use('*', authMiddleware);

billing.get('/status', async (c) => {
  const tenantId = c.get('tenantId');
  const prisma = getPrisma();

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      plan: true,
      subscriptionStatus: true,
      currentPeriodEnd: true,
      cancelAtPeriodEnd: true,
      gracePeriodEnd: true,
      dodoSubscriptionId: true,
    },
  });

  if (!tenant) {
    return c.json({ error: { code: 'NOT_FOUND', message: 'Tenant not found' } }, 404);
  }

  const limits = getPlanLimits(tenant.plan);

  const [keyCount, customProviderCount] = await Promise.all([
    prisma.apiKey.count({ where: { tenantId, isEnabled: true } }),
    prisma.providerConfig.count({ where: { tenantId, isActive: true } }),
  ]);

  return c.json({
    plan: tenant.plan,
    subscriptionStatus: tenant.subscriptionStatus ?? 'none',
    currentPeriodEnd: tenant.currentPeriodEnd,
    cancelAtPeriodEnd: tenant.cancelAtPeriodEnd,
    gracePeriodEnd: tenant.gracePeriodEnd,
    hasActiveSubscription: Boolean(tenant.dodoSubscriptionId),
    limits: {
      maxKeys: limits.maxKeys === Infinity ? null : limits.maxKeys,
      maxCustomProviders:
        limits.maxCustomProviders === Infinity ? null : limits.maxCustomProviders,
      canUseDetection: limits.canUseDetection,
      canUseWebhooks: limits.canUseWebhooks,
      canExportUsage: limits.canExportUsage,
    },
    usage: {
      keys: keyCount,
      customProviders: customProviderCount,
    },
  });
});

const checkoutSchema = z.object({
  plan: z.enum(['BUILDER', 'SCALE', 'ENTERPRISE']),
  successUrl: z.string().url(),
  cancelUrl: z.string().url(),
});

billing.post('/checkout', async (c) => {
  const tenantId = c.get('tenantId');
  const body = checkoutSchema.parse(await c.req.json());

  try {
    const { checkoutUrl } = await createCheckoutSession(
      tenantId,
      body.plan,
      body.successUrl,
      body.cancelUrl,
    );
    return c.json({ checkoutUrl });
  } catch (err) {
    if (err instanceof BillingError) {
      return c.json(
        { error: { code: err.code, message: err.message, type: 'billing_error' } },
        err.statusCode as never,
      );
    }
    throw err;
  }
});

billing.post('/cancel', async (c) => {
  const tenantId = c.get('tenantId');

  try {
    await cancelSubscription(tenantId);
    return c.json({
      success: true,
      message: 'Subscription will be cancelled at the end of your current billing period.',
    });
  } catch (err) {
    if (err instanceof BillingError) {
      return c.json(
        { error: { code: err.code, message: err.message, type: 'billing_error' } },
        err.statusCode as never,
      );
    }
    throw err;
  }
});

export default billing;
