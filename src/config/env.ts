import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  JWT_SECRET: z.string().min(64),
  JWT_EXPIRY: z.string().default('30d'),

  ENCRYPTION_MASTER_KEY: z.string().length(64).regex(/^[0-9a-f]+$/i),

  ADMIN_SECRET: z.string().min(32),
  ALLOWED_ORIGINS: z.string().default('*'),

  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_AUTH_CALLBACK_URL: z.string().url().default('http://localhost:3000/api/auth/callback'),
  SUPABASE_AUTH_SUCCESS_REDIRECT_URL: z.string().url().default('http://localhost:3000/'),
  SUPABASE_PASSWORD_RESET_REDIRECT_URL: z
    .string()
    .url()
    .default('http://localhost:3000/api/auth/reset-password'),

  MAX_RETRY_ATTEMPTS: z.coerce.number().int().positive().default(3),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  HEALTH_CHECK_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
  DEFAULT_RATE_LIMIT_RPM: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(60),

  DODO_API_KEY: z.string().min(1),
  DODO_WEBHOOK_SECRET: z.string().min(1),
  DODO_PRICE_BUILDER_MONTHLY: z.string().min(1),
  DODO_PRICE_SCALE_MONTHLY: z.string().min(1),
  DODO_PRICE_ENTERPRISE_MONTHLY: z.string().min(1),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

export function getEnv(): Env {
  if (!cachedEnv) {
    const result = envSchema.safeParse(process.env);

    if (!result.success) {
      console.error('Invalid environment variables:');
      console.error(result.error.flatten().fieldErrors);
      process.exit(1);
    }

    cachedEnv = result.data;
  }

  return cachedEnv;
}

export function getAllowedOrigins(): string | string[] {
  const origins = getEnv().ALLOWED_ORIGINS;
  if (origins === '*') return '*';
  return origins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
