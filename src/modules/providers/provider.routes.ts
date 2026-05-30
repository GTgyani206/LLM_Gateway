import { Prisma } from '@prisma/client';
import { Hono } from 'hono';
import { z } from 'zod';
import { getPrisma } from '../../db/client.js';
import {
  getProviderConfig,
  injectAuth,
  type AuthStrategy,
  type ResolvedProviderConfig,
} from '../../services/provider-config.service.js';
import type { AppEnv } from '../../types.js';
import { GatewayError, ValidationError } from '../../utils/errors.js';
import { authMiddleware } from '../auth/auth.middleware.js';
import {
  assertCanAddCustomProvider,
  assertCanUseDetection,
  BillingError,
} from '../billing/billing.service.js';
import { detectProviderConfig, DetectionError } from './provider-detect.service.js';

const authStrategySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bearer_header') }),
  z.object({ type: z.literal('api_key_header'), headerName: z.string().min(1) }),
  z.object({ type: z.literal('query_param'), paramName: z.string().min(1) }),
  z.object({ type: z.literal('basic_auth') }),
  z.object({ type: z.literal('custom_header'), headerName: z.string().min(1) }),
]);

const createProviderSchema = z.object({
  name: z.string().min(1).max(100),
  slug: z
    .string()
    .min(1)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'slug must be lowercase letters, numbers, and hyphens only'),
  baseUrl: z.string().url(),
  authStrategy: authStrategySchema,
  rateLimitCodes: z.array(z.number().int()).default([429]),
  exhaustedCodes: z.array(z.number().int()).default([402]),
  invalidKeyCodes: z.array(z.number().int()).default([401, 403]),
  healthCheckPath: z.string().optional().nullable(),
  keyPattern: z.string().optional().nullable(),
});

const updateProviderSchema = createProviderSchema.partial();

const validateProviderSchema = z.object({
  baseUrl: z.string().url(),
  authStrategy: authStrategySchema,
  healthCheckPath: z.string().optional().nullable(),
  testKey: z.string().min(1),
});

const detectSchema = z.object({
  input: z.string().min(10).max(5000),
});

const providerRoutes = new Hono<AppEnv>();

type ProviderResponseSource = Pick<
  ResolvedProviderConfig,
  | 'id'
  | 'slug'
  | 'name'
  | 'baseUrl'
  | 'rateLimitCodes'
  | 'exhaustedCodes'
  | 'invalidKeyCodes'
  | 'healthCheckPath'
  | 'keyPattern'
  | 'isBuiltIn'
  | 'isActive'
  | 'createdAt'
> & {
  authStrategy: unknown;
};

function serializeProvider(provider: ProviderResponseSource) {
  return {
    id: provider.id,
    slug: provider.slug,
    name: provider.name,
    baseUrl: provider.baseUrl,
    authStrategy: provider.authStrategy as AuthStrategy,
    rateLimitCodes: provider.rateLimitCodes,
    exhaustedCodes: provider.exhaustedCodes,
    invalidKeyCodes: provider.invalidKeyCodes,
    healthCheckPath: provider.healthCheckPath,
    keyPattern: provider.keyPattern,
    isBuiltIn: provider.isBuiltIn,
    isActive: provider.isActive,
    createdAt: provider.createdAt,
  };
}

function assertNonEmptyBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) {
    throw new ValidationError('baseUrl must not be empty.');
  }
  return trimmed;
}

function providerNotFound(slug: string): GatewayError {
  return new GatewayError('PROVIDER_NOT_FOUND', `Provider '${slug}' was not found.`, 404);
}

function buildValidationUrl(baseUrl: string, healthCheckPath?: string | null): URL {
  const trimmedBaseUrl = assertNonEmptyBaseUrl(baseUrl).replace(/\/+$/, '');
  const trimmedPath = healthCheckPath?.trim();

  if (!trimmedPath) {
    return new URL(trimmedBaseUrl);
  }

  return new URL(`${trimmedBaseUrl}/${trimmedPath.replace(/^\/+/, '')}`);
}

