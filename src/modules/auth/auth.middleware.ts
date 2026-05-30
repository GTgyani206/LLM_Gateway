import { createMiddleware } from 'hono/factory';
import * as jose from 'jose';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import type { AppEnv } from '../../types.js';
import { GatewayError } from '../../utils/errors.js';

export const authMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new GatewayError('UNAUTHORIZED', 'Missing or invalid Authorization header', 401);
  }

  const token = authHeader.slice(7);
  const secret = new TextEncoder().encode(getEnv().JWT_SECRET);

  let payload: jose.JWTPayload;
  try {
    const verified = await jose.jwtVerify(token, secret);
    payload = verified.payload;
  } catch {
    throw new GatewayError('UNAUTHORIZED', 'Invalid or expired token', 401);
  }

  const tenantId = payload.sub;
  const jti = payload.jti;

  if (!tenantId || !jti) {
    throw new GatewayError('UNAUTHORIZED', 'Invalid token payload', 401);
  }

  const tenant = await getPrisma().tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, isActive: true, gatewayTokenJti: true, plan: true },
  });

  if (!tenant || !tenant.isActive) {
    throw new GatewayError('UNAUTHORIZED', 'Tenant not found or deactivated', 401);
  }

  if (tenant.gatewayTokenJti !== jti) {
    throw new GatewayError('UNAUTHORIZED', 'Token has been invalidated. Please login again.', 401);
  }

  c.set('tenantId', tenant.id);
  c.set('tenantPlan', tenant.plan);

  return next();
});
