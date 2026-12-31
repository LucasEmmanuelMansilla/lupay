import type { BlockOf } from '@lupay/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WindowGuard } from '../features/phone-guard/window-guard';
import { Card } from '../ui/card';
import { Button } from '../ui/command';
import { Entrance } from '../ui/entrance';
import { formatCountdown, speakCountdown } from '../ui/format';
import { Hint } from '../ui/notice';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';
import { useAnnouncement } from '../ui/use-announcement';
import { useBlockEnvironment, useNow } from './environment';
import { commandOf, OperationDetails, OperationSummary } from './operation';

type Data = BlockOf<'intent_confirmation'>['data'];
type Closed = Exclude<Data['status'], 'awaiting_confirmation'>;

/** Whoever cannot see the countdown hears that it is about to end. */
const LAST_CALL_MS = 60_000;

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
  const end = Date.parse(expiresAt);
  const now = useNow(isAwaiting ? end : null);
  const remaining = end - now;
  // The clock of the phone only hides the commands: the server decides whether it expired.
  const closed: Closed | null = isAwaiting ? (remaining <= 0 ? 'expired' : null) : status;
  const [wasOpen] = useState(closed === null);
  useAnnouncement(
    closed === null
      ? remaining <= LAST_CALL_MS
        ? 'Queda menos de un minuto para confirmar.'
        : null
      : closed === 'expired' && wasOpen
        ? 'La operación se venció sin confirmar. No se movió dinero.'
        : null,
  );
  if (closed) {
    const { title, help } = closedCopy[closed];
    const isDone = closed === 'confirmed' || closed === 'settled';
    return (
      <Card>
        <OperationSummary operation={operation} stage={isDone ? 'before' : 'off'} />
        <Entrance isNew={wasOpen} isStill>
          <Hint title={title} tone={closed === 'failed' ? 'warning' : 'neutral'}>
            {help}
          </Hint>
        </Entrance>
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
        <Text
          variant="detail"
          color="soft"
          align="center"
          aria-label={`Tenés ${speakCountdown(remaining)} para confirmar.`}
        >
          {`Tenés ${formatCountdown(remaining)} para confirmar.`}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  commands: { gap: space.md },
});
