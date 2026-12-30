type Cookies = ReadonlyMap<string, string>;

export function parseCookies(text: string): Cookies {
  return new Map(
    text.split('; ').flatMap((pair): [string, string][] => {
      const at = pair.indexOf('=');
      return at > 0 ? [[pair.slice(0, at), pair.slice(at + 1)]] : [];
    }),
  );
}

export const writeCookies = (cookies: Cookies) =>
  [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');

/** Applies a `set-cookie` header, where several cookies come separated by commas, as dates have. */
export function receiveCookies(current: Cookies, header: string): Cookies {
  const next = new Map(current);
  for (const cookie of header.split(/,\s*(?=[^;,\s=]+=)/)) {
    const [pair = '', ...attributes] = cookie.split(';');
    const [entry] = parseCookies(pair.trim());
    if (entry) {
      const [name, value] = entry;
      const isRemoved = attributes.some((attribute) =>
        /^\s*max-age=(?:0|-\d+)\s*$/i.test(attribute),
      );
      if (isRemoved || value === '') {
        next.delete(name);
      } else {
        next.set(name, value);
      }
    }
  }
  return next;
}
