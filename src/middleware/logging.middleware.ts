import { createMiddleware } from 'hono/factory';
import { nanoid } from 'nanoid';
import type { AppEnv } from '../types.js';
import { logger, sanitize } from '../utils/logger.js';

export const loggingMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const requestId = nanoid(12);
  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);

  const start = Date.now();
  try {
    await next();
  } finally {
    if (!c.req.path.startsWith('/health')) {
      logger.info(
        sanitize({
          requestId,
          method: c.req.method,
          path: c.req.path,
          status: c.res.status,
          latencyMs: Date.now() - start,
          tenantId: c.get('tenantId'),
        }),
        'Request completed',
      );
    }
  }
});
