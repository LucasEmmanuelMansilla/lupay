import type { Notification } from '../application/ports.ts';

type Listener = (event: Notification['event']) => void;

/** Delivers events to the sessions open on this server. With several servers, use LISTEN/NOTIFY. */
export function createEventHub() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    notify: ({ userId, event }: Notification): void => {
      listeners.get(userId)?.forEach((listener) => {
        listener(event);
      });
    },
    /** Returns how to stop listening. */
    subscribe: (userId: string, listener: Listener): (() => void) => {
      const own = listeners.get(userId) ?? new Set();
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
