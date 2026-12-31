import { Pressable, StyleSheet } from 'react-native';
import { Icon, type IconName } from './icon';
import { useTheme } from './theme/theme';
import { radius, size } from './theme/tokens';

/** A command that is only an icon: its name is for screen readers. */
export function IconButton({
  name,
  icon,
  onPress,
  tone = 'quiet',
  isDisabled = false,
}: {
  readonly name: string;
  readonly icon: IconName;
  readonly onPress: () => void;
  readonly tone?: 'quiet' | 'primary';
  readonly isDisabled?: boolean;
}) {
  const { colors } = useTheme();
  const isPrimary = tone === 'primary' && !isDisabled;
  return (
    <Pressable
      role="button"
      aria-label={name}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        tone === 'primary' && { backgroundColor: isPrimary ? colors.primary : colors.raised },
        pressed && styles.pressed,
      ]}
    >
      <Icon name={icon} color={isPrimary ? 'onPrimary' : 'soft'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
});
