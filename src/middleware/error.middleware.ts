import type { Hono } from 'hono';
import { ZodError } from 'zod';
import type { AppEnv } from '../types.js';
import { GatewayError } from '../utils/errors.js';
import { logger, sanitize } from '../utils/logger.js';

export function registerErrorHandler(app: Hono<AppEnv>): void {
  app.onError((err, c) => {
    if (err instanceof GatewayError) {
      if (err.statusCode >= 500) {
        logger.error(
          sanitize({ err: { code: err.code, message: err.message, stack: err.stack } }),
          'Gateway error',
        );
      }

      return c.json(
        { error: { code: err.code, message: err.message, type: 'gateway_error' } },
        err.statusCode as never,
      );
    }

    if (err instanceof ZodError) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid request body',
            details: err.flatten(),
            type: 'validation_error',
          },
        },
        400,
      );
    }

    if (err instanceof SyntaxError) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid JSON request body',
            type: 'validation_error',
          },
        },
        400,
      );
    }

    logger.error(sanitize({ err }), 'Unexpected error');
    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred.',
          type: 'internal_error',
        },
      },
      500,
    );
  });
}
