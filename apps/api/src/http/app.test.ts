import { healthResponseSchema } from '@lupay/contracts';
import { expect, it } from 'vitest';
import { createApp } from './app.ts';

it('reports health using the shared contract and security headers', async () => {
  const response = await createApp().request('/health');

  expect(response.status).toBe(200);
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(healthResponseSchema.parse(await response.json())).toEqual({ status: 'ok' });
});
