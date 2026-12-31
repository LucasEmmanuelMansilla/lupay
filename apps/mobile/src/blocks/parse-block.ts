import { uiBlockSchema, type UIBlock } from '@lupay/contracts';

/** What came from the server never changes, so each thing is checked only once. */
const checked = new WeakMap<object, UIBlock | null>();

/** Null when this version of the app does not know that block. */
export function parseBlock(data: unknown): UIBlock | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const known = checked.get(data);
  if (known !== undefined) {
    return known;
  }
  const block = uiBlockSchema.safeParse(data).data ?? null;
  checked.set(data, block);
  return block;
}
