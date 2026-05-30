import type { KeyStatus } from '@prisma/client';
import { getEnv } from '../../config/env.js';
import { getPrisma } from '../../db/client.js';
import { decryptApiKey } from '../../services/encryption.service.js';
import {
  classifyResponse,
  getProviderConfig,
  injectAuth,
  type ResolvedProviderConfig,
} from '../../services/provider-config.service.js';
import { GatewayError } from '../../utils/errors.js';
import { logger, sanitize } from '../../utils/logger.js';
import { KeyPoolManager } from '../keys/key-pool.js';
import { fireWebhook } from '../webhooks/webhook.service.js';

type BuiltInProvider = 'GROQ' | 'OPENAI' | 'ANTHROPIC' | 'MISTRAL';

interface ProxyRequest {
  tenantId: string;
  provider: BuiltInProvider;
  body: unknown;
  isStreaming: boolean;
  endpoint: 'chat' | 'completions';
}

interface ProxyPassthroughRequest {
  tenantId: string;
  provider: string;
  method: string;
  path: string;
  sourceUrl: string;
  headers: Headers;
  body?: ArrayBuffer;
}

interface ProxyResult {
  response: Response;
  usedKeyId: string;
  latencyMs: number;
}

type ProxyKeyRecord = {
  id: string;
  encryptedValue: string;
  keyIv: string;
  keyTag: string;
};

async function loadUsableKeys(
  tenantId: string,
  provider: BuiltInProvider,
  providerConfig: ResolvedProviderConfig,
): Promise<ProxyKeyRecord[]> {
  return getPrisma().apiKey.findMany({
    where: {
      tenantId,
      isEnabled: true,
      status: { notIn: ['INVALID', 'EXHAUSTED'] },
      OR: [{ providerConfigId: providerConfig.id }, { provider, providerConfigId: null }],
    },
    select: {
      id: true,
      encryptedValue: true,
      keyIv: true,
      keyTag: true,
    },
  });
}

async function loadPassthroughKeys(
  tenantId: string,
  providerSlug: string,
  providerConfig: ResolvedProviderConfig,
): Promise<ProxyKeyRecord[]> {
  return getPrisma().apiKey.findMany({
    where: {
      tenantId,
      isEnabled: true,
      status: { not: 'INVALID' },
      providerConfigId: providerConfig.id,
      providerConfig: {
        is: {
          slug: providerSlug.toLowerCase(),
          OR: [{ isBuiltIn: true, tenantId: null }, { tenantId }],
        },
      },
    },
    select: {
      id: true,
      encryptedValue: true,
      keyIv: true,
      keyTag: true,
    },
  });
}

async function updateKeyStats(input: {
  tenantId: string;
  keyId: string;
  statusCode: number;
  status?: KeyStatus;
}): Promise<void> {
  await getPrisma().apiKey.updateMany({
    where: { id: input.keyId, tenantId: input.tenantId },
    data: {
      totalRequests: { increment: 1 },
      lastUsedAt: new Date(),
      ...(input.status ? { status: input.status } : {}),
      ...(input.statusCode >= 400
        ? {
            totalErrors: { increment: 1 },
            lastErrorAt: new Date(),
            lastErrorCode: input.statusCode,
          }
        : {}),
    },
  });
}

function providerToSlug(provider: string): string {
  return provider.toLowerCase();
}

async function resolveProxyProviderConfig(
  provider: BuiltInProvider,
  tenantId: string,
): Promise<ResolvedProviderConfig> {
  const slug = providerToSlug(provider);

  try {
    return await getProviderConfig(slug, tenantId);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Provider not found:')) {
      throw new GatewayError('PROVIDER_NOT_FOUND', `Provider '${slug}' was not found.`, 404);
    }
    throw err;
  }
}

