import type { BlockAction, IntentStatus, Money } from '@lupay/contracts';
import { createContext, use, useEffect, useState } from 'react';
import type { ImageSourcePropType } from 'react-native';
import {
  formatMoney,
  formatSignedMoney,
  HIDDEN_AMOUNT,
  speakMoney,
  splitMoney,
} from '../ui/format';

export type BlockEnvironment = {
  readonly now: () => number;
  /** Someone else may be looking: what tells how much money there is stays covered. */
  readonly hidesAmounts: boolean;
  readonly onToggleAmounts: () => void;
  readonly onAction: (action: BlockAction) => void;
  /** How an operation is now. Null when there is nothing newer than what the card says. */
  readonly statusOf: (intentId: string) => IntentStatus | null;
  /** Finds a photo by its id. Null while it is not available: the icon takes its place. */
  readonly photoOf: (photoId: string) => ImageSourcePropType | null;
};

const EnvironmentContext = createContext<BlockEnvironment | null>(null);

export const BlockEnvironmentProvider = EnvironmentContext;

export function useBlockEnvironment(): BlockEnvironment {
  const environment = use(EnvironmentContext);
  if (!environment) {
    throw new Error('A block needs a BlockEnvironmentProvider above it');
  }
  return environment;
}

/** For the amounts that tell how much money a person has: they respect the choice to hide them. */
export function usePrivateMoney() {
  const { hidesAmounts } = useBlockEnvironment();
  return {
    format: (money: Money) => (hidesAmounts ? HIDDEN_AMOUNT : formatMoney(money)),
    formatSigned: (money: Money) => {
      const sign = splitMoney(money).isNegative ? '−' : '+';
      return hidesAmounts ? `${sign} ${HIDDEN_AMOUNT}` : formatSignedMoney(money);
    },
    speak: (money: Money) => (hidesAmounts ? 'un monto oculto' : speakMoney(money)),
  };
}

/** The current time, kept up to date until that moment. Null for something that no longer waits. */
export function useNow(until: number | null): number {
  const { now } = useBlockEnvironment();
  const [current, setCurrent] = useState(now);
  const isTicking = until !== null && current < until;
  useEffect(() => {
    if (!isTicking) {
      return undefined;
    }
    const timer = setInterval(() => {
      setCurrent(now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [isTicking, now]);
  return current;
}
