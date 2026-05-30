// TODO: implement HMAC-signed HTTP delivery (see TECHNICAL_GUIDE.md Section 10.9)
import { getPrisma } from '../../db/client.js';
import { logger, sanitize } from '../../utils/logger.js';

export async function fireWebhook(
  tenantId: string,
  event: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const webhooks = await getPrisma().webhook.findMany({
    where: {
      tenantId,
      isActive: true,
      events: { has: event },
    },
    select: { id: true },
  });

  logger.info(
    sanitize({
      tenantId,
      event,
      webhookCount: webhooks.length,
      payloadKeys: Object.keys(payload),
    }),
    `Webhook delivery not yet implemented — skipping ${webhooks.length} webhooks for event ${event}`,
  );
}
