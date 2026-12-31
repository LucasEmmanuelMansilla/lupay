import type { BlockAction, BlockOf } from '@lupay/contracts';
import { View } from 'react-native';
import { Card } from '../ui/card';
import { Facts } from '../ui/facts';
import { capitalize, formatMoment } from '../ui/format';
import { Hint, Notice } from '../ui/notice';
import { Row } from '../ui/row';
import { size } from '../ui/theme/tokens';
import { ActionCommand } from './action-command';
import { actionNames, useChangeText } from './activity';
import { activityShortcut, peopleShortcut } from './admin-shortcuts';
import { Avatar } from './avatar';
import { restrictionCopy } from './copy';
import { useBlockEnvironment, usePrivateMoney } from './environment';
import { identifierFact } from './identifier-fact';
import { OtherMovementRow } from './movements';
import { Summary } from './summary';

const movementsShortcut = (userId: string, before?: string): BlockAction => ({
  type: 'run_shortcut',
  shortcut: 'admin_movements',
  userId,
  ...(before === undefined ? {} : { before }),
});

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
      <View>
        <ActionCommand title="Ver sus movimientos" action={movementsShortcut(userId)} />
        <ActionCommand title="Ver la actividad de su cuenta" action={activityShortcut(userId)} />
      </View>
    </Card>
  );
}

export function AdminUserList({ block }: { readonly block: BlockOf<'admin_user_list'> }) {
  const { onAction } = useBlockEnvironment();
  const { query, people, next } = block.data;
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
              onAction({ type: 'run_shortcut', shortcut: 'admin_person', userId });
            }}
          />
        );
      })}
      {next === null ? null : (
        <ActionCommand title="Ver más personas" action={peopleShortcut(query, next)} />
      )}
    </Card>
  );
}

export function AdminMovementList({ block }: { readonly block: BlockOf<'admin_movement_list'> }) {
  const { person, movements, next } = block.data;
  if (movements.length === 0) {
    return (
      <Notice icon="empty" title={`${person.holderName} no tiene movimientos`}>
        Cuando envíe o reciba dinero, lo vas a ver acá.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      <Row
        avatar={<Avatar picture={person.picture} direction={null} />}
        title={person.holderName}
        detail="Movimientos de su cuenta"
        label={`Movimientos de ${person.holderName}`}
      />
      {movements.map((movement) => (
        <OtherMovementRow key={movement.id} movement={movement} />
      ))}
      {next === null ? null : (
        <ActionCommand
          title="Ver movimientos anteriores"
          action={movementsShortcut(person.userId, next)}
        />
      )}
    </Card>
  );
}

type Entry = BlockOf<'admin_activity'>['data']['entries'][number];

const channelNames = { app: 'la app', agent: 'el agente', system: 'el sistema' } as const;

function ActivityRow({ entry }: { readonly entry: Entry }) {
  const now = useBlockEnvironment().now();
  const describeChange = useChangeText();
  const { action, actorName, channel, targetName, reason } = entry;
  const describe = (isSpoken: boolean) =>
    [
      describeChange(entry, isSpoken),
      reason === null ? '' : `Motivo: ${reason}`,
      `${actorName ?? 'LuPay'}, desde ${channelNames[channel]}`,
      capitalize(formatMoment(entry.occurredAt, now)),
    ].filter((line) => line !== '');
  const title = `${actionNames[action]}: ${targetName}`;
  return (
    <Row
      title={title}
      detail={describe(false).join('\n')}
      label={`${title}. ${describe(true).join('. ')}`}
    />
  );
}

export function AdminActivity({ block }: { readonly block: BlockOf<'admin_activity'> }) {
  const { userId, entries, next } = block.data;
  if (entries.length === 0) {
    return (
      <Notice icon="empty" title="No hay actividad">
        Probá con otra persona u otra fecha.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      {entries.map((entry) => (
        <ActivityRow key={entry.id} entry={entry} />
      ))}
      {next === null ? null : (
        <ActionCommand title="Ver actividad anterior" action={activityShortcut(userId, next)} />
      )}
    </Card>
  );
}
