import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.ts';

const validEnv = {
  LUPAY_API_HOST: '127.0.0.1',
  LUPAY_API_PORT: '3000',
  LUPAY_API_URL: 'http://localhost:3000',
  LUPAY_DATABASE_URL: 'pglite:.pglite',
  LUPAY_AUTH_SECRET: 'x'.repeat(32),
  LUPAY_SESSION_IDLE_MINUTES: '43200',
  LUPAY_ANDROID_CERTIFICATE_SHA256: Array.from({ length: 32 }, () => 'AB').join(':'),
  LUPAY_AGENT_MODEL: 'off',
  LUPAY_AGENT_PERSON_DAILY_USD: '0.5',
  LUPAY_AGENT_TOTAL_DAILY_USD: '20',
};

describe('parseEnv', () => {
  it('returns typed values when every variable is valid', () => {
    expect(parseEnv(validEnv)).toEqual({
      ok: true,
      value: {
        ...validEnv,
        LUPAY_API_PORT: 3000,
        LUPAY_SESSION_IDLE_MINUTES: 43_200,
        LUPAY_ANDROID_CERTIFICATE_SHA256: 'ab'.repeat(32),
        LUPAY_AGENT_PERSON_DAILY_USD: 500_000n,
        LUPAY_AGENT_TOTAL_DAILY_USD: 20_000_000n,
      },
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
    ['LUPAY_API_URL', 'http://api.lupay.test'],
    ['LUPAY_API_URL', 'http://localhost.lupay.test'],
    ['LUPAY_ANDROID_CERTIFICATE_SHA256', 'ab'.repeat(31)],
    ['LUPAY_DATABASE_URL', 'mysql://localhost/lupay'],
    ['LUPAY_DATABASE_URL', 'pglite:'],
    ['LUPAY_DATABASE_URL', 'pglite:.pglitepostgres://user:secret@localhost/lupay'],
    ['LUPAY_AUTH_SECRET', 'x'.repeat(31)],
    ['LUPAY_SESSION_IDLE_MINUTES', '0'],
    ['LUPAY_AGENT_MODEL', 'gpt'],
    ['LUPAY_AGENT_PERSON_DAILY_USD', '-1'],
    ['LUPAY_AGENT_TOTAL_DAILY_USD', '1.005'],
  ])('rejects %s=%j', (name, value) => {
    expect(parseEnv({ ...validEnv, [name]: value })).toEqual({ ok: false, error: [name] });
  });

  it('accepts an address outside this machine only with TLS', () => {
    expect(parseEnv({ ...validEnv, LUPAY_API_URL: 'https://api.lupay.test' }).ok).toBe(true);
  });

  it.each([undefined, '', ' '])('asks for the key when the model needs one: %j', (key) => {
    const env = {
      ...validEnv,
      LUPAY_AGENT_MODEL: 'claude-opus-5-6',
      LUPAY_ANTHROPIC_API_KEY: key,
    };
    expect(parseEnv(env)).toEqual({ ok: false, error: ['LUPAY_ANTHROPIC_API_KEY'] });
    expect(parseEnv({ ...env, LUPAY_ANTHROPIC_API_KEY: 'test-key' }).ok).toBe(true);
    expect(parseEnv({ ...env, LUPAY_AGENT_MODEL: 'scripted' }).ok).toBe(true);
  });
});
