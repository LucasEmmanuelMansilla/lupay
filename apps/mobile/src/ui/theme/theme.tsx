import { createContext, use, useMemo, type ReactNode } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';
import { palettes, STACK_FROM_SCALE, type Palette } from './tokens';

type Theme = {
  readonly scheme: 'light' | 'dark';
  readonly colors: Palette;
  readonly textScale: number;
  /** The text is so large that two things no longer fit side by side. */
  readonly isStacked: boolean;
};

type Overrides = {
  readonly scheme?: Theme['scheme'] | undefined;
  readonly textScale?: number | undefined;
};

const OverridesContext = createContext<Overrides>({});

/** Only the gallery and the tests set these: the app follows the settings of the phone. */
export function ThemeOverrides({
  children,
  scheme,
  textScale,
}: Overrides & { readonly children: ReactNode }) {
  const value = useMemo(() => ({ scheme, textScale }), [scheme, textScale]);
  return <OverridesContext value={value}>{children}</OverridesContext>;
}

export function useTheme(): Theme {
  const overrides = use(OverridesContext);
  const systemScheme = useColorScheme();
  const { fontScale } = useWindowDimensions();
  const scheme = overrides.scheme ?? (systemScheme === 'dark' ? 'dark' : 'light');
  const textScale = overrides.textScale ?? fontScale;
  return {
    scheme,
    colors: palettes[scheme],
    textScale,
    isStacked: textScale >= STACK_FROM_SCALE,
  };
}
