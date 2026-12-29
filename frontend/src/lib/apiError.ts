import type { AxiosError } from 'axios';

export const getApiErrorMessage = (err: unknown, fallback = 'Request failed'): string => {
  const e = err as AxiosError<any> | any;
  if (e?.code === 'ECONNABORTED' || e?.code === 'ETIMEDOUT') {
    return 'The server is taking longer than expected. Check your connection and try again.';
  }
  if (e?.code === 'ERR_NETWORK') {
    return 'Could not reach the server. Check your connection and try again.';
  }
  const msg =
    e?.response?.data?.message ||
    e?.response?.data?.error ||
    e?.message;

  if (typeof msg === 'string' && msg.trim()) return msg;
  return fallback;
};

