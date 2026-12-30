import { useWindowDimensions } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { amountWidths, space, typography } from './theme/tokens';

/** The main amount of a block. It shrinks only when it would not fit on its line. */
export function Amount({
  children,
  spoken,
  isOff = false,
}: {
  readonly children: string;
  readonly spoken: string;
  /** For an operation that is no longer possible. */
  readonly isOff?: boolean;
}) {
  const { width } = useWindowDimensions();
  const { textScale } = useTheme();
  let em = 0;
  for (const character of children) {
    em += /[.,\s]/.test(character) ? amountWidths.narrow : amountWidths.digit;
  }
  const available = width - (space.lg + space.xl) * 2;
  return (
    <Text
      variant="amount"
      color={isOff ? 'soft' : 'ink'}
      fixedSize={Math.min(typography.amount.size * textScale, available / em)}
      numberOfLines={1}
      aria-label={spoken}
    >
      {children}
    </Text>
  );
}
