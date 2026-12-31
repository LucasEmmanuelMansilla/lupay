import type { ChatProgress, Shortcut } from '@lupay/contracts';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { BlockView } from '../blocks/block-view';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { space } from '../ui/theme/tokens';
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
  if (shortcut) {
    return <BlockView status="loading" type={typeOf[shortcut]} />;
  }
  const lastPart = last?.parts.at(-1);
  if (!isAnswering || (last?.role === 'assistant' && lastPart?.type === 'text')) {
    return null; // The answer is already being written on the screen.
  }
  if (progress) {
    return <BlockView status="loading" type={progress.type} subject={progress.subject} />;
  }
  const text = lastPart?.type === 'data-block' ? 'Escribiendo la respuesta' : 'Leyendo tu mensaje';
  return (
    <View accessible role="status" aria-busy aria-label={text} style={styles.line}>
      <ActivityIndicator color={colors.primary} />
      <Text color="soft">{text}</Text>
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
});
