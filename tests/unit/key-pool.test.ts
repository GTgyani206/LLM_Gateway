import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakePipeline {
  private operations: Array<() => unknown | Promise<unknown>> = [];

  constructor(private readonly redis: FakeRedis) {}

  set(key: string, value: string, ...args: unknown[]) {
    this.operations.push(() => this.redis.set(key, value, ...args));
    return this;
  }

  get(key: string) {
    this.operations.push(() => this.redis.get(key));
    return this;
  }

  zadd(key: string, ...args: unknown[]) {
    this.operations.push(() => this.redis.zadd(key, ...args));
    return this;
  }

  del(key: string) {
    this.operations.push(() => this.redis.del(key));
    return this;
  }

  zrem(key: string, member: string) {
    this.operations.push(() => this.redis.zrem(key, member));
    return this;
  }

  async exec() {
    const results = [];
    for (const operation of this.operations) {
      results.push([null, await operation()]);
    }
    return results;
  }
}

class FakeRedis {
  values = new Map<string, string>();
  expiries = new Map<string, number>();
  sortedSets = new Map<string, Map<string, number>>();

  pipeline() {
    return new FakePipeline(this);
  }

  async set(key: string, value: string, ...args: unknown[]) {
    if (args.includes('NX') && this.values.has(key)) return null;

    const exIndex = args.findIndex((arg) => arg === 'EX');
    if (exIndex >= 0) {
      this.expiries.set(key, Number(args[exIndex + 1]));
    }

    this.values.set(key, value);
    return 'OK';
  }

  async get(key: string) {
    return this.values.get(key) ?? null;
  }

  async del(key: string) {
    const existed = this.values.delete(key);
    this.expiries.delete(key);
    return existed ? 1 : 0;
  }

  async zadd(key: string, ...args: unknown[]) {
    const set = this.sortedSets.get(key) ?? new Map<string, number>();
    this.sortedSets.set(key, set);

    const hasNx = args[0] === 'NX';
    const score = Number(hasNx ? args[1] : args[0]);
    const member = String(hasNx ? args[2] : args[1]);

    if (hasNx && set.has(member)) return 0;

    set.set(member, score);
    return 1;
  }

  async zrange(key: string) {
    const set = this.sortedSets.get(key) ?? new Map<string, number>();
    return [...set.entries()].sort((a, b) => a[1] - b[1]).map(([member]) => member);
  }

  async zrem(key: string, member: string) {
    return this.sortedSets.get(key)?.delete(member) ? 1 : 0;
  }
}

const state = vi.hoisted(() => ({ redis: undefined as unknown as FakeRedis }));

vi.mock('../../src/db/redis.js', () => ({
  getRedis: () => state.redis,
}));

describe('KeyPoolManager', async () => {
  const { KeyPoolManager } = await import('../../src/modules/keys/key-pool.js');

  beforeEach(() => {
    state.redis = new FakeRedis();
  });

  it('returns the least recently used healthy key first', async () => {
    const pool = new KeyPoolManager('tenant_1');
    await pool.initializeKeys(['key_1', 'key_2']);
    await pool.markKeyUsed('key_1');

    await expect(pool.getNextHealthyKey(['key_1', 'key_2'])).resolves.toBe('key_2');
  });

  it('skips rate-limited keys', async () => {
    const pool = new KeyPoolManager('tenant_1');
    await pool.initializeKeys(['key_1', 'key_2']);
    await pool.markRateLimited('key_1');

    await expect(pool.getNextHealthyKey(['key_1', 'key_2'])).resolves.toBe('key_2');
  });

  it('returns null when all keys are unavailable', async () => {
    const pool = new KeyPoolManager('tenant_1');
    await pool.initializeKeys(['key_1', 'key_2']);
    await pool.markRateLimited('key_1');
    await pool.markInvalid('key_2');

    await expect(pool.getNextHealthyKey(['key_1', 'key_2'])).resolves.toBeNull();
  });

  it('skips exhausted keys', async () => {
    const pool = new KeyPoolManager('tenant_1');
    await pool.initializeKeys(['key_1', 'key_2']);
    await pool.markExhausted('key_1');

    await expect(pool.getNextHealthyKey(['key_1', 'key_2'])).resolves.toBe('key_2');
  });

  it('sets a cooldown TTL when marking a key rate-limited', async () => {
    const pool = new KeyPoolManager('tenant_1');
    await pool.initializeKeys(['key_1']);
    await pool.markRateLimited('key_1');

    expect(state.redis.expiries.get('gateway:pool:tenant_1:key_1:cooldown')).toBe(70);
  });
});
