import { StyleSheet, View } from 'react-native';
import { IconBadge, type IconName } from '../ui/icon';
import { Text } from '../ui/text';
import { size, space } from '../ui/theme/tokens';

/** The head of an operation that changes something other than money. */
export function Change({
  icon,
  verb,
  value,
  spokenValue = value,
  party,
  isOff,
}: {
  readonly icon: IconName;
  readonly verb: string;
  readonly value: string;
  readonly spokenValue?: string;
  readonly party?: string;
  readonly isOff: boolean;
}) {
  return (
    <View style={styles.change}>
      <IconBadge name={icon} tone="primary" dimension={size.avatarLarge} />
      <Text color="soft" align="center">
        {verb}
      </Text>
      <Text variant="title" color={isOff ? 'soft' : 'ink'} align="center" aria-label={spokenValue}>
        {value}
      </Text>
      {party ? (
        <Text variant="strong" align="center">
          {party}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  change: { alignItems: 'center', gap: space.xs, paddingVertical: space.sm },
});
