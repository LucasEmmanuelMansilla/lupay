import type { BlockAction, BlockOf, ConversationResponse, MeResponse } from '@lupay/contracts';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '../api/api-context';
import { createQueries } from '../api/queries';
import { BlockEnvironmentProvider, type BlockEnvironment } from '../blocks/environment';
import { parseBlock } from '../blocks/parse-block';
import { useServerEvents } from '../features/realtime/use-server-events';
import { useConfirmation } from '../features/step-up/use-confirmation';
import { useScreenReader } from '../ui/accessibility-settings';
import { space } from '../ui/theme/tokens';
import { useStable } from '../ui/use-stable';
import { Composer, type ComposerHandle } from './composer';
import { Header } from './header';
import { createAppeared, MessageView } from './message-view';
import { MovementSheet, OlderMovementsSheet } from './movement-sheets';
import { roleKits } from './role-kit';
import { TroubleNotice } from './trouble-notice';
import { useAgent, type AgentMessage } from './use-agent';
import { Working } from './working';

type OpenSheet =
  | { readonly type: 'movement'; readonly id: string }
  | { readonly type: 'older'; readonly cursor: string };

/** How far from the end someone may be and still be following the conversation. */
const FOLLOWING_DISTANCE = 120;

const now = () => Date.now();
const noPhotos = () => null; // Nobody can choose a photo yet.

/** The operations that were shown, by id. What is confirmed comes from here, not from the chat. */
function findIntents(messages: readonly AgentMessage[]) {
  const intents = new Map<string, BlockOf<'intent_confirmation'>['data']>();
  for (const { parts } of messages) {
    for (const part of parts) {
      const block = part.type === 'data-block' ? parseBlock(part.data) : null;
      if (block?.type === 'intent_confirmation') {
        intents.set(block.data.intentId, block.data);
      }
    }
  }
  return intents;
}

