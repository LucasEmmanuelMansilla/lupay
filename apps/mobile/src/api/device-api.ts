import * as SecureStore from 'expo-secure-store';
import { createApi } from './api';

const SESSION_KEY = 'lupay.session';
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

function readBaseUrl(): string {
  const url: unknown = process.env.EXPO_PUBLIC_API_URL;
  if (typeof url !== 'string' || url === '') {
    throw new Error('Falta EXPO_PUBLIC_API_URL. Mirá apps/mobile/.env.example');
  }
  if (!__DEV__ && !url.startsWith('https://')) {
    throw new Error('EXPO_PUBLIC_API_URL tiene que empezar con https:// fuera de desarrollo');
  }
  return url.replace(/\/+$/, '');
}

export const createDeviceApi = () =>
  createApi({
    baseUrl: readBaseUrl(),
    fetch: (url, init) => fetch(url, init),
    storage: {
      read: () => SecureStore.getItemAsync(SESSION_KEY, OPTIONS),
      write: (value) => SecureStore.setItemAsync(SESSION_KEY, value, OPTIONS),
      remove: () => SecureStore.deleteItemAsync(SESSION_KEY, OPTIONS),
    },
  });
