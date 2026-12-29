export type Session = {
  readonly id: string;
  readonly userId: string;
  readonly role: 'user' | 'superuser';
};

export type Authentication =
  | { readonly status: 'anonymous' }
  /** The credentials are valid, but the person's access is blocked. */
  | { readonly status: 'blocked' }
  | { readonly status: 'active'; readonly session: Session; readonly setCookies: string[] };
