import { randomUUID } from 'node:crypto';
import cron from 'node-cron';
import type { ScheduledTask } from 'node-cron';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import { getRedis } from '../../db/redis.js';
import { decryptApiKey } from '../../services/encryption.service.js';
import { getProviderConfig, injectAuth } from '../../services/provider-config.service.js';
import { logger, sanitize } from '../../utils/logger.js';
import { KeyPoolManager } from '../keys/key-pool.js';

const HEALTH_MONITOR_LOCK_KEY = 'gateway:health_monitor:lock';
const HEALTH_MONITOR_INSTANCE_ID = randomUUID();
const MIN_HEALTH_CHECK_INTERVAL_MS = 60_000;

let healthTask: ScheduledTask | undefined;
let healthInterval: ReturnType<typeof setInterval> | undefined;

export function startHealthMonitor(): void {
  if (healthTask || healthInterval) return;

  const intervalMs = resolveHealthCheckIntervalMs();
  const cronExpression = intervalToCronExpression(intervalMs);

  if (cronExpression) {
    healthTask = cron.schedule(cronExpression, () => {
      void runLockedHealthCheck(intervalMs).catch((err) =>
        logger.error(sanitize({ err }), 'Health monitor run failed'),
      );
    });
  } else {
    healthInterval = setInterval(() => {
      void runLockedHealthCheck(intervalMs).catch((err) =>
        logger.error(sanitize({ err }), 'Health monitor run failed'),
      );
    }, intervalMs);
    healthInterval.unref?.();
  }

  logger.info(
    sanitize({
      intervalMs,
      scheduler: cronExpression ? 'cron' : 'setInterval',
      cronExpression,
    }),
    'Health monitor started',
  );
}

export function stopHealthMonitor(): void {
  healthTask?.stop();
  if (healthInterval) clearInterval(healthInterval);
  healthTask = undefined;
  healthInterval = undefined;
}

function resolveHealthCheckIntervalMs(): number {
  const configuredIntervalMs = getEnv().HEALTH_CHECK_INTERVAL_MS;

  if (configuredIntervalMs < MIN_HEALTH_CHECK_INTERVAL_MS) {
    logger.warn(
      sanitize({
        configuredIntervalMs,
        clampedIntervalMs: MIN_HEALTH_CHECK_INTERVAL_MS,
      }),
      'Health monitor interval below minimum; clamping to 60000ms',
    );
    return MIN_HEALTH_CHECK_INTERVAL_MS;
  }

  return configuredIntervalMs;
}

function intervalToCronExpression(intervalMs: number): string | null {
  if (intervalMs % 60_000 !== 0) return null;

  const minutes = intervalMs / 60_000;
  if (!Number.isInteger(minutes) || minutes < 1) return null;

  if (minutes === 1) return '* * * * *';
  if (minutes < 60 && 60 % minutes === 0) return `*/${minutes} * * * *`;

  if (minutes % 60 !== 0) return null;

  const hours = minutes / 60;
  if (hours === 1) return '0 * * * *';
  if (hours < 24 && 24 % hours === 0) return `0 */${hours} * * *`;
  if (hours === 24) return '0 0 * * *';

  return null;
}

async function runLockedHealthCheck(intervalMs: number): Promise<void> {
  const redis = getRedis();
  const lockTtlMs = intervalMs + 10_000;
  const lockResult = (await redis.call(
    'SET',
    HEALTH_MONITOR_LOCK_KEY,
    HEALTH_MONITOR_INSTANCE_ID,
    'NX',
    'PX',
    lockTtlMs,
  )) as 'OK' | null;

  if (lockResult === null) {
    logger.debug('Health monitor: lock held by another instance, skipping');
    return;
  }

  try {
    logger.info('Health monitor: starting key recovery check');
    await checkRecoverableKeys();
  } finally {
    const currentLockOwner = await redis.get(HEALTH_MONITOR_LOCK_KEY);
    if (currentLockOwner === HEALTH_MONITOR_INSTANCE_ID) {
      await redis.del(HEALTH_MONITOR_LOCK_KEY);
    }
  }
}

export async function checkRecoverableKeys(): Promise<void> {
  const prisma = getPrisma();
  const keys = await prisma.apiKey.findMany({
    where: {
      status: { in: ['RATE_LIMITED', 'ERRORED'] },
      isEnabled: true,
    },
    select: {
      id: true,
      tenantId: true,
      provider: true,
      encryptedValue: true,
      keyIv: true,
      keyTag: true,
    },
  });

  for (const key of keys) {
    const pool = new KeyPoolManager(key.tenantId);
    const [state] = await pool.getAllKeyStates([key.id]);

    if (state?.cooldownUntil && state.cooldownUntil > Date.now()) {
      continue;
    }

    const isAlive = await testKeyHealth(key);
    if (!isAlive) continue;

    await pool.markHealthy(key.id);
    await prisma.apiKey.updateMany({
      where: { id: key.id, tenantId: key.tenantId },
      data: { status: 'HEALTHY' },
    });

    logger.info(sanitize({ keyId: key.id, tenantId: key.tenantId }), 'Key recovered');
  }
}

async function testKeyHealth(key: {
  id: string;
  provider: string;
  encryptedValue: string;
  keyIv: string;
  keyTag: string;
}): Promise<boolean> {
  let plaintextKey = '';

  try {
    const config = await getProviderConfig(key.provider.toLowerCase());
    if (!config.healthCheckPath) {
      logger.debug({ keyId: key.id }, 'Provider has no healthCheckPath, skipping health test');
      return false;
    }

    plaintextKey = decryptApiKey({
      encryptedValue: key.encryptedValue,
      iv: key.keyIv,
      tag: key.keyTag,
    });

    const requestHeaders: Record<string, string> = {};
    const urlParams = new URLSearchParams();
    injectAuth(requestHeaders, urlParams, plaintextKey, config.authStrategy);
    plaintextKey = '';

    const healthUrlWithParams = new URL(`${config.baseUrl}${config.healthCheckPath}`);
    urlParams.forEach((value, key) => healthUrlWithParams.searchParams.set(key, value));

    const response = await fetch(healthUrlWithParams.toString(), {
      headers: requestHeaders,
      signal: AbortSignal.timeout(5000),
    });

    return response.ok;
  } catch (err) {
    logger.debug(sanitize({ err, keyId: key.id }), 'Key health test failed');
    return false;
  } finally {
    plaintextKey = '';
  }
}
