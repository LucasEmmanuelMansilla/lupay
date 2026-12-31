import {
  conversationResponseSchema,
  shortcutResponseSchema,
  type ChatMessage,
  type ChatProgress,
  type ConversationResponse,
  type Shortcut,
  type ShortcutSubject,
} from '@lupay/contracts';
import { useChat } from '@ai-sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { DefaultChatTransport, type UIMessage } from 'ai/ui';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { ApiError, type Api } from '../api/api';
import { useApi } from '../api/api-context';
import { WALLET } from '../api/queries';
import { parseBlock } from '../blocks/parse-block';
import { describeArrival } from './arrival';

export type AgentMessage = UIMessage<unknown, { block: unknown; progress: ChatProgress }>;

/** A shortcut, and what it is about. */
type ShortcutCall = { readonly shortcut: Shortcut } & ShortcutSubject;

/** Something went wrong and nothing of it is in the conversation. */
export type Trouble = { readonly code: string; readonly shortcut: ShortcutCall | null };

/** The words arrive faster than anyone reads: drawing them this often leaves the phone free. */
const DRAW_EVERY_MS = 50;

const textOf = (message: AgentMessage | undefined) =>
  (message?.parts ?? []).map((part) => (part.type === 'text' ? part.text : '')).join('');

/** Whether it says that LuPay changed something of the account. */
const isNotice = ({ parts }: ChatMessage) =>
  parts.some((part) => {
    const block = part.type === 'data-block' ? parseBlock(part.data) : null;
    return block?.type === 'account_notice' || block?.type === 'restriction_notice';
  });

/** The id of a message changes when it is saved. The ones of its blocks do not. */
const blockIdsOf = (messages: readonly (AgentMessage | ChatMessage)[]) =>
  new Set(
    messages.flatMap(({ parts }) =>
      parts.flatMap((part) => (part.type === 'data-block' ? [part.id] : [])),
    ),
  );

const createTransport = (api: Api, conversationId: string) =>
  new DefaultChatTransport<AgentMessage>({
    api: '/v1/chat',
    fetch: (_url, init) => api.send('/v1/chat', init ?? {}),
    // The history lives on the server: only what was just written is sent (INV-8).
    prepareSendMessagesRequest: ({ messages }) => ({
      body: { conversationId, text: textOf(messages.at(-1)) },
    }),
  });

/** The conversation with the agent, and the shortcuts that answer without it. */
export function useAgent(
  { conversationId, messages: saved }: ConversationResponse,
  /** Gives back what was written when it did not reach the server. */
  onUnsent: (text: string) => void,
) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [transport] = useState(() => createTransport(api, conversationId));
  const [progress, setProgress] = useState<ChatProgress | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [runningShortcut, setRunningShortcut] = useState<Shortcut | null>(null);
  const lastSent = useRef('');
  const turn = useRef(0);
  const isBusy = useRef(false);
  /** Receipts that came while the agent was writing. They wait, so as not to break its answer. */
  const arrived = useRef<readonly ChatMessage[]>([]);

  /** What is on the screen, for what has to wait for the server before looking at it. */
  const shown = useRef<readonly AgentMessage[]>(saved);

  const refreshWallet = () => {
    void queryClient.invalidateQueries({ queryKey: [WALLET] });
  };

  const chat = useChat<AgentMessage>({
    id: conversationId,
    messages: saved,
    transport,
    throttle: DRAW_EVERY_MS,
    onData: (part) => {
      setProgress(part.type === 'data-progress' ? part.data : null);
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        // The server did not take it, so it is not in the conversation.
        chat.setMessages((messages) =>
          messages.at(-1)?.role === 'user' ? messages.slice(0, -1) : messages,
        );
        onUnsent(lastSent.current);
        setTrouble({ code: error.code, shortcut: null });
      } else {
        setTrouble({ code: 'DISCONNECTED', shortcut: null });
      }
    },
    onFinish: ({ message, isAbort, isError }) => {
      setProgress(null);
      refreshWallet();
      if (!isAbort && !isError) {
        AccessibilityInfo.announceForAccessibility(describeArrival(message));
      }
    },
  });
  const { messages: current } = chat;
  useEffect(() => {
    shown.current = current;
  }, [current]);
  const isAnswering = chat.status === 'submitted' || chat.status === 'streaming';

  async function send(text: string) {
    setTrouble(null);
    await chat.stop();
    setProgress(null);
    lastSent.current = text;
    const current = ++turn.current;
    isBusy.current = true;
    try {
      await chat.sendMessage({ text });
    } finally {
      if (turn.current === current) {
        isBusy.current = false;
        showArrived();
      }
    }
  }

  function showArrived() {
    const messages = arrived.current;
    if (!isBusy.current && messages.length > 0) {
      arrived.current = [];
      chat.setMessages((current) => [...current, ...messages]);
    }
  }

  async function runShortcut(call: ShortcutCall) {
    if (runningShortcut) {
      return;
    }
    setTrouble(null);
    setRunningShortcut(call.shortcut);
    try {
      await chat.stop();
      const { shortcut, userId, query, before } = call;
      const body = { conversationId, shortcut, userId, query, before };
      const { messages } = await api.post('/v1/shortcuts', body, shortcutResponseSchema);
      chat.setMessages((current) => [...current, ...messages]);
      const answer = messages.at(-1);
      if (answer) {
        AccessibilityInfo.announceForAccessibility(describeArrival(answer));
      }
      refreshWallet();
    } catch (error) {
      setTrouble({
        code: error instanceof ApiError ? error.code : 'INTERNAL_ERROR',
        shortcut: call,
      });
    } finally {
      setRunningShortcut(null);
    }
  }

  function receive(messages: readonly ChatMessage[]) {
    arrived.current = [...arrived.current, ...messages];
    showArrived();
    const last = messages.at(-1);
    if (last) {
      AccessibilityInfo.announceForAccessibility(describeArrival(last));
    }
  }

  async function catchUp() {
    refreshWallet();
    try {
      const latest = await api.get('/v1/conversations/latest', conversationResponseSchema);
      const known = blockIdsOf([...shown.current, ...arrived.current]);
      const isNew = (message: ChatMessage) =>
        isNotice(message) && blockIdsOf([message]).isDisjointFrom(known);
      if (latest.conversationId === conversationId) {
        receive(latest.messages.filter(isNew));
      }
    } catch (error) {
      if (!(error instanceof ApiError)) {
        throw error;
      }
      // The notice is saved: it appears with the next event or the next time the app opens.
    }
  }

  return {
    messages: chat.messages,
    isAnswering,
    progress,
    trouble,
    runningShortcut,
    send: (text: string) => {
      void send(text);
    },
    /** Adds what the server left in the conversation outside the chat, like a receipt. */
    receive: (messages: readonly ChatMessage[]) => {
      setTrouble(null);
      receive(messages);
      refreshWallet();
    },
    report: (code: string) => {
      setTrouble({ code, shortcut: null });
      refreshWallet();
    },
    stop: () => {
      void chat.stop();
    },
    runShortcut: (call: ShortcutCall) => {
      void runShortcut(call);
    },
    /** LuPay may have changed something of the account: shows its notice and the new data. */
    catchUp: () => {
      void catchUp();
    },
  };
}
