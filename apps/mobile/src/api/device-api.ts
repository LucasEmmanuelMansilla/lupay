import * as SecureStore from 'expo-secure-store';
import { createApi } from './api';
import { parseBaseUrl } from './base-url';

const SESSION_KEY = 'lupay.session';
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const createDeviceApi = () =>
  createApi({
    baseUrl: parseBaseUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__),
    fetch: (url, init) => fetch(url, init),
    storage: {
      read: () => SecureStore.getItemAsync(SESSION_KEY, OPTIONS),
      write: (value) => SecureStore.setItemAsync(SESSION_KEY, value, OPTIONS),
      remove: () => SecureStore.deleteItemAsync(SESSION_KEY, OPTIONS),
    },
  });
