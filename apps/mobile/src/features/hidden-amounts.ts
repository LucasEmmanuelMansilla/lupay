import * as SecureStore from 'expo-secure-store';
import { useState } from 'react';

const KEY = 'lupay.hides-amounts';

/** Whether the amounts stay covered. It is remembered: whoever hid them expects them hidden. */
export function useHiddenAmounts() {
  const [hidesAmounts, setHidesAmounts] = useState(() => SecureStore.getItem(KEY) === '1');
  return {
    hidesAmounts,
    toggle: () => {
      const next = !hidesAmounts;
      setHidesAmounts(next);
      SecureStore.setItem(KEY, next ? '1' : '0');
    },
  };
}
