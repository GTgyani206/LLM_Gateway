import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  prisma: {
    providerConfig: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

vi.mock('../../src/db/client.js', () => ({
  getPrisma: () => state.prisma,
}));

describe('provider-config service', async () => {
  const { detectProviderFromKey, getProviderConfig } = await import(
    '../../src/services/provider-config.service.js'
  );

  beforeEach(() => {
    state.prisma.providerConfig.findFirst.mockReset();
    state.prisma.providerConfig.findMany.mockReset();
  });

  it('resolves built-in provider config before tenant-specific config', async () => {
    const createdAt = new Date('2026-05-19T00:00:00.000Z');
    state.prisma.providerConfig.findFirst.mockResolvedValue({
      id: 'prov_groq',
      slug: 'groq',
      name: 'Groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      authStrategy: { type: 'bearer_header' },
      rateLimitCodes: [429],
      exhaustedCodes: [402],
      invalidKeyCodes: [401, 403],
      healthCheckPath: '/models',
      keyPattern: '^gsk_',
      isBuiltIn: true,
      isActive: true,
      createdAt,
    });

    const provider = await getProviderConfig('GROQ', 'tenant_1');

    expect(provider).toMatchObject({ id: 'prov_groq', slug: 'groq', isBuiltIn: true });
    expect(state.prisma.providerConfig.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          slug: 'groq',
          isActive: true,
          OR: [{ isBuiltIn: true, tenantId: null }, { tenantId: 'tenant_1' }],
        }),
        orderBy: { isBuiltIn: 'desc' },
      }),
    );
  });

  it('can detect tenant custom providers by key pattern', async () => {
    state.prisma.providerConfig.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ slug: 'custom-ai', keyPattern: '^cust_' }]);

    await expect(detectProviderFromKey('cust_secret', 'tenant_1')).resolves.toBe('custom-ai');
    expect(state.prisma.providerConfig.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { isBuiltIn: true, tenantId: null, isActive: true, keyPattern: { not: null } },
      }),
    );
    expect(state.prisma.providerConfig.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { tenantId: 'tenant_1', isActive: true, keyPattern: { not: null } },
      }),
    );
  });
});
