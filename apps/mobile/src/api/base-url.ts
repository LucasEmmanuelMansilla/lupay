/** The server of this PC, which the phone reaches through the USB cable. Nothing else after the name. */
const THIS_PC = /^http:\/\/localhost(?::\d{1,5})?$/;

/** Where the server is. The session and the PIN travel there, so outside development it takes TLS. */
export function parseBaseUrl(address: unknown, isDevelopment: boolean): string {
  if (typeof address !== 'string' || address === '') {
    throw new Error('Falta EXPO_PUBLIC_API_URL. Mirá apps/mobile/.env.example');
  }
  const url = address.replace(/\/+$/, '');
  if (!isDevelopment && !url.startsWith('https://') && !THIS_PC.test(url)) {
    throw new Error('EXPO_PUBLIC_API_URL tiene que empezar con https:// fuera de desarrollo');
  }
  return url;
}
