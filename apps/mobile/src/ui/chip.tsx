import { Pressable, StyleSheet } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { radius, size, space } from './theme/tokens';

/** A request that is one tap away. */
export function Chip({ title, onPress }: { readonly title: string; readonly onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      role="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: colors.primarySoft },
        pressed && styles.pressed,
      ]}
    >
      <Text variant="detailStrong" color="primary">
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: size.touch,
    justifyContent: 'center',
    borderRadius: radius.full,
    paddingHorizontal: space.lg,
  },
  pressed: { opacity: 0.7 },
});
