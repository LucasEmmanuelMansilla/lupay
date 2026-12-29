import { expect, it, vi } from 'vitest';
import { startPolling } from './polling.ts';

it('works until there is nothing left, survives failures and stops when asked', async () => {
  const onError = vi.fn();
  const work = vi
    .fn<() => Promise<boolean>>()
    .mockResolvedValueOnce(true)
    .mockRejectedValueOnce(new Error('connection lost'))
    .mockResolvedValue(false);
  const stop = startPolling({ work, idleMs: 1, onError });
  await vi.waitFor(() => {
    expect(work.mock.calls.length).toBeGreaterThan(3);
  });
  await stop();
  const calls = work.mock.calls.length;
  expect(onError).toHaveBeenCalledOnce();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(work.mock.calls.length).toBe(calls);
});

it('stops right away even during a long pause', async () => {
  const stop = startPolling({
    work: () => Promise.resolve(false),
    idleMs: 60_000,
    onError: vi.fn(),
  });
  await expect(stop()).resolves.toBeUndefined();
});
