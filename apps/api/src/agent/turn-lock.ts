/**
 * One answer at a time for each person. Whoever comes second waits for the first one, which is
 * usually ending because it was just stopped; a third one is turned away. Kept in memory: there is
 * only one server (D-24).
 */
export function createTurnLock() {
  const turns = new Map<string, { readonly end: Promise<void>; readonly waiting: number }>();
  return {
    /** Returns how to leave the turn, or null when there is already someone waiting. */
    async enter(key: string): Promise<(() => void) | null> {
      const current = turns.get(key);
      if (current && current.waiting > 0) {
        return null;
      }
      const { promise: end, resolve: leave } = Promise.withResolvers<undefined>();
      const own = { end: end.then(() => undefined), waiting: 0 };
      if (current) {
        turns.set(key, { ...own, waiting: 1 });
        await current.end;
      }
      turns.set(key, own);
      return () => {
        if (turns.get(key) === own) {
          turns.delete(key);
        }
        leave(undefined);
      };
    },
  };
}
