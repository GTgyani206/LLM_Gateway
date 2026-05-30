import { Hono } from 'hono';
import { z } from 'zod';
import { authMiddleware } from '../auth/auth.middleware.js';
import { getPrisma } from '../../db/client.js';
import type { AppEnv } from '../../types.js';
import { GatewayError } from '../../utils/errors.js';

const usageRoutes = new Hono<AppEnv>();

const usageQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  groupBy: z.enum(['day']).default('day'),
});

function parseOptionalDate(value: string | undefined, field: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new GatewayError('VALIDATION_ERROR', `Invalid ${field} date.`, 400);
  }
  return date;
}

usageRoutes.use('*', authMiddleware);

usageRoutes.get('/', async (c) => {
  const query = usageQuerySchema.parse(c.req.query());
  const from = parseOptionalDate(query.from, 'from');
  const to = parseOptionalDate(query.to, 'to');

  const logs = await getPrisma().usageLog.findMany({
    where: {
      tenantId: c.get('tenantId'),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: to } : {}),
            },
          }
        : {}),
    },
    select: {
      totalTokens: true,
      statusCode: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  const byDay = new Map<string, { date: string; requests: number; tokens: number; errors: number }>();

  for (const log of logs) {
    const date = log.createdAt.toISOString().slice(0, 10);
    const row = byDay.get(date) ?? { date, requests: 0, tokens: 0, errors: 0 };
    row.requests += 1;
    row.tokens += log.totalTokens;
    if (log.statusCode >= 400) row.errors += 1;
    byDay.set(date, row);
  }

  return c.json({
    summary: {
      totalRequests: logs.length,
      totalTokens: logs.reduce((sum, log) => sum + log.totalTokens, 0),
      totalErrors: logs.filter((log) => log.statusCode >= 400).length,
    },
    timeSeries: [...byDay.values()],
  });
});

export default usageRoutes;
