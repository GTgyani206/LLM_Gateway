import type { ProviderConfig } from '@prisma/client';
import { getPrisma } from '../db/client.js';

export type AuthStrategy =
  | { type: 'bearer_header' }
  | { type: 'api_key_header'; headerName: string }
  | { type: 'query_param'; paramName: string }
  | { type: 'basic_auth' }
  | { type: 'custom_header'; headerName: string };

export interface ResolvedProviderConfig {
  id: string;
  slug: string;
  name: string;
  baseUrl: string;
  authStrategy: AuthStrategy;
  rateLimitCodes: number[];
  exhaustedCodes: number[];
  invalidKeyCodes: number[];
  healthCheckPath: string | null;
  keyPattern: string | null;
  isBuiltIn: boolean;
  isActive: boolean;
  createdAt: Date;
}

const builtInCache = new Map<string, ResolvedProviderConfig>();

export async function getProviderConfig(
  slug: string,
  tenantId?: string,
): Promise<ResolvedProviderConfig> {
  const normalizedSlug = slug.toLowerCase();

  if (!tenantId && builtInCache.has(normalizedSlug)) {
    return builtInCache.get(normalizedSlug)!;
  }

  const config = await getPrisma().providerConfig.findFirst({
    where: {
      slug: normalizedSlug,
      isActive: true,
      OR: [{ isBuiltIn: true, tenantId: null }, ...(tenantId ? [{ tenantId }] : [])],
    },
    orderBy: { isBuiltIn: 'desc' },
  });

  if (!config) {
    throw new Error(`Provider not found: ${slug}`);
  }

  const resolved = resolveConfig(config);

  if (config.isBuiltIn) {
    builtInCache.set(normalizedSlug, resolved);
  }

  return resolved;
}

export async function getAllBuiltInProviders(): Promise<ResolvedProviderConfig[]> {
  const configs = await getPrisma().providerConfig.findMany({
    where: { isBuiltIn: true, isActive: true },
  });

  return configs.map(resolveConfig);
}

export async function detectProviderFromKey(
  keyValue: string,
  tenantId?: string,
): Promise<string | null> {
  const prisma = getPrisma();
  const builtInProviders = await prisma.providerConfig.findMany({
    where: { isBuiltIn: true, tenantId: null, isActive: true, keyPattern: { not: null } },
    select: { slug: true, keyPattern: true },
  });

  for (const provider of builtInProviders) {
    if (provider.keyPattern && new RegExp(provider.keyPattern).test(keyValue)) {
      return provider.slug;
    }
  }

  if (tenantId) {
    const customProviders = await prisma.providerConfig.findMany({
      where: { tenantId, isActive: true, keyPattern: { not: null } },
      select: { slug: true, keyPattern: true },
    });

    for (const provider of customProviders) {
      if (provider.keyPattern && new RegExp(provider.keyPattern).test(keyValue)) {
        return provider.slug;
      }
    }
  }

  return null;
}

export function injectAuth(
  headers: Record<string, string>,
  urlSearchParams: URLSearchParams,
  plaintextKey: string,
  authStrategy: AuthStrategy,
): void {
  switch (authStrategy.type) {
    case 'bearer_header':
      headers.Authorization = `Bearer ${plaintextKey}`;
      break;
    case 'api_key_header':
      headers[authStrategy.headerName] = plaintextKey;
      break;
    case 'query_param':
      urlSearchParams.set(authStrategy.paramName, plaintextKey);
      break;
    case 'basic_auth':
      headers.Authorization = `Basic ${Buffer.from(`:${plaintextKey}`).toString('base64')}`;
      break;
    case 'custom_header':
      headers[authStrategy.headerName] = plaintextKey;
      break;
  }
}

export function classifyResponse(
  status: number,
  config: ResolvedProviderConfig,
): 'success' | 'rate_limited' | 'exhausted' | 'invalid' | 'provider_error' | 'passthrough' {
  if (status >= 200 && status < 300) return 'success';
  if (config.rateLimitCodes.includes(status)) return 'rate_limited';
  if (config.exhaustedCodes.includes(status)) return 'exhausted';
  if (config.invalidKeyCodes.includes(status)) return 'invalid';
  if (status >= 500) return 'provider_error';
  return 'passthrough';
}

function resolveConfig(config: ProviderConfig): ResolvedProviderConfig {
  return {
    id: config.id,
    slug: config.slug,
    name: config.name,
    baseUrl: config.baseUrl,
    authStrategy: config.authStrategy as AuthStrategy,
    rateLimitCodes: config.rateLimitCodes,
    exhaustedCodes: config.exhaustedCodes,
    invalidKeyCodes: config.invalidKeyCodes,
    healthCheckPath: config.healthCheckPath,
    keyPattern: config.keyPattern,
    isBuiltIn: config.isBuiltIn,
    isActive: config.isActive,
    createdAt: config.createdAt,
  };
}
