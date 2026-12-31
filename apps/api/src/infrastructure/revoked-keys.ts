import { z } from 'zod';

const LIST_URL = 'https://android.googleapis.com/attestation/status';
const TIMEOUT_MS = 5_000;
const FRESH_MS = 24 * 60 * 60 * 1000;

const listSchema = z.object({ entries: z.record(z.string(), z.object({ status: z.string() })) });

/** Google writes some serial numbers in decimal and others in hexadecimal. */
function formsOf(serialNumber: string): readonly string[] {
  const value = BigInt(`0x${serialNumber}`);
  return [value.toString(16), value.toString(10)];
}

/**
 * The attestation keys that leaked from a manufacturer: with one of them, any computer passes for a
 * phone. Throws when Google cannot be reached and what is known is old.
 */
export function createRevokedKeys({
  fetch,
  now,
}: {
  readonly fetch: (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;
  readonly now: () => number;
}): (serialNumbers: readonly string[]) => Promise<boolean> {
  let known: { readonly entries: ReadonlySet<string>; readonly at: number } | null = null;
  async function load(): Promise<ReadonlySet<string>> {
    if (known && now() - known.at < FRESH_MS) {
      return known.entries;
    }
    const response = await fetch(LIST_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
      throw new Error(`The list of revoked keys answered ${String(response.status)}`);
    }
    // Being in the list is enough: a suspended key does not serve either.
    const entries = new Set(Object.keys(listSchema.parse(await response.json()).entries));
    known = { entries, at: now() };
    return entries;
  }
  return async (serialNumbers) => {
    const entries = await load();
    return serialNumbers.flatMap(formsOf).some((form) => entries.has(form));
  };
}
