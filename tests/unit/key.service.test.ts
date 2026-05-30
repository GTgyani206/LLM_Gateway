import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  initializeKeys: vi.fn(),
  prisma: {
    tenant: {
      findUnique: vi.fn(),
    },
    providerConfig: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    apiKey: {
      count: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock('../../src/db/client.js', () => ({
  getPrisma: () => state.prisma,
}));

vi.mock('../../src/modules/keys/key-pool.js', () => ({
  KeyPoolManager: vi.fn().mockImplementation(() => ({
    initializeKeys: state.initializeKeys,
  })),
}));

describe('key service', async () => {
  const { createTenantKey } = await import('../../src/modules/keys/key.service.js');

  beforeEach(() => {
    state.initializeKeys.mockReset();
    state.prisma.tenant.findUnique.mockReset();
    state.prisma.providerConfig.findFirst.mockReset();
    state.prisma.providerConfig.findMany.mockReset();
    state.prisma.apiKey.count.mockReset();
    state.prisma.apiKey.create.mockReset();
  });

  it('resolves and stores custom provider configs during key creation', async () => {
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
    state.prisma.tenant.findUnique.mockResolvedValue({ plan: 'BUILDER' });
    state.prisma.apiKey.count.mockResolvedValue(0);
    state.prisma.apiKey.create.mockImplementation(async ({ data }) => ({
      id: 'key_1',
      label: data.label,
      provider: data.provider,
      providerConfig: {
        slug: 'custom-ai',
        name: 'Custom AI',
      },
      keyHint: '...cret',
      status: 'HEALTHY',
      isEnabled: true,
      createdAt: new Date('2026-05-19T00:00:00.000Z'),
    }));

    const key = await createTenantKey({
      tenantId: 'tenant_1',
      label: 'Custom key',
      provider: 'custom-ai',
      value: 'cust_secret',
    });

    expect(state.prisma.apiKey.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 'tenant_1',
          provider: 'GROQ',
          providerConfigId: 'prov_custom',
        }),
      }),
    );
    expect(key).toMatchObject({
      id: 'key_1',
      provider: 'GROQ',
      providerName: 'Custom AI',
      providerSlug: 'custom-ai',
    });
    expect(state.initializeKeys).toHaveBeenCalledWith(['key_1']);
  });
});
