const MIN_LENGTH = 12;

export const SEED_PASSWORD_RULE = `LUPAY_SEED_PASSWORD needs at least ${String(MIN_LENGTH)} characters`;

/** The one of every example person. Null when it is missing or too short. */
export function readSeedPassword({
  LUPAY_SEED_PASSWORD: password = '',
}: Readonly<Record<string, string | undefined>>): string | null {
  return password.length >= MIN_LENGTH ? password : null;
}
