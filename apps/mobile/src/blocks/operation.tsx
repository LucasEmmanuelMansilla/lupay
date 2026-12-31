import type { Money, Operation } from '@lupay/contracts';
import { StyleSheet, View } from 'react-native';
import { Facts, type Fact } from '../ui/facts';
import { capitalize, formatDue, formatMoney, formatPeriod, speakMoney } from '../ui/format';
import { IconBadge } from '../ui/icon';
import { Hint } from '../ui/notice';
import { Text } from '../ui/text';
import { size, space } from '../ui/theme/tokens';
import { Avatar } from './avatar';
import { usePrivateMoney } from './environment';
import { identifierFact } from './identifier-fact';
import { Summary } from './summary';

type Stage = 'before' | 'after' | 'off';

const verbs: Readonly<
  Record<Operation['kind'], Readonly<Record<'command' | 'before' | 'after', string>>>
> = {
  transfer: { command: 'Enviar', before: 'Vas a enviar', after: 'Enviaste' },
  bill_payment: { command: 'Pagar', before: 'Vas a pagar', after: 'Pagaste' },
  alias_change: {
    command: 'Cambiar alias',
    before: 'Tu nuevo alias va a ser',
    after: 'Tu nuevo alias es',
  },
};

function describeChangesLeft(count: number): string {
  if (count === 0) {
    return 'No te quedan más cambios';
  }
  return count === 1 ? 'Te queda 1 cambio' : `Te quedan ${String(count)} cambios`;
}

export function commandOf(operation: Operation): string {
  const verb = verbs[operation.kind].command;
  return operation.kind === 'alias_change' ? verb : `${verb} ${formatMoney(operation.amount)}`;
}

/** What is going to happen, or what happened. Everything comes from the stored operation (INV-9). */
export function OperationSummary({
  operation,
  stage,
}: {
  readonly operation: Operation;
  readonly stage: Stage;
}) {
  const verb = verbs[operation.kind][stage === 'after' ? 'after' : 'before'];
  if (operation.kind === 'alias_change') {
    return (
      <View style={styles.alias}>
        <IconBadge name="account" tone="primary" dimension={size.avatarLarge} />
        <Text color="soft" align="center">
          {verb}
        </Text>
        <Text variant="title" color={stage === 'off' ? 'soft' : 'ink'} align="center">
          {operation.nextAlias}
        </Text>
      </View>
    );
  }
  const { picture, name } =
    operation.kind === 'transfer'
      ? { picture: operation.recipient.picture, name: operation.recipient.holderName }
      : { picture: operation.bill.picture, name: operation.bill.billerName };
  return (
    <Summary
      avatar={<Avatar picture={picture} direction="sent" dimension={size.avatarLarge} />}
      verb={verb}
      amount={formatMoney(operation.amount)}
      spokenAmount={speakMoney(operation.amount)}
      party={`a ${name}`}
      isOff={stage === 'off'}
    />
  );
}

/** The balance is left out of a receipt: people share it. */
export function OperationDetails({
  operation,
  now,
  showsBalance,
  firstFacts = [],
}: {
  readonly operation: Operation;
  readonly firstFacts?: readonly Fact[];
  readonly now: number;
  readonly showsBalance: boolean;
}) {
  const { format, speak } = usePrivateMoney();
  const balanceFacts = (before: Money, after: Money): Fact[] =>
    showsBalance
      ? [
          { name: 'Tu saldo ahora', value: format(before), spoken: speak(before) },
          { name: 'Te van a quedar', value: format(after), spoken: speak(after) },
        ]
      : [];
  switch (operation.kind) {
    case 'transfer': {
      const { recipient, note } = operation;
      const { alias, identifier } = recipient;
      return (
        <>
          {showsBalance && recipient.isNew ? (
            <Hint title="Es la primera vez que le enviás">
              Revisá que el nombre sea el de la persona que esperás.
            </Hint>
          ) : null}
          {showsBalance && recipient.hasRecentAlias ? (
            <Hint title="Cambió su alias hace poco">
              Hace menos de 48 horas. Si tenés dudas, preguntale antes de enviar.
            </Hint>
          ) : null}
          <Facts
            facts={[
              ...firstFacts,
              ...(alias ? [{ name: 'Alias', value: alias }] : []),
              ...(identifier
                ? [identifierFact(identifier.kind.toUpperCase(), identifier.value)]
                : []),
              { name: 'Cuenta', value: recipient.accountType },
              { name: 'Número', value: recipient.accountNumber },
              { name: 'Entidad', value: recipient.entityName },
              { name: 'CUIT', value: recipient.maskedTaxId },
              ...(note ? [{ name: 'Concepto', value: note }] : []),
              ...balanceFacts(operation.balanceBefore, operation.balanceAfter),
            ]}
          />
        </>
      );
    }
    case 'bill_payment': {
      const { bill } = operation;
      const isLate = bill.status === 'overdue';
      return (
        <Facts
          facts={[
            ...firstFacts,
            { name: 'Período', value: capitalize(formatPeriod(bill.period)) },
            {
              name: 'Vencimiento',
              value: `${formatDue(bill.dueOn, now)}${isLate ? ', con recargo' : ''}`,
            },
            ...balanceFacts(operation.balanceBefore, operation.balanceAfter),
          ]}
        />
      );
    }
    case 'alias_change':
      return (
        <Facts
          facts={[
            ...firstFacts,
            { name: showsBalance ? 'Alias actual' : 'Antes', value: operation.currentAlias },
            {
              name: 'Este año',
              value: describeChangesLeft(operation.changesLeftThisYear),
            },
          ]}
        />
      );
  }
}

const styles = StyleSheet.create({
  alias: { alignItems: 'center', gap: space.xs, paddingVertical: space.sm },
});
