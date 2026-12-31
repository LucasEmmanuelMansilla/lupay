import type { BlockAction } from '@lupay/contracts';

/** Null for what does not narrow it: everyone, or the first page. */
export const peopleShortcut = (
  query: string | null,
  before: string | null = null,
): BlockAction => ({
  type: 'run_shortcut',
  shortcut: 'admin_people',
  ...(query === null ? {} : { query }),
  ...(before === null ? {} : { before }),
});

export const activityShortcut = (
  userId: string | null,
  before: string | null = null,
): BlockAction => ({
  type: 'run_shortcut',
  shortcut: 'admin_activity',
  ...(userId === null ? {} : { userId }),
  ...(before === null ? {} : { before }),
});
