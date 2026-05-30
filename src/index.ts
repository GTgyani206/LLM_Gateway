import { serve } from '@hono/node-server';
import { getEnv } from './config/env.js';
import { createApp } from './app.js';
import { applyGracePeriodDowngrades } from './modules/billing/billing.service.js';
import { startHealthMonitor } from './modules/health/health.monitor.js';
import { startUsageFlushJob } from './modules/usage/usage.service.js';
import { logger } from './utils/logger.js';

const env = getEnv();
const app = createApp();

serve(
  {
    fetch: app.fetch,
    port: env.PORT,
  },
  (info) => {
    logger.info({ port: info.port }, 'LLM Gateway server started');
    startHealthMonitor();
    startUsageFlushJob();
    setInterval(async () => {
      try {
        await applyGracePeriodDowngrades();
      } catch (err) {
        logger.error({ err }, 'Grace period downgrade job failed');
      }
    }, 60 * 60 * 1000);
    logger.info('Grace period downgrade job started');
  },
);
