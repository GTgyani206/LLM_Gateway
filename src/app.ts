import { cors } from 'hono/cors';
import { Hono } from 'hono';
import { getAllowedOrigins } from './config/env.js';
import { registerErrorHandler } from './middleware/error.middleware.js';
import { loggingMiddleware } from './middleware/logging.middleware.js';
import { securityHeadersMiddleware } from './middleware/security.middleware.js';
import authRoutes from './modules/auth/auth.routes.js';
import billingRoutes from './modules/billing/billing.routes.js';
import healthRoutes from './modules/health/health.routes.js';
import keyRoutes from './modules/keys/key.routes.js';
import providerRoutes from './modules/providers/provider.routes.js';
import proxyRoutes, { passthroughProxyRoutes } from './modules/proxy/proxy.routes.js';
import tenantRoutes from './modules/tenant/tenant.routes.js';
import dashboardRoutes from './modules/ui/dashboard.routes.js';
import usageRoutes from './modules/usage/usage.routes.js';
import type { AppEnv } from './types.js';

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  registerErrorHandler(app);

  app.use('*', loggingMiddleware);
  app.use('*', securityHeadersMiddleware);

  app.use(
    '/v1/*',
    cors({
      origin: '*',
      allowMethods: ['POST', 'GET', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.use(
    '/api/*',
    cors({
      origin: getAllowedOrigins(),
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.route('/', healthRoutes);
  app.route('/', dashboardRoutes);
  app.route('/api/auth', authRoutes);
  app.route('/api/tenant', tenantRoutes);
  app.route('/api/keys', keyRoutes);
  app.route('/api/providers', providerRoutes);
  app.route('/api/usage', usageRoutes);
  app.route('/api/billing', billingRoutes);
  app.route('/proxy', passthroughProxyRoutes);
  app.route('/v1', proxyRoutes);

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'Route not found.',
          type: 'gateway_error',
        },
      },
      404,
    ),
  );

  return app;
}
