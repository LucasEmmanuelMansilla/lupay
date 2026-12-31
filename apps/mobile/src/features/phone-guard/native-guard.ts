import { requireNativeModule, requireNativeView } from 'expo';
import type { ComponentType } from 'react';
import { Platform, type ViewProps } from 'react-native';

type GuardProps = ViewProps & {
  readonly onCoveredChange: (event: {
    readonly nativeEvent: { readonly isCovered: boolean };
  }) => void;
};

const isAndroid = Platform.OS === 'android';

/** Draws nothing: it protects the window where it is. iOS does not have an equivalent. */
export const NativeWindowGuard: ComponentType<GuardProps> | null = isAndroid
  ? requireNativeView<GuardProps>('WindowGuard')
  : null;

/** The names of the active accessibility services that did not come with the phone nor are vouched. */
export const listUnknownServices: () => readonly string[] = isAndroid
  ? () =>
      requireNativeModule<{ listUnknownServices: () => string[] }>(
        'WindowGuard',
      ).listUnknownServices()
  : () => [];
