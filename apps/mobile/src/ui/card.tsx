import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from './theme/theme';
import { radius, space } from './theme/tokens';

/** The surface of a block. There is never one inside another. */
export function Card({
  children,
  isPadded = true,
}: {
  readonly children: ReactNode;
  /** False for lists: each row brings its own space, so it can be pressed edge to edge. */
  readonly isPadded?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, isPadded && styles.padded, { backgroundColor: colors.surface }]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: space.lg, borderRadius: radius.md, overflow: 'hidden' },
  padded: { padding: space.xl, gap: space.lg },
});
