import { generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import type { PhoneAttestation } from './application/ports.ts';
import type { PhoneTrustConfig } from './infrastructure/phone-trust.ts';

const PACKAGE_NAME = 'com.lupay.app';
const SEQUENCE = 0x30;
const SET = 0x31;
const INTEGER = 0x02;
const OCTETS = 0x04;
const ENUMERATED = 0x0a;
const EXTENSION_OID = Buffer.from('060a2b06010401d679020111', 'hex');
const ECDSA_WITH_SHA256 = Buffer.from('300a06082a8648ce3d040302', 'hex');
const COMMON_NAME = Buffer.from('0603550403', 'hex');

/** What can be wrong with a phone. Without details, it is a good one with our app. */
export type PhoneDetails = {
  readonly challenge?: string;
  readonly isLocked?: boolean;
  readonly bootState?: number;
  readonly securityLevel?: number;
  readonly packageName?: string;
  readonly appSigner?: string;
  readonly isUnknownMaker?: boolean;
  readonly isRevoked?: boolean;
  /** Someone used the key of a real phone to sign a certificate of their own. */
  readonly isExtended?: boolean;
};

function der(tag: number | Buffer, ...contents: readonly (Buffer | string)[]): Buffer {
  const content = Buffer.concat(contents.map((part) => Buffer.from(part)));
  const { length } = content;
  const size =
    length < 0x80 ? [length] : length < 0x100 ? [0x81, length] : [0x82, length >> 8, length & 0xff];
  return Buffer.concat([
    typeof tag === 'number' ? Buffer.from([tag]) : tag,
    Buffer.from(size),
    content,
  ]);
}

const small = (tag: number, value: number) => der(tag, Buffer.from([value]));
/** The tags of an authorization list are over 30, so they take three bytes. */
const field = (tag: number, content: Buffer) =>
  der(Buffer.from([0xbf, 0x80 | (tag >> 7), tag & 0x7f]), content);

function describePhone(challenge: string, appSigner: string, details: PhoneDetails): Buffer {
  const level = details.securityLevel ?? 1;
  const application = der(
    SEQUENCE,
    der(SET, der(SEQUENCE, der(OCTETS, details.packageName ?? PACKAGE_NAME), small(INTEGER, 1))),
    der(SET, der(OCTETS, Buffer.from(details.appSigner ?? appSigner, 'hex'))),
  );
  const rootOfTrust = der(
    SEQUENCE,
    der(OCTETS, randomBytes(32)),
    small(0x01, details.isLocked === false ? 0 : 0xff),
    small(ENUMERATED, details.bootState ?? 0),
    der(OCTETS, randomBytes(32)),
  );
  return der(
    SEQUENCE,
    small(INTEGER, 4),
    small(ENUMERATED, level),
    small(INTEGER, 41),
    small(ENUMERATED, level),
    der(OCTETS, details.challenge ?? challenge),
    der(OCTETS),
    der(SEQUENCE, field(709, der(OCTETS, application))),
    der(SEQUENCE, field(704, rootOfTrust)),
  );
}

type Signer = { readonly name: string; readonly key: KeyObject };

function certify(
  subject: { readonly name: string; readonly publicKey: KeyObject },
  signer: Signer,
  options: { readonly serial?: Buffer; readonly extension?: Buffer } = {},
): Buffer {
  const nameOf = (text: string) =>
    der(SEQUENCE, der(SET, der(SEQUENCE, COMMON_NAME, der(0x0c, text))));
  const { extension, serial = Buffer.concat([Buffer.from([1]), randomBytes(8)]) } = options;
  const body = der(
    SEQUENCE,
    der(0xa0, small(INTEGER, 2)),
    der(INTEGER, serial),
    ECDSA_WITH_SHA256,
    nameOf(signer.name),
    der(SEQUENCE, der(0x17, '260101000000Z'), der(0x17, '460101000000Z')),
    nameOf(subject.name),
    subject.publicKey.export({ type: 'spki', format: 'der' }),
    ...(extension
      ? [der(0xa3, der(SEQUENCE, der(SEQUENCE, EXTENSION_OID, der(OCTETS, extension))))]
      : []),
  );
  const signature = sign('sha256', body, signer.key);
  return der(SEQUENCE, body, ECDSA_WITH_SHA256, der(0x03, Buffer.from([0]), signature));
}

const newKeys = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });

/** Makes phones as their manufacturers do, with a root of its own instead of the one of Google. */
export function createPhoneFactory() {
  const root = newKeys();
  const stranger = newKeys();
  const maker = newKeys();
  const leaked = Buffer.concat([Buffer.from([1]), randomBytes(8)]);
  const appSigner = 'cd'.repeat(32);
  const trust: PhoneTrustConfig = {
    appCertificate: appSigner,
    roots: [root.publicKey],
    isRevoked: (serials) => Promise.resolve(serials.includes(leaked.toString('hex').toUpperCase())),
  };

  function attest(challenge: string, details: PhoneDetails = {}): PhoneAttestation {
    const { privateKey, publicKey } = details.isUnknownMaker ? stranger : root;
    const rootSigner = { name: 'root', key: privateKey };
    const chain = [
      certify(
        { name: 'maker', publicKey: maker.publicKey },
        rootSigner,
        details.isRevoked ? { serial: leaked } : {},
      ),
      certify({ name: 'root', publicKey }, rootSigner),
    ];
    const phone = newKeys();
    const makerSigner = { name: 'maker', key: maker.privateKey };
    const extension = describePhone(challenge, appSigner, details);
    if (details.isExtended) {
      const real = describePhone('any', 'ef'.repeat(32), {});
      chain.unshift(
        certify(
          { name: 'forged', publicKey: newKeys().publicKey },
          { name: 'phone', key: phone.privateKey },
          { extension },
        ),
        certify({ name: 'phone', publicKey: phone.publicKey }, makerSigner, { extension: real }),
      );
    } else {
      chain.unshift(
        certify({ name: 'phone', publicKey: phone.publicKey }, makerSigner, { extension }),
      );
    }
    return { challenge, certificates: chain.map((bytes) => bytes.toString('base64')) };
  }

  return { trust, attest };
}
