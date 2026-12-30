import { Text as NativeText, type TextProps } from 'react-native';
import { useTheme } from './theme/theme';
import { typography, type Palette } from './theme/tokens';

type Props = Omit<TextProps, 'style' | 'allowFontScaling'> & {
  readonly variant?: keyof typeof typography;
  readonly color?: keyof Palette;
  readonly align?: 'left' | 'center' | 'right';
  /** For text that was measured to fit, already in final points. */
  readonly fixedSize?: number;
};

export function Text({ variant = 'body', color = 'ink', align, fixedSize, ...props }: Props) {
  const { colors, textScale } = useTheme();
  const { size, line, fontFamily, fontWeight } = typography[variant];
  const fontSize = fixedSize ?? size * textScale;
  return (
    <NativeText
      {...props}
      allowFontScaling={false} // The scale of the phone is already in fontSize.
      style={{
        color: colors[color],
        fontFamily,
        fontWeight,
        fontSize,
        lineHeight: Math.round(fontSize * line),
        fontVariant: ['tabular-nums'],
        includeFontPadding: false,
        textAlign: align,
      }}
    />
  );
}
