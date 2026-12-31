import type { ChatMessage } from '@lupay/contracts';
import { memo, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BlockView } from '../blocks/block-view';
import { Entrance } from '../ui/entrance';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { radius, space } from '../ui/theme/tokens';
import type { AgentMessage } from './use-agent';

/** Which blocks are already on the screen. The list draws them again when they come back into view. */
export type Appeared = {
  readonly has: (blockId: string) => boolean;
  readonly add: (blockId: string) => void;
};

export function createAppeared(saved: readonly ChatMessage[]): Appeared {
  const ids = new Set(
    saved.flatMap(({ parts }) =>
      parts.flatMap((part) => (part.type === 'data-block' ? [part.id] : [])),
    ),
  );
  return { has: (id) => ids.has(id), add: (id) => void ids.add(id) };
}

function Block({
  id,
  data,
  appeared,
}: {
  readonly id: string;
  readonly data: unknown;
  readonly appeared: Appeared;
}) {
  const [isNew] = useState(() => !appeared.has(id));
  useEffect(() => {
    appeared.add(id);
  }, [appeared, id]);
  return (
    <Entrance isNew={isNew}>
      <BlockView status="ready" block={data} />
    </Entrance>
  );
}

function Question({ text }: { readonly text: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      aria-label={`Vos: ${text}`}
      style={[styles.question, { backgroundColor: colors.primarySoft }]}
    >
      <Text>{text}</Text>
    </View>
  );
}

/** The blocks are screens of the app, not things inside a bubble. The text goes along with them. */
export const MessageView = memo(function MessageView({
  message,
  appeared,
}: {
  readonly message: AgentMessage;
  readonly appeared: Appeared;
}) {
  return (
    <View style={styles.message}>
      {message.parts.map((part, index) => {
        if (part.type === 'data-block') {
          const id = part.id ?? `${message.id}-${String(index)}`;
          return <Block key={id} id={id} data={part.data} appeared={appeared} />;
        }
        if (part.type !== 'text' || part.text.trim() === '') {
          return null;
        }
        // Always plain text: whatever the model writes is never a link or an image.
        return message.role === 'user' ? (
          <Question key={index} text={part.text} />
        ) : (
          <View key={index} style={styles.answer}>
            <Text selectable>{part.text.trim()}</Text>
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  message: { gap: space.md, paddingVertical: space.sm },
  question: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    marginHorizontal: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
  },
  answer: { paddingHorizontal: space.lg + space.xl },
});
