import { parseBaseUrl } from './base-url';

test.each(['https://api.lupay.test', 'http://localhost:3000', 'http://localhost'])(
  'a release talks to %s',
  (address) => {
    expect(parseBaseUrl(`${address}/`, false)).toBe(address);
  },
);

test.each([
  'http://api.lupay.test',
  'http://192.168.0.10:3000',
  'http://localhost.falso.test',
  'http://localhost@falso.test',
  'http://localhost:3000@falso.test',
  'http://localhost:3000/ruta',
  ' http://localhost:3000',
])('a release does not talk to %j without TLS', (address) => {
  expect(() => parseBaseUrl(address, false)).toThrow('https://');
});

test('while developing, any address of the network works', () => {
  expect(parseBaseUrl('http://192.168.0.10:3000', true)).toBe('http://192.168.0.10:3000');
});

test.each([undefined, ''])('without an address it does not start: %j', (address) => {
  expect(() => parseBaseUrl(address, true)).toThrow('EXPO_PUBLIC_API_URL');
});
