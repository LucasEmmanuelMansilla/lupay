import type { Operation } from '@lupay/contracts';
import { Facts, type Fact } from '../ui/facts';
import { capitalize, formatMoment, formatMoney, speakMoney, splitMoney } from '../ui/format';
import { Hint } from '../ui/notice';
import { size } from '../ui/theme/tokens';
import { Avatar } from './avatar';
import { Change } from './change';
import { restrictionCopy } from './copy';
import { usePrivateMoney } from './environment';
import { identifierFact } from './identifier-fact';
import type { Stage } from './stage';
import { Summary } from './summary';

/** What the superuser does to the account of someone else. */
export type AdminOperation = Extract<Operation, { readonly target: unknown }>;
type Adjustment = Extract<AdminOperation, { readonly kind: 'balance_adjustment' }>;

const withoutSign = ({ amountMinor, currency }: Adjustment['requested']) => ({
  amountMinor: amountMinor.replace('-', ''),
  currency,
});

/** The account may have less when it is confirmed, so removing money always says "hasta". */
const adjustmentWords = ({ requested }: Adjustment) =>
  splitMoney(requested).isNegative
    ? {
        command: 'Quitar hasta',
        before: 'Vas a quitar hasta',
        after: 'Quitaste',
        done: 'Dinero quitado',
        direction: 'sent' as const,
      }
    : {
        command: 'Agregar',
        before: 'Vas a agregar',
        after: 'Agregaste',
        done: 'Dinero agregado',
        direction: 'received' as const,
      };

export function adminCommandOf(operation: AdminOperation): string {
  switch (operation.kind) {
    case 'balance_adjustment':
      return `${adjustmentWords(operation).command} ${formatMoney(withoutSign(operation.requested))}`;
    case 'admin_alias_change':
      return 'Cambiar alias';
    case 'identifier_change':
      return `Cambiar ${operation.next.kind.toUpperCase()}`;
    case 'restriction':
      return `Bloquear ${restrictionCopy[operation.scope].name.toLowerCase()}`;
    case 'restriction_lift':
      return 'Levantar bloqueo';
  }
}

export function adminReceiptTitle(operation: AdminOperation): string {
  switch (operation.kind) {
    case 'balance_adjustment':
      return adjustmentWords(operation).done;
    case 'admin_alias_change':
      return 'Alias actualizado';
    case 'identifier_change':
      return `${operation.next.kind.toUpperCase()} actualizado`;
    case 'restriction':
      return 'Bloqueo aplicado';
    case 'restriction_lift':
      return 'Bloqueo levantado';
  }
}

export function AdminOperationSummary({
  operation,
  stage,
}: {
  readonly operation: AdminOperation;
  readonly stage: Stage;
}) {
  const { holderName, picture } = operation.target;
  const isDone = stage === 'after';
  const isOff = stage === 'off';
  switch (operation.kind) {
    case 'balance_adjustment': {
      const words = adjustmentWords(operation);
      const amount = withoutSign(isDone ? operation.applied : operation.requested);
      return (
        <Summary
          avatar={
            <Avatar picture={picture} direction={words.direction} dimension={size.avatarLarge} />
          }
          verb={isDone ? words.after : words.before}
          amount={formatMoney(amount)}
          spokenAmount={speakMoney(amount)}
          party={`a ${holderName}`}
          isOff={isOff}
        />
      );
    }
    case 'admin_alias_change':
      return (
        <Change
          icon="account"
          verb={isDone ? 'El nuevo alias es' : 'El nuevo alias va a ser'}
          value={operation.nextAlias}
          party={`de ${holderName}`}
          isOff={isOff}
        />
      );
    case 'identifier_change': {
      const { kind, value } = operation.next;
      const name = kind.toUpperCase();
      return (
        <Change
          icon="account"
          verb={isDone ? `El nuevo ${name} es` : `El nuevo ${name} va a ser`}
          value={value}
          spokenValue={identifierFact(name, value).spoken}
          party={`de ${holderName}`}
          isOff={isOff}
        />
      );
    }
    case 'restriction':
    case 'restriction_lift': {
      const isLift = operation.kind === 'restriction_lift';
      const before = isLift ? 'Vas a levantar el bloqueo de' : 'Vas a bloquear';
      const after = isLift ? 'Levantaste el bloqueo de' : 'Bloqueaste';
      return (
        <Change
          icon={isLift ? 'check' : 'lock'}
          verb={isDone ? after : before}
          value={restrictionCopy[operation.scope].name}
          party={`a ${holderName}`}
          isOff={isOff}
        />
      );
    }
  }
}

