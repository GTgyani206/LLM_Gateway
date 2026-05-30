import { createClient, type Provider, type SupportedStorage, type User } from '@supabase/supabase-js';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { nanoid } from 'nanoid';
import type { Prisma } from '@prisma/client';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import type { AppEnv } from '../../types.js';
import { GatewayError } from '../../utils/errors.js';
import { toPublicTenant } from '../tenant/tenant.service.js';
import { createTokenJti, issueGatewayToken } from './auth.service.js';

export type OAuthProviderInput = 'google' | 'x' | 'twitter';
export type TenantAuthProvider = 'email' | 'google' | 'x';

const publicTenantSelect = {
  id: true,
  email: true,
  name: true,
  plan: true,
  createdAt: true,
} as const;

const tenantSessionSelect = {
  ...publicTenantSelect,
  isActive: true,
} as const;

type TenantSessionRecord = Prisma.TenantGetPayload<{ select: typeof tenantSessionSelect }>;

function createCookieStorage(c: Context<AppEnv>): SupportedStorage {
  const env = getEnv();

  return {
    isServer: true,
    getItem: (key) => getCookie(c, key) ?? null,
    setItem: (key, value) => {
      setCookie(c, key, value, {
        httpOnly: true,
        maxAge: 60 * 60,
        path: '/api/auth',
        sameSite: 'Lax',
        secure: env.NODE_ENV === 'production',
      });
    },
    removeItem: (key) => {
      deleteCookie(c, key, {
        path: '/api/auth',
        secure: env.NODE_ENV === 'production',
      });
    },
  };
}

export function createSupabaseAuthClient(c?: Context<AppEnv>) {
  const env = getEnv();
  const authOptions = {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    flowType: 'pkce' as const,
    persistSession: Boolean(c),
    ...(c ? { storage: createCookieStorage(c) } : {}),
  };

  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: authOptions,
  });
}

export function normalizeOAuthProvider(provider: string): OAuthProviderInput {
  const normalized = provider.trim().toLowerCase();
  if (normalized === 'google' || normalized === 'x' || normalized === 'twitter') return normalized;

  throw new GatewayError(
    'UNSUPPORTED_AUTH_PROVIDER',
    'Supported auth providers are email, google, and x/twitter.',
    400,
  );
}

function normalizeTenantAuthProvider(provider: string | undefined, fallback: TenantAuthProvider): TenantAuthProvider {
  if (!provider) return fallback;
  const normalized = provider.toLowerCase();
  if (normalized === 'google') return 'google';
  if (normalized === 'x' || normalized === 'twitter') return 'x';
  return fallback;
}

export function toSupabaseOAuthProvider(provider: OAuthProviderInput): Provider {
  return provider === 'twitter' ? 'x' : provider;
}

export function resolveAuthNextRedirect(next: string | null | undefined): string {
  const fallback = getEnv().SUPABASE_AUTH_SUCCESS_REDIRECT_URL;
  if (!next) return fallback;

  if (next.startsWith('/') && !next.startsWith('//')) return next;

  try {
    const candidate = new URL(next);
    const fallbackUrl = new URL(fallback);
    if (candidate.origin === fallbackUrl.origin) return candidate.toString();
  } catch {
    return fallback;
  }

  return fallback;
}

export function buildSupabaseCallbackUrl(next?: string): string {
  const env = getEnv();
  const url = new URL(env.SUPABASE_AUTH_CALLBACK_URL);
  const resolvedNext = resolveAuthNextRedirect(next);

  if (resolvedNext !== env.SUPABASE_AUTH_SUCCESS_REDIRECT_URL) {
    url.searchParams.set('next', resolvedNext);
  }

  return url.toString();
}

function getVerifiedAt(user: User): Date | null {
  const timestamp = user.email_confirmed_at ?? user.confirmed_at;
  return timestamp ? new Date(timestamp) : null;
}

function readMetadataString(user: User, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = user.user_metadata?.[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }

  return undefined;
}

function getTenantName(user: User, override?: string): string {
  const metadataName = readMetadataString(user, ['name', 'full_name', 'display_name']);
  const emailName = user.email?.split('@')[0]?.trim();
  return override?.trim() || metadataName || emailName || 'LLM Gateway Tenant';
}

function getTenantAuthProvider(user: User, fallback: TenantAuthProvider): TenantAuthProvider {
  const appProvider =
    typeof user.app_metadata?.provider === 'string' ? user.app_metadata.provider : undefined;
  const identityProvider = user.identities?.find((identity) => identity.provider)?.provider;
  return normalizeTenantAuthProvider(appProvider ?? identityProvider, fallback);
}

export async function ensureTenantForSupabaseUser(
  user: User,
  fallbackProvider: TenantAuthProvider,
  nameOverride?: string,
): Promise<TenantSessionRecord> {
  const email = user.email?.toLowerCase();
  if (!email) {
    throw new GatewayError(
      'SUPABASE_EMAIL_REQUIRED',
      'Supabase user does not have an email address.',
      400,
    );
  }

  const prisma = getPrisma();
  const provider = getTenantAuthProvider(user, fallbackProvider);
  const verifiedAt = getVerifiedAt(user);
  const name = getTenantName(user, nameOverride);

  const existingTenant = await prisma.tenant.findFirst({
    where: {
      OR: [{ supabaseUserId: user.id }, { email }],
    },
    select: tenantSessionSelect,
  });

  if (existingTenant) {
    const updateData: Prisma.TenantUpdateInput = {
      authProvider: provider,
      email,
      isActive: true,
      name: existingTenant.name || name,
      supabaseUserId: user.id,
    };

    if (verifiedAt) updateData.emailVerifiedAt = verifiedAt;

    return prisma.tenant.update({
      where: { id: existingTenant.id },
      data: updateData,
      select: tenantSessionSelect,
    });
  }

  const jti = createTokenJti();
  const tenantId = nanoid(24);
  const gatewayToken = await issueGatewayToken({ tenantId, plan: 'HOBBY', jti });

  return prisma.tenant.create({
    data: {
      id: tenantId,
      email,
      name,
      passwordHash: null,
      supabaseUserId: user.id,
      authProvider: provider,
      emailVerifiedAt: verifiedAt,
      gatewayToken,
      gatewayTokenJti: jti,
      isActive: true,
    },
    select: tenantSessionSelect,
  });
}

export async function issueGatewaySessionForTenant(tenant: TenantSessionRecord) {
  if (!tenant.isActive) {
    throw new GatewayError('TENANT_INACTIVE', 'Tenant is deactivated.', 403);
  }

  const jti = createTokenJti();
  const gatewayToken = await issueGatewayToken({ tenantId: tenant.id, plan: tenant.plan, jti });

  const updatedTenant = await getPrisma().tenant.update({
    where: { id: tenant.id },
    data: { gatewayToken, gatewayTokenJti: jti },
    select: publicTenantSelect,
  });

  return { tenant: toPublicTenant(updatedTenant), gatewayToken };
}
