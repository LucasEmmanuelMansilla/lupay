import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from './icon-button';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { radius, size, space } from './theme/tokens';
import { useReducedMotion } from './accessibility-settings';

/** Something that opens over the conversation and goes back to it. */
export function Sheet({
  title,
  children,
  onClose,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly onClose: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isReduced = useReducedMotion();
  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={isReduced ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.screen}>
        <Pressable
          // The button to close does the same for screen readers and keyboards.
          accessible={false}
          focusable={false}
          onPress={onClose}
          style={[styles.outside, { minHeight: insets.top + space.xxl }]}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.ground,
              borderColor: colors.line, // In the dark the shadow cannot be seen.
              paddingBottom: insets.bottom + space.lg,
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.title}>
              <Text variant="title" role="heading">
                {title}
              </Text>
            </View>
            <IconButton name="Cerrar" icon="close" onPress={onClose} />
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  outside: { flex: 1 },
  sheet: {
    flexShrink: 1,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    borderWidth: size.hairline,
    borderBottomWidth: 0,
    boxShadow: '0 0 40 rgba(0, 0, 0, 0.3)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.lg + space.xl,
    paddingRight: space.lg,
    paddingVertical: space.md,
  },
  title: { flex: 1 },
});
