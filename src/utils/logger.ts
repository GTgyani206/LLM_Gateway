import pino from 'pino';
import { getEnv } from '../config/env.js';

const SENSITIVE_FIELDS = [
  'key',
  'apikey',
  'token',
  'password',
  'secret',
  'authorization',
  'encryptedvalue',
  'keyiv',
  'keytag',
];

function isSensitiveField(field: string): boolean {
  const normalized = field.toLowerCase();
  return SENSITIVE_FIELDS.some((sensitive) => normalized.includes(sensitive));
}

export function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sanitize(item));

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }

  if (typeof value !== 'object' || value === null) return value;

  const result: Record<string, unknown> = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    result[key] = isSensitiveField(key) ? '[REDACTED]' : sanitize(nestedValue);
  }
  return result;
}

const env = getEnv();

const loggerOptions: pino.LoggerOptions = {
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'headers.authorization',
      '*.authorization',
      '*.password',
      '*.token',
      '*.apiKey',
      '*.secret',
      '*.encryptedValue',
      '*.keyIv',
      '*.keyTag',
    ],
    censor: '[REDACTED]',
  },
};

if (env.NODE_ENV === 'development') {
  loggerOptions.transport = {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'SYS:standard',
      ignore: 'pid,hostname',
    },
  };
}

export const logger = pino(loggerOptions);
