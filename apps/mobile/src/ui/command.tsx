import { Pressable, StyleSheet } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { radius, size, space } from './theme/tokens';

type CommandProps = {
  readonly title: string;
  readonly onPress: () => void;
};

const variants = {
  primary: { ground: 'primary', text: 'onPrimary' },
  tonal: { ground: 'raised', text: 'ink' },
} as const;

/** As wide as its container, for what a block exists for. */
export function Button({
  title,
  onPress,
  variant = 'primary',
  isBusy,
}: CommandProps & {
  readonly variant?: keyof typeof variants;
  /** Already doing it: the title says so, and pressing again does nothing. */
  readonly isBusy?: boolean;
}) {
  const { colors } = useTheme();
  const { ground, text } = variants[variant];
  return (
    <Pressable
      role="button"
      aria-busy={isBusy}
      aria-live={isBusy === undefined ? 'off' : 'polite'}
      disabled={isBusy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors[ground] },
        (pressed || isBusy) && styles.pressed,
      ]}
    >
      <Text variant="strong" color={text} align="center">
        {title}
      </Text>
    </Pressable>
  );
}

/** A quiet command, for what is optional. */
export function TextCommand({ title, onPress }: CommandProps) {
  return (
    <Pressable
      role="button"
      onPress={onPress}
      style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}
    >
      <Text variant="strong" color="primary">
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: size.button,
    borderRadius: radius.full,
    justifyContent: 'center',
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
  },
  quiet: {
    minHeight: size.touch,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: space.xl,
    paddingVertical: space.sm,
  },
  pressed: { opacity: 0.7 },
});
