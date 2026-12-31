import type { ChatProgress, Shortcut } from '@lupay/contracts';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { BlockView } from '../blocks/block-view';
import { describeSearch } from '../blocks/copy';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { space } from '../ui/theme/tokens';
import { useAnnouncement } from '../ui/use-announcement';
import type { AgentMessage } from './use-agent';

const typeOf = {
  balance: 'balance',
  movements: 'movement_list',
  bills: 'bill_list',
  account: 'account_data',
  limits: 'limits',
  activity: 'activity_list',
  admin_people: 'admin_user_list',
  admin_person: 'admin_user',
  admin_movements: 'admin_movement_list',
  admin_activity: 'admin_activity',
} as const;

/** What is being done right now, in words. */
export function Working({
  isAnswering,
  progress,
  shortcut,
  last,
}: {
  readonly isAnswering: boolean;
  readonly progress: ChatProgress | null;
  readonly shortcut: Shortcut | null;
  readonly last: AgentMessage | undefined;
}) {
  const { colors } = useTheme();
  const lastPart = last?.parts.at(-1);
  const isWriting = last?.role === 'assistant' && lastPart?.type === 'text';
  const isWaiting = isAnswering && !isWriting;
  const search = shortcut ? { type: typeOf[shortcut], subject: null } : isWaiting ? progress : null;
  useAnnouncement(search && describeSearch(search.type, search.subject));
  if (search) {
    return <BlockView status="loading" type={search.type} subject={search.subject} />;
  }
  if (!isWaiting) {
    return null; // The answer is already being written on the screen.
  }
  const text = lastPart?.type === 'data-block' ? 'Escribiendo la respuesta' : 'Leyendo tu mensaje';
  return (
    <View accessible role="status" aria-busy aria-label={text} style={styles.line}>
      <ActivityIndicator color={colors.primary} />
      <View style={styles.text}>
        <Text color="soft">{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg + space.xl,
    paddingVertical: space.md,
  },
  text: { flexShrink: 1 }, // With large text, the line has to wrap beside the spinner.
});
