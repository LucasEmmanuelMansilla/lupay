import type { BlockAction } from '@lupay/contracts';
import { StyleSheet, View } from 'react-native';
import { useBlockEnvironment } from '../blocks/environment';
import { Card } from '../ui/card';
import { IconBadge, type IconName } from '../ui/icon';
import { Row } from '../ui/row';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';

const points: readonly {
  readonly icon: IconName;
  readonly title: string;
  readonly detail: string;
  readonly action: BlockAction;
}[] = [
  {
    icon: 'account',
    title: 'Ver las personas',
    detail: 'Saldo, datos y bloqueos de cada una',
    action: { type: 'run_shortcut', shortcut: 'admin_people' },
  },
  {
    icon: 'clock',
    title: 'Ver la actividad',
    detail: 'Quién hizo qué, y cuándo',
    action: { type: 'run_shortcut', shortcut: 'admin_activity' },
  },
  {
    icon: 'send',
    title: 'Ajustar un saldo',
    detail: 'Te pregunto a quién, cuánto y por qué',
    action: { type: 'suggest_message', message: 'Quiero ajustar el saldo de una persona' },
  },
];

/** What the superuser can do now, instead of an empty screen. */
export function AdminStartingPoints() {
  const { onAction } = useBlockEnvironment();
  return (
    <View style={styles.points}>
      <View style={styles.title}>
        <Text variant="title" role="heading">
          ¿Qué cuenta querés revisar?
        </Text>
      </View>
      <Card isPadded={false}>
        {points.map(({ icon, title, detail, action }) => (
          <Row
            key={title}
            avatar={<IconBadge name={icon} tone="primary" />}
            title={title}
            detail={detail}
            label={`${title}. ${detail}`}
            onPress={() => {
              onAction(action);
            }}
          />
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  points: { gap: space.lg, paddingTop: space.lg },
  title: { paddingHorizontal: space.lg + space.xl },
});
