import type { BlockAction, ConversationResponse } from '@lupay/contracts';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlockEnvironmentProvider, type BlockEnvironment } from '../blocks/environment';
import { useScreenReader } from '../ui/accessibility-settings';
import { space } from '../ui/theme/tokens';
import { Composer } from './composer';
import { Header } from './header';
import { MessageView } from './message-view';
import { MovementSheet, OlderMovementsSheet } from './movement-sheets';
import { StartingPoints } from './starting-points';
import { TroubleNotice } from './trouble-notice';
import { useAgent, type AgentMessage } from './use-agent';
import { Working } from './working';

type OpenSheet =
  | { readonly type: 'movement'; readonly id: string }
  | { readonly type: 'older'; readonly cursor: string };

/** How far from the end someone may be and still be following the conversation. */
const FOLLOWING_DISTANCE = 120;

const now = () => Date.now();
const noPhotos = () => null; // People choose their photo in M5.

export function Conversation({
  conversation,
  hidesAmounts,
  onToggleAmounts,
  onOpenMenu,
  onReload,
  onStartAgain,
}: {
  readonly conversation: ConversationResponse;
  readonly hidesAmounts: boolean;
  readonly onToggleAmounts: () => void;
  readonly onOpenMenu: () => void;
  readonly onReload: () => void;
  readonly onStartAgain: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const agent = useAgent(conversation, (text) => {
    setDraft((current) => current || text);
  });
  const { messages, trouble, runningShortcut, isAnswering, progress } = agent;
  const { send, runShortcut } = agent;
  const insets = useSafeAreaInsets();
  const hasScreenReader = useScreenReader();
  const list = useRef<FlatList<AgentMessage>>(null);
  const isFollowing = useRef(true);
  const lastScroll = useRef({ offset: 0, hidden: 0 });
  const heights = useRef({ content: 0, visible: 0 });

  const onAction = useCallback(
    (action: BlockAction) => {
      switch (action.type) {
        case 'run_shortcut':
          isFollowing.current = true;
          runShortcut(action.shortcut);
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
        case 'cancel_intent':
          break; // Nothing creates an intent until M5.
      }
    },
    [runShortcut, send],
  );
  const environment = useMemo<BlockEnvironment>(
    () => ({ now, hidesAmounts, onToggleAmounts, onAction, photoOf: noPhotos }),
    [hidesAmounts, onToggleAmounts, onAction],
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
      <Header onOpenMenu={onOpenMenu} />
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
          renderItem={({ item }) => <MessageView message={item} />}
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
          ListEmptyComponent={StartingPoints}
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
          draft={draft}
          isAnswering={isAnswering}
          onChangeDraft={setDraft}
          onStop={agent.stop}
          onShortcut={(shortcut) => {
            onAction({ type: 'run_shortcut', shortcut });
          }}
          onSend={(text) => {
            setDraft('');
            onAction({ type: 'suggest_message', message: text });
          }}
        />
      </KeyboardAvoidingView>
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
