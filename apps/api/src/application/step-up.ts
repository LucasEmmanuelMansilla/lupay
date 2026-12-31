import { err, ok, Pin, type DomainError, type Result } from '@lupay/domain';
import type {
  Actor,
  AuditRecord,
  Confirmation,
  Dependencies,
  PhoneAttestation,
  PhoneTrust,
  Security,
  Store,
} from './ports.ts';

/** Either the phone signs, after a fingerprint or a face, or the person writes the PIN. */
export type Proof =
  | { readonly method: 'device'; readonly deviceId: string; readonly signature: string }
  | { readonly method: 'pin'; readonly pin: string };

type Ports<Used extends keyof Security> = { readonly security: Pick<Security, Used> };

async function checkPin(
  deps: Dependencies,
  { security }: Ports<'checkPin'>,
  userId: string,
  pin: string,
): Promise<Result<{ readonly hash: string }, DomainError>> {
  const hash = await deps.store.pins.hashOf(userId);
  if (hash === null) {
    return err({ code: 'PIN_NOT_SET' });
  }
  const checked = await security.checkPin(userId, pin, hash);
  return checked.ok ? ok({ hash }) : checked;
}

/** Whether the owner of the session is really there and approves exactly this. */
export async function checkProof(
  deps: Dependencies,
  ports: Ports<'checkPin' | 'isSignedBy'>,
  userId: string,
  confirmation: Confirmation,
  proof: Proof,
): Promise<Result<void, DomainError>> {
  if (proof.method === 'pin') {
    const checked = await checkPin(deps, ports, userId, proof.pin);
    return checked.ok ? ok(undefined) : checked;
  }
  const { deviceId, signature } = proof;
  const isValid =
    (await deps.store.devices.isActive(deviceId, userId)) &&
    ports.security.isSignedBy(deviceId, confirmation, signature);
  // The same answer for an unknown phone and for a wrong signature.
  return isValid ? ok(undefined) : err({ code: 'DEVICE_NOT_RECOGNIZED' });
}

async function audit(
  store: Store,
  actor: Actor,
  record: Pick<AuditRecord, 'action' | 'newValue' | 'occurredAt'>,
): Promise<void> {
  const own = await store.accounts.ofUser(actor.userId);
  await store.audit.append({
    ...record,
    channel: actor.channel,
    actorUserId: actor.userId,
    accountId: own?.id ?? null, // The superuser has no account.
    previousValue: null,
  });
}

export const hasPin =
  ({ store }: Dependencies) =>
  async (actor: Actor): Promise<boolean> =>
    (await store.pins.hashOf(actor.userId)) !== null;

/**
 * Creates or replaces the PIN. It asks for the password, because an open session is not enough to
 * authorize money, and every phone has to be registered again.
 */
export const setPin =
  (deps: Dependencies, { security }: Ports<'checkPassword' | 'hashPin' | 'forgetPinAttempts'>) =>
  async (
    actor: Actor,
    request: { readonly password: string; readonly pin: string },
  ): Promise<Result<void, DomainError>> => {
    const pin = Pin.parse(request.pin);
    if (!pin.ok) {
      return pin;
    }
    const known = await security.checkPassword(actor.userId, request.password);
    if (!known.ok) {
      return known;
    }
    const hash = await security.hashPin(pin.value);
    const saved = await deps.atomically(async (store) => {
      const occurredAt = deps.now();
      await store.pins.save(actor.userId, hash, occurredAt);
      await store.devices.revokeAll(actor.userId, occurredAt);
      await audit(store, actor, { action: 'pin_change', newValue: {}, occurredAt });
      return ok(undefined);
    });
    if (saved.ok) {
      await security.forgetPinAttempts(actor.userId);
    }
    return saved;
  };

/**
 * Lets a phone sign from now on. The previous one stops being able to. An app that was changed, an
 * emulator or a phone without its original system only loses this: the PIN goes on working (7.1).
 */
export const registerDevice =
  (
    deps: Dependencies,
    ports: Ports<'checkPin' | 'secretOf'> & { readonly phones: Pick<PhoneTrust, 'isGenuine'> },
  ) =>
  async (
    actor: Actor,
    { pin, attestation }: { readonly pin: string; readonly attestation: PhoneAttestation | null },
  ): Promise<Result<{ readonly deviceId: string; readonly secret: string }, DomainError>> => {
    const known = await checkPin(deps, ports, actor.userId, pin);
    if (!known.ok) {
      return known;
    }
    if (!(await ports.phones.isGenuine(actor.userId, attestation))) {
      return err({ code: 'DEVICE_NOT_TRUSTED' });
    }
    const deviceId = deps.newId();
    const saved = await deps.atomically(async (store) => {
      // A PIN replaced in the meantime revoked every phone: the old one must not add another.
      if ((await store.pins.lockHash(actor.userId)) !== known.value.hash) {
        return err({ code: 'PIN_INCORRECT' });
      }
      const at = deps.now();
      await store.devices.revokeAll(actor.userId, at);
      await store.devices.add({ id: deviceId, userId: actor.userId, at });
      await audit(store, actor, {
        action: 'device_registration',
        newValue: { deviceId },
        occurredAt: at,
      });
      return ok(undefined);
    });
    return saved.ok ? ok({ deviceId, secret: ports.security.secretOf(deviceId) }) : saved;
  };
