import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';

const validEnv = {
  LUPAY_API_HOST: '127.0.0.1',
  LUPAY_API_PORT: '8787',
  LUPAY_API_URL: 'http://localhost:8787',
  LUPAY_DATABASE_URL: 'pglite:.pglite',
  LUPAY_AUTH_SECRET: 'x'.repeat(32),
  LUPAY_SESSION_IDLE_MINUTES: '43200',
};

describe('parseEnv', () => {
  it('returns typed values when every variable is valid', () => {
    expect(parseEnv(validEnv)).toEqual({
      ok: true,
      value: { ...validEnv, LUPAY_API_PORT: 8787, LUPAY_SESSION_IDLE_MINUTES: 43_200 },
    });
  });

  it('names every missing variable instead of falling back to defaults', () => {
    expect(parseEnv({})).toEqual({ ok: false, error: Object.keys(validEnv) });
  });

  it.each(['', '0', '65536', '-1', '80.5', '0x50', 'secret-value'])(
    'rejects port %j without exposing its value',
    (port) => {
      expect(parseEnv({ ...validEnv, LUPAY_API_PORT: port })).toEqual({
        ok: false,
        error: ['LUPAY_API_PORT'],
      });
    },
  );

  it.each([
    ['LUPAY_API_HOST', ' '],
    ['LUPAY_API_URL', 'ftp://localhost'],
    ['LUPAY_DATABASE_URL', 'mysql://localhost/lupay'],
    ['LUPAY_DATABASE_URL', 'pglite:'],
    ['LUPAY_AUTH_SECRET', 'x'.repeat(31)],
    ['LUPAY_SESSION_IDLE_MINUTES', '0'],
  ])('rejects %s=%j', (name, value) => {
    expect(parseEnv({ ...validEnv, [name]: value })).toEqual({ ok: false, error: [name] });
  });
});
