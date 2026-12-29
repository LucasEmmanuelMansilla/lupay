import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';

const validEnv = { LUPAY_API_HOST: '127.0.0.1', LUPAY_API_PORT: '8787' };

describe('parseEnv', () => {
  it('returns typed values when every variable is valid', () => {
    expect(parseEnv(validEnv)).toEqual({
      ok: true,
      value: { LUPAY_API_HOST: '127.0.0.1', LUPAY_API_PORT: 8787 },
    });
  });

  it('names every missing variable instead of falling back to defaults', () => {
    expect(parseEnv({})).toEqual({ ok: false, error: ['LUPAY_API_HOST', 'LUPAY_API_PORT'] });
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

  it('rejects a blank host', () => {
    expect(parseEnv({ ...validEnv, LUPAY_API_HOST: ' ' })).toEqual({
      ok: false,
      error: ['LUPAY_API_HOST'],
    });
  });
});
