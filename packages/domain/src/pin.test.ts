import { describe, expect, it } from 'vitest';
import { Pin } from './pin.ts';
import { unwrap } from './test-support.ts';

describe('Pin', () => {
  it.each(['102938', '000001', '121212', '987653'])('accepts %s', (text) => {
    expect(unwrap(Pin.parse(text)).reveal()).toBe(text);
  });

  it.each(['', '12938', '1029384', '10293a', '１０２９３８', ' 102938', '102938\n'])(
    'rejects %j because it is not six digits',
    (text) => {
      expect(Pin.parse(text)).toEqual({ ok: false, error: { code: 'PIN_INVALID' } });
    },
  );

  it.each(['000000', '777777', '123456', '012345', '456789', '654321', '987654'])(
    'rejects %s because anyone would try it first',
    (text) => {
      expect(Pin.parse(text)).toEqual({ ok: false, error: { code: 'PIN_INVALID' } });
    },
  );

  it('does not show its digits when it is serialized', () => {
    const pin = unwrap(Pin.parse('102938'));
    expect(JSON.stringify({ pin })).toBe('{"pin":{}}');
    expect(Object.values(pin)).toEqual([]);
  });
});