/** What the change causes besides itself. */
function Consequence({ operation }: { readonly operation: AdminOperation }) {
  switch (operation.kind) {
    case 'balance_adjustment':
      return operation.applied.amountMinor === operation.requested.amountMinor ? null : (
        <Hint title="Tiene menos que eso">La cuenta va a quedar en cero.</Hint>
      );
    case 'admin_alias_change':
      return null;
    case 'identifier_change':
      return operation.current ? (
        <Hint title={`El ${operation.current.kind.toUpperCase()} actual deja de servir`}>
          Nadie más lo va a poder usar, tampoco esta persona.
        </Hint>
      ) : null;
    case 'restriction': {
      const closesSessions = operation.scope === 'login' || operation.scope === 'all';
      return (
        <Hint title={closesSessions ? 'Se va a cerrar su sesión' : 'Puede cortar algo en curso'}>
          Se cancela lo que tenga sin confirmar y quede bloqueado.
        </Hint>
      );
    }
    case 'restriction_lift':
      return null;
  }
}

export function AdminOperationDetails({
  operation,
  now,
  isPending,
  firstFacts,
}: {
  readonly operation: AdminOperation;
  readonly now: number;
  readonly isPending: boolean;
  readonly firstFacts: readonly Fact[];
}) {
  const { format, speak } = usePrivateMoney();
  const { target, reason } = operation;
  const factsOfKind = (): Fact[] => {
    switch (operation.kind) {
      case 'balance_adjustment': {
        const { requested, applied, balanceBefore, balanceAfter } = operation;
        if (isPending) {
          return [
            {
              name: 'Su saldo ahora',
              value: format(balanceBefore),
              spoken: speak(balanceBefore),
            },
            { name: 'Le van a quedar', value: format(balanceAfter), spoken: speak(balanceAfter) },
          ];
        }
        const asked = withoutSign(requested);
        return requested.amountMinor === applied.amountMinor
          ? []
          : [{ name: 'Habías pedido', value: formatMoney(asked), spoken: speakMoney(asked) }];
      }
      case 'admin_alias_change':
        return [{ name: isPending ? 'Alias actual' : 'Antes', value: operation.currentAlias }];
      case 'identifier_change': {
        const { current } = operation;
        const name = isPending ? `${current?.kind.toUpperCase() ?? ''} actual` : 'Antes';
        return current ? [identifierFact(name, current.value)] : [];
      }
      case 'restriction':
      case 'restriction_lift': {
        const { expiresAt } = operation;
        const end = expiresAt === null ? 'Sin fecha' : capitalize(formatMoment(expiresAt, now));
        return [{ name: 'Fecha de fin', value: end }];
      }
    }
  };
  const showsAlias = operation.kind !== 'admin_alias_change' && target.alias !== null;
  return (
    <>
      {isPending ? <Consequence operation={operation} /> : null}
      <Facts
        facts={[
          ...firstFacts,
          { name: 'Usuario', value: target.userId },
          ...(showsAlias ? [{ name: 'Alias', value: target.alias ?? '' }] : []),
          ...factsOfKind(),
          { name: 'Motivo', value: reason },
        ]}
      />
    </>
  );
}
