import type { DomainError } from './errors.ts';
import { err, ok, type Result } from './result.ts';

const MAX_LENGTH = 100;
// Control, invisible and unassigned characters, plus line breaks: they can hide text from people.
const UNSAFE = /[\p{C}\p{Zl}\p{Zp}]/u;

/** Free text written by whoever sends the money. Whoever reads it must treat it as untrusted. */
export class TransferNote {
  static readonly empty = new TransferNote('');

  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static parse(text: string): Result<TransferNote, DomainError> {
    const value = text.normalize('NFC').trim();
    return Array.from(value).length <= MAX_LENGTH && !UNSAFE.test(value)
      ? ok(new TransferNote(value))
      : err({ code: 'INVALID_NOTE' });
  }
}

/** Why the superuser changes something. An internal note: the affected person never sees it. */
export function parseReason(text: string): Result<string, DomainError> {
  const note = TransferNote.parse(text);
  if (!note.ok) {
    return note;
  }
  return note.value.value === '' ? err({ code: 'REASON_REQUIRED' }) : ok(note.value.value);
}
