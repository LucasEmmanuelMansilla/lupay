import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { size, space } from './theme/tokens';

type Props = {
  readonly avatar?: ReactNode;
  readonly title: string;
  readonly detail: string;
  readonly isWarning?: boolean;
  readonly amount?: string;
  readonly isIncome?: boolean;
  /** Read as one sentence instead of piece by piece. */
  readonly label: string;
  readonly onPress?: (() => void) | undefined;
};

/** One line of a list inside a card. */
export function Row(props: Props) {
  const { avatar, title, detail, amount, label, onPress } = props;
  const { isWarning = false, isIncome = false } = props;
  const { colors, isStacked } = useTheme();
  const content = (
    <>
      {avatar}
      <View style={[styles.content, isStacked && styles.stacked]}>
        <View style={!isStacked && styles.words}>
          <Text variant="strong">{title}</Text>
          <Text variant="detail" color={isWarning ? 'warning' : 'soft'}>
            {detail}
          </Text>
        </View>
        {amount ? (
          <Text variant="strong" color={isIncome ? 'positive' : 'ink'}>
            {amount}
          </Text>
        ) : null}
      </View>
    </>
  );
  return onPress ? (
    <Pressable
      role="button"
      aria-label={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.raised }]}
    >
      {content}
    </Pressable>
  ) : (
    <View accessible aria-label={label} style={styles.row}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: size.row,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  content: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs },
  words: { flex: 1 },
});
