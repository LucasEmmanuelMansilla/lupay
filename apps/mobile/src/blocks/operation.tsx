import type { Money, Operation } from '@lupay/contracts';
import { Facts, type Fact } from '../ui/facts';
import { capitalize, formatDue, formatMoney, formatPeriod, speakMoney } from '../ui/format';
import { Hint } from '../ui/notice';
import { size } from '../ui/theme/tokens';
import {
  adminCommandOf,
  AdminOperationDetails,
  AdminOperationSummary,
  type AdminOperation,
} from './admin-operation';
import { Avatar } from './avatar';
import { Change } from './change';
import { usePrivateMoney } from './environment';
import { identifierFact } from './identifier-fact';
import type { Stage } from './stage';
import { Summary } from './summary';

/** What a person does with their own account. */
type OwnOperation = Exclude<Operation, AdminOperation>;

const verbs: Readonly<
  Record<OwnOperation['kind'], Readonly<Record<'command' | 'before' | 'after', string>>>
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
  if ('target' in operation) {
    return adminCommandOf(operation);
  }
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
  if ('target' in operation) {
    return <AdminOperationSummary operation={operation} stage={stage} />;
  }
  const verb = verbs[operation.kind][stage === 'after' ? 'after' : 'before'];
  if (operation.kind === 'alias_change') {
    return (
      <Change icon="account" verb={verb} value={operation.nextAlias} isOff={stage === 'off'} />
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

/** The balance is left out once it is done: people share the receipts. */
export function OperationDetails({
  operation,
  now,
  isPending,
  firstFacts = [],
}: {
  readonly operation: Operation;
  readonly firstFacts?: readonly Fact[];
  readonly now: number;
  /** While it still waits for a confirmation. */
  readonly isPending: boolean;
}) {
  const { format, speak } = usePrivateMoney();
  const balanceFacts = (before: Money, after: Money): Fact[] =>
    isPending
      ? [
          { name: 'Tu saldo ahora', value: format(before), spoken: speak(before) },
          { name: 'Te van a quedar', value: format(after), spoken: speak(after) },
        ]
      : [];
  if ('target' in operation) {
    return (
      <AdminOperationDetails
        operation={operation}
        now={now}
        isPending={isPending}
        firstFacts={firstFacts}
      />
    );
  }
  switch (operation.kind) {
    case 'transfer': {
      const { recipient, note } = operation;
      const { alias, identifier } = recipient;
      return (
        <>
          {isPending && recipient.isNew ? (
            <Hint title="Es la primera vez que le enviás">
              Revisá que el nombre sea el de la persona que esperás.
            </Hint>
          ) : null}
          {isPending && recipient.hasRecentAlias ? (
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
            { name: isPending ? 'Alias actual' : 'Antes', value: operation.currentAlias },
            {
              name: 'Este año',
              value: describeChangesLeft(operation.changesLeftThisYear),
            },
          ]}
        />
      );
  }
}
