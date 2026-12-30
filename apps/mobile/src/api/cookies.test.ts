import { parseCookies, receiveCookies, writeCookies } from './cookies';

const receive = (current: string, header: string) =>
  writeCookies(receiveCookies(parseCookies(current), header));

test.each([
  ['', 'token=a.b%3D; Max-Age=60; Path=/; HttpOnly', 'token=a.b%3D'],
  ['token=old', 'token=new; Path=/', 'token=new'],
  ['token=a', 'token=; Max-Age=0; Path=/', ''],
  ['token=a; other=b', 'token=gone; Max-Age=0', 'other=b'],
  ['', 'a=1; Expires=Wed, 30 Dec 2026 02:18:16 GMT; Path=/, b=2; Path=/', 'a=1; b=2'],
])('from %j, %j leaves %j', (current, header, expected) => {
  expect(receive(current, header)).toBe(expected);
});
