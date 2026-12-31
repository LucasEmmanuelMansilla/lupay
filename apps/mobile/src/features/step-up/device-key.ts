import { confirmationText, type ConfirmationProof } from '@lupay/contracts';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import * as SecureStore from 'expo-secure-store';

export type Confirmable = {
  readonly intentId: string;
  readonly contentHash: string;
  readonly nonce: string;
};

type Credentials = { readonly deviceId: string; readonly secret: string };

/** Whose key it is. It can be read without a fingerprint, to know whether to ask for one. */
const OWNER_KEY = 'lupay.device';
const OWNER_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const SECRET_KEY = 'lupay.device-secret';
const secretOptions = (authenticationPrompt: string) => ({
  // Values behind a fingerprint cannot share the service with the ones that are not.
  keychainService: 'lupay.device',
  keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  requireAuthentication: true,
  authenticationPrompt,
});

const signWith = (
  { deviceId, secret }: Credentials,
  confirmation: Confirmable,
): ConfirmationProof => ({
  method: 'device',
  deviceId,
  signature: bytesToHex(
    hmac(sha256, hexToBytes(secret), utf8ToBytes(confirmationText(confirmation))),
  ),
});

async function deviceOf(userId: string): Promise<string | null> {
  const [deviceId, owner] = (await SecureStore.getItemAsync(OWNER_KEY, OWNER_OPTIONS))?.split(
    ' ',
  ) ?? [null, null];
  return deviceId && owner === userId ? deviceId : null;
}

/** The key that lets this phone confirm, which the system gives only after a fingerprint or face. */
export const deviceKey = {
  isAvailable: () => SecureStore.canUseBiometricAuthentication(),

  forget: async () => {
    await SecureStore.deleteItemAsync(OWNER_KEY, OWNER_OPTIONS);
    await SecureStore.deleteItemAsync(SECRET_KEY, secretOptions(''));
  },

  /** Null when there is no key or the person did not authenticate: the PIN is always there. */
  sign: async (
    userId: string,
    confirmation: Confirmable,
    prompt: string,
  ): Promise<ConfirmationProof | null> => {
    const deviceId = await deviceOf(userId);
    if (!deviceId) {
      return null;
    }
    let secret: string | null;
    try {
      secret = await SecureStore.getItemAsync(SECRET_KEY, secretOptions(prompt));
    } catch {
      return null; // Cancelled, or too many attempts. The key is still good.
    }
    if (secret === null) {
      // The fingerprints of the phone changed, and the system destroyed the key.
      await deviceKey.forget();
      return null;
    }
    return signWith({ deviceId, secret }, confirmation);
  },

  /** Saves a new key and already signs with it. Null when the person did not authenticate. */
  saveAndSign: async (
    userId: string,
    credentials: Credentials,
    confirmation: Confirmable,
  ): Promise<ConfirmationProof | null> => {
    try {
      await SecureStore.setItemAsync(
        SECRET_KEY,
        credentials.secret,
        secretOptions('Activá tu huella o tu rostro en LuPay'),
      );
    } catch {
      return null;
    }
    await SecureStore.setItemAsync(OWNER_KEY, `${credentials.deviceId} ${userId}`, OWNER_OPTIONS);
    return signWith(credentials, confirmation);
  },
};
