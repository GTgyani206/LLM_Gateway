import { z } from 'zod';
import { getPrisma } from '../../db/client.js';
import { decryptApiKey } from '../../services/encryption.service.js';
import { getProviderConfig } from '../../services/provider-config.service.js';
import { KeyPoolManager } from '../keys/key-pool.js';

const detectedProviderSchema = z.object({
  name: z.string().min(1).max(100).transform((value) => value.trim()),
  slug: z
    .string()
    .min(1)
    .max(50)
    .transform((value) => value.trim())
    .pipe(z.string().regex(/^[a-z0-9-]+$/)),
  baseUrl: z
    .string()
    .url()
    .transform((value) => value.trim().replace(/\/+$/, '')),
  authStrategy: z.discriminatedUnion('type', [
    z.object({ type: z.literal('bearer_header') }),
    z.object({ type: z.literal('api_key_header'), headerName: z.string().min(1) }),
    z.object({ type: z.literal('query_param'), paramName: z.string().min(1) }),
    z.object({ type: z.literal('basic_auth') }),
    z.object({ type: z.literal('custom_header'), headerName: z.string().min(1) }),
  ]),
  rateLimitCodes: z.array(z.number().int()).default([429]),
  exhaustedCodes: z.array(z.number().int()).default([402]),
  invalidKeyCodes: z.array(z.number().int()).default([401, 403]),
  healthCheckPath: z.string().nullable().default(null),
  keyPattern: z.string().nullable().default(null),
});

export type DetectedProvider = z.infer<typeof detectedProviderSchema>;

const SYSTEM_PROMPT = `You are an API integration assistant. Your only job is to
analyze API documentation, curl commands, or code snippets and extract the
configuration needed to connect to that API.

You must respond with a single valid JSON object and nothing else.
No explanation. No markdown. No code fences. Just the raw JSON object.

The JSON must have exactly these fields:
{
  "name":            string  - human-readable provider name e.g. "ScrapingBee"
  "slug":            string  - lowercase, hyphens only, e.g. "scraping-bee"
  "baseUrl":         string  - base URL without trailing slash e.g. "https://app.scrapingbee.com/api/v1"
  "authStrategy":    object  - one of:
                               { "type": "bearer_header" }
                               { "type": "api_key_header", "headerName": "<header name>" }
                               { "type": "query_param", "paramName": "<param name>" }
                               { "type": "basic_auth" }
                               { "type": "custom_header", "headerName": "<header name>" }
  "rateLimitCodes":  number[] - HTTP codes meaning rate limited, usually [429]
  "exhaustedCodes":  number[] - HTTP codes meaning quota used up, usually [402]
  "invalidKeyCodes": number[] - HTTP codes meaning bad key, usually [401, 403]
  "healthCheckPath": string | null - a cheap GET endpoint to test key health
                                     e.g. "/account" or "/v1/user" or null if unknown
  "keyPattern":      string | null - regex to identify this provider's keys by prefix
                                     e.g. "^sb-" or null if unknown
}

If you cannot determine a field with confidence, use the default values:
- rateLimitCodes: [429]
- exhaustedCodes: [402]
- invalidKeyCodes: [401, 403]
- healthCheckPath: null
- keyPattern: null

Never include actual API key values in your response.
Never wrap the JSON in markdown or code fences.`;

