import { MAX_MESSAGE_LENGTH, type Shortcut } from '@lupay/contracts';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Chip } from '../ui/chip';
import { IconButton } from '../ui/icon-button';
import { TextField } from '../ui/text-field';
import { useTheme } from '../ui/theme/theme';
import { size, space } from '../ui/theme/tokens';

const chips: readonly { readonly title: string; readonly shortcut: Shortcut }[] = [
  { title: 'Movimientos', shortcut: 'movements' },
  { title: 'Facturas', shortcut: 'bills' },
  { title: 'Tu CVU y alias', shortcut: 'account' },
  { title: 'Límites', shortcut: 'limits' },
];

/** Where the person writes, with what they can ask in one tap above it. */
export function Composer({
  draft,
  isAnswering,
  onChangeDraft,
  onSend,
  onStop,
  onShortcut,
}: {
  readonly draft: string;
  readonly isAnswering: boolean;
  readonly onChangeDraft: (text: string) => void;
  readonly onSend: (text: string) => void;
  readonly onStop: () => void;
  readonly onShortcut: (shortcut: Shortcut) => void;
}) {
  const { colors } = useTheme();
  const text = draft.trim();
  const canStop = isAnswering && text === '';
  return (
    <View
      style={[styles.composer, { backgroundColor: colors.surface, borderTopColor: colors.line }]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.chips}
      >
        {chips.map(({ title, shortcut }) => (
          <Chip
            key={shortcut}
            title={title}
            onPress={() => {
              onShortcut(shortcut);
            }}
          />
        ))}
      </ScrollView>
      <View style={styles.line}>
        <TextField
          name="Escribí qué necesitás"
          showsName={false}
          placeholder="Escribí qué necesitás"
          value={draft}
          onChangeText={onChangeDraft}
          maxLength={MAX_MESSAGE_LENGTH}
          multiline
        />
        <IconButton
          name={canStop ? 'Detener la respuesta' : 'Enviar mensaje'}
          icon={canStop ? 'stop' : 'up'}
          tone="primary"
          onPress={() => {
            if (canStop) {
              onStop();
            } else if (text !== '') {
              onSend(text);
            }
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  composer: { borderTopWidth: size.hairline, paddingVertical: space.sm, gap: space.sm },
  chips: { gap: space.sm, paddingHorizontal: space.lg },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
});
