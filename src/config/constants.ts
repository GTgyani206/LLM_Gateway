export const PLAN_LIMITS = {
  HOBBY: {
    maxKeys: 10,
    maxCustomProviders: 0,
    canUseDetection: false,
    canUseWebhooks: false,
    canExportUsage: false,
  },
  BUILDER: {
    maxKeys: 100,
    maxCustomProviders: 3,
    canUseDetection: true,
    canUseWebhooks: false,
    canExportUsage: true,
  },
  SCALE: {
    maxKeys: Infinity,
    maxCustomProviders: Infinity,
    canUseDetection: true,
    canUseWebhooks: true,
    canExportUsage: true,
  },
  ENTERPRISE: {
    maxKeys: Infinity,
    maxCustomProviders: Infinity,
    canUseDetection: true,
    canUseWebhooks: true,
    canExportUsage: true,
  },
} as const;

export type PlanName = keyof typeof PLAN_LIMITS;

export const DODO_PRICE_IDS = {
  BUILDER_MONTHLY: process.env.DODO_PRICE_BUILDER_MONTHLY ?? '',
  SCALE_MONTHLY: process.env.DODO_PRICE_SCALE_MONTHLY ?? '',
  ENTERPRISE_MONTHLY: process.env.DODO_PRICE_ENTERPRISE_MONTHLY ?? '',
} as const;

export const PROVIDER_ENDPOINTS = {
  GROQ: 'https://api.groq.com/openai/v1',
  OPENAI: 'https://api.openai.com/v1',
  ANTHROPIC: 'https://api.anthropic.com/v1',
  MISTRAL: 'https://api.mistral.ai/v1',
} as const;

export const KEY_COOLDOWN_DEFAULTS = {
  RATE_LIMITED: 60,
  ERRORED: 120,
} as const;

export const RETRY_CONFIG = {
  MAX_ATTEMPTS: 3,
  BASE_DELAY_MS: 0,
} as const;
