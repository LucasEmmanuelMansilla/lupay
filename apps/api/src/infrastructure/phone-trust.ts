import {
  createHmac,
  hkdfSync,
  timingSafeEqual,
  X509Certificate,
  type KeyObject,
} from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PhoneAttestation, PhoneTrust } from '../application/ports.ts';
import { readAttestation } from './android-attestation.ts';

const PACKAGE_NAME = 'com.lupay.app';
const CHALLENGE_MS = 5 * 60 * 1000;
const KEY_BYTES = 32;
const ROOTS = new URL('./certificates/android-attestation-roots.crt', import.meta.url);

/** The keys with which Google vouches for the chips of the phones. */
export function readGoogleRoots(): readonly KeyObject[] {
  const text = readFileSync(ROOTS, 'utf8');
  const certificates = text.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g);
  return (certificates ?? []).map((pem) => new X509Certificate(pem).publicKey);
}

type Distrust =
  | 'missing'
  | 'challenge'
  | 'chain'
  | 'software'
  | 'system'
  | 'app'
  | 'revoked'
  | 'revocations_unavailable';

export type PhoneTrustConfig = {
  /** SHA-256 of the certificate that signs the app, in hexadecimal. */
  readonly appCertificate: string;
  readonly roots: readonly KeyObject[];
  readonly isRevoked: (serialNumbers: readonly string[]) => Promise<boolean>;
};

/**
 * Whether the app that asks is ours, on a phone with its original system. It is a sign, not a proof:
 * nobody loses anything without it except confirming with the fingerprint.
 */
export function createPhoneTrust(
  options: PhoneTrustConfig & {
    readonly secret: string;
    readonly now: () => number;
    /** Only why. Nothing that identifies the person or the phone. */
    readonly report: (reason: Distrust) => void;
  },
): PhoneTrust {
  const { now, appCertificate, roots, isRevoked, report } = options;
  const key = Buffer.from(
    hkdfSync('sha256', options.secret, '', 'lupay/attestation/v1', KEY_BYTES),
  );

  const sign = (userId: string, expiresAt: number) =>
    createHmac('sha256', key)
      .update(`${String(expiresAt)}.${userId}`)
      .digest('hex');
  const write = (userId: string, expiresAt: number) =>
    `${String(expiresAt)}.${sign(userId, expiresAt)}`;

  /** It is not saved anywhere: it says until when it lasts and whose it is, and only we can write it. */
  function isOwnChallenge(userId: string, challenge: string): boolean {
    const expiresAt = Number.parseInt(challenge, 10);
    const expected = Buffer.from(write(userId, expiresAt));
    const received = Buffer.from(challenge);
    return (
      received.length === expected.length &&
      timingSafeEqual(received, expected) &&
      now() < expiresAt
    );
  }

  async function findDistrust(
    userId: string,
    sent: PhoneAttestation | null,
  ): Promise<Distrust | null> {
    if (!sent) {
      return 'missing';
    }
    if (!isOwnChallenge(userId, sent.challenge)) {
      return 'challenge';
    }
    const read = readAttestation(
      sent.certificates.map((text) => Buffer.from(text, 'base64')),
      roots,
    );
    if (!read) {
      return 'chain';
    }
    const { attestation, serialNumbers } = read;
    if (!attestation.challenge.equals(Buffer.from(sent.challenge))) {
      return 'challenge';
    }
    if (!attestation.isFromHardware) {
      return 'software';
    }
    if (!attestation.isBootloaderLocked || !attestation.isSystemOriginal) {
      return 'system';
    }
    const { packageNames, appSigners } = attestation;
    const isOurs =
      packageNames.length === 1 &&
      packageNames[0] === PACKAGE_NAME &&
      appSigners.length === 1 &&
      appSigners[0] === appCertificate;
    if (!isOurs) {
      return 'app';
    }
    try {
      return (await isRevoked(serialNumbers)) ? 'revoked' : null;
    } catch {
      return 'revocations_unavailable';
    }
  }

  return {
    challengeFor: (userId) => write(userId, now() + CHALLENGE_MS),
    async isGenuine(userId, sent) {
      const distrust = await findDistrust(userId, sent);
      if (distrust) {
        report(distrust);
      }
      return distrust === null;
    },
  };
}
