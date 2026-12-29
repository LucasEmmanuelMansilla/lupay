/** Repeats the work until there is nothing left, then waits. Returns how to stop it. */
export function startPolling(options: {
  readonly work: () => Promise<boolean>;
  readonly idleMs: number;
  readonly onError: (error: unknown) => void;
}): () => Promise<void> {
  const stopping = Promise.withResolvers<undefined>();
  let isStopping = false;
  const pause = () => {
    const waiting = Promise.withResolvers<undefined>();
    const timer = setTimeout(() => {
      waiting.resolve(undefined);
    }, options.idleMs);
    return Promise.race([waiting.promise, stopping.promise]).finally(() => {
      clearTimeout(timer);
    });
  };
  const run = async () => {
    while (!isStopping) {
      const didWork = await options.work().catch((error: unknown) => {
        options.onError(error);
        return false;
      });
      if (!didWork) {
        await pause();
      }
    }
  };
  const running = run();
  return () => {
    isStopping = true;
    stopping.resolve(undefined);
    return running;
  };
}
