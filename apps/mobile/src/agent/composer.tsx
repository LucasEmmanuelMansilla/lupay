import { MAX_MESSAGE_LENGTH, type BlockAction, type Shortcut } from '@lupay/contracts';
import { memo, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Chip } from '../ui/chip';
import { IconButton } from '../ui/icon-button';
import { TextField, type TextFieldHandle } from '../ui/text-field';
import { useTheme } from '../ui/theme/theme';
import { size, space } from '../ui/theme/tokens';

/** It asks for something at once, or starts a message that only the person can finish. */
export type ComposerChip = { readonly title: string } & (
  { readonly shortcut: Shortcut } | { readonly draft: string }
);

export type ComposerHandle = {
  /** Gives back a message that was not sent, unless there is already another one. */
  readonly restore: (text: string) => void;
};

/**
 * Where the person writes, with what they can ask in one tap above it. It keeps what is being
 * written, so that the conversation is not drawn again with each key.
 */
export const Composer = memo(function Composer({
  ref,
  chips,
  isAnswering,
  onAction,
  onStop,
}: {
  readonly ref?: Ref<ComposerHandle>;
  readonly chips: readonly ComposerChip[];
  readonly isAnswering: boolean;
  readonly onAction: (action: BlockAction) => void;
  readonly onStop: () => void;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState('');
  const field = useRef<TextFieldHandle>(null);
  const keepOr = (text: string) => {
    setDraft((current) => (current.trim() === '' ? text : current));
  };
  useImperativeHandle(ref, () => ({ restore: keepOr }), []);
  const text = draft.trim();
  const canStop = isAnswering && text === '';
  const press = (chip: ComposerChip) => {
    if ('shortcut' in chip) {
      onAction({ type: 'run_shortcut', shortcut: chip.shortcut });
    } else {
      keepOr(chip.draft);
      field.current?.focus();
    }
  };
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
        {chips.map((chip) => (
          <Chip
            key={chip.title}
            title={chip.title}
            onPress={() => {
              press(chip);
            }}
          />
        ))}
      </ScrollView>
      <View style={styles.line}>
        <TextField
          ref={field}
          name="Escribí qué necesitás"
          showsName={false}
          placeholder="Escribí qué necesitás"
          value={draft}
          onChangeText={setDraft}
          maxLength={MAX_MESSAGE_LENGTH}
          multiline
        />
        <IconButton
          name={canStop ? 'Detener la respuesta' : 'Enviar mensaje'}
          icon={canStop ? 'stop' : 'up'}
          tone="primary"
          isDisabled={!canStop && text === ''}
          onPress={() => {
            if (canStop) {
              onStop();
            } else {
              setDraft('');
              onAction({ type: 'suggest_message', message: text });
            }
          }}
        />
      </View>
    </View>
  );
});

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
