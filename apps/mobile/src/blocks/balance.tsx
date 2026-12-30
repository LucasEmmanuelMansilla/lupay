import type { BlockOf, Shortcut } from '@lupay/contracts';
import { Pressable, StyleSheet, View } from 'react-native';
import { Amount } from '../ui/amount';
import { Card } from '../ui/card';
import { Icon, IconBadge, type IconName } from '../ui/icon';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { size, space } from '../ui/theme/tokens';
import { useBlockEnvironment, usePrivateMoney } from './environment';

const shortcuts: readonly {
  readonly title: string;
  readonly icon: IconName;
  readonly shortcut: Shortcut;
}[] = [
  { title: 'Movimientos', icon: 'clock', shortcut: 'movements' },
  { title: 'Facturas', icon: 'bill', shortcut: 'bills' },
  { title: 'Tu CVU', icon: 'account', shortcut: 'account' },
];

export function Balance({ block }: { readonly block: BlockOf<'balance'> }) {
  const { hidesAmounts, onToggleAmounts, onAction } = useBlockEnvironment();
  const { format, speak } = usePrivateMoney();
  const { isStacked } = useTheme();
  const { balance } = block.data;
  return (
    <Card>
      <View>
        <View style={styles.header}>
          <Text color="soft">Saldo disponible</Text>
          <Pressable
            role="button"
            aria-label={hidesAmounts ? 'Mostrar montos' : 'Ocultar montos'}
            onPress={onToggleAmounts}
            style={styles.toggle}
          >
            <Icon name={hidesAmounts ? 'eyeOff' : 'eye'} color="soft" />
          </Pressable>
        </View>
        <Amount spoken={speak(balance)}>{format(balance)}</Amount>
      </View>
      <View style={!isStacked && styles.shortcuts}>
        {shortcuts.map(({ title, icon, shortcut }) => (
          <Pressable
            key={title}
            role="button"
            onPress={() => {
              onAction({ type: 'run_shortcut', shortcut });
            }}
            style={({ pressed }) => [
              isStacked ? styles.line : styles.shortcut,
              pressed && styles.pressed,
            ]}
          >
            <IconBadge name={icon} tone="primary" dimension={size.touch} />
            <Text variant="detailStrong" align="center">
              {title}
            </Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toggle: {
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -space.md, // The icon, not its touch area, lines up with the edge.
  },
  shortcuts: { flexDirection: 'row', justifyContent: 'space-around' },
  shortcut: { flex: 1, alignItems: 'center', gap: space.sm },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.xs,
  },
  pressed: { opacity: 0.7 },
});
