import { StyleSheet, View } from 'react-native';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { space } from './theme/tokens';

export type Fact = { readonly name: string; readonly value: string; readonly spoken?: string };

/** Name and value pairs, one per line. */
export function Facts({ facts }: { readonly facts: readonly Fact[] }) {
  const { isStacked } = useTheme();
  return (
    <View style={styles.list}>
      {facts.map(({ name, value, spoken }) => (
        <View
          key={name}
          accessible
          aria-label={`${name}: ${spoken ?? value}`}
          style={!isStacked && styles.pair}
        >
          <Text variant="detail" color="soft">
            {name}
          </Text>
          <View style={!isStacked && styles.value}>
            <Text variant="detailStrong" align={isStacked ? 'left' : 'right'}>
              {value}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  pair: { flexDirection: 'row', gap: space.lg },
  value: { flex: 1 },
});
