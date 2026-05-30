import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from '../../db/client.js';
import { encryptApiKey, getKeyHint } from '../../services/encryption.service.js';
import {
  detectProviderFromKey,
  getProviderConfig,
  type ResolvedProviderConfig,
} from '../../services/provider-config.service.js';
import { GatewayError, ValidationError } from '../../utils/errors.js';
import { assertCanAddKey } from '../billing/billing.service.js';
import { KeyPoolManager } from './key-pool.js';

export const createKeySchema = z.object({
  label: z.string().min(1).max(100),
  provider: z.string().optional(),
  value: z.string().min(1),
});

export const updateKeySchema = z
  .object({
    label: z.string().min(1).max(100).optional(),
    isEnabled: z.boolean().optional(),
  })
  .refine((body) => body.label !== undefined || body.isEnabled !== undefined, {
    message: 'At least one field must be provided.',
  });

function serializeKey<
  T extends {
    provider?: string;
    providerConfig?: { slug: string; name: string } | null;
    totalTokensUsed?: bigint | null;
  },
>(
  key: T,
): Omit<T, 'providerConfig' | 'totalTokensUsed'> & {
  providerName?: string;
  providerSlug?: string;
  totalTokensUsed?: string;
} {
  const { providerConfig, totalTokensUsed, ...rest } = key;
  const providerSlug = providerConfig?.slug ?? key.provider?.toLowerCase();
  const providerName = providerConfig?.name ?? key.provider;
  return {
    ...rest,
    ...(providerSlug ? { providerSlug } : {}),
    ...(providerName ? { providerName } : {}),
    ...(totalTokensUsed !== undefined && totalTokensUsed !== null
      ? { totalTokensUsed: totalTokensUsed.toString() }
      : {}),
  };
}

interface ResolvedKeyProvider {
  provider: BuiltInProvider;
  providerConfigId: string;
}

type BuiltInProvider = 'GROQ' | 'OPENAI' | 'ANTHROPIC' | 'MISTRAL';

function toProviderEnum(slug: string): BuiltInProvider | null {
  const map: Record<string, BuiltInProvider> = {
    groq: 'GROQ',
    openai: 'OPENAI',
    anthropic: 'ANTHROPIC',
    mistral: 'MISTRAL',
  };
  return map[slug.toLowerCase()] ?? null;
}

async function resolveProviderConfigForKey(
  provider: string,
  tenantId: string,
): Promise<ResolvedProviderConfig> {
  try {
    return await getProviderConfig(provider.toLowerCase(), tenantId);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Provider not found:')) {
      throw new ValidationError(`Provider '${provider}' not found.`);
    }
    throw err;
  }
}

async function resolveKeyProvider(
  tenantId: string,
  provider: string | undefined,
  value: string,
): Promise<ResolvedKeyProvider> {
  if (provider) {
    const config = await resolveProviderConfigForKey(provider, tenantId);
    return {
      provider: toProviderEnum(config.slug) ?? 'GROQ',
      providerConfigId: config.id,
    };
  }

  const detected = await detectProviderFromKey(value, tenantId);
  if (detected) {
    const config = await resolveProviderConfigForKey(detected, tenantId);
    return {
      provider: toProviderEnum(config.slug) ?? 'GROQ',
      providerConfigId: config.id,
    };
  }

  throw new ValidationError(
    'Could not auto-detect provider from key format. Please specify provider explicitly.',
  );
}

export async function listTenantKeys(tenantId: string) {
  const keys = await getPrisma().apiKey.findMany({
    where: { tenantId },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      label: true,
      provider: true,
      keyHint: true,
      status: true,
      isEnabled: true,
      totalRequests: true,
      totalErrors: true,
      totalTokensUsed: true,
      lastUsedAt: true,
      createdAt: true,
      providerConfig: {
        select: {
          slug: true,
          name: true,
        },
      },
    },
  });

  return keys.map(serializeKey);
}

