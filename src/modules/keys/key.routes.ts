import { Hono } from 'hono';
import { authMiddleware } from '../auth/auth.middleware.js';
import type { AppEnv } from '../../types.js';
import {
  createKeySchema,
  createTenantKey,
  deleteTenantKey,
  getTenantKeyStats,
  listTenantKeys,
  updateKeySchema,
  updateTenantKey,
} from './key.service.js';

const keyRoutes = new Hono<AppEnv>();

keyRoutes.use('*', authMiddleware);

keyRoutes.get('/', async (c) => {
  const keys = await listTenantKeys(c.get('tenantId'));
  return c.json({ keys });
});

keyRoutes.post('/', async (c) => {
  const body = createKeySchema.parse(await c.req.json());
  const key = await createTenantKey({
    tenantId: c.get('tenantId'),
    ...body,
  });

  return c.json({ key }, 201);
});

keyRoutes.patch('/:id', async (c) => {
  const body = updateKeySchema.parse(await c.req.json());
  const key = await updateTenantKey(c.get('tenantId'), c.req.param('id'), body);
  return c.json({ key });
});

keyRoutes.delete('/:id', async (c) => {
  await deleteTenantKey(c.get('tenantId'), c.req.param('id'));
  return c.json({ success: true });
});

keyRoutes.get('/:id/stats', async (c) => {
  const stats = await getTenantKeyStats(c.get('tenantId'), c.req.param('id'));
  return c.json(stats);
});

export default keyRoutes;
