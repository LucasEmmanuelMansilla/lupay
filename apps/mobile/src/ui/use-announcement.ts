import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/** A screen reader says it when it appears or changes, without moving the focus. */
export function useAnnouncement(text: string | null): void {
  useEffect(() => {
    if (text !== null) {
      AccessibilityInfo.announceForAccessibility(text);
    }
  }, [text]);
}
