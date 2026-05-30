import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  fetch: vi.fn(),
  initializeKeys: vi.fn(),
  markErrored: vi.fn(),
  markExhausted: vi.fn(),
  markInvalid: vi.fn(),
  markKeyUsed: vi.fn(),
  markRateLimited: vi.fn(),
  nextKeys: [] as string[],
  prisma: {
    providerConfig: {
      findFirst: vi.fn(),
    },
    apiKey: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

vi.mock('../../src/db/client.js', () => ({
  getPrisma: () => state.prisma,
}));

vi.mock('../../src/services/encryption.service.js', () => ({
  decryptApiKey: vi.fn(() => 'decrypted-key'),
}));

vi.mock('../../src/modules/keys/key-pool.js', () => ({
  KeyPoolManager: vi.fn().mockImplementation(() => ({
    initializeKeys: state.initializeKeys,
    getNextHealthyKey: vi.fn(async () => state.nextKeys.shift() ?? null),
    markErrored: state.markErrored,
    markExhausted: state.markExhausted,
    markInvalid: state.markInvalid,
    markKeyUsed: state.markKeyUsed,
    markRateLimited: state.markRateLimited,
  })),
}));

vi.mock('../../src/modules/webhooks/webhook.service.js', () => ({
  fireWebhook: vi.fn(),
}));

describe('proxy passthrough', async () => {
  const { proxyPassthrough } = await import('../../src/modules/proxy/proxy.service.js');

  beforeEach(() => {
    vi.stubGlobal('fetch', state.fetch);
    state.fetch.mockReset();
    state.initializeKeys.mockReset();
    state.markErrored.mockReset();
    state.markExhausted.mockReset();
    state.markInvalid.mockReset();
    state.markKeyUsed.mockReset();
    state.markRateLimited.mockReset();
    state.nextKeys = ['key_1'];
    state.prisma.providerConfig.findFirst.mockReset();
    state.prisma.apiKey.findMany.mockReset();
    state.prisma.apiKey.updateMany.mockReset();

    state.prisma.providerConfig.findFirst.mockResolvedValue({
      id: 'prov_custom',
      slug: 'custom-ai',
      name: 'Custom AI',
      baseUrl: 'https://custom.example',
      authStrategy: { type: 'bearer_header' },
      rateLimitCodes: [429],
      exhaustedCodes: [402],
      invalidKeyCodes: [401, 403],
      healthCheckPath: null,
      keyPattern: null,
      isBuiltIn: false,
      isActive: true,
      createdAt: new Date('2026-05-19T00:00:00.000Z'),
    });
  });

  it('forwards arbitrary provider paths without leaking gateway auth headers', async () => {
    state.prisma.apiKey.findMany.mockResolvedValue([
      {
        id: 'key_1',
        encryptedValue: 'encrypted',
        keyIv: 'iv',
        keyTag: 'tag',
      },
    ]);
    state.fetch.mockResolvedValue(new Response('{"ok":true}', { status: 200 }));

    await proxyPassthrough({
      tenantId: 'tenant_1',
      provider: 'custom-ai',
      method: 'POST',
      path: 'v1/resources',
      sourceUrl: 'https://gateway.test/proxy/custom-ai/v1/resources?trace=1',
      headers: new Headers({
        Authorization: 'Bearer gateway-token',
        'Content-Type': 'application/json',
        'X-Extra': 'keep',
        'X-Gateway-Provider': 'groq',
      }),
      body: new TextEncoder().encode('{"hello":"world"}').buffer as ArrayBuffer,
    });

    expect(state.prisma.apiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant_1',
          providerConfigId: 'prov_custom',
          providerConfig: {
            is: {
              slug: 'custom-ai',
              OR: [{ isBuiltIn: true, tenantId: null }, { tenantId: 'tenant_1' }],
            },
          },
        }),
      }),
    );
    expect(state.fetch).toHaveBeenCalledWith(
      'https://custom.example/v1/resources?trace=1',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer decrypted-key',
          'content-type': 'application/json',
          'x-extra': 'keep',
        }),
      }),
    );
    expect(state.fetch.mock.calls[0][1].headers.Authorization).not.toBe('Bearer gateway-token');
    expect(state.fetch.mock.calls[0][1].headers['x-gateway-provider']).toBeUndefined();
  });

  it('marks a rate-limited key and retries another healthy key', async () => {
    state.nextKeys = ['key_1', 'key_2'];
    state.prisma.apiKey.findMany.mockResolvedValue([
      { id: 'key_1', encryptedValue: 'encrypted_1', keyIv: 'iv_1', keyTag: 'tag_1' },
      { id: 'key_2', encryptedValue: 'encrypted_2', keyIv: 'iv_2', keyTag: 'tag_2' },
    ]);
    state.fetch
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const result = await proxyPassthrough({
      tenantId: 'tenant_1',
      provider: 'custom-ai',
      method: 'GET',
      path: 'status',
      sourceUrl: 'https://gateway.test/proxy/custom-ai/status',
      headers: new Headers(),
    });

    expect(result.usedKeyId).toBe('key_2');
    expect(state.fetch).toHaveBeenCalledTimes(2);
    expect(state.markRateLimited).toHaveBeenCalledWith('key_1');
    expect(state.prisma.apiKey.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'key_1', tenantId: 'tenant_1' },
        data: expect.objectContaining({ status: 'RATE_LIMITED' }),
      }),
    );
  });
});
