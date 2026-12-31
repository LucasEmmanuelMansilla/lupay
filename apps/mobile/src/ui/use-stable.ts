import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * The same function in every render, that always runs the latest version. For handlers that reach
 * many components: a new one each time would draw all of them again.
 */
export function useStable<Args extends readonly unknown[]>(
  handler: (...args: Args) => void,
): (...args: Args) => void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  return useCallback((...args: Args) => {
    latest.current(...args);
  }, []);
}
