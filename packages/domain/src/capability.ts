/** Something a person can do and the superuser can block. */
export type Capability = 'transfers' | 'bill_payments' | 'alias_change' | 'login';

export type RestrictionScope = Capability | 'all';