export async function detectProviderConfig(
  tenantId: string,
  input: string,
): Promise<{ config: DetectedProvider; confidence: string; warnings: string[] }> {
  const prisma = getPrisma();
  const sanitizedInput = sanitizeInput(input);

  const groqProviderConfig = await getProviderConfig('groq');
  const keys = await prisma.apiKey.findMany({
    where: {
      tenantId,
      isEnabled: true,
      status: { not: 'INVALID' },
      OR: [
        { providerConfig: { is: { slug: 'groq' } } },
        { provider: 'GROQ', providerConfigId: null },
      ],
    },
    select: { id: true, encryptedValue: true, keyIv: true, keyTag: true },
  });

  if (keys.length === 0) {
    throw new DetectionError(
      'NO_GROQ_KEYS',
      'Provider auto-detection requires at least one active Groq key. Add a Groq key first.',
      422,
    );
  }

  const pool = new KeyPoolManager(tenantId);
  const keyIds = keys.map((key) => key.id);
  await pool.initializeKeys(keyIds);

  const keyId = await pool.getNextHealthyKey(keyIds);
  if (!keyId) {
    throw new DetectionError(
      'NO_HEALTHY_GROQ_KEYS',
      'All Groq keys are currently unavailable. Try again shortly.',
      503,
    );
  }

  const keyRecord = keys.find((key) => key.id === keyId);
  if (!keyRecord) {
    throw new DetectionError(
      'NO_HEALTHY_GROQ_KEYS',
      'All Groq keys are currently unavailable. Try again shortly.',
      503,
    );
  }

  let plaintextKey = '';

  try {
    plaintextKey = decryptApiKey({
      encryptedValue: keyRecord.encryptedValue,
      iv: keyRecord.keyIv,
      tag: keyRecord.keyTag,
    });

    await pool.markKeyUsed(keyId);

    const response = await fetch(`${groqProviderConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${plaintextKey}`,
      },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        max_tokens: 1000,
        temperature: 0,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `Extract the provider config from this:\n\n${sanitizedInput}` },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (response.status === 429) {
      await pool.markRateLimited(keyId);
      throw new DetectionError(
        'GROQ_RATE_LIMITED',
        'Groq key hit rate limit during detection. Try again in a moment.',
        429,
      );
    }

    if (!response.ok) {
      throw new DetectionError('GROQ_ERROR', `Groq returned ${response.status} during detection.`, 502);
    }

    const groqData = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = groqData?.choices?.[0]?.message?.content ?? '';

    if (!rawContent) {
      throw new DetectionError(
        'EMPTY_RESPONSE',
        'LLM returned an empty response. Try providing more detail in your input.',
        422,
      );
    }

    return parseAndValidate(rawContent);
  } finally {
    plaintextKey = '';
  }
}

export function sanitizeInput(input: string): string {
  return input
    .replace(/\b(gsk_[A-Za-z0-9]{20,})/g, '[REDACTED_GROQ_KEY]')
    .replace(/\b(sk-ant-[A-Za-z0-9]{20,})/g, '[REDACTED_ANTHROPIC_KEY]')
    .replace(/\b(sk-[A-Za-z0-9]{20,})/g, '[REDACTED_OPENAI_KEY]')
    .replace(/\b(apify_api_[A-Za-z0-9]{20,})/g, '[REDACTED_APIFY_KEY]')
    .replace(
      /((?:api[_-]?key|token|secret|bearer)['":\s=]+)[A-Za-z0-9_-]{20,}/gi,
      '$1[REDACTED]',
    );
}

function parseAndValidate(
  rawContent: string,
): { config: DetectedProvider; confidence: string; warnings: string[] } {
  const warnings: string[] = [];
  const cleaned = rawContent
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new DetectionError(
      'PARSE_ERROR',
      'Could not parse LLM response as JSON. Try providing a clearer input (e.g. a curl command).',
      422,
    );
  }

  const result = detectedProviderSchema.safeParse(parsed);
  if (!result.success) {
    const missing = result.error.flatten().fieldErrors;
    throw new DetectionError(
      'INVALID_CONFIG',
      `LLM returned an incomplete config. Missing or invalid fields: ${Object.keys(missing).join(', ')}`,
      422,
    );
  }

  const config = result.data;

  if (config.healthCheckPath === null) {
    warnings.push('healthCheckPath could not be determined - health checks will be skipped for this provider.');
  }
  if (config.keyPattern === null) {
    warnings.push('keyPattern could not be determined - auto-detection from key prefix will not work.');
  }

  const defaultedFields = [
    config.healthCheckPath === null,
    config.keyPattern === null,
    JSON.stringify(config.rateLimitCodes) === '[429]',
    JSON.stringify(config.exhaustedCodes) === '[402]',
  ].filter(Boolean).length;

  const confidence = defaultedFields === 0 ? 'high' : defaultedFields <= 2 ? 'medium' : 'low';

  return { config, confidence, warnings };
}

export class DetectionError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.name = 'DetectionError';
  }
}
