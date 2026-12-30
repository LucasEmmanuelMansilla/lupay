import { useQuery } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';
import { useApi } from '../api/api-context';
import { createQueries } from '../api/queries';
import { Avatar } from '../blocks/avatar';
import { useBlockEnvironment, usePrivateMoney } from '../blocks/environment';
import { MovementRow } from '../blocks/movements';
import { Card } from '../ui/card';
import { formatDue } from '../ui/format';
import { IconBadge } from '../ui/icon';
import { Row } from '../ui/row';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';

/** Three things this person can do now, from their own data, instead of an empty screen. */
export function StartingPoints() {
  const queries = createQueries(useApi());
  const { now, onAction } = useBlockEnvironment();
  const { format, speak } = usePrivateMoney(); // Nobody asked to see the bill yet.
  const { data: account } = useQuery(queries.account);
  const { data: bills } = useQuery(queries.bills);
  const { data: movements } = useQuery(queries.lastMovement);
  const bill = bills?.bills.find(({ status }) => status !== 'paid');
  const movement = movements?.movements[0];
  const firstName = account?.holderName.split(' ')[0];
  if (!account) {
    return null; // The shortcuts below work anyway.
  }
  return (
    <View style={styles.points}>
      <View style={styles.title}>
        <Text variant="title" role="heading">{`Hola, ${firstName ?? ''}`}</Text>
      </View>
      <Card isPadded={false}>
        {bill ? (
          <Row
            avatar={<Avatar picture={bill.picture} direction="sent" />}
            title={bill.billerName}
            detail={formatDue(bill.dueOn, now())}
            isWarning={bill.status === 'overdue'}
            amount={format(bill.amount)}
            label={`Ver tus facturas. ${bill.billerName}, ${speak(bill.amount)}. ${formatDue(bill.dueOn, now())}`}
            onPress={() => {
              onAction({ type: 'run_shortcut', shortcut: 'bills' });
            }}
          />
        ) : null}
        {movement ? <MovementRow movement={movement} /> : null}
        <Row
          avatar={<IconBadge name="account" tone="primary" />}
          title="Recibir dinero"
          detail={account.alias ? `Tu alias es ${account.alias}` : 'Mirá los datos de tu cuenta'}
          label="Recibir dinero. Ver los datos de tu cuenta"
          onPress={() => {
            onAction({ type: 'run_shortcut', shortcut: 'account' });
          }}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  points: { gap: space.lg, paddingTop: space.lg },
  title: { paddingHorizontal: space.lg + space.xl },
});
