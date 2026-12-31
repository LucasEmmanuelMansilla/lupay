import type { ServerEvent } from '@lupay/contracts';

/** A phone that loses the network leaves connections behind until they are noticed. */
const MAX_PER_PERSON = 5;

type Listener = {
  readonly receive: (event: ServerEvent) => void;
  /** A newer connection took its place. */
  readonly replaced: () => void;
};

/** Delivers events to the sessions open on this server. With several servers, use LISTEN/NOTIFY. */
export function createEventHub() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    notify: (userId: string, event: ServerEvent): void => {
      listeners.get(userId)?.forEach((listener) => {
        listener.receive(event);
      });
    },
    /** Returns how to stop listening. With too many, the oldest one leaves. */
    subscribe: (userId: string, listener: Listener): (() => void) => {
      const own = listeners.get(userId) ?? new Set();
      const [oldest] = own;
      if (oldest && own.size >= MAX_PER_PERSON) {
        own.delete(oldest);
        oldest.replaced();
      }
      listeners.set(userId, own.add(listener));
      return () => {
        own.delete(listener);
        if (own.size === 0 && listeners.get(userId) === own) {
          listeners.delete(userId);
        }
      };
    },
  };
}
