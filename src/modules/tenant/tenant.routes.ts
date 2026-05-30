import { Hono } from 'hono';
import { authMiddleware } from '../auth/auth.middleware.js';
import { getPrisma } from '../../db/client.js';
import type { AppEnv } from '../../types.js';
import { toPublicTenant } from './tenant.service.js';

const tenantRoutes = new Hono<AppEnv>();

tenantRoutes.use('*', authMiddleware);

tenantRoutes.get('/profile', async (c) => {
  const tenantId = c.get('tenantId');
  const tenant = await getPrisma().tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { id: true, email: true, name: true, plan: true, createdAt: true },
  });

  return c.json(toPublicTenant(tenant));
});

export default tenantRoutes;