function redactSecretFromMessage(message: string, secret: string): string {
  return message.split(secret).join('[REDACTED]');
}

providerRoutes.use('*', authMiddleware);

providerRoutes.get('/', async (c) => {
  const tenantId = c.get('tenantId');
  const providers = await getPrisma().providerConfig.findMany({
    where: {
      isActive: true,
      OR: [{ isBuiltIn: true, tenantId: null }, { tenantId }],
    },
    orderBy: [{ isBuiltIn: 'desc' }, { name: 'asc' }],
  });

  return c.json({ providers: providers.map(serializeProvider) });
});

providerRoutes.post('/validate', async (c) => {
  const body = validateProviderSchema.parse(await c.req.json());
  const validationUrl = buildValidationUrl(body.baseUrl, body.healthCheckPath);
  const requestHeaders: Record<string, string> = {};
  const urlParams = new URLSearchParams();
  let plaintextKey = body.testKey;

  try {
    injectAuth(requestHeaders, urlParams, plaintextKey, body.authStrategy);
    plaintextKey = '';
    urlParams.forEach((value, key) => validationUrl.searchParams.set(key, value));

    const response = await fetch(validationUrl.toString(), {
      method: 'GET',
      headers: requestHeaders,
      signal: AbortSignal.timeout(8000),
    });

    if (response.ok) {
      return c.json({
        reachable: true,
        statusCode: response.status,
        message: 'Provider responded successfully.',
      });
    }

    return c.json({
      reachable: true,
      statusCode: response.status,
      message:
        response.status === 401 || response.status === 403
          ? `Provider responded with ${response.status}. Check your test key.`
          : `Provider responded with ${response.status}.`,
    });
  } catch (err) {
    plaintextKey = '';
    const message = err instanceof Error ? err.message : 'Unknown error';

    return c.json({
      reachable: false,
      statusCode: null,
      message: `Could not reach provider: ${redactSecretFromMessage(message, body.testKey)}`,
    });
  } finally {
    plaintextKey = '';
  }
});

providerRoutes.post('/detect', async (c) => {
  const tenantId = c.get('tenantId');
  const body = detectSchema.parse(await c.req.json());

  try {
    await assertCanUseDetection(tenantId);
    const { config, confidence, warnings } = await detectProviderConfig(tenantId, body.input);

    return c.json(
      {
        config,
        confidence,
        warnings,
        message: 'Review the config below and call POST /api/providers to save it.',
      },
      200,
    );
  } catch (err) {
    if (err instanceof DetectionError) {
      return c.json(
        { error: { code: err.code, message: err.message, type: 'detection_error' } },
        err.statusCode as never,
      );
    }

    if (err instanceof BillingError) {
      return c.json(
        { error: { code: err.code, message: err.message, type: 'billing_error' } },
        err.statusCode as never,
      );
    }

    throw err;
  }
});

providerRoutes.get('/:slug', async (c) => {
  const slug = c.req.param('slug');

  try {
    const provider = await getProviderConfig(slug, c.get('tenantId'));
    return c.json({ provider: serializeProvider(provider) });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Provider not found:')) {
      throw providerNotFound(slug);
    }
    throw err;
  }
});

