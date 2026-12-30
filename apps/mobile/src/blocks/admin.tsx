import type { BlockOf } from '@lupay/contracts';
import { Card } from '../ui/card';
import { TextCommand } from '../ui/command';
import { Facts } from '../ui/facts';
import { capitalize, formatMoment } from '../ui/format';
import { Hint, Notice } from '../ui/notice';
import { Row } from '../ui/row';
import { size } from '../ui/theme/tokens';
import { Avatar } from './avatar';
import { restrictionCopy } from './copy';
import { useBlockEnvironment, usePrivateMoney } from './environment';
import { identifierFact } from './identifier-fact';
import { Summary } from './summary';

function MoreCommand({ title, next }: { readonly title: string; readonly next: string | null }) {
  const { onAction } = useBlockEnvironment();
  return next === null ? null : (
    <TextCommand
      title={title}
      onPress={() => {
        onAction({ type: 'load_more', cursor: next });
      }}
    />
  );
}

export function AdminUser({ block }: { readonly block: BlockOf<'admin_user'> }) {
  const now = useBlockEnvironment().now();
  const { format, speak } = usePrivateMoney();
  const { userId, holderName, alias, identifier, picture, balance, restrictions } = block.data;
  return (
    <Card>
      <Summary
        avatar={<Avatar picture={picture} direction={null} dimension={size.avatarLarge} />}
        verb={`Saldo de ${holderName}`}
        amount={format(balance)}
        spokenAmount={speak(balance)}
      />
      <Facts
        facts={[
          ...(alias ? [{ name: 'Alias', value: alias }] : []),
          ...(identifier ? [identifierFact(identifier.kind.toUpperCase(), identifier.value)] : []),
          { name: 'Usuario', value: userId },
          ...(restrictions.length === 0 ? [{ name: 'Bloqueos', value: 'Ninguno' }] : []),
        ]}
      />
      {restrictions.map(({ id, scope, reason, expiresAt }) => (
        <Hint key={id} title={`Bloqueado: ${restrictionCopy[scope].name.toLowerCase()}`}>
          {`${reason}. ${expiresAt === null ? 'Sin fecha de fin.' : `Termina: ${formatMoment(expiresAt, now)}.`}`}
        </Hint>
      ))}
    </Card>
  );
}

export function AdminUserList({ block }: { readonly block: BlockOf<'admin_user_list'> }) {
  const { onAction } = useBlockEnvironment();
  const { people, next } = block.data;
  if (people.length === 0) {
    return (
      <Notice icon="empty" title="No hay personas que coincidan">
        Probá con otro nombre o alias.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      {people.map(({ userId, holderName, alias, picture, isRestricted }) => {
        const detail = `${alias ?? 'Sin alias'}${isRestricted ? '. Con bloqueos' : ''}`;
        return (
          <Row
            key={userId}
            avatar={<Avatar picture={picture} direction={null} />}
            title={holderName}
            detail={detail}
            isWarning={isRestricted}
            label={`${holderName}. ${detail}`}
            onPress={() => {
              onAction({ type: 'open_detail', id: userId });
            }}
          />
        );
      })}
      <MoreCommand title="Ver más personas" next={next} />
    </Card>
  );
}

const actionNames = {
  alias_change: 'Cambio de alias',
  transfer: 'Envío',
  bill_payment: 'Pago de servicio',
  balance_adjustment: 'Ajuste de saldo',
} as const;
const channelNames = { app: 'la app', agent: 'el agente', system: 'el sistema' } as const;

export function AdminActivity({ block }: { readonly block: BlockOf<'admin_activity'> }) {
  const now = useBlockEnvironment().now();
  const { entries, next } = block.data;
  if (entries.length === 0) {
    return (
      <Notice icon="empty" title="No hay actividad">
        Probá con otra persona u otra fecha.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      {entries.map((entry) => {
        const { action, actorName, targetName, previousValue, newValue } = entry;
        const change = previousValue === null ? newValue : `De ${previousValue} a ${newValue}`;
        const author = `${actorName ?? 'LuPay'}, desde ${channelNames[entry.channel]}`;
        const title = `${actionNames[action]} de ${targetName}`;
        const detail = `${change}\n${author}\n${capitalize(formatMoment(entry.occurredAt, now))}`;
        return <Row key={entry.id} title={title} detail={detail} label={`${title}. ${detail}`} />;
      })}
      <MoreCommand title="Ver actividad anterior" next={next} />
    </Card>
  );
}
