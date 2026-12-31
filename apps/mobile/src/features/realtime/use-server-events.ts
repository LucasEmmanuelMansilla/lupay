import { focusManager } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import { ApiError, type Api } from '../../api/api';
import { useApi } from '../../api/api-context';

/** The server says something at least every 20 seconds, so more than this is a dead connection. */
const SILENCE_MS = 50_000;
const FIRST_WAIT_MS = 1000;
const LONGEST_WAIT_MS = 60_000;

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });

/** Calls `onEvent` with the name of each event until the connection ends. */
async function readEvents(api: Api, signal: AbortSignal, onEvent: (name: string) => void) {
  const connection = new AbortController();
  const close = () => {
    connection.abort();
  };
  signal.addEventListener('abort', close);
  let silence = setTimeout(close, SILENCE_MS);
  try {
    const { body } = await api.send('/v1/events', { signal: connection.signal });
    const reader = body?.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader?.read()) {
      clearTimeout(silence);
      silence = setTimeout(close, SILENCE_MS);
      const lines = (pending + decoder.decode(chunk.value)).split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        // Only the name matters, and it is plain ASCII: the data is asked for again.
        if (line.startsWith('event:')) {
          onEvent(line.slice('event:'.length).trim());
        }
      }
    }
  } finally {
    clearTimeout(silence);
    signal.removeEventListener('abort', close);
    close();
  }
}

async function keepListening(api: Api, signal: AbortSignal, onNews: () => void) {
  let failures = 0;
  while (!signal.aborted) {
    try {
      await readEvents(api, signal, (name) => {
        failures = 0;
        // Anything may have happened before `ready`, while there was no connection.
        if (name !== 'ping') {
          onNews();
        }
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') {
        return; // The app already went back to the sign in screen.
      }
      // Any other failure is a lost connection: it tries again below.
    }
    await wait(Math.min(FIRST_WAIT_MS * 2 ** failures, LONGEST_WAIT_MS), signal);
    failures += 1;
  }
}

/** Tells when the server says that something of this account changed, while the app is in use. */
export function useServerEvents({
  isEnabled,
  onNews,
}: {
  readonly isEnabled: boolean;
  readonly onNews: () => void;
}) {
  const api = useApi();
  const notify = useEffectEvent(onNews);
  useEffect(() => {
    if (!isEnabled) {
      return undefined;
    }
    let connection: AbortController | null = null;
    const stop = () => {
      connection?.abort();
      connection = null;
    };
    const update = () => {
      if (!focusManager.isFocused()) {
        stop();
      } else if (!connection) {
        connection = new AbortController();
        void keepListening(api, connection.signal, () => {
          notify();
        });
      }
    };
    update();
    const unsubscribe = focusManager.subscribe(update);
    return () => {
      unsubscribe();
      stop();
    };
  }, [api, isEnabled]);
}