async function resolvePassthroughProviderConfig(
  providerSlug: string,
  tenantId: string,
): Promise<ResolvedProviderConfig> {
  const slug = providerToSlug(providerSlug);

  try {
    return await getProviderConfig(slug, tenantId);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Provider not found:')) {
      throw new GatewayError('PROVIDER_NOT_FOUND', `Provider '${slug}' not found.`, 404);
    }
    throw err;
  }
}

function buildProviderUrl(
  config: ResolvedProviderConfig,
  endpoint: 'chat' | 'completions' | 'models',
): URL {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const path = endpoint === 'chat' ? 'chat/completions' : endpoint;
  return new URL(`${baseUrl}/${path}`);
}

function buildPassthroughUrl(
  config: ResolvedProviderConfig,
  path: string,
  sourceUrl: string,
): URL {
  const normalizedPath = path.replace(/^\/+/, '');
  const upstreamUrl = new URL(normalizedPath, `${config.baseUrl.replace(/\/+$/, '')}/`);
  const incomingUrl = new URL(sourceUrl);

  incomingUrl.searchParams.forEach((value, key) => upstreamUrl.searchParams.append(key, value));
  return upstreamUrl;
}

function copyPassthroughRequestHeaders(source: Headers): Record<string, string> {
  const blocked = new Set([
    'authorization',
    'connection',
    'content-length',
    'host',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
  ]);
  const headers: Record<string, string> = {};

  source.forEach((value, key) => {
    const normalized = key.toLowerCase();
    if (blocked.has(normalized) || normalized.startsWith('x-gateway-')) return;
    headers[key] = value;
  });

  return headers;
}

