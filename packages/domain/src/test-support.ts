import type { Result } from './result.ts';

/** Test-only: production code must handle the failure instead of throwing. */
export function unwrap<T>(result: Result<T, unknown>): T {
  if (!result.ok) {
    throw new Error(`Expected success, got ${JSON.stringify(result.error)}`);
  }
  return result.value;
}
