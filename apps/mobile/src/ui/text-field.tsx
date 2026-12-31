import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { COMPOSER_MAX_SCALE, radius, size, space, typography } from './theme/tokens';

/** To put the keyboard in it from outside. */
export type TextFieldHandle = ComponentRef<typeof TextInput>;

type Props = Omit<
  TextInputProps,
  'style' | 'allowFontScaling' | 'aria-label' | 'placeholderTextColor' | 'onFocus' | 'onBlur'
> & {
  readonly ref?: Ref<TextFieldHandle>;
  readonly name: string;
  /** False when the place around it already says what to write. */
  readonly showsName?: boolean;
};

export function TextField({ name, showsName = true, ...props }: Props) {
  const { colors, textScale } = useTheme();
  const [isFocused, setIsFocused] = useState(false);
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
        onFocus={() => {
          setIsFocused(true);
        }}
        onBlur={() => {
          setIsFocused(false);
        }}
        style={[
          styles.input,
          props.multiline && [
            styles.multiline,
            { maxHeight: size.composer * Math.min(textScale, COMPOSER_MAX_SCALE) },
          ],
          {
            color: colors.ink,
            backgroundColor: colors.raised,
            borderColor: isFocused ? colors.primary : colors.outline,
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
    borderWidth: size.hairline,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  multiline: { textAlignVertical: 'center' },
});
