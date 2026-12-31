import type { BlockOf } from '@lupay/contracts';
import { Facts } from '../ui/facts';
import { formatMoment, splitMoney } from '../ui/format';
import { Notice } from '../ui/notice';
import { describeError, restrictionCopy } from './copy';
import { useBlockEnvironment, usePrivateMoney } from './environment';
import { identifierFact } from './identifier-fact';

export function RestrictionNotice({ block }: { readonly block: BlockOf<'restriction_notice'> }) {
  const now = useBlockEnvironment().now();
  const { scope, expiresAt } = block.data;
  const { title, still } = restrictionCopy[scope];
  if (expiresAt !== null && Date.parse(expiresAt) <= now) {
    return (
      <Notice icon="check" tone="positive" title="Ese bloqueo ya terminó">
        Podés usar tu cuenta como siempre.
      </Notice>
    );
  }
  const end = expiresAt === null ? '' : ` El bloqueo termina: ${formatMoment(expiresAt, now)}.`;
  return <Notice icon="lock" tone="warning" title={title}>{`${still}${end}`}</Notice>;
}

/** LuPay changed something of the account. Why is an internal note that never gets here. */
export function AccountNotice({ block }: { readonly block: BlockOf<'account_notice'> }) {
  const { format, speak } = usePrivateMoney();
  const { data } = block;
  switch (data.kind) {
    case 'alias_change':
      return (
        <Notice
          icon="account"
          tone="primary"
          title="LuPay cambió tu alias"
          command={<Facts facts={[{ name: 'Tu alias ahora', value: data.alias }]} />}
        >
          El anterior ya no recibe dinero.
        </Notice>
      );
    case 'identifier_change': {
      const { kind, value } = data.identifier;
      const name = kind.toUpperCase();
      return (
        <Notice
          icon="account"
          tone="primary"
          title={`LuPay cambió tu ${name}`}
          command={<Facts facts={[identifierFact(`Tu ${name} ahora`, value)]} />}
        >
          El anterior ya no recibe dinero.
        </Notice>
      );
    }
    case 'balance_adjustment': {
      const { isNegative } = splitMoney(data.amount);
      const amount = { ...data.amount, amountMinor: data.amount.amountMinor.replace('-', '') };
      const fact = { name: isNegative ? 'Descuento' : 'Acreditación' };
      return (
        <Notice
          icon={isNegative ? 'alert' : 'check'}
          tone={isNegative ? 'warning' : 'positive'}
          title={isNegative ? 'LuPay te descontó dinero' : 'LuPay te acreditó dinero'}
          command={<Facts facts={[{ ...fact, value: format(amount), spoken: speak(amount) }]} />}
        >
          Figura en tus movimientos como ajuste de saldo.
        </Notice>
      );
    }
    case 'restriction_lift':
      return (
        <Notice icon="check" tone="positive" title="LuPay levantó un bloqueo">
          {`Era de: ${restrictionCopy[data.scope].name.toLowerCase()}.`}
        </Notice>
      );
  }
}

export function ErrorNotice({ block }: { readonly block: BlockOf<'error_notice'> }) {
  const { title, help } = describeError(block.data.code, block.data.amount);
  return (
    <Notice icon="alert" tone="warning" title={title}>
      {help}
    </Notice>
  );
}
