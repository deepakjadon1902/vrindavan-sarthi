import { useSyncExternalStore } from 'react';

export type NetworkState = 'online' | 'offline' | 'backend_unavailable';

let state: NetworkState = 'online';
let started = false;
const listeners = new Set<() => void>();

const readDeviceState = (): NetworkState => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  return 'online';
};

const publish = (next: NetworkState) => {
  if (state === next) return;
  state = next;
  listeners.forEach((listener) => listener());
};

const onOffline = () => publish('offline');
const onOnline = () => publish('online');

export const startNetworkMonitoring = () => {
  if (started || typeof window === 'undefined') return () => undefined;
  started = true;
  publish(readDeviceState());
  window.addEventListener('offline', onOffline);
  window.addEventListener('online', onOnline);
  return () => {
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('online', onOnline);
    started = false;
  };
};

export const subscribeNetworkState = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getNetworkState = () => state;

export const getServerSnapshot = () => 'online' as NetworkState;

export const useNetworkState = () => useSyncExternalStore(
  subscribeNetworkState,
  getNetworkState,
  getServerSnapshot,
);

export const isDeviceOffline = () => (
  state === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false)
);

export const reportRequestSuccess = () => {
  if (!isDeviceOffline()) publish('online');
};

export const reportRequestFailure = (error: unknown) => {
  if (isDeviceOffline()) {
    publish('offline');
    return;
  }
  const status = (error as { response?: { status?: number } })?.response?.status;
  const code = (error as { code?: string })?.code;
  if (!status || [502, 503, 504].includes(status) || code === 'ERR_NETWORK' || code === 'ECONNABORTED') {
    publish('backend_unavailable');
  }
};

