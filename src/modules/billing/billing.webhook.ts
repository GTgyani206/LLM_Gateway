import DodoPayments from 'dodopayments';
import { Prisma, type Plan } from '@prisma/client';
import type { Context } from 'hono';
import { DODO_PRICE_IDS } from '../../config/constants.js';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import type { AppEnv } from '../../types.js';
import { logger } from '../../utils/logger.js';

type WebhookEvent = {
  id: string;
  type: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
};

type TenantUpdateTx = Prisma.TransactionClient;

export async function handleDodoWebhook(c: Context<AppEnv>): Promise<Response> {
  const env = getEnv();
  const rawBody = await c.req.text();

  let event: WebhookEvent;
  try {
    const verifiedEvent = verifyAndParseWebhook(rawBody, c.req.raw.headers, env.DODO_WEBHOOK_SECRET);
    const eventId = extractDodoEventId(verifiedEvent, c.req.raw.headers);
    if (!eventId) {
      logger.warn('Dodo webhook missing webhook-id header');
      return c.json({ error: 'Missing event ID' }, 400);
    }
    event = { ...verifiedEvent, id: eventId };
  } catch (err) {
    logger.warn({ err }, 'Dodo webhook signature verification failed');
    return c.json({ error: 'Invalid signature' }, 400);
  }

  const prisma = getPrisma();

  const existing = await prisma.billingEvent.findUnique({
    where: { dodoEventId: event.id },
  });
  if (existing) {
    logger.info({ eventId: event.id }, 'Duplicate webhook event ignored');
    return c.json({ received: true }, 200);
  }

  const tenantId =
    extractMetadataTenantId(event) ??
    (await resolveTenantFromCustomerId(extractCustomerId(event)));

  try {
    await prisma.$transaction(async (tx) => {
      await tx.billingEvent.create({
        data: {
          tenantId,
          eventType: event.type,
          dodoEventId: event.id,
          payload: event as Prisma.InputJsonValue,
        },
      });

      if (!tenantId) {
        logger.warn({ eventId: event.id, eventType: event.type }, 'Dodo webhook had no tenant match');
        return;
      }

      switch (event.type) {
        case 'subscription.active':
        case 'subscription.created':
        case 'subscription.activated':
        case 'subscription.plan_changed':
          await handleSubscriptionActivated(tx, tenantId, event);
          break;

        case 'subscription.renewed':
        case 'payment.succeeded':
          await handlePaymentSucceeded(tx, tenantId, event);
          break;

        case 'subscription.cancelled':
          await handleSubscriptionCancelled(tx, tenantId, event);
          break;

        case 'payment.failed':
        case 'subscription.on_hold':
        case 'subscription.paused':
          await handlePaymentFailed(tx, tenantId);
          break;

        default:
          logger.debug({ eventType: event.type }, 'Unhandled Dodo webhook event type');
      }
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      logger.info({ eventId: event.id }, 'Duplicate webhook event ignored');
      return c.json({ received: true }, 200);
    }

    logger.error({ err, eventType: event.type, tenantId }, 'Webhook processing error');
    return c.json({ error: 'Processing failed' }, 500);
  }

  return c.json({ received: true }, 200);
}

async function handleSubscriptionActivated(
  tx: TenantUpdateTx,
  tenantId: string,
  event: WebhookEvent,
) {
  const plan = resolvePlanFromEvent(event);
  if (!plan) {
    logger.warn(
      { eventType: event.type, productId: extractPriceId(event) },
      'Could not resolve plan from subscription event',
    );
    return;
  }

  const data: Prisma.TenantUpdateInput = {
    plan,
    subscriptionStatus: 'active',
    gracePeriodEnd: null,
    cancelAtPeriodEnd: false,
  };

  const customerId = extractCustomerId(event);
  const subscriptionId = extractSubscriptionId(event);
  const periodEnd = extractPeriodEnd(event);

  if (customerId) data.dodoCustomerId = customerId;
  if (subscriptionId) data.dodoSubscriptionId = subscriptionId;
  if (periodEnd) data.currentPeriodEnd = periodEnd;

  await tx.tenant.update({
    where: { id: tenantId },
    data,
  });

  logger.info({ tenantId, plan }, 'Subscription activated');
}

async function handlePaymentSucceeded(tx: TenantUpdateTx, tenantId: string, event: WebhookEvent) {
  const data: Prisma.TenantUpdateInput = {
    subscriptionStatus: 'active',
    gracePeriodEnd: null,
  };

  const periodEnd = extractPeriodEnd(event);
  if (periodEnd) data.currentPeriodEnd = periodEnd;

  await tx.tenant.update({
    where: { id: tenantId },
    data,
  });
  logger.info({ tenantId }, 'Payment succeeded and grace period cleared');
}

async function handleSubscriptionCancelled(
  tx: TenantUpdateTx,
  tenantId: string,
  event: WebhookEvent,
) {
  const periodEnd = extractPeriodEnd(event) ?? new Date();
  const gracePeriodEnd = new Date(periodEnd.getTime() + 24 * 60 * 60 * 1000);

  await tx.tenant.update({
    where: { id: tenantId },
    data: {
      subscriptionStatus: 'cancelled',
      cancelAtPeriodEnd: true,
      gracePeriodEnd,
    },
  });
  logger.info({ tenantId, gracePeriodEnd }, 'Subscription cancelled and grace period set');
}

async function handlePaymentFailed(tx: TenantUpdateTx, tenantId: string) {
  const gracePeriodEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await tx.tenant.update({
    where: { id: tenantId },
    data: {
      subscriptionStatus: 'past_due',
      gracePeriodEnd,
    },
  });
  logger.warn({ tenantId, gracePeriodEnd }, 'Payment failed and grace period started');
}

async function resolveTenantFromCustomerId(customerId?: string): Promise<string | null> {
  if (!customerId) return null;

  const tenant = await getPrisma().tenant.findUnique({
    where: { dodoCustomerId: customerId },
    select: { id: true },
  });

  return tenant?.id ?? null;
}

function resolvePlanFromEvent(event: WebhookEvent): Plan | null {
  const priceId = extractPriceId(event);

  if (priceId === DODO_PRICE_IDS.BUILDER_MONTHLY) return 'BUILDER';
  if (priceId === DODO_PRICE_IDS.SCALE_MONTHLY) return 'SCALE';
  if (priceId === DODO_PRICE_IDS.ENTERPRISE_MONTHLY) return 'ENTERPRISE';
  return null;
}

function extractMetadataTenantId(event: WebhookEvent): string | null {
  const metadata = event.data?.metadata;
  if (!isRecord(metadata)) return null;
  return stringOrUndefined(metadata.tenantId) ?? stringOrUndefined(metadata.tenant_id) ?? null;
}

function extractCustomerId(event: WebhookEvent): string | undefined {
  const data = event.data;
  if (!data) return undefined;

  const customer = data.customer;
  if (isRecord(customer)) {
    return (
      stringOrUndefined(customer.customer_id) ??
      stringOrUndefined(customer.id) ??
      stringOrUndefined(data.customer_id)
    );
  }

  return stringOrUndefined(data.customer_id);
}

function extractSubscriptionId(event: WebhookEvent): string | undefined {
  const data = event.data;
  if (!data) return undefined;
  return stringOrUndefined(data.subscription_id) ?? stringOrUndefined(data.id);
}

function extractPeriodEnd(event: WebhookEvent): Date | undefined {
  const data = event.data;
  if (!data) return undefined;

  const raw =
    stringOrUndefined(data.next_billing_date) ??
    stringOrUndefined(data.current_period_end) ??
    stringOrUndefined(data.billing_period_end);

  if (!raw) return undefined;

  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function extractPriceId(event: WebhookEvent): string | undefined {
  const data = event.data;
  if (!data) return undefined;

  const items = data.items;
  if (Array.isArray(items)) {
    const firstItem = items[0];
    if (isRecord(firstItem)) {
      return (
        stringOrUndefined(firstItem.price_id) ??
        stringOrUndefined(firstItem.product_id) ??
        stringOrUndefined(data.product_id) ??
        stringOrUndefined(data.price_id)
      );
    }
  }

  const productCart = data.product_cart;
  if (Array.isArray(productCart)) {
    const firstProduct = productCart[0];
    if (isRecord(firstProduct)) {
      return (
        stringOrUndefined(firstProduct.product_id) ??
        stringOrUndefined(firstProduct.price_id) ??
        stringOrUndefined(data.product_id) ??
        stringOrUndefined(data.price_id)
      );
    }
  }

  return stringOrUndefined(data.product_id) ?? stringOrUndefined(data.price_id);
}

function verifyAndParseWebhook(rawBody: string, headers: Headers, secret: string): WebhookEvent {
  const client = new DodoPayments({ bearerToken: getEnv().DODO_API_KEY, webhookKey: secret });
  return client.webhooks.unwrap(rawBody, {
    headers: headersToRecord(headers),
    key: secret,
  }) as unknown as WebhookEvent;
}

function extractDodoEventId(event: unknown, headers: Headers): string | null {
  if (isRecord(event)) {
    const payloadId = stringOrUndefined(event.id);
    if (payloadId) return payloadId;
  }

  return headers.get('webhook-id') ?? headers.get('svix-id') ?? null;
}

function headersToRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, key) => {
    record[key] = value;
    record[key.toLowerCase()] = value;
  });
  return record;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}