providerRoutes.post('/', async (c) => {
  const tenantId = c.get('tenantId');
  const body = createProviderSchema.parse(await c.req.json());
  const baseUrl = assertNonEmptyBaseUrl(body.baseUrl);
  const prisma = getPrisma();

  try {
    await assertCanAddCustomProvider(tenantId);

    const builtInConflict = await prisma.providerConfig.findFirst({
      where: { slug: body.slug, isBuiltIn: true, tenantId: null },
      select: { id: true },
    });

    if (builtInConflict) {
      throw new GatewayError(
        'SLUG_CONFLICT',
        `Slug '${body.slug}' is reserved by a built-in provider.`,
        409,
      );
    }

    const tenantConflict = await prisma.providerConfig.findFirst({
      where: { slug: body.slug, tenantId },
      select: { id: true },
    });

    if (tenantConflict) {
      throw new GatewayError(
        'SLUG_CONFLICT',
        `You already have a provider with slug '${body.slug}'.`,
        409,
      );
    }

    const provider = await prisma.providerConfig.create({
      data: {
        tenantId,
        name: body.name,
        slug: body.slug,
        baseUrl,
        authStrategy: body.authStrategy as Prisma.InputJsonValue,
        rateLimitCodes: body.rateLimitCodes,
        exhaustedCodes: body.exhaustedCodes,
        invalidKeyCodes: body.invalidKeyCodes,
        healthCheckPath: body.healthCheckPath ?? null,
        keyPattern: body.keyPattern ?? null,
        isBuiltIn: false,
        isActive: true,
      },
    });

    return c.json({ provider: serializeProvider(provider) }, 201);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new GatewayError(
        'SLUG_CONFLICT',
        `You already have a provider with slug '${body.slug}'.`,
        409,
      );
    }
    if (err instanceof BillingError) {
      return c.json(
        { error: { code: err.code, message: err.message, type: 'billing_error' } },
        err.statusCode as never,
      );
    }
    throw err;
  }
});

providerRoutes.patch('/:slug', async (c) => {
  const tenantId = c.get('tenantId');
  const slug = c.req.param('slug');
  const { slug: _ignoredSlug, ...body } = updateProviderSchema.parse(await c.req.json());
  const prisma = getPrisma();

  const builtInProvider = await prisma.providerConfig.findFirst({
    where: { slug, isBuiltIn: true, tenantId: null },
    select: { id: true },
  });

  if (builtInProvider) {
    throw new GatewayError('FORBIDDEN', 'Built-in providers cannot be modified.', 403);
  }

  const provider = await prisma.providerConfig.findFirst({
    where: { slug, tenantId, isBuiltIn: false },
  });

  if (!provider) {
    throw providerNotFound(slug);
  }

  const updateData: Prisma.ProviderConfigUpdateInput = {};
  if (body.name !== undefined) updateData.name = body.name;
  if (body.baseUrl !== undefined) updateData.baseUrl = assertNonEmptyBaseUrl(body.baseUrl);
  if (body.authStrategy !== undefined) {
    updateData.authStrategy = body.authStrategy as Prisma.InputJsonValue;
  }
  if (body.rateLimitCodes !== undefined) updateData.rateLimitCodes = body.rateLimitCodes;
  if (body.exhaustedCodes !== undefined) updateData.exhaustedCodes = body.exhaustedCodes;
  if (body.invalidKeyCodes !== undefined) updateData.invalidKeyCodes = body.invalidKeyCodes;
  if (body.healthCheckPath !== undefined) updateData.healthCheckPath = body.healthCheckPath;
  if (body.keyPattern !== undefined) updateData.keyPattern = body.keyPattern;

  const updatedProvider = await prisma.providerConfig.update({
    where: { id: provider.id },
    data: updateData,
  });

  return c.json({ provider: serializeProvider(updatedProvider) });
});

providerRoutes.delete('/:slug', async (c) => {
  const tenantId = c.get('tenantId');
  const slug = c.req.param('slug');
  const prisma = getPrisma();

  const builtInProvider = await prisma.providerConfig.findFirst({
    where: { slug, isBuiltIn: true, tenantId: null },
    select: { id: true },
  });

  if (builtInProvider) {
    throw new GatewayError('FORBIDDEN', 'Built-in providers cannot be modified.', 403);
  }

  const provider = await prisma.providerConfig.findFirst({
    where: { slug, tenantId, isBuiltIn: false },
    select: { id: true },
  });

  if (!provider) {
    throw providerNotFound(slug);
  }

  const activeKeyCount = await prisma.apiKey.count({
    where: { tenantId, providerConfigId: provider.id, isEnabled: true },
  });

  if (activeKeyCount > 0) {
    throw new GatewayError(
      'PROVIDER_IN_USE',
      `Cannot delete provider '${slug}' — ${activeKeyCount} active key(s) are using it. Disable or delete those keys first.`,
      409,
    );
  }

  await prisma.providerConfig.delete({ where: { id: provider.id } });
  return c.json({ success: true });
});

export default providerRoutes;
