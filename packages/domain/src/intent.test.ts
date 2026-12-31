import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Intent } from './intent.ts';
import { unwrap } from './test-support.ts';

const FIVE_MINUTES = 300_000;
const draft = Intent.draft({
  id: 'i-1',
  ownerId: 'ana',
  capability: 'transfers',
  contentHash: 'hash',
});
const awaiting = unwrap(draft.present(0));
const valid = { ownerId: 'ana', contentHash: 'hash', now: FIVE_MINUTES - 1 };
const confirmed = unwrap(awaiting.confirm(valid));

const actions = {
  present: (intent: Intent, now: number) => intent.present(now),
  confirm: (intent: Intent, now: number) => intent.confirm({ ...valid, now }),
  settle: (intent: Intent) => intent.settle(),
  fail: (intent: Intent) => intent.fail(),
  cancel: (intent: Intent) => intent.cancel(),
  supersede: (intent: Intent) => intent.supersede(),
  expire: (intent: Intent, now: number) => intent.expire(now),
};

const LEGAL: Record<string, readonly string[]> = {
  drafted: ['awaiting_confirmation'],
  awaiting_confirmation: ['confirmed', 'expired', 'cancelled', 'superseded'],
  confirmed: ['settled', 'failed'],
};

describe('Intent', () => {
  it('only follows the documented transitions, whatever the order of events', async () => {
    const step = fc.record({
      action: fc.constantFrom(...Object.values(actions)),
      elapsed: fc.constantFrom(0, 1, FIVE_MINUTES),
    });
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
        let intent = draft;
        let now = 0;
        for (const { action, elapsed } of steps) {
          now += elapsed;
          const next = action(intent, now);
          if (next.ok) {
            expect(LEGAL[intent.status]).toContain(next.value.status);
            intent = next.value;
          }
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('can be confirmed only once', () => {
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.confirm(valid)).toEqual({ ok: false, error: { code: 'INTENT_NOT_PENDING' } });
    expect(unwrap(confirmed.settle()).status).toBe('settled');
    expect(unwrap(confirmed.fail()).status).toBe('failed');
  });

  it('continues where it was after being stored', () => {
    for (const intent of [draft, awaiting, confirmed]) {
      const { details, status, expiresAt } = intent;
      expect(Intent.restore(details, status, expiresAt)).toEqual(intent);
    }
  });

  it('cannot be confirmed before being presented', () => {
    expect(draft.confirm(valid)).toEqual({ ok: false, error: { code: 'INTENT_NOT_PENDING' } });
  });

  it('expires after five minutes even if nobody marked it as expired', () => {
    expect(awaiting.expire(FIVE_MINUTES - 1).ok).toBe(false);
    const expired = unwrap(awaiting.expire(FIVE_MINUTES));
    for (const intent of [awaiting, expired]) {
      expect(intent.confirm({ ...valid, now: FIVE_MINUTES })).toEqual({
        ok: false,
        error: { code: 'INTENT_EXPIRED' },
      });
    }
  });

  it('is treated as expired when the time is not valid', () => {
    expect(awaiting.confirm({ ...valid, now: Number.NaN })).toEqual({
      ok: false,
      error: { code: 'INTENT_EXPIRED' },
    });
  });

  it('explains when it was replaced by another', () => {
    expect(unwrap(awaiting.supersede()).confirm(valid)).toEqual({
      ok: false,
      error: { code: 'INTENT_SUPERSEDED' },
    });
  });

  it('rejects altered content and hides intents from other people', () => {
    expect(awaiting.confirm({ ...valid, contentHash: 'other' })).toEqual({
      ok: false,
      error: { code: 'INTENT_CONTENT_MISMATCH' },
    });
    expect(awaiting.confirm({ ...valid, ownerId: 'beto' })).toEqual({
      ok: false,
      error: { code: 'INTENT_NOT_FOUND' },
    });
  });
});
