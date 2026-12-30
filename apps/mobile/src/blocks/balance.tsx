import type { BlockOf } from '@lupay/contracts';
import { Pressable, StyleSheet, View } from 'react-native';
import { Amount } from '../ui/amount';
import { Card } from '../ui/card';
import { Icon, IconBadge, type IconName } from '../ui/icon';
import { Text } from '../ui/text';
import { size, space } from '../ui/theme/tokens';
import { useBlockEnvironment, usePrivateMoney } from './environment';

const shortcuts: readonly {
  readonly title: string;
  readonly icon: IconName;
  readonly message: string;
}[] = [
  { title: 'Enviar', icon: 'send', message: 'Quiero enviar dinero' },
  { title: 'Pagar', icon: 'bill', message: 'Mostrame mis facturas' },
  { title: 'Tu CVU', icon: 'account', message: 'Mostrame los datos de mi cuenta' },
];

export function Balance({ block }: { readonly block: BlockOf<'balance'> }) {
  const { hidesAmounts, onToggleAmounts, onAction } = useBlockEnvironment();
  const { format, speak } = usePrivateMoney();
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
      <View style={styles.shortcuts}>
        {shortcuts.map(({ title, icon, message }) => (
          <Pressable
            key={title}
            role="button"
            onPress={() => {
              onAction({ type: 'suggest_message', message });
            }}
            style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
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
  pressed: { opacity: 0.7 },
});
