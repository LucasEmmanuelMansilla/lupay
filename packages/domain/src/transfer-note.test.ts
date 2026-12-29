import { expect, it } from 'vitest';
import { unwrap } from './test-support.ts';
import { TransferNote } from './transfer-note.ts';

it.each([
  ['', ''],
  ['  Alquiler de enero ', 'Alquiler de enero'],
  ['ñ'.repeat(100), 'ñ'.repeat(100)],
])('accepts %j', (text, expected) => {
  expect(unwrap(TransferNote.parse(text)).value).toBe(expected);
});

it.each([
  ['too long', 'a'.repeat(101)],
  ['line break', 'hola\nchau'],
  ['line separator', 'hola\u2028chau'],
  ['zero-width space', 'ho\u200Bla'],
  ['text direction override', 'ho\u202Ela'],
  ['tag characters', 'hola\u{E0041}'],
])('rejects %s', (_case, text) => {
  expect(TransferNote.parse(text)).toEqual({ ok: false, error: { code: 'INVALID_NOTE' } });
});
