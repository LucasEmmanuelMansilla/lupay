import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { ApiError } from '../api/api';
import { ApiProvider } from '../api/api-context';
import { createDeviceApi } from '../api/device-api';
import { useReducedMotion } from '../ui/accessibility-settings';

const MAX_RETRIES = 2;

const createClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // Only what may work the second time: the network, never an answer of the server.
        retry: (count, error) =>
          count < MAX_RETRIES && error instanceof ApiError && error.code === 'NETWORK',
      },
    },
  });

export default function RootLayout() {
  const [api] = useState(createDeviceApi);
  const [queryClient] = useState(createClient);
  useReducedMotion(); // The phone takes a moment to answer: asked here, the first animation knows.

  useEffect(() => {
    void api.session.restore();
    const unsubscribe = api.session.subscribe(() => {
      if (api.session.status() === 'signedOut') {
        queryClient.clear(); // The next person must not see anything of this one.
      }
    });
    const subscription = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
    });
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [api, queryClient]);

  return (
    <ApiProvider value={api}>
      <QueryClientProvider client={queryClient}>
        <Stack screenOptions={{ headerShown: false }} />
      </QueryClientProvider>
    </ApiProvider>
  );
}
