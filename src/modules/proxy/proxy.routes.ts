import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { rateLimitMiddleware } from '../../middleware/rate-limit.middleware.js';
import type { AppEnv } from '../../types.js';
import { logger, sanitize } from '../../utils/logger.js';
import { authMiddleware } from '../auth/auth.middleware.js';
import { recordUsage } from '../usage/usage.service.js';
import { proxyModels, proxyPassthrough, proxyRequest } from './proxy.service.js';
import { streamPassthrough } from './stream.service.js';

const proxyRoutes = new Hono<AppEnv>();
const passthroughProxyRoutes = new Hono<AppEnv>();

const builtInProviderSchema = z.enum(['GROQ', 'OPENAI', 'ANTHROPIC', 'MISTRAL']);
const providerSlugSchema = z.string().min(1).max(50).regex(/^[a-z0-9-]+$/);
const passthroughMethods = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']);

const providerQuerySchema = z.object({
  provider: builtInProviderSchema.default('GROQ'),
});

const completionBodySchema = z
  .object({
    model: z.string().min(1),
    stream: z.boolean().optional(),
    'x-gateway-provider': builtInProviderSchema.optional(),
  })
  .passthrough();

function copyResponseHeaders(upstreamHeaders: Headers): Headers {
  const headers = new Headers();
  const skipped = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

  upstreamHeaders.forEach((value, key) => {
    if (!skipped.has(key.toLowerCase())) headers.set(key, value);
  });

  return headers;
}

function providerFromBody(body: z.infer<typeof completionBodySchema>): z.infer<typeof builtInProviderSchema> {
  return body['x-gateway-provider'] ?? 'GROQ';
}

function stripGatewayFields(body: z.infer<typeof completionBodySchema>): Record<string, unknown> {
  const { 'x-gateway-provider': _provider, ...upstreamBody } = body;
  return upstreamBody;
}

async function handlePassthrough(c: Context<AppEnv>): Promise<Response> {
  const method = c.req.method.toUpperCase();
  if (!passthroughMethods.has(method)) {
    return c.json(
      {
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Method not allowed.',
          type: 'gateway_error',
        },
      },
      405,
    );
  }

  const { response } = await proxyPassthrough({
    tenantId: c.get('tenantId'),
    provider: providerSlugSchema.parse(c.req.param('providerSlug')),
    method,
    path: c.req.param('*') ?? '',
    sourceUrl: c.req.url,
    headers: c.req.raw.headers,
    ...(method === 'GET' || method === 'HEAD' ? {} : { body: await c.req.arrayBuffer() }),
  });

  return new Response(method === 'HEAD' ? null : response.body, {
    status: response.status,
    headers: copyResponseHeaders(response.headers),
  });
}

proxyRoutes.use('*', authMiddleware);
proxyRoutes.use('*', rateLimitMiddleware);

passthroughProxyRoutes.use('*', authMiddleware);

proxyRoutes.post('/chat/completions', async (c) => {
  const tenantId = c.get('tenantId');
  const body = completionBodySchema.parse(await c.req.json());
  const provider = providerFromBody(body);
  const isStreaming = body.stream === true;

  const { response, usedKeyId, latencyMs } = await proxyRequest({
    tenantId,
    provider,
    body: stripGatewayFields(body),
    isStreaming,
    endpoint: 'chat',
  });

  void recordUsage({
    tenantId,
    apiKeyId: usedKeyId,
    provider,
    model: body.model,
    statusCode: response.status,
    latencyMs,
    isStreaming,
    response: isStreaming ? null : response.clone(),
  }).catch((err) => logger.error(sanitize({ err }), 'Usage recording failed'));

  if (isStreaming) {
    return streamPassthrough(c, response);
  }

  return new Response(response.body, {
    status: response.status,
    headers: copyResponseHeaders(response.headers),
  });
});

proxyRoutes.post('/completions', async (c) => {
  const tenantId = c.get('tenantId');
  const body = completionBodySchema.parse(await c.req.json());
  const provider = providerFromBody(body);
  const isStreaming = body.stream === true;

  const { response, usedKeyId, latencyMs } = await proxyRequest({
    tenantId,
    provider,
    body: stripGatewayFields(body),
    isStreaming,
    endpoint: 'completions',
  });

  void recordUsage({
    tenantId,
    apiKeyId: usedKeyId,
    provider,
    model: body.model,
    statusCode: response.status,
    latencyMs,
    isStreaming,
    response: isStreaming ? null : response.clone(),
  }).catch((err) => logger.error(sanitize({ err }), 'Usage recording failed'));

  if (isStreaming) {
    return streamPassthrough(c, response);
  }

  return new Response(response.body, {
    status: response.status,
    headers: copyResponseHeaders(response.headers),
  });
});

proxyRoutes.get('/models', async (c) => {
  const query = providerQuerySchema.parse(c.req.query());
  const { response } = await proxyModels({ tenantId: c.get('tenantId'), provider: query.provider });

  return new Response(response.body, {
    status: response.status,
    headers: copyResponseHeaders(response.headers),
  });
});

passthroughProxyRoutes.all('/:providerSlug', handlePassthrough);
passthroughProxyRoutes.all('/:providerSlug/*', handlePassthrough);

export default proxyRoutes;
export { passthroughProxyRoutes };
