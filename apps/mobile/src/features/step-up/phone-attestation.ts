import { phoneAttestationSchema, type PhoneAttestation } from '@lupay/contracts';
import {
  generateHardwareAttestedKeyAsync,
  getAttestationCertificateChainAsync,
} from '@expo/app-integrity';
import { Platform } from 'react-native';

const KEY_ALIAS = 'lupay.attestation';

/** What the chip of the phone says about it and about this app. The server decides if it is enough. */
export const phoneAttestation = {
  /** On iOS it needs an Apple developer account, so there it confirms with the PIN. */
  isAvailable: () => Platform.OS === 'android',

  /** Null when the phone cannot say anything. */
  create: async (challenge: string): Promise<PhoneAttestation | null> => {
    try {
      await generateHardwareAttestedKeyAsync(KEY_ALIAS, challenge);
      const certificates = await getAttestationCertificateChainAsync(KEY_ALIAS);
      return phoneAttestationSchema.safeParse({ challenge, certificates }).data ?? null;
    } catch {
      return null; // An old or changed phone. The server answers that it does not trust it.
    }
  },
};
