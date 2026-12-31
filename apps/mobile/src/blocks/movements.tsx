import type { BlockOf } from '@lupay/contracts';
import { Card } from '../ui/card';
import { TextCommand } from '../ui/command';
import { Facts } from '../ui/facts';
import {
  capitalize,
  formatDay,
  formatMoment,
  formatMoney,
  speakMoney,
  splitMoney,
} from '../ui/format';
import { Notice } from '../ui/notice';
import { Row } from '../ui/row';
import { size } from '../ui/theme/tokens';
import { Avatar } from './avatar';
import { useBlockEnvironment, usePrivateMoney } from './environment';
import { identifierFact } from './identifier-fact';
import { Summary } from './summary';

type Movement = BlockOf<'movement_detail'>['data']['movement'];

const LUPAY = { kind: 'brand', brand: 'lupay' } as const;

const ownVerbs = {
  transfer: { sent: 'Enviaste', received: 'Recibiste' },
  bill_payment: { sent: 'Pagaste', received: 'Pagaste' },
  adjustment: { sent: 'Te descontaron', received: 'Te acreditaron' },
  reversal: { sent: 'Se devolvió', received: 'Te devolvieron' },
} as const;
/** For who looks at the account of someone else. */
const otherVerbs = {
  transfer: { sent: 'Envió', received: 'Recibió' },
  bill_payment: { sent: 'Pagó', received: 'Pagó' },
  adjustment: { sent: 'Se le descontaron', received: 'Se le acreditaron' },
  reversal: { sent: 'Se devolvió', received: 'Le devolvieron' },
} as const;

type Verbs = typeof ownVerbs | typeof otherVerbs;

function describe({ kind, amount, note, counterparty }: Movement, verbs: Verbs = ownVerbs) {
  const isSent = splitMoney(amount).isNegative;
  const verb = verbs[kind][isSent ? 'sent' : 'received'];
  return {
    verb,
    direction: isSent ? ('sent' as const) : ('received' as const),
    name: counterparty?.holderName ?? 'LuPay',
    picture: counterparty ? counterparty.picture : LUPAY,
    about: note || (kind === 'adjustment' ? 'Ajuste de saldo' : verb),
  };
}

const unsigned = (movement: Movement) => ({
  ...movement.amount,
  amountMinor: movement.amount.amountMinor.replace('-', ''),
});

function Line({
  movement,
  verbs,
  onPress,
}: {
  readonly movement: Movement;
  readonly verbs: Verbs;
  readonly onPress?: () => void;
}) {
  const { now } = useBlockEnvironment();
  const { formatSigned, speak } = usePrivateMoney();
  const { verb, direction, name, picture, about } = describe(movement, verbs);
  const day = formatDay(movement.occurredAt, now());
  const spokenNote = movement.note ? `${movement.note}, ` : '';
  return (
    <Row
      avatar={<Avatar picture={picture} direction={direction} />}
      title={name}
      detail={`${about}, ${day}`}
      amount={formatSigned(movement.amount)}
      isIncome={direction === 'received'}
      label={`${name}. ${verb} ${speak(unsigned(movement))}. ${spokenNote}${day}`}
      onPress={onPress}
    />
  );
}

/** One movement of a list. It opens its detail. */
export function MovementRow({ movement }: { readonly movement: Movement }) {
  const { onAction } = useBlockEnvironment();
  return (
    <Line
      movement={movement}
      verbs={ownVerbs}
      onPress={() => {
        onAction({ type: 'open_detail', id: movement.id });
      }}
    />
  );
}

/** One movement of someone else, as the superuser sees it. */
export const OtherMovementRow = ({ movement }: { readonly movement: Movement }) => (
  <Line movement={movement} verbs={otherVerbs} />
);

export function MovementList({ block }: { readonly block: BlockOf<'movement_list'> }) {
  const { onAction } = useBlockEnvironment();
  const { movements, next } = block.data;
  if (movements.length === 0) {
    return (
      <Notice icon="empty" title="Todavía no hay movimientos">
        Cuando envíes o recibas dinero, lo vas a ver acá.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      {movements.map((movement) => (
        <MovementRow key={movement.id} movement={movement} />
      ))}
      {next === null ? null : (
        <TextCommand
          title="Ver movimientos anteriores"
          onPress={() => {
            onAction({ type: 'load_more', cursor: next });
          }}
        />
      )}
    </Card>
  );
}

export function MovementDetail({ block }: { readonly block: BlockOf<'movement_detail'> }) {
  const now = useBlockEnvironment().now();
  const { movement } = block.data;
  const { verb, direction, name, picture } = describe(movement);
  const { counterparty, note } = movement;
  const amount = unsigned(movement);
  return (
    <Card>
      <Summary
        avatar={<Avatar picture={picture} direction={direction} dimension={size.avatarLarge} />}
        verb={verb}
        amount={formatMoney(amount)}
        spokenAmount={speakMoney(amount)}
        party={`${direction === 'sent' ? 'a' : 'de'} ${name}`}
      />
      <Facts
        facts={[
          { name: 'Fecha', value: capitalize(formatMoment(movement.occurredAt, now)) },
          ...(note ? [{ name: 'Concepto', value: note }] : []),
          ...(counterparty?.alias ? [{ name: 'Alias', value: counterparty.alias }] : []),
          ...(counterparty?.identifier
            ? [identifierFact('CVU o CBU', counterparty.identifier)]
            : []),
          { name: 'Operación', value: movement.id },
        ]}
      />
    </Card>
  );
}
