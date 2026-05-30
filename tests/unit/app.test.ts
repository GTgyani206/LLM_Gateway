import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

describe('app', () => {
  it('returns a basic health response', async () => {
    const app = createApp();
    const response = await app.request('/health');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: 'ok' });
  });

  it('serves the office console', async () => {
    const app = createApp();
    const response = await app.request('/');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    await expect(response.text()).resolves.toContain('LLM Gateway Office Console');
  });
});
