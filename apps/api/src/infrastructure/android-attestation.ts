import { X509Certificate, type KeyObject } from 'node:crypto';
import { readDer, type DerValue } from './der.ts';

/** 1.3.6.1.4.1.11129.2.1.17: where the chip of the phone describes the key, the system and the app. */
const ATTESTATION_OID = Buffer.from('2b06010401d679020111', 'hex');
const ROOT_OF_TRUST = 704;
const APPLICATION_ID = 709;
const VERIFIED_BOOT = 0;
const EXTENSIONS = 3;
const MIN_CERTIFICATES = 2;

export type Attestation = {
  readonly challenge: Buffer;
  /** Whether a chip wrote it, and not a program that anyone can change. */
  readonly isFromHardware: boolean;
  readonly isBootloaderLocked: boolean;
  /** The system is the one of the manufacturer, without changes. */
  readonly isSystemOriginal: boolean;
  readonly packageNames: readonly string[];
  /** Who signed the app: SHA-256 of their certificates, in hexadecimal. */
  readonly appSigners: readonly string[];
};

function childOf(values: readonly DerValue[], at: number): DerValue {
  const value = values[at];
  if (!value) {
    throw new RangeError('The attestation is incomplete');
  }
  return value;
}

const numberOf = ({ content }: DerValue) => parseInt(content.toString('hex'), 16);

/** The content of the attestation extension, or null when the certificate does not have it. */
function findExtension(certificate: X509Certificate): Buffer | null {
  const [whole] = readDer(certificate.raw);
  const body = readDer(childOf(whole ? readDer(whole.content) : [], 0).content);
  const wrapper = body.find(({ tagClass, tag }) => tagClass === 'context' && tag === EXTENSIONS);
  const [list] = wrapper ? readDer(wrapper.content) : [];
  const found = (list ? readDer(list.content) : [])
    .map(({ content }) => readDer(content))
    .filter((extension) => childOf(extension, 0).content.equals(ATTESTATION_OID));
  if (found.length > 1) {
    throw new RangeError('The attestation is repeated');
  }
  return found[0]?.at(-1)?.content ?? null;
}

function parseExtension(extension: Buffer): Attestation {
  const [whole] = readDer(extension);
  const fields = whole ? readDer(whole.content) : [];
  const software = readDer(childOf(fields, 6).content);
  const hardware = readDer(childOf(fields, 7).content);
  const find = (list: readonly DerValue[], wanted: number) =>
    list.find(({ tagClass, tag }) => tagClass === 'context' && tag === wanted);

  // Only what the chip vouches for. The same data in the other list is the word of the system.
  const [root] = readDer(find(hardware, ROOT_OF_TRUST)?.content ?? Buffer.alloc(0));
  const trust = root ? readDer(root.content) : [];
  // The system writes who asked for the key: worth believing only when the system is the original.
  const wrapped = readDer(find(software, APPLICATION_ID)?.content ?? Buffer.alloc(0))[0];
  const [application] = wrapped ? readDer(wrapped.content) : [];
  const [packages, signers] = application ? readDer(application.content) : [];
  return {
    challenge: childOf(fields, 4).content,
    isFromHardware: numberOf(childOf(fields, 1)) > 0 && numberOf(childOf(fields, 3)) > 0,
    isBootloaderLocked: trust[1] !== undefined && numberOf(trust[1]) !== 0,
    isSystemOriginal: trust[2] !== undefined && numberOf(trust[2]) === VERIFIED_BOOT,
    packageNames: (packages ? readDer(packages.content) : []).map(({ content }) =>
      childOf(readDer(content), 0).content.toString('utf8'),
    ),
    appSigners: (signers ? readDer(signers.content) : []).map(({ content }) =>
      content.toString('hex'),
    ),
  };
}

/**
 * Reads what the chip of an Android phone says, after checking that every certificate was signed by
 * the next one and the last one is of Google. Null when the chain does not hold. The dates are not
 * checked, because manufacturers got them wrong: the challenge proves that it is recent.
 */
export function readAttestation(
  chain: readonly Buffer[],
  trustedRoots: readonly KeyObject[],
): { readonly attestation: Attestation; readonly serialNumbers: readonly string[] } | null {
  try {
    const certificates = chain.map((bytes) => new X509Certificate(bytes));
    const [leaf, ...issuers] = certificates;
    const root = issuers.at(-1);
    if (!leaf || !root || certificates.length < MIN_CERTIFICATES) {
      return null;
    }
    const isSigned = certificates.every((certificate, at) =>
      certificate.verify((certificates[at + 1] ?? root).publicKey),
    );
    const isTrusted = trustedRoots.some((key) => key.equals(root.publicKey));
    // Whoever has a real key could sign with it a certificate that says anything they want. Theirs
    // would be further up the chain, and it has the extension too.
    const isExtended = issuers.some((certificate) => findExtension(certificate) !== null);
    const extension = findExtension(leaf);
    if (!isSigned || !isTrusted || isExtended || !extension) {
      return null;
    }
    return {
      attestation: parseExtension(extension),
      serialNumbers: certificates.map(({ serialNumber }) => serialNumber),
    };
  } catch {
    return null; // It is not a certificate, or something inside does not fit.
  }
}
