import axios, { type AxiosError, type AxiosRequestConfig } from 'axios';
import { resolveApiBaseUrl } from './apiBaseUrl';
import { isDeviceOffline, reportRequestFailure, reportRequestSuccess } from './networkState';

export const API_BASE_URL = resolveApiBaseUrl(import.meta.env.MODE, import.meta.env.VITE_API_BASE_URL);

const isAbsoluteUrl = (value: string) => /^https?:\/\//i.test(value);

export const BACKEND_ORIGIN = (() => {
  if (!isAbsoluteUrl(API_BASE_URL)) return '';
  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return '';
  }
})();

export const resolveBackendAssetUrl = (value?: string | null): string => {
  const v = String(value || '').trim().replace(/\\/g, '/');
  if (!v) return '';
  if (v.startsWith('//')) return `${window.location.protocol}${v}`;
  if (isAbsoluteUrl(v) || v.startsWith('data:') || v.startsWith('blob:')) return v;
  // Be forgiving if the backend stored a relative uploads path without a leading slash.
  // e.g. "uploads/hotels/x.jpg" -> "/uploads/hotels/x.jpg"
  if (/^uploads[\\/]/i.test(v)) {
    const normalized = `/${v.replace(/\\/g, '/')}`;
    if (BACKEND_ORIGIN) return `${BACKEND_ORIGIN}${normalized}`;
    return normalized;
  }
  if (v.startsWith('/') && BACKEND_ORIGIN) return `${BACKEND_ORIGIN}${v}`;
  return v;
};

export const api = axios.create({
  baseURL: API_BASE_URL,
  // Render's free service can take about a minute to wake on the first Android request.
  timeout: import.meta.env.MODE === 'android' ? 75000 : 30000,
});

type ReadRetryConfig = AxiosRequestConfig & { __vvsReadRetry?: number };
const isReadRequest = (config?: AxiosRequestConfig) => String(config?.method || 'get').toLowerCase() === 'get';
const isRetryableStatus = (status?: number) => !status || [502, 503, 504].includes(status);
const waitBeforeReadRetry = () => new Promise<void>((resolve) => window.setTimeout(resolve, 450));

api.interceptors.response.use(
  async (response) => {
    if (response.status >= 500) {
      reportRequestFailure({ response });
      const config = response.config as ReadRetryConfig;
      if (isReadRequest(config) && isRetryableStatus(response.status) && !config.__vvsReadRetry && !isDeviceOffline()) {
        config.__vvsReadRetry = 1;
        await waitBeforeReadRetry();
        return api.request(config);
      }
    } else {
      reportRequestSuccess();
    }
    return response;
  },
  async (error: AxiosError) => {
    reportRequestFailure(error);
    const config = error.config as ReadRetryConfig | undefined;
    const canRetry = Boolean(
      config &&
      isReadRequest(config) &&
      !config.__vvsReadRetry &&
      !axios.isCancel(error) &&
      isRetryableStatus(error.response?.status) &&
      !isDeviceOffline(),
    );
    if (canRetry && config) {
      config.__vvsReadRetry = 1;
      await waitBeforeReadRetry();
      return api.request(config);
    }
    return Promise.reject(error);
  },
);

export const withAuth = (token?: string | null): AxiosRequestConfig => {
  if (!token) return {};
  return { headers: { Authorization: `Bearer ${token}` } };
};
