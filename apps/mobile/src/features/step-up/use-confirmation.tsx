import {
  confirmIntentResponseSchema,
  deviceChallengeResponseSchema,
  registerDeviceResponseSchema,
  type BlockOf,
  type ChatMessage,
  type ConfirmationProof,
  type IntentStatus,
  type PhoneAttestation,
} from '@lupay/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { ApiError } from '../../api/api';
import { useApi } from '../../api/api-context';
import { createQueries } from '../../api/queries';
import { commandOf } from '../../blocks/operation';
import { deviceKey } from './device-key';
import { phoneAttestation } from './phone-attestation';
import { NewPinSheet, PinSheet } from './pin-sheets';

type Intent = BlockOf<'intent_confirmation'>['data'];
type Step = { readonly asks: 'pin' | 'new_pin'; readonly intent: Intent };

/** What the person can solve without leaving the sheet of the PIN. */
const SOLVED_HERE: ReadonlySet<string> = new Set([
  'NETWORK',
  'PIN_INCORRECT',
  'TOO_MANY_ATTEMPTS',
  'TOO_MANY_REQUESTS',
]);

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : 'INTERNAL_ERROR');

/**
 * Confirms outside the chat (INV-6): with the fingerprint or the face when this phone has a key, and
 * with the PIN otherwise.
 */
export function useConfirmation({
  onDone,
  onTrouble,
}: {
  /** With the receipt or the reason, which are already part of the conversation. */
  readonly onDone: (messages: readonly ChatMessage[]) => void;
  readonly onTrouble: (code: string) => void;
}) {
  const api = useApi();
  const { data: me } = useQuery(createQueries(api).me);
  const [step, setStep] = useState<Step | null>(null);
  /** How each one ended, as the server answered. The list of the server arrives a moment later. */
  const [endings, setEndings] = useState<ReadonlyMap<string, IntentStatus>>(new Map());
  /** The server did not trust this phone or this app: it does not offer the fingerprint again. */
  const [isDistrusted, setIsDistrusted] = useState(false);
  const isWorking = useRef(false);

  const end = (intentId: string, status: IntentStatus) => {
    setEndings((current) => new Map(current).set(intentId, status));
  };

  async function send(intent: Intent, proof: ConfirmationProof) {
    const { intentId, contentHash, nonce } = intent;
    const { status, messages } = await api.post(
      `/v1/intents/${encodeURIComponent(intentId)}/confirm`,
      { contentHash, nonce, proof },
      confirmIntentResponseSchema,
    );
    end(intentId, status);
    setStep(null);
    onDone(messages);
  }

  async function start(intent: Intent) {
    if (!me?.hasPin) {
      setStep({ asks: 'new_pin', intent });
      return;
    }
    const proof = await deviceKey.sign(me.userId, intent, commandOf(intent.operation));
    if (!proof) {
      setStep({ asks: 'pin', intent });
      return;
    }
    try {
      await send(intent, proof);
    } catch (error) {
      if (codeOf(error) !== 'DEVICE_NOT_RECOGNIZED') {
        throw error;
      }
      // Another phone took its place, or the PIN changed.
      await deviceKey.forget();
      setStep({ asks: 'pin', intent });
    }
  }

  async function register(pin: string, attestation: PhoneAttestation | null) {
    try {
      return await api.post('/v1/devices', { pin, attestation }, registerDeviceResponseSchema);
    } catch (error) {
      if (codeOf(error) !== 'DEVICE_NOT_TRUSTED') {
        throw error;
      }
      return null;
    }
  }

  /** The PIN goes with it, because it is always enough to do what the person asked for. */
  async function proveWithPhone(
    intent: Intent,
    pin: string,
  ): Promise<ConfirmationProof | 'distrusted' | null> {
    if (!me) {
      return null;
    }
    const { challenge } = await api.post(
      '/v1/devices/challenge',
      {},
      deviceChallengeResponseSchema,
    );
    const attestation = await phoneAttestation.create(challenge);
    const credentials = await register(pin, attestation);
    if (!credentials) {
      setIsDistrusted(true);
      return 'distrusted';
    }
    return deviceKey.saveAndSign(me.userId, credentials, intent);
  }

  async function submitPin(
    intent: Intent,
    pin: string,
    usesBiometrics: boolean,
  ): Promise<string | null> {
    try {
      const proof = usesBiometrics ? await proveWithPhone(intent, pin) : null;
      if (proof === 'distrusted') {
        await send(intent, { method: 'pin', pin });
        onTrouble('DEVICE_NOT_TRUSTED');
      } else {
        await send(intent, proof ?? { method: 'pin', pin });
      }
      return null;
    } catch (error) {
      const code = codeOf(error);
      if (SOLVED_HERE.has(code)) {
        return code;
      }
      if (code === 'PIN_NOT_SET') {
        setStep({ asks: 'new_pin', intent });
        return null;
      }
      setStep(null);
      onTrouble(code);
      return null;
    }
  }

  /** One at a time: a second tap while the system asks for the fingerprint does nothing. */
  async function alone(work: () => Promise<void>) {
    if (isWorking.current) {
      return;
    }
    isWorking.current = true;
    try {
      await work();
    } catch (error) {
      onTrouble(codeOf(error));
    } finally {
      isWorking.current = false;
    }
  }

  const close = () => {
    setStep(null);
  };
  return {
    endingOf: useCallback((id: string) => endings.get(id) ?? null, [endings]),
    confirm: (intent: Intent) => {
      void alone(() => start(intent));
    },
    cancel: ({ intentId }: Intent) => {
      void alone(async () => {
        await api.tell('POST', `/v1/intents/${encodeURIComponent(intentId)}/cancel`, {});
        end(intentId, 'cancelled');
        onDone([]);
      });
    },
    sheet:
      step?.asks === 'pin' ? (
        <PinSheet
          command={commandOf(step.intent.operation)}
          offersBiometrics={
            !isDistrusted && phoneAttestation.isAvailable() && deviceKey.isAvailable()
          }
          onSubmit={(pin, usesBiometrics) => submitPin(step.intent, pin, usesBiometrics)}
          onForgotten={() => {
            setStep({ asks: 'new_pin', intent: step.intent });
          }}
          onClose={close}
        />
      ) : step ? (
        <NewPinSheet
          command="Guardar PIN"
          onCreated={() => {
            setStep({ asks: 'pin', intent: step.intent });
          }}
          onClose={close}
        />
      ) : null,
  };
}
