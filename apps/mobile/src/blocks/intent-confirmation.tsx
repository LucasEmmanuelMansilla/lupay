import type { BlockOf } from '@lupay/contracts';
import { StyleSheet, View } from 'react-native';
import { WindowGuard } from '../features/phone-guard/window-guard';
import { Card } from '../ui/card';
import { Button } from '../ui/command';
import { formatCountdown } from '../ui/format';
import { Hint } from '../ui/notice';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';
import { useBlockEnvironment, useNow } from './environment';
import { commandOf, OperationDetails, OperationSummary } from './operation';

type Data = BlockOf<'intent_confirmation'>['data'];
type Closed = Exclude<Data['status'], 'awaiting_confirmation'>;

const NOTHING_MOVED = 'No se hizo ningún cambio ni se movió dinero.';

const closedCopy: Readonly<Record<Closed, { readonly title: string; readonly help: string }>> = {
  confirmed: { title: 'Ya confirmaste', help: 'Estamos terminando la operación.' },
  settled: { title: 'Listo, ya se hizo', help: 'El comprobante está más abajo.' },
  failed: { title: 'No se pudo completar', help: NOTHING_MOVED },
  expired: { title: 'Se venció sin confirmar', help: `${NOTHING_MOVED} Pedila de nuevo.` },
  cancelled: { title: 'Operación cancelada', help: NOTHING_MOVED },
  superseded: {
    title: 'Esta operación ya no vale',
    help: `Cambió algún dato y hay que prepararla de nuevo. ${NOTHING_MOVED}`,
  },
};

export function IntentConfirmation({ block }: { readonly block: BlockOf<'intent_confirmation'> }) {
  const { onAction, statusOf } = useBlockEnvironment();
  const { intentId, expiresAt, operation } = block.data;
  const status = statusOf(intentId) ?? block.data.status;
  const isAwaiting = status === 'awaiting_confirmation';
  const now = useNow(isAwaiting);
  const remaining = Date.parse(expiresAt) - now;
  // The clock of the phone only hides the commands: the server decides whether it expired.
  const closed: Closed | null = isAwaiting ? (remaining <= 0 ? 'expired' : null) : status;
  if (closed) {
    const { title, help } = closedCopy[closed];
    const isDone = closed === 'confirmed' || closed === 'settled';
    return (
      <Card>
        <OperationSummary operation={operation} stage={isDone ? 'before' : 'off'} />
        <Hint title={title} tone={closed === 'failed' ? 'warning' : 'neutral'}>
          {help}
        </Hint>
      </Card>
    );
  }
  return (
    <Card>
      <WindowGuard />
      <OperationSummary operation={operation} stage="before" />
      <OperationDetails operation={operation} now={now} isPending />
      <View style={styles.commands}>
        <Button
          title={commandOf(operation)}
          onPress={() => {
            onAction({ type: 'confirm_intent', intentId });
          }}
        />
        <Button
          variant="tonal"
          title="Cancelar"
          onPress={() => {
            onAction({ type: 'cancel_intent', intentId });
          }}
        />
        <Text variant="detail" color="soft" align="center">
          {`Tenés ${formatCountdown(remaining)} para confirmar.`}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  commands: { gap: space.md },
});
