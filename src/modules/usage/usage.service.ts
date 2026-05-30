import type { Prisma, Provider } from '@prisma/client';
import { nanoid } from 'nanoid';
import { getPrisma } from '../../db/client.js';
import { logger, sanitize } from '../../utils/logger.js';

type UsageLogCreateInput = Prisma.UsageLogCreateManyInput;

interface UsageLogEntry {
  tenantId: string;
  apiKeyId?: string | null;
  provider: Provider;
  model?: string;
  statusCode: number;
  latencyMs: number;
  isStreaming: boolean;
  response?: Response | null;
}

const usageBuffer: UsageLogCreateInput[] = [];
let flushTimer: ReturnType<typeof setInterval> | undefined;

async function extractTokenUsage(response?: Response | null): Promise<{
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}> {
  if (!response) {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }

  try {
    const data = (await response.json()) as {
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    return {
      promptTokens: data.usage?.prompt_tokens ?? 0,
      completionTokens: data.usage?.completion_tokens ?? 0,
      totalTokens: data.usage?.total_tokens ?? 0,
    };
  } catch (err) {
    logger.debug(sanitize({ err }), 'Unable to extract usage payload');
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }
}

export async function recordUsage(entry: UsageLogEntry): Promise<void> {
  const tokenUsage = await extractTokenUsage(entry.response);

  usageBuffer.push({
    id: nanoid(24),
    tenantId: entry.tenantId,
    apiKeyId: entry.apiKeyId ?? null,
    provider: entry.provider,
    model: entry.model ?? 'unknown',
    promptTokens: tokenUsage.promptTokens,
    completionTokens: tokenUsage.completionTokens,
    totalTokens: tokenUsage.totalTokens,
    statusCode: entry.statusCode,
    latencyMs: entry.latencyMs,
    isStreaming: entry.isStreaming,
  });
}

export async function flushUsageBuffer(): Promise<void> {
  if (usageBuffer.length === 0) return;

  const batch = usageBuffer.splice(0, 1000);

  try {
    await getPrisma().usageLog.createMany({ data: batch, skipDuplicates: true });
  } catch (err) {
    logger.error(sanitize({ err, batchSize: batch.length }), 'Usage flush failed');
    usageBuffer.unshift(...batch);
    return;
  }

  const tokenIncrements = new Map<string, { tenantId: string; totalTokens: number }>();
  for (const entry of batch) {
    if (!entry.apiKeyId) continue;
    const current = tokenIncrements.get(entry.apiKeyId);
    tokenIncrements.set(entry.apiKeyId, {
      tenantId: entry.tenantId,
      totalTokens: (current?.totalTokens ?? 0) + (entry.totalTokens ?? 0),
    });
  }

  try {
    await Promise.all(
      [...tokenIncrements.entries()].map(([apiKeyId, value]) =>
        getPrisma().apiKey.updateMany({
          where: { id: apiKeyId, tenantId: value.tenantId },
          data: { totalTokensUsed: { increment: value.totalTokens } },
        }),
      ),
    );
  } catch (err) {
    logger.error(sanitize({ err, batchSize: batch.length }), 'Usage token counter update failed');
  }
}

export function startUsageFlushJob(): void {
  if (flushTimer) return;

  flushTimer = setInterval(() => {
    flushUsageBuffer().catch((err) =>
      logger.error(sanitize({ err }), 'Usage flush interval failed'),
    );
  }, 30_000);

  flushTimer.unref?.();
}

export function stopUsageFlushJob(): void {
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = undefined;
}