export async function proxyRequest(req: ProxyRequest): Promise<ProxyResult> {
  const env = getEnv();
  const pool = new KeyPoolManager(req.tenantId);
  const providerConfig = await resolveProxyProviderConfig(req.provider, req.tenantId);
  const keys = await loadUsableKeys(req.tenantId, req.provider, providerConfig);

  if (keys.length === 0) {
    throw new GatewayError('NO_KEYS_AVAILABLE', 'No API keys configured for this provider.', 503);
  }

  const keyIds = keys.map((key) => key.id);
  await pool.initializeKeys(keyIds);

  let lastError: Error | null = null;
  const maxAttempts = Math.min(env.MAX_RETRY_ATTEMPTS, keys.length);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const keyId = await pool.getNextHealthyKey(keyIds);

    if (!keyId) {
      throw new GatewayError(
        'POOL_EXHAUSTED',
        'All API keys are currently unavailable. Try again shortly.',
        503,
      );
    }

    const keyRecord = keys.find((key) => key.id === keyId);
    if (!keyRecord) continue;

    let plaintextKey = '';
    try {
      plaintextKey = decryptApiKey({
        encryptedValue: keyRecord.encryptedValue,
        iv: keyRecord.keyIv,
        tag: keyRecord.keyTag,
      });
    } catch (err) {
      logger.error(sanitize({ keyId, err }), 'Key decryption failed');
      await pool.markInvalid(keyId);
      await updateKeyStats({ tenantId: req.tenantId, keyId, statusCode: 500, status: 'INVALID' });
      continue;
    }

    try {
      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const urlParams = new URLSearchParams();
      injectAuth(requestHeaders, urlParams, plaintextKey, providerConfig.authStrategy);
      plaintextKey = '';

      const upstreamUrl = buildProviderUrl(providerConfig, req.endpoint);
      urlParams.forEach((value, key) => upstreamUrl.searchParams.set(key, value));

      await pool.markKeyUsed(keyId);
      const startTime = Date.now();

      const upstreamResponse = await fetch(upstreamUrl.toString(), {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(env.REQUEST_TIMEOUT_MS),
      });

      const latencyMs = Date.now() - startTime;
      const signal = classifyResponse(upstreamResponse.status, providerConfig);

      switch (signal) {
        case 'success':
          void updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: upstreamResponse.status,
            status: 'HEALTHY',
          }).catch((err) => logger.error(sanitize({ err, keyId }), 'Failed to update key stats'));
          void fireWebhook(req.tenantId, 'request.completed', {
            apiKeyId: keyId,
            endpoint: req.endpoint,
            provider: req.provider,
            statusCode: upstreamResponse.status,
            latencyMs,
            isStreaming: req.isStreaming,
          }).catch((err) => logger.error(sanitize({ err }), 'Webhook stub failed'));

          return { response: upstreamResponse, usedKeyId: keyId, latencyMs };

        case 'rate_limited': {
          const retryAfter = upstreamResponse.headers.get('retry-after');
          logger.warn(
            sanitize({ keyId, tenantId: req.tenantId, retryAfter }),
            'Key hit rate limit',
          );
          await pool.markRateLimited(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: upstreamResponse.status,
            status: 'RATE_LIMITED',
          });
          lastError = new Error(`Key ${keyId} rate limited`);
          continue;
        }

        case 'exhausted':
          logger.warn(
            sanitize({ keyId, tenantId: req.tenantId, status: upstreamResponse.status }),
            'Key is exhausted',
          );
          await pool.markExhausted(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: upstreamResponse.status,
            status: 'EXHAUSTED',
          });
          lastError = new Error(`Key ${keyId} exhausted`);
          continue;

        case 'invalid':
          logger.warn(sanitize({ keyId, tenantId: req.tenantId }), 'Key is invalid');
          await pool.markInvalid(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: upstreamResponse.status,
            status: 'INVALID',
          });
          lastError = new Error(`Key ${keyId} is invalid`);
          continue;

        case 'provider_error':
          logger.warn(
            sanitize({ keyId, tenantId: req.tenantId, status: upstreamResponse.status }),
            'Provider 5xx error',
          );
          await pool.markErrored(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: upstreamResponse.status,
            status: 'ERRORED',
          });
          lastError = new Error(`Provider error: ${upstreamResponse.status}`);
          continue;

        case 'passthrough':
          void updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: upstreamResponse.status,
          }).catch((err) => logger.error(sanitize({ err, keyId }), 'Failed to update key stats'));

          return { response: upstreamResponse, usedKeyId: keyId, latencyMs };
      }
    } catch (err) {
      plaintextKey = '';
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        logger.warn(sanitize({ keyId, tenantId: req.tenantId }), 'Request timed out');
        await pool.markErrored(keyId);
        await updateKeyStats({ tenantId: req.tenantId, keyId, statusCode: 504, status: 'ERRORED' });
        lastError = new Error('Request timeout');
        continue;
      }
      throw err;
    }
  }

  if (lastError) {
    throw new GatewayError(
      'MAX_RETRIES_EXCEEDED',
      'Request failed after maximum retry attempts.',
      503,
      { cause: lastError },
    );
  }

  throw new GatewayError(
    'MAX_RETRIES_EXCEEDED',
    'Request failed after maximum retry attempts.',
    503,
  );
}

