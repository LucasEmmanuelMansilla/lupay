import type { BlockAction, BlockType, UIBlock } from '@lupay/contracts';
import { memo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Card } from '../ui/card';
import { Button, TextCommand } from '../ui/command';
import { formatMoment } from '../ui/format';
import { Notice } from '../ui/notice';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { size, space } from '../ui/theme/tokens';
import { AccountData } from './account-data';
import { ActivityList } from './activity';
import { AdminActivity, AdminMovementList, AdminUser, AdminUserList } from './admin';
import { activityShortcut, peopleShortcut } from './admin-shortcuts';
import { Balance } from './balance';
import { BillList } from './bill-list';
import { blockCopy, blockShortcuts, describeSearch } from './copy';
import { useBlockEnvironment } from './environment';
import { IntentConfirmation } from './intent-confirmation';
import { Limits } from './limits';
import { MovementDetail, MovementList } from './movements';
import { AccountNotice, ErrorNotice, RestrictionNotice } from './notices';
import { parseBlock } from './parse-block';
import { Receipt } from './receipt';
import { RecipientPicker } from './recipient-picker';

export type BlockViewProps =
  | {
      readonly status: 'loading';
      readonly type: BlockType;
      /** Who or what is being searched. */
      readonly subject?: string | null;
    }
  | { readonly status: 'failed'; readonly type: BlockType }
  /** As it came from the server: it is checked here, before anything is drawn. */
  | { readonly status: 'ready'; readonly block: unknown };

const STALE_AFTER_MS = 10 * 60 * 1000;

/** Data that keeps changing after it was read. A receipt, for example, is always true. */
const LIVE: ReadonlySet<BlockType> = new Set<BlockType>([
  'balance',
  'movement_list',
  'account_data',
  'bill_list',
  'recipient_picker',
  'limits',
  'activity_list',
  'admin_user',
  'admin_user_list',
  'admin_movement_list',
  'admin_activity',
]);

/** The closed registry: a new block without its component does not compile. */
function KnownBlock({ block }: { readonly block: UIBlock }) {
  switch (block.type) {
    case 'balance':
      return <Balance block={block} />;
    case 'movement_list':
      return <MovementList block={block} />;
    case 'movement_detail':
      return <MovementDetail block={block} />;
    case 'account_data':
      return <AccountData block={block} />;
    case 'bill_list':
      return <BillList block={block} />;
    case 'recipient_picker':
      return <RecipientPicker block={block} />;
    case 'intent_confirmation':
      return <IntentConfirmation block={block} />;
    case 'receipt':
      return <Receipt block={block} />;
    case 'limits':
      return <Limits block={block} />;
    case 'activity_list':
      return <ActivityList block={block} />;
    case 'restriction_notice':
      return <RestrictionNotice block={block} />;
    case 'error_notice':
      return <ErrorNotice block={block} />;
    case 'admin_user':
      return <AdminUser block={block} />;
    case 'admin_user_list':
      return <AdminUserList block={block} />;
    case 'admin_activity':
      return <AdminActivity block={block} />;
    case 'admin_movement_list':
      return <AdminMovementList block={block} />;
    case 'account_notice':
      return <AccountNotice block={block} />;
    default:
      return block satisfies never;
  }
}

/** Asks for a block again: without the agent when there is a way, so it works without it. */
function askAgain(type: BlockType): BlockAction {
  const shortcut = blockShortcuts[type];
  return shortcut
    ? { type: 'run_shortcut', shortcut }
    : { type: 'suggest_message', message: blockCopy[type].retry };
}

/** The same, about the same person or search. */
function refresh(block: UIBlock): BlockAction {
  switch (block.type) {
    case 'admin_user':
      return { type: 'run_shortcut', shortcut: 'admin_person', userId: block.data.userId };
    case 'admin_movement_list':
      return {
        type: 'run_shortcut',
        shortcut: 'admin_movements',
        userId: block.data.person.userId,
      };
    case 'admin_user_list':
      return peopleShortcut(block.data.query);
    case 'admin_activity':
      return activityShortcut(block.data.userId);
    default:
      return askAgain(block.type);
  }
}

function Retry({ type }: { readonly type: BlockType }) {
  const { onAction } = useBlockEnvironment();
  return (
    <Button
      variant="tonal"
      title="Pedir de nuevo"
      onPress={() => {
        onAction(askAgain(type));
      }}
    />
  );
}

function Loading({ type, subject }: { readonly type: BlockType; readonly subject: string | null }) {
  const { colors } = useTheme();
  const text = describeSearch(type, subject);
  return (
    <Card>
      <View accessible role="status" aria-busy aria-label={text} style={styles.line}>
        <View style={styles.spinner}>
          <ActivityIndicator color={colors.primary} />
        </View>
        <View style={styles.text}>
          <Text color="soft">{text}</Text>
        </View>
      </View>
    </Card>
  );
}

function StaleLine({ block }: { readonly block: UIBlock }) {
  const { now, onAction } = useBlockEnvironment();
  return (
    <View style={styles.stale}>
      <Text variant="detail" color="soft">{`Datos de ${formatMoment(block.asOf, now())}`}</Text>
      <TextCommand
        title="Actualizar"
        onPress={() => {
          onAction(refresh(block));
        }}
      />
    </View>
  );
}

/** The conversation is drawn again with each word that arrives. What is already there is not. */
export const BlockView = memo(function BlockView(props: BlockViewProps) {
  const { now } = useBlockEnvironment();
  if (props.status !== 'ready') {
    return props.status === 'loading' ? (
      <Loading type={props.type} subject={props.subject ?? null} />
    ) : (
      <Notice
        icon="alert"
        tone="warning"
        title={blockCopy[props.type].failed}
        command={<Retry type={props.type} />}
      />
    );
  }
  const block = parseBlock(props.block);
  if (!block) {
    return (
      <Notice icon="alert" title="Esta versión no puede mostrar esto">
        Actualizá LuPay para verlo. Tu dinero está bien.
      </Notice>
    );
  }
  const isStale = LIVE.has(block.type) && now() - Date.parse(block.asOf) > STALE_AFTER_MS;
  return (
    <View>
      {isStale ? <StaleLine block={block} /> : null}
      <KnownBlock block={block} />
    </View>
  );
});

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flexShrink: 1 }, // With large text, the line has to wrap beside the spinner.
  spinner: { width: size.avatar, height: size.avatar, justifyContent: 'center' },
  stale: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginLeft: space.lg + space.xl,
    marginRight: space.lg,
  },
});
