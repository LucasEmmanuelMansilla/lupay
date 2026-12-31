import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Follows one of the accessibility settings of the phone, once for the whole app. */
function createSetting(
  ask: () => Promise<boolean>,
  event: 'reduceMotionChanged' | 'screenReaderChanged',
) {
  let isOn = false;
  let isFollowing = false;
  const listeners = new Set<() => void>();
  const update = (value: boolean) => {
    isOn = value;
    for (const notify of listeners) {
      notify();
    }
  };
  const subscribe = (notify: () => void) => {
    listeners.add(notify);
    if (!isFollowing) {
      isFollowing = true;
      AccessibilityInfo.addEventListener(event, update);
      void ask().then(update);
    }
    return () => {
      listeners.delete(notify);
    };
  };
  return () => useSyncExternalStore(subscribe, () => isOn);
}

/** Whether the person asked the phone for less movement. */
export const useReducedMotion = createSetting(
  () => AccessibilityInfo.isReduceMotionEnabled(),
  'reduceMotionChanged',
);

/** Whether TalkBack or VoiceOver is reading the screen. */
export const useScreenReader = createSetting(
  () => AccessibilityInfo.isScreenReaderEnabled(),
  'screenReaderChanged',
);
