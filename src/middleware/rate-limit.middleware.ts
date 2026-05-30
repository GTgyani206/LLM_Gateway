import { createMiddleware } from 'hono/factory';
import { getEnv } from '../config/env.js';
import { getRedis } from '../db/redis.js';
import type { AppEnv } from '../types.js';
import { GatewayError } from '../utils/errors.js';

export const rateLimitMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const tenantId = c.get('tenantId');
  if (!tenantId) return next();

  const redis = getRedis();
  const rpmLimit = getEnv().DEFAULT_RATE_LIMIT_RPM;
  const windowKey = `ratelimit:${tenantId}:${Math.floor(Date.now() / 60_000)}`;

  const current = await redis.incr(windowKey);
  if (current === 1) {
    await redis.expire(windowKey, 70);
  }

  c.header('X-RateLimit-Limit', rpmLimit.toString());
  c.header('X-RateLimit-Remaining', Math.max(0, rpmLimit - current).toString());

  if (current > rpmLimit) {
    c.header('Retry-After', '60');
    throw new GatewayError('RATE_LIMIT_EXCEEDED', 'Too many requests. Please slow down.', 429);
  }

  return next();
});
