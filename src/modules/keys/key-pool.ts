import type { KeyStatus } from '@prisma/client';
import { getEnv } from '../../config/env.js';
import { getRedis } from '../../db/redis.js';

const REDIS_PREFIX = 'gateway:pool';

export type KeyState = {
  keyId: string;
  status: KeyStatus;
  lastUsedAt: number;
  cooldownUntil?: number;
};

export class KeyPoolManager {
  private redis = getRedis();

  constructor(private readonly tenantId: string) {}

  private keyPrefix(keyId: string): string {
    return `${REDIS_PREFIX}:${this.tenantId}:${keyId}`;
  }

  private lruQueueKey(): string {
    return `${REDIS_PREFIX}:${this.tenantId}:lru_queue`;
  }

  async initializeKeys(keyIds: string[]): Promise<void> {
    const pipeline = this.redis.pipeline();

    for (const keyId of keyIds) {
      const prefix = this.keyPrefix(keyId);
      pipeline.set(`${prefix}:status`, 'HEALTHY', 'NX');
      pipeline.zadd(this.lruQueueKey(), 'NX', 0, keyId);
    }

    await pipeline.exec();
  }

  async getNextHealthyKey(keyIds: string[]): Promise<string | null> {
    const keyIdSet = new Set(keyIds);
    const sortedKeys = await this.redis.zrange(this.lruQueueKey(), 0, -1);

    for (const keyId of sortedKeys) {
      if (!keyIdSet.has(keyId)) continue;

      const status = await this.redis.get(`${this.keyPrefix(keyId)}:status`);
      if (status === 'HEALTHY') return keyId;
    }

    return null;
  }

  async markKeyUsed(keyId: string): Promise<void> {
    const now = Date.now();
    const pipeline = this.redis.pipeline();

    pipeline.zadd(this.lruQueueKey(), now, keyId);
    pipeline.set(`${this.keyPrefix(keyId)}:last_used`, now.toString());

    await pipeline.exec();
  }

  async markRateLimited(keyId: string): Promise<void> {
    const cooldownSeconds = getEnv().RATE_LIMIT_COOLDOWN_SECONDS;
    const prefix = this.keyPrefix(keyId);
    const cooldownUntil = Date.now() + cooldownSeconds * 1000;
    const pipeline = this.redis.pipeline();

    pipeline.set(`${prefix}:status`, 'RATE_LIMITED');
    pipeline.set(`${prefix}:cooldown`, cooldownUntil.toString(), 'EX', cooldownSeconds + 10);

    await pipeline.exec();
  }

  async markInvalid(keyId: string): Promise<void> {
    await this.redis.set(`${this.keyPrefix(keyId)}:status`, 'INVALID');
  }

  async markExhausted(keyId: string): Promise<void> {
    await this.redis.set(`${this.keyPrefix(keyId)}:status`, 'EXHAUSTED');
  }

  async markErrored(keyId: string): Promise<void> {
    await this.redis.set(`${this.keyPrefix(keyId)}:status`, 'ERRORED', 'EX', 120);
  }

  async markHealthy(keyId: string): Promise<void> {
    const pipeline = this.redis.pipeline();
    pipeline.set(`${this.keyPrefix(keyId)}:status`, 'HEALTHY');
    pipeline.del(`${this.keyPrefix(keyId)}:cooldown`);
    await pipeline.exec();
  }

  async getKeyStatus(keyId: string): Promise<KeyStatus> {
    return ((await this.redis.get(`${this.keyPrefix(keyId)}:status`)) ?? 'HEALTHY') as KeyStatus;
  }

  async getAllKeyStates(keyIds: string[]): Promise<KeyState[]> {
    const pipeline = this.redis.pipeline();

    for (const keyId of keyIds) {
      const prefix = this.keyPrefix(keyId);
      pipeline.get(`${prefix}:status`);
      pipeline.get(`${prefix}:last_used`);
      pipeline.get(`${prefix}:cooldown`);
    }

    const results = await pipeline.exec();

    return keyIds.map((keyId, index) => {
      const status = results?.[index * 3]?.[1];
      const lastUsed = results?.[index * 3 + 1]?.[1];
      const cooldown = results?.[index * 3 + 2]?.[1];

      const state: KeyState = {
        keyId,
        status: (status ?? 'HEALTHY') as KeyStatus,
        lastUsedAt: Number(lastUsed ?? 0),
      };

      if (cooldown) state.cooldownUntil = Number(cooldown);

      return state;
    });
  }

  async removeKey(keyId: string): Promise<void> {
    const pipeline = this.redis.pipeline();
    pipeline.del(`${this.keyPrefix(keyId)}:status`);
    pipeline.del(`${this.keyPrefix(keyId)}:last_used`);
    pipeline.del(`${this.keyPrefix(keyId)}:cooldown`);
    pipeline.zrem(this.lruQueueKey(), keyId);
    await pipeline.exec();
  }
}