export async function createTenantKey(input: {
  tenantId: string;
  label: string;
  provider?: string | undefined;
  value: string;
}) {
  const prisma = getPrisma();
  await assertCanAddKey(input.tenantId);

  const resolvedProvider = await resolveKeyProvider(input.tenantId, input.provider, input.value);

  const encrypted = encryptApiKey(input.value);

  try {
    const key = await prisma.apiKey.create({
      data: {
        tenantId: input.tenantId,
        label: input.label,
        // Custom providers do not fit the legacy Provider enum yet. Keep the enum field
        // populated for backwards compatibility and rely on providerConfigId for routing.
        provider: resolvedProvider.provider,
        providerConfigId: resolvedProvider.providerConfigId,
        encryptedValue: encrypted.encryptedValue,
        keyIv: encrypted.iv,
        keyTag: encrypted.tag,
        keyHint: getKeyHint(input.value),
      },
      select: {
        id: true,
        label: true,
        provider: true,
        providerConfig: {
          select: {
            slug: true,
            name: true,
          },
        },
        keyHint: true,
        status: true,
        isEnabled: true,
        createdAt: true,
      },
    });

    await new KeyPoolManager(input.tenantId).initializeKeys([key.id]);
    return serializeKey(key);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new GatewayError('DUPLICATE_KEY_LABEL', 'API key label must be unique.', 409);
    }
    throw err;
  }
}

export async function updateTenantKey(
  tenantId: string,
  keyId: string,
  data: z.infer<typeof updateKeySchema>,
) {
  const prisma = getPrisma();
  const updateData: Prisma.ApiKeyUpdateManyMutationInput = {};

  if (data.label !== undefined) updateData.label = data.label;
  if (data.isEnabled !== undefined) updateData.isEnabled = data.isEnabled;

  try {
    const result = await prisma.apiKey.updateMany({
      where: { id: keyId, tenantId },
      data: updateData,
    });

    if (result.count === 0) {
      throw new GatewayError('KEY_NOT_FOUND', 'API key not found.', 404);
    }

    const key = await prisma.apiKey.findFirstOrThrow({
      where: { id: keyId, tenantId },
      select: {
        id: true,
        label: true,
        provider: true,
        keyHint: true,
        status: true,
        isEnabled: true,
        totalRequests: true,
        totalErrors: true,
        totalTokensUsed: true,
        lastUsedAt: true,
        createdAt: true,
        providerConfig: {
          select: {
            slug: true,
            name: true,
          },
        },
      },
    });

    return serializeKey(key);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new GatewayError('DUPLICATE_KEY_LABEL', 'API key label must be unique.', 409);
    }
    throw err;
  }
}

export async function deleteTenantKey(tenantId: string, keyId: string): Promise<void> {
  const result = await getPrisma().apiKey.deleteMany({ where: { id: keyId, tenantId } });

  if (result.count === 0) {
    throw new GatewayError('KEY_NOT_FOUND', 'API key not found.', 404);
  }

  await new KeyPoolManager(tenantId).removeKey(keyId);
}

export async function getTenantKeyStats(tenantId: string, keyId: string) {
  const key = await getPrisma().apiKey.findFirst({
    where: { id: keyId, tenantId },
    select: {
      id: true,
      totalRequests: true,
      totalErrors: true,
      totalTokensUsed: true,
      lastUsedAt: true,
      status: true,
    },
  });

  if (!key) throw new GatewayError('KEY_NOT_FOUND', 'API key not found.', 404);

  const poolStatus = await new KeyPoolManager(tenantId).getKeyStatus(keyId);

  return {
    id: key.id,
    totalRequests: key.totalRequests,
    totalErrors: key.totalErrors,
    totalTokensUsed: key.totalTokensUsed.toString(),
    lastUsedAt: key.lastUsedAt,
    currentStatus: key.status,
    poolStatus,
  };
}
