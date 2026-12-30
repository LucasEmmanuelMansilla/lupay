import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Follows one of the accessibility settings of the phone. */
function useSetting(
  ask: () => Promise<boolean>,
  event: 'reduceMotionChanged' | 'screenReaderChanged',
) {
  const [isOn, setIsOn] = useState(false);
  useEffect(() => {
    let isMounted = true;
    void ask().then((value) => {
      if (isMounted) {
        setIsOn(value);
      }
    });
    const subscription = AccessibilityInfo.addEventListener(event, setIsOn);
    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, [ask, event]);
  return isOn;
}

const askReducedMotion = () => AccessibilityInfo.isReduceMotionEnabled();
const askScreenReader = () => AccessibilityInfo.isScreenReaderEnabled();

/** Whether the person asked the phone for less movement. */
export const useReducedMotion = () => useSetting(askReducedMotion, 'reduceMotionChanged');

/** Whether TalkBack or VoiceOver is reading the screen. */
export const useScreenReader = () => useSetting(askScreenReader, 'screenReaderChanged');