export function Conversation({
  role,
  conversation,
  hidesAmounts,
  onToggleAmounts,
  onOpenMenu,
  onReload,
  onStartAgain,
}: {
  readonly role: MeResponse['role'];
  readonly conversation: ConversationResponse;
  readonly hidesAmounts: boolean;
  readonly onToggleAmounts: () => void;
  readonly onOpenMenu: () => void;
  readonly onReload: () => void;
  readonly onStartAgain: () => void;
}) {
  const { Title, Start, chips, hasNews } = roleKits[role];
  const composer = useRef<ComposerHandle>(null);
  const [appeared] = useState(() => createAppeared(conversation.messages));
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const agent = useAgent(conversation, (text) => {
    composer.current?.restore(text);
  });
  const { messages, trouble, runningShortcut, isAnswering, progress } = agent;
  const { send, runShortcut } = agent;
  const confirmation = useConfirmation({ onDone: agent.receive, onTrouble: agent.report });
  const { confirm, cancel, endingOf } = confirmation;
  useServerEvents({ isEnabled: hasNews, onNews: agent.catchUp });
  const intents = useMemo(() => findIntents(messages), [messages]);
  const { data: states } = useQuery({
    ...createQueries(useApi()).intents(conversation.conversationId),
    enabled: intents.size > 0,
  });
  const statusOf = useCallback(
    (id: string) =>
      endingOf(id) ?? states?.intents.find(({ intentId }) => intentId === id)?.status ?? null,
    [endingOf, states],
  );
  const insets = useSafeAreaInsets();
  const hasScreenReader = useScreenReader();
  const list = useRef<FlatList<AgentMessage>>(null);
  const isFollowing = useRef(true);
  const lastScroll = useRef({ offset: 0, hidden: 0 });
  const heights = useRef({ content: 0, visible: 0 });

  const onAction = useStable((action: BlockAction) => {
    switch (action.type) {
      case 'run_shortcut':
        isFollowing.current = true;
        runShortcut(action);
        break;
      case 'suggest_message':
        isFollowing.current = true;
        send(action.message);
        break;
      case 'open_detail':
        setSheet({ type: 'movement', id: action.id });
        break;
      case 'load_more':
        setSheet({ type: 'older', cursor: action.cursor });
        break;
      case 'confirm_intent':
      case 'cancel_intent': {
        const intent = intents.get(action.intentId);
        if (intent) {
          isFollowing.current = true;
          (action.type === 'confirm_intent' ? confirm : cancel)(intent);
        }
        break;
      }
    }
  });
  const onStop = useStable(agent.stop);
  const renderMessage = useCallback(
    ({ item }: { readonly item: AgentMessage }) => (
      <MessageView message={item} appeared={appeared} />
    ),
    [appeared],
  );
  const environment = useMemo<BlockEnvironment>(
    () => ({ now, hidesAmounts, onToggleAmounts, onAction, statusOf, photoOf: noPhotos }),
    [hidesAmounts, onToggleAmounts, onAction, statusOf],
  );
  /** Goes to the end. The list's own `scrollToEnd` falls short: it uses the previous sizes. */
  const goToEnd = () => {
    const { content, visible } = heights.current;
    if (isFollowing.current && visible > 0) {
      list.current?.scrollToOffset({ offset: Math.max(0, content - visible), animated: false });
    }
  };
  const follow = (change: { readonly content?: number; readonly visible?: number }) => {
    heights.current = { ...heights.current, ...change };
    goToEnd();
    // Android may hear about the new size before it draws it, and stop at the previous end.
    requestAnimationFrame(goToEnd);
  };
  const closeSheet = () => {
    setSheet(null);
  };

  return (
    <BlockEnvironmentProvider value={environment}>
      <Header onOpenMenu={onOpenMenu}>
        <Title />
      </Header>
      <KeyboardAvoidingView
        behavior="padding"
        // It measures itself from its parent, which starts below the status bar.
        keyboardVerticalOffset={insets.top}
        style={styles.fill}
      >
        <FlatList
          ref={list}
          style={styles.fill}
          contentContainerStyle={styles.messages}
          keyboardShouldPersistTaps="handled"
          data={messages}
          keyExtractor={({ id }) => id}
          renderItem={renderMessage}
          onScrollBeginDrag={() => {
            isFollowing.current = false;
          }}
          onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
            const offset = contentOffset.y;
            const hidden = contentSize.height - layoutMeasurement.height;
            const last = lastScroll.current;
            if (hidden - offset < FOLLOWING_DISTANCE) {
              isFollowing.current = true;
            } else if (hasScreenReader && offset < last.offset && hidden === last.hidden) {
              // A screen reader goes back without dragging.
              isFollowing.current = false;
            }
            lastScroll.current = { offset, hidden };
          }}
          onContentSizeChange={(_width, content) => {
            follow({ content });
          }}
          onLayout={({ nativeEvent }) => {
            follow({ visible: nativeEvent.layout.height }); // The keyboard makes it shorter.
          }}
          ListEmptyComponent={Start}
          ListFooterComponent={
            <View style={styles.footer}>
              <Working
                isAnswering={isAnswering}
                progress={progress}
                shortcut={runningShortcut}
                last={messages.at(-1)}
              />
              {trouble ? (
                <TroubleNotice
                  trouble={trouble}
                  onReload={onReload}
                  onStartAgain={onStartAgain}
                  onRetryShortcut={() => {
                    if (trouble.shortcut) {
                      runShortcut(trouble.shortcut);
                    }
                  }}
                />
              ) : null}
            </View>
          }
        />
        <Composer
          ref={composer}
          chips={chips}
          isAnswering={isAnswering}
          onStop={onStop}
          onAction={onAction}
        />
      </KeyboardAvoidingView>
      {confirmation.sheet}
      {sheet?.type === 'movement' ? <MovementSheet id={sheet.id} onClose={closeSheet} /> : null}
      {sheet?.type === 'older' ? (
        <OlderMovementsSheet cursor={sheet.cursor} onClose={closeSheet} />
      ) : null}
    </BlockEnvironmentProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  messages: { paddingVertical: space.sm },
  footer: { paddingVertical: space.sm, gap: space.md },
});
