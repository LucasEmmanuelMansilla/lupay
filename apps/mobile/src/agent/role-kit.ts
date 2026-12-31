import type { MeResponse } from '@lupay/contracts';
import type { ComponentType } from 'react';
import { AdminStartingPoints } from './admin-starting-points';
import type { ComposerChip } from './composer';
import { AdminTitle, Balance } from './header';
import { StartingPoints } from './starting-points';

/** What changes in the conversation with who is talking. What each one can do, the server decides. */
type RoleKit = {
  readonly Title: ComponentType;
  readonly Start: ComponentType;
  readonly chips: readonly ComposerChip[];
  /** Whether LuPay may change their account while they look at it. */
  readonly hasNews: boolean;
};

export const roleKits: Readonly<Record<MeResponse['role'], RoleKit>> = {
  user: {
    Title: Balance,
    Start: StartingPoints,
    chips: [
      { title: 'Enviar dinero', draft: 'Quiero enviar ' },
      { title: 'Movimientos', shortcut: 'movements' },
      { title: 'Facturas', shortcut: 'bills' },
      { title: 'Tu CVU y alias', shortcut: 'account' },
      { title: 'Límites', shortcut: 'limits' },
      { title: 'Actividad', shortcut: 'activity' },
    ],
    hasNews: true,
  },
  superuser: {
    Title: AdminTitle,
    Start: AdminStartingPoints,
    chips: [
      { title: 'Personas', shortcut: 'admin_people' },
      { title: 'Actividad', shortcut: 'admin_activity' },
    ],
    hasNews: false,
  },
};