export async function proxyModels(input: {
  tenantId: string;
  provider: BuiltInProvider;
}): Promise<ProxyResult> {
  const env = getEnv();
  const pool = new KeyPoolManager(input.tenantId);
  const providerConfig = await resolveProxyProviderConfig(input.provider, input.tenantId);
  const keys = await loadUsableKeys(input.tenantId, input.provider, providerConfig);

  if (keys.length === 0) {
    throw new GatewayError('NO_KEYS_AVAILABLE', 'No API keys configured for this provider.', 503);
  }

  const keyIds = keys.map((key) => key.id);
  await pool.initializeKeys(keyIds);

  const maxAttempts = Math.min(env.MAX_RETRY_ATTEMPTS, keys.length);
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const keyId = await pool.getNextHealthyKey(keyIds);
    if (!keyId) {
      throw new GatewayError(
        'POOL_EXHAUSTED',
        'All API keys are currently unavailable. Try again shortly.',
        503,
      );
    }

    const keyRecord = keys.find((key) => key.id === keyId);
    if (!keyRecord) continue;

    let plaintextKey = '';
    try {
      plaintextKey = decryptApiKey({
        encryptedValue: keyRecord.encryptedValue,
        iv: keyRecord.keyIv,
        tag: keyRecord.keyTag,
      });

      const requestHeaders: Record<string, string> = {};
      const urlParams = new URLSearchParams();
      injectAuth(requestHeaders, urlParams, plaintextKey, providerConfig.authStrategy);
      plaintextKey = '';

      const modelsUrl = buildProviderUrl(providerConfig, 'models');
      urlParams.forEach((value, key) => modelsUrl.searchParams.set(key, value));

      await pool.markKeyUsed(keyId);
      const startTime = Date.now();
      const response = await fetch(modelsUrl.toString(), {
        method: 'GET',
        headers: requestHeaders,
        signal: AbortSignal.timeout(env.REQUEST_TIMEOUT_MS),
      });

      const signal = classifyResponse(response.status, providerConfig);

      switch (signal) {
        case 'rate_limited':
          await pool.markRateLimited(keyId);
          await updateKeyStats({
            tenantId: input.tenantId,
            keyId,
            statusCode: response.status,
            status: 'RATE_LIMITED',
          });
          lastError = new Error(`Key ${keyId} rate limited`);
          continue;

        case 'exhausted':
          await pool.markExhausted(keyId);
          await updateKeyStats({
            tenantId: input.tenantId,
            keyId,
            statusCode: response.status,
            status: 'EXHAUSTED',
          });
          lastError = new Error(`Key ${keyId} exhausted`);
          continue;

        case 'invalid':
          await pool.markInvalid(keyId);
          await updateKeyStats({
            tenantId: input.tenantId,
            keyId,
            statusCode: response.status,
            status: 'INVALID',
          });
          lastError = new Error(`Key ${keyId} is invalid`);
          continue;

        case 'provider_error':
          await pool.markErrored(keyId);
          await updateKeyStats({
            tenantId: input.tenantId,
            keyId,
            statusCode: response.status,
            status: 'ERRORED',
          });
          lastError = new Error(`Provider error: ${response.status}`);
          continue;

        case 'success':
        case 'passthrough':
          return { response, usedKeyId: keyId, latencyMs: Date.now() - startTime };
      }
    } catch (err) {
      plaintextKey = '';
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        await pool.markErrored(keyId);
        lastError = new Error('Request timeout');
        continue;
      }
      throw err;
    }
  }

  throw new GatewayError(
    'MAX_RETRIES_EXCEEDED',
    'Request failed after maximum retry attempts.',
    503,
    lastError ? { cause: lastError } : undefined,
  );
}

