import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { radius, size, space, typography } from './theme/tokens';

type Props = Omit<
  TextInputProps,
  'style' | 'allowFontScaling' | 'aria-label' | 'placeholderTextColor'
> & {
  readonly name: string;
  /** False when the place around it already says what to write. */
  readonly showsName?: boolean;
};

export function TextField({ name, showsName = true, ...props }: Props) {
  const { colors, textScale } = useTheme();
  const { fontFamily, fontWeight, size: fontSize } = typography.body;
  return (
    <View style={styles.field}>
      {showsName ? <Text variant="detailStrong">{name}</Text> : null}
      <TextInput
        {...props}
        aria-label={name}
        allowFontScaling={false} // The scale of the phone is already in fontSize.
        placeholderTextColor={colors.soft}
        selectionColor={colors.primary}
        style={[
          styles.input,
          props.multiline && styles.multiline,
          {
            color: colors.ink,
            backgroundColor: colors.raised,
            fontFamily,
            fontWeight,
            fontSize: fontSize * textScale,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.sm, flexShrink: 1, flexGrow: 1 },
  input: {
    minHeight: size.touch,
    borderRadius: radius.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  multiline: { maxHeight: size.composer, textAlignVertical: 'center' },
});
