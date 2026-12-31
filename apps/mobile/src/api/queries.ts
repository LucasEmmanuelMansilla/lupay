import {
  accountResponseSchema,
  balanceResponseSchema,
  billsResponseSchema,
  conversationResponseSchema,
  intentsResponseSchema,
  meResponseSchema,
  movementSchema,
  movementsResponseSchema,
  type ConversationResponse,
} from '@lupay/contracts';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { ApiError, type Api } from './api';

const PAGE = 30;

/** Everything that changes when money moves. It is asked for again after each answer. */
export const WALLET = 'wallet';

const startConversation = (api: Api): Promise<ConversationResponse> =>
  api.post('/v1/conversations', {}, conversationResponseSchema);

export const createQueries = (api: Api) => ({
  me: queryOptions({ queryKey: ['me'], queryFn: () => api.get('/v1/me', meResponseSchema) }),
  /** The one that was open the last time, or a new one. */
  conversation: queryOptions({
    queryKey: ['conversation'],
    // Once open, the screen has the latest version of it.
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async () => {
      try {
        return await api.get('/v1/conversations/latest', conversationResponseSchema);
      } catch (error) {
        if (error instanceof ApiError && error.code === 'CONVERSATION_NOT_FOUND') {
          return startConversation(api);
        }
        throw error;
      }
    },
  }),
  startConversation: () => startConversation(api),
  /** How the operations of a conversation are now. The cards keep what they were at first. */
  intents: (conversationId: string) =>
    queryOptions({
      queryKey: [WALLET, 'intents', conversationId],
      queryFn: () =>
        api.get(
          `/v1/conversations/${encodeURIComponent(conversationId)}/intents`,
          intentsResponseSchema,
        ),
    }),
  balance: queryOptions({
    queryKey: [WALLET, 'balance'],
    queryFn: () => api.get('/v1/balance', balanceResponseSchema),
  }),
  bills: queryOptions({
    queryKey: [WALLET, 'bills'],
    queryFn: () => api.get('/v1/bills', billsResponseSchema),
  }),
  account: queryOptions({
    queryKey: [WALLET, 'account'],
    queryFn: () => api.get('/v1/account', accountResponseSchema),
  }),
  lastMovement: queryOptions({
    queryKey: [WALLET, 'last-movement'],
    queryFn: () => api.get('/v1/movements?limit=1', movementsResponseSchema),
  }),
  movement: (id: string) =>
    queryOptions({
      queryKey: ['movement', id],
      queryFn: () => api.get(`/v1/movements/${encodeURIComponent(id)}`, movementSchema),
    }),
  movementsBefore: (cursor: string) =>
    infiniteQueryOptions({
      queryKey: ['movements', cursor],
      initialPageParam: cursor,
      queryFn: ({ pageParam }) =>
        api.get(
          `/v1/movements?limit=${String(PAGE)}&before=${encodeURIComponent(pageParam)}`,
          movementsResponseSchema,
        ),
      getNextPageParam: ({ next }) => next,
    }),
});
