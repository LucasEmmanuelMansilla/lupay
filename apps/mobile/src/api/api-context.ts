import { createContext, use, useSyncExternalStore } from 'react';
import type { Api } from './api';

const ApiContext = createContext<Api | null>(null);

export const ApiProvider = ApiContext;

export function useApi(): Api {
  const api = use(ApiContext);
  if (!api) {
    throw new Error('This screen needs an ApiProvider above it');
  }
  return api;
}

export function useSessionStatus() {
  const { session } = useApi();
  return useSyncExternalStore(session.subscribe, session.status);
}
