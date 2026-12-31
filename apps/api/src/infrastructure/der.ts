/** One value of DER, the binary form of certificates: a tag, a length and the content. */
export type DerValue = {
  readonly tagClass: 'universal' | 'application' | 'context' | 'private';
  readonly tag: number;
  readonly content: Buffer;
};

const CLASSES = ['universal', 'application', 'context', 'private'] as const;
const MAX_LENGTH_BYTES = 4;
const MAX_TAG_BYTES = 3;

function byteAt(bytes: Buffer, at: number): number {
  const byte = bytes[at];
  if (byte === undefined) {
    throw new RangeError('The DER value is cut');
  }
  return byte;
}

function readTag(bytes: Buffer, start: number): { readonly tag: number; readonly end: number } {
  const short = byteAt(bytes, start) & 0x1f;
  if (short !== 0x1f) {
    return { tag: short, end: start + 1 };
  }
  // Tags over 30 come in groups of seven bits. The first bit says whether there are more.
  let tag = 0;
  for (let read = 1; read <= MAX_TAG_BYTES; read += 1) {
    const byte = byteAt(bytes, start + read);
    tag = tag * 128 + (byte & 0x7f);
    if (byte < 0x80) {
      return { tag, end: start + read + 1 };
    }
  }
  throw new RangeError('The DER tag is too long');
}

function readLength(bytes: Buffer, start: number): { readonly size: number; readonly end: number } {
  const first = byteAt(bytes, start);
  if (first < 0x80) {
    return { size: first, end: start + 1 };
  }
  const count = first & 0x7f;
  if (count === 0 || count > MAX_LENGTH_BYTES) {
    throw new RangeError('The DER length is not valid');
  }
  let size = 0;
  for (let read = 1; read <= count; read += 1) {
    size = size * 256 + byteAt(bytes, start + read);
  }
  return { size, end: start + 1 + count };
}

/** Every value of a sequence, one after the other. Throws when something does not fit. */
export function readDer(bytes: Buffer): readonly DerValue[] {
  const values: DerValue[] = [];
  let at = 0;
  while (at < bytes.length) {
    const tagClass = CLASSES[byteAt(bytes, at) >> 6] ?? 'universal';
    const { tag, end: lengthStart } = readTag(bytes, at);
    const { size, end: start } = readLength(bytes, lengthStart);
    const end = start + size;
    if (end > bytes.length) {
      throw new RangeError('The DER value is cut');
    }
    values.push({ tagClass, tag, content: bytes.subarray(start, end) });
    at = end;
  }
  return values;
}
