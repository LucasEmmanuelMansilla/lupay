import type { BlockOf } from '@lupay/contracts';
import { Card } from '../ui/card';
import { capitalize, formatMoment } from '../ui/format';
import { Notice } from '../ui/notice';
import { Row } from '../ui/row';
import { ActionCommand } from './action-command';
import { restrictionCopy } from './copy';
import { useBlockEnvironment, usePrivateMoney } from './environment';

type Entry = BlockOf<'activity_list'>['data']['entries'][number];
type Change = Pick<Entry, 'action' | 'previousValue' | 'newValue'>;

export const actionNames: Readonly<Record<Entry['action'], string>> = {
  alias_change: 'Cambio de alias',
  transfer: 'Envío',
  bill_payment: 'Pago de servicio',
  balance_adjustment: 'Ajuste de saldo',
  identifier_change: 'Cambio de CVU o CBU',
  restriction: 'Bloqueo',
  restriction_lift: 'Bloqueo levantado',
  pin_change: 'Cambio de PIN',
  device_registration: 'Teléfono registrado',
};

const originNames: Readonly<Record<Entry['origin'], string>> = {
  app: 'Vos, desde la app',
  agent: 'Vos, desde el agente',
  lupay: 'LuPay',
};

/** What changed, as it is read or as it is heard. Empty when the name of the action says it all. */
export function useChangeText() {
  const now = useBlockEnvironment().now();
  const { format, formatSigned, speak } = usePrivateMoney();
  const show = (
    value: NonNullable<Entry['newValue']>,
    action: Entry['action'],
    isSpoken: boolean,
  ): string => {
    switch (value.kind) {
      case 'text':
        return value.text;
      case 'money':
        if (isSpoken) {
          return speak(value.amount);
        }
        return action === 'balance_adjustment' ? formatSigned(value.amount) : format(value.amount);
      case 'scope': {
        const { scope, expiresAt } = value;
        const end = expiresAt === null ? '' : `, hasta: ${formatMoment(expiresAt, now)}`;
        return `${restrictionCopy[scope].name}${end}`;
      }
    }
  };
  return ({ action, previousValue, newValue }: Change, isSpoken: boolean): string => {
    const shown = newValue ?? previousValue;
    if (!shown) {
      return '';
    }
    const text = show(shown, action, isSpoken);
    return previousValue && newValue
      ? `De ${show(previousValue, action, isSpoken)} a ${text}`
      : text;
  };
}

function ActivityRow({ entry }: { readonly entry: Entry }) {
  const now = useBlockEnvironment().now();
  const describeChange = useChangeText();
  const title = actionNames[entry.action];
  const describe = (isSpoken: boolean) =>
    [
      describeChange(entry, isSpoken),
      originNames[entry.origin],
      capitalize(formatMoment(entry.occurredAt, now)),
    ].filter((line) => line !== '');
  return (
    <Row
      title={title}
      detail={describe(false).join('\n')}
      label={`${title}. ${describe(true).join('. ')}`}
    />
  );
}

/** What was done to the own account, and whether it was the person or LuPay. */
export function ActivityList({ block }: { readonly block: BlockOf<'activity_list'> }) {
  const { entries, next } = block.data;
  if (entries.length === 0) {
    return (
      <Notice icon="empty" title="Todavía no hay actividad">
        Cuando cambies algo de tu cuenta, lo vas a ver acá.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      {entries.map((entry) => (
        <ActivityRow key={entry.id} entry={entry} />
      ))}
      {next === null ? null : (
        <ActionCommand
          title="Ver actividad anterior"
          action={{ type: 'run_shortcut', shortcut: 'activity', before: next }}
        />
      )}
    </Card>
  );
}
