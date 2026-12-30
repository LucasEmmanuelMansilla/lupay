import type { BlockOf } from '@lupay/contracts';
import { formatMoment } from '../ui/format';
import { Notice } from '../ui/notice';
import { describeError, restrictionCopy } from './copy';
import { useBlockEnvironment } from './environment';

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

export function ErrorNotice({ block }: { readonly block: BlockOf<'error_notice'> }) {
  const { title, help } = describeError(block.data.code, block.data.amount);
  return (
    <Notice icon="alert" tone="warning" title={title}>
      {help}
    </Notice>
  );
}
