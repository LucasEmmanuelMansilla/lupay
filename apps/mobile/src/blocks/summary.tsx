import { StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';
import { Amount } from '../ui/amount';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';

/** The head of an operation: who, what and how much. */
export function Summary({
  avatar,
  verb,
  amount,
  spokenAmount,
  party,
  isOff = false,
}: {
  readonly avatar: ReactNode;
  readonly verb: string;
  readonly amount: string;
  readonly spokenAmount: string;
  readonly party?: string;
  readonly isOff?: boolean;
}) {
  return (
    <View style={styles.summary}>
      {avatar}
      <Text color="soft" align="center">
        {verb}
      </Text>
      <Amount spoken={spokenAmount} isOff={isOff}>
        {amount}
      </Amount>
      {party ? (
        <Text variant="strong" align="center">
          {party}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { alignItems: 'center', gap: space.xs, paddingVertical: space.sm },
});
