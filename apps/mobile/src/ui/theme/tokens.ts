// The only place with colors, sizes and spaces. The reasons are in DESIGN.md.

export type Palette = Readonly<
  Record<
    | 'ground'
    | 'surface'
    | 'raised'
    | 'line'
    | 'outline'
    | 'ink'
    | 'soft'
    | 'primary'
    | 'onPrimary'
    | 'primarySoft'
    | 'positive'
    | 'positiveSoft'
    | 'warning'
    | 'warningSoft',
    string
  >
>;

export const palettes: Readonly<Record<'light' | 'dark', Palette>> = {
  light: {
    ground: '#F3F5F8',
    surface: '#FFFFFF',
    raised: '#EDF0F4',
    line: '#E1E5EB',
    outline: '#7A8496',
    ink: '#14171F',
    soft: '#586072',
    primary: '#1D4ED8',
    onPrimary: '#FFFFFF',
    primarySoft: '#E7EEFD',
    positive: '#0A6B3D',
    positiveSoft: '#E0F3E8',
    warning: '#A8321A',
    warningSoft: '#FDEDE8',
  },
  dark: {
    ground: '#0E1116',
    surface: '#181C23',
    raised: '#252A33',
    line: '#2C323D',
    outline: '#6F7A8C',
    ink: '#F2F4F7',
    soft: '#A6AEBD',
    primary: '#9DB9FF',
    onPrimary: '#0E1116',
    primarySoft: '#22304F',
    positive: '#7FD9A6',
    positiveSoft: '#17362A',
    warning: '#FFB199',
    warningSoft: '#40231C',
  },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 32 } as const;

export const radius = { sm: 12, md: 20, full: 999 } as const;

export const size = {
  touch: 48,
  button: 52,
  row: 68,
  avatar: 44,
  avatarLarge: 64,
  icon: 22,
  meter: 8,
  composer: 120,
  hairline: 1,
} as const;

const fontFamily = 'Figtree';

/** `line` multiplies the size. Amounts are no larger than a title: they are private. */
export const typography = {
  amount: { fontFamily, fontWeight: '700', size: 30, line: 1.2 },
  title: { fontFamily, fontWeight: '700', size: 20, line: 1.25 },
  strong: { fontFamily, fontWeight: '600', size: 16, line: 1.35 },
  body: { fontFamily, fontWeight: '400', size: 16, line: 1.4 },
  detail: { fontFamily, fontWeight: '400', size: 14, line: 1.4 },
  detailStrong: { fontFamily, fontWeight: '600', size: 14, line: 1.4 },
} as const;

/** Milliseconds. */
export const duration = { appear: 220 } as const;

/** Widths in em of the bold face with tabular digits, measured from the font file. */
export const amountWidths = { digit: 0.64, narrow: 0.26 } as const;

/** The field to write stops growing here, so that the conversation still fits above it. */
export const COMPOSER_MAX_SCALE = 1.5;

/** From this text scale on, what was side by side goes one below the other. */
export const STACK_FROM_SCALE = 1.3;