export async function proxyPassthrough(req: ProxyPassthroughRequest): Promise<ProxyResult> {
  const env = getEnv();
  const pool = new KeyPoolManager(req.tenantId);
  const providerConfig = await resolvePassthroughProviderConfig(req.provider, req.tenantId);
  const keys = await loadPassthroughKeys(req.tenantId, req.provider, providerConfig);

  if (keys.length === 0) {
    throw new GatewayError(
      'NO_KEYS_AVAILABLE',
      `No API keys configured for provider '${req.provider.toLowerCase()}'.`,
      503,
    );
  }

  const keyIds = keys.map((key) => key.id);
  await pool.initializeKeys(keyIds);

  let lastError: Error | null = null;
  const maxAttempts = Math.min(env.MAX_RETRY_ATTEMPTS, keys.length);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const keyId = await pool.getNextHealthyKey(keyIds);

    if (!keyId) {
      throw new GatewayError(
        'POOL_EXHAUSTED',
        'All API keys are currently unavailable. Try again shortly.',
        503,
      );
    }

    const keyRecord = keys.find((key) => key.id === keyId);
    if (!keyRecord) continue;

    let plaintextKey = '';
    try {
      plaintextKey = decryptApiKey({
        encryptedValue: keyRecord.encryptedValue,
        iv: keyRecord.keyIv,
        tag: keyRecord.keyTag,
      });

      const requestHeaders = copyPassthroughRequestHeaders(req.headers);
      const urlParams = new URLSearchParams();
      injectAuth(requestHeaders, urlParams, plaintextKey, providerConfig.authStrategy);
      plaintextKey = '';

      const upstreamUrl = buildPassthroughUrl(providerConfig, req.path, req.sourceUrl);
      urlParams.forEach((value, key) => upstreamUrl.searchParams.set(key, value));

      await pool.markKeyUsed(keyId);
      const startTime = Date.now();
      const requestInit: RequestInit = {
        method: req.method,
        headers: requestHeaders,
        signal: AbortSignal.timeout(env.REQUEST_TIMEOUT_MS),
      };
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined) {
        requestInit.body = req.body;
      }

      const response = await fetch(upstreamUrl.toString(), requestInit);

      const latencyMs = Date.now() - startTime;
      const signal = classifyResponse(response.status, providerConfig);

      switch (signal) {
        case 'success':
          void updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: response.status,
            status: 'HEALTHY',
          }).catch((err) => logger.error(sanitize({ err, keyId }), 'Failed to update key stats'));

          return { response, usedKeyId: keyId, latencyMs };

        case 'rate_limited': {
          const retryAfter = response.headers.get('retry-after');
          logger.warn(sanitize({ keyId, tenantId: req.tenantId, retryAfter }), 'Key hit rate limit');
          await pool.markRateLimited(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: response.status,
            status: 'RATE_LIMITED',
          });
          lastError = new Error(`Key ${keyId} rate limited`);
          continue;
        }

        case 'exhausted':
          logger.warn(
            sanitize({ keyId, tenantId: req.tenantId, status: response.status }),
            'Key is exhausted',
          );
          await pool.markExhausted(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: response.status,
            status: 'EXHAUSTED',
          });
          lastError = new Error(`Key ${keyId} exhausted`);
          continue;

        case 'invalid':
          logger.warn(sanitize({ keyId, tenantId: req.tenantId }), 'Key is invalid');
          await pool.markInvalid(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: response.status,
            status: 'INVALID',
          });
          lastError = new Error(`Key ${keyId} is invalid`);
          continue;

        case 'provider_error':
          logger.warn(
            sanitize({ keyId, tenantId: req.tenantId, status: response.status }),
            'Provider 5xx error',
          );
          await pool.markErrored(keyId);
          await updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: response.status,
            status: 'ERRORED',
          });
          lastError = new Error(`Provider error: ${response.status}`);
          continue;

        case 'passthrough':
          void updateKeyStats({
            tenantId: req.tenantId,
            keyId,
            statusCode: response.status,
          }).catch((err) => logger.error(sanitize({ err, keyId }), 'Failed to update key stats'));

          return { response, usedKeyId: keyId, latencyMs };
      }
    } catch (err) {
      plaintextKey = '';
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        logger.warn(sanitize({ keyId, tenantId: req.tenantId }), 'Request timed out');
        await pool.markErrored(keyId);
        await updateKeyStats({ tenantId: req.tenantId, keyId, statusCode: 504, status: 'ERRORED' });
        lastError = new Error('Request timeout');
        continue;
      }
      throw err;
    } finally {
      plaintextKey = '';
    }
  }

  if (lastError) {
    throw new GatewayError(
      'MAX_RETRIES_EXCEEDED',
      'Request failed after maximum retry attempts.',
      503,
      { cause: lastError },
    );
  }

  throw new GatewayError(
    'MAX_RETRIES_EXCEEDED',
    'Request failed after maximum retry attempts.',
    503,
  );
}
