import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { BlockView } from '../blocks/block-view';
import { Entrance } from '../ui/entrance';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { radius, space } from '../ui/theme/tokens';
import type { AgentMessage } from './use-agent';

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
}: {
  readonly message: AgentMessage;
}) {
  return (
    <View style={styles.message}>
      {message.parts.map((part, index) => {
        if (part.type === 'data-block') {
          return (
            <Entrance key={part.id ?? index}>
              <BlockView status="ready" block={part.data} />
            </Entrance>
          );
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
