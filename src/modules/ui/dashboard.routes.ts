import { Hono } from 'hono';
import type { AppEnv } from '../../types.js';
import { renderDashboardPage } from './dashboard.page.js';

const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get('/', (c) => c.html(renderDashboardPage()));
dashboardRoutes.get('/dashboard', (c) => c.html(renderDashboardPage()));

export default dashboardRoutes;
