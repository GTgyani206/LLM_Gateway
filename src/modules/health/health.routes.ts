import { timingSafeEqual } from 'node:crypto';
import { createRequire } from 'module';
import { Hono } from 'hono';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import { getRedis } from '../../db/redis.js';
import type { AppEnv } from '../../types.js';
import { GatewayError } from '../../utils/errors.js';

const healthRoutes = new Hono<AppEnv>();
const require = createRequire(import.meta.url);
const version = readPackageVersion();

function readPackageVersion(): string {
  try {
    const packageJson = require('../../../package.json') as { version?: unknown };
    return typeof packageJson.version === 'string' ? packageJson.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

function safeSecretEquals(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}

healthRoutes.get('/health', (c) =>
  c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }),
);

healthRoutes.get('/health/detailed', async (c) => {
  if (!safeSecretEquals(c.req.header('X-Admin-Secret'), getEnv().ADMIN_SECRET)) {
    throw new GatewayError('UNAUTHORIZED', 'Invalid admin secret.', 401);
  }

  let database = 'connected';
  let redis = 'connected';

  try {
    await getPrisma().$queryRaw`SELECT 1`;
  } catch {
    database = 'disconnected';
  }

  try {
    await getRedis().ping();
  } catch {
    redis = 'disconnected';
  }

  const status = database === 'connected' && redis === 'connected' ? 'ok' : 'degraded';

  return c.json({
    status,
    database,
    redis,
    uptime: Math.floor(process.uptime()),
    version,
  });
});

export default healthRoutes;
