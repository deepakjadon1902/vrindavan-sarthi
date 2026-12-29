import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { api, API_BASE_URL } from '@/lib/api';
import { ANDROID_OAUTH_CONFIG } from '@/lib/androidOAuthRuntimeConfig';
import { normalizeOAuthRedirectPath } from '@/lib/oauthHandoff';
import type { AndroidOAuthConfig } from '@/lib/androidOAuthConfig';
import { ANDROID_OAUTH_PENDING_KEY, openAndroidOAuthStorage } from '@/lib/androidAuthStorage';

const PENDING_STORAGE_KEY = ANDROID_OAUTH_PENDING_KEY;
const TRANSACTION_TTL_MS = 5 * 60 * 1000;
const HANDOFF_TTL_MS = 2 * 60 * 1000;
const BASE64URL_32_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
const HANDOFF_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CALLBACK_ERRORS = new Set(['oauth_cancelled', 'oauth_expired', 'oauth_failed', 'account_link_required', 'partner_account_required']);
const exchangesInFlight = new Set<string>();

export interface AndroidOAuthSecureStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface PendingAndroidOAuth {
  version: 1;
  clientTransactionId: string;
  verifier: string;
  createdAt: number;
  expiresAt: number;
  redirectPath: string;
  handoffCode?: string;
}

export type AndroidOAuthCallback =
  | { kind: 'handoff'; code: string; clientTransactionId: string }
  | { kind: 'error'; error: string; clientTransactionId: string };

export type AndroidOAuthOutcome =
  | { status: 'ignored' | 'duplicate' | 'pending' }
  | { status: 'retryable_error' }
  | { status: 'terminal_error'; code?: string }
  | { status: 'success'; redirectPath: string };

const safeError = (message: string) => new Error(message);

export const loadAndroidOAuthSecureStorage = async (
  platform = Capacitor.getPlatform()
): Promise<AndroidOAuthSecureStorage> => {
  if (platform !== 'android') {
    throw safeError('Secure Android Google sign-in storage is unavailable on this platform.');
  }
  return openAndroidOAuthStorage();
};

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

export const generateAndroidOAuthPkce = async (cryptoApi: Crypto = globalThis.crypto) => {
  if (!cryptoApi?.subtle || !cryptoApi?.getRandomValues) {
    throw safeError('Secure Android Google sign-in is unavailable on this device.');
  }
  const random = cryptoApi.getRandomValues(new Uint8Array(32));
  const verifier = toBase64Url(random);
  const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: toBase64Url(new Uint8Array(digest)) };
};

export const generateAndroidOAuthTransactionId = (cryptoApi: Crypto = globalThis.crypto): string => {
  if (!cryptoApi?.getRandomValues) {
    throw safeError('Secure Android Google sign-in is unavailable on this device.');
  }
  return toBase64Url(cryptoApi.getRandomValues(new Uint8Array(32)));
};

const parsePending = (serialized: string | null, now: number): PendingAndroidOAuth | null => {
  if (!serialized) return null;
  try {
    const value = JSON.parse(serialized) as Partial<PendingAndroidOAuth>;
    const redirectPath = normalizeOAuthRedirectPath(value.redirectPath);
    if (
      value.version !== 1 ||
      typeof value.clientTransactionId !== 'string' || !BASE64URL_32_PATTERN.test(value.clientTransactionId) ||
      typeof value.verifier !== 'string' || !PKCE_VERIFIER_PATTERN.test(value.verifier) ||
      typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt) || value.createdAt > now ||
      typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt) || value.expiresAt <= now ||
      value.expiresAt <= value.createdAt ||
      value.expiresAt - value.createdAt > TRANSACTION_TTL_MS + (value.handoffCode ? HANDOFF_TTL_MS : 0) ||
      !redirectPath ||
      (value.handoffCode !== undefined && (typeof value.handoffCode !== 'string' || !HANDOFF_CODE_PATTERN.test(value.handoffCode)))
    ) return null;

    return {
      version: 1,
      clientTransactionId: value.clientTransactionId,
      verifier: value.verifier,
      createdAt: value.createdAt,
      expiresAt: value.expiresAt,
      redirectPath,
      ...(value.handoffCode ? { handoffCode: value.handoffCode } : {}),
    };
  } catch {
    return null;
  }
};

export const readPendingAndroidOAuth = async (
  storage: AndroidOAuthSecureStorage,
  now = Date.now()
): Promise<PendingAndroidOAuth | null> => {
  const serialized = await storage.getItem(PENDING_STORAGE_KEY);
  if (!serialized) return null;
  const pending = parsePending(serialized, now);
  if (pending) return pending;
  await storage.removeItem(PENDING_STORAGE_KEY);
  return null;
};

export const writePendingAndroidOAuth = async (
  storage: AndroidOAuthSecureStorage,
  pending: PendingAndroidOAuth
) => {
  if (!BASE64URL_32_PATTERN.test(pending.clientTransactionId) || !PKCE_VERIFIER_PATTERN.test(pending.verifier)) {
    throw safeError('Invalid Android Google sign-in transaction.');
  }
  await storage.setItem(PENDING_STORAGE_KEY, JSON.stringify(pending));
};

export const clearPendingAndroidOAuth = async (
  storage: AndroidOAuthSecureStorage,
  expectedTransactionId?: string
): Promise<boolean> => {
  if (expectedTransactionId) {
    let currentId = '';
    try {
      const current = JSON.parse((await storage.getItem(PENDING_STORAGE_KEY)) || 'null') as Partial<PendingAndroidOAuth> | null;
      currentId = typeof current?.clientTransactionId === 'string' ? current.clientTransactionId : '';
    } catch {
      return false;
    }
    if (currentId !== expectedTransactionId) return false;
  }
  await storage.removeItem(PENDING_STORAGE_KEY);
  return true;
};

export const buildAndroidOAuthStartUrl = (
  apiBaseUrl: string,
  challenge: string,
  clientTransactionId: string,
  redirectPath: string
): string => {
  let base: URL;
  try {
    base = new URL(apiBaseUrl);
  } catch {
    throw safeError('Google sign-in is unavailable with this API configuration.');
  }
  if (
    base.protocol !== 'https:' || base.username || base.password || base.port || base.search || base.hash ||
    base.pathname.replace(/\/+$/, '') !== '/api' ||
    !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
    !BASE64URL_32_PATTERN.test(clientTransactionId)
  ) {
    throw safeError('Google sign-in is unavailable with this API configuration.');
  }

  const start = new URL(`${base.origin}/api/auth/google/v2/start`);
  start.searchParams.set('client', 'android');
  start.searchParams.set('code_challenge', challenge);
  start.searchParams.set('code_challenge_method', 'S256');
  start.searchParams.set('client_transaction_id', clientTransactionId);
  start.searchParams.set('redirect_path', normalizeOAuthRedirectPath(redirectPath) || '/');
  return start.toString();
};

export const startAndroidGoogleOAuth = async (
  redirectPath = '/',
  options: {
    platform?: string;
    config?: AndroidOAuthConfig;
    apiBaseUrl?: string;
    storage?: AndroidOAuthSecureStorage;
    cryptoApi?: Crypto;
    now?: number;
    restartPending?: boolean;
    openBrowser?: (url: string) => Promise<unknown>;
  } = {}
): Promise<void> => {
  const platform = options.platform || Capacitor.getPlatform();
  if (platform !== 'android') {
    throw safeError('Google sign-in is unavailable on this platform.');
  }
  const config = options.config || ANDROID_OAUTH_CONFIG;
  if (!config.enabled || !config.callbackUrl) {
    throw safeError('Android Google sign-in is disabled until its HTTPS App Link is configured and verified.');
  }

  let storage = options.storage;
  if (!storage) {
    try {
      storage = await loadAndroidOAuthSecureStorage(platform);
    } catch {
      throw safeError('Secure Android Google sign-in storage is unavailable. Please try again later.');
    }
  }
  const now = options.now ?? Date.now();
  let existing: PendingAndroidOAuth | null;
  try {
    existing = await readPendingAndroidOAuth(storage, now);
  } catch {
    throw safeError('Secure Android Google sign-in storage is unavailable. Please try again later.');
  }
  if (existing && (!options.restartPending || existing.handoffCode || exchangesInFlight.has(existing.clientTransactionId))) {
    throw safeError('An Android Google sign-in is already pending. Finish it or wait for it to expire before starting another.');
  }

  const cryptoApi = options.cryptoApi || globalThis.crypto;
  const { verifier, challenge } = await generateAndroidOAuthPkce(cryptoApi);
  const clientTransactionId = generateAndroidOAuthTransactionId(cryptoApi);
  const pending: PendingAndroidOAuth = {
    version: 1,
    clientTransactionId,
    verifier,
    createdAt: now,
    expiresAt: now + TRANSACTION_TTL_MS,
    redirectPath: normalizeOAuthRedirectPath(redirectPath) || '/',
  };
  const startUrl = buildAndroidOAuthStartUrl(
    options.apiBaseUrl || API_BASE_URL,
    challenge,
    clientTransactionId,
    pending.redirectPath
  );

  try {
    await writePendingAndroidOAuth(storage, pending);
  } catch {
    throw safeError('Secure Android Google sign-in storage is unavailable. Please try again later.');
  }
  try {
    await (options.openBrowser || (async (url) => Browser.open({ url })))(startUrl);
  } catch {
    await clearPendingAndroidOAuth(storage, clientTransactionId).catch(() => false);
    throw safeError('Google sign-in could not be opened. Please try again.');
  }
};

const isRetryableExchangeError = (error: unknown) => {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === undefined || status === 408 || status === 429 || status >= 500;
};

const exchangePendingLocked = async (
  pending: PendingAndroidOAuth,
  storage: AndroidOAuthSecureStorage,
  dependencies: {
    exchange: (payload: { client: 'android'; code: string; client_transaction_id: string; code_verifier: string }) => Promise<{
      token?: unknown;
      redirectPath?: unknown;
      user?: unknown;
    }>;
    completeOAuth: (token: string, user?: unknown) => Promise<{ success: boolean }>;
    now?: number;
  }
): Promise<AndroidOAuthOutcome> => {
  const transactionId = pending.clientTransactionId;
  let response: { token?: unknown; redirectPath?: unknown; user?: unknown };
  try {
    response = await dependencies.exchange({
      client: 'android',
      code: pending.handoffCode!,
      client_transaction_id: transactionId,
      code_verifier: pending.verifier,
    });
  } catch (error) {
    if (isRetryableExchangeError(error)) return { status: 'retryable_error' };
    await clearPendingAndroidOAuth(storage, transactionId);
    return { status: 'terminal_error' };
  }

  if (typeof response.token !== 'string' || !response.token) {
    await clearPendingAndroidOAuth(storage, transactionId);
    return { status: 'terminal_error' };
  }

  let authResult: { success: boolean };
  try {
    authResult = response.user === undefined
      ? await dependencies.completeOAuth(response.token)
      : await dependencies.completeOAuth(response.token, response.user);
  } catch {
    authResult = { success: false };
  }
  if (!authResult?.success) {
    await clearPendingAndroidOAuth(storage, transactionId);
    return { status: 'terminal_error' };
  }

  await clearPendingAndroidOAuth(storage, transactionId);
  return { status: 'success', redirectPath: pending.redirectPath || '/' };
};

const exchangePending = async (
  pending: PendingAndroidOAuth,
  storage: AndroidOAuthSecureStorage,
  dependencies: Parameters<typeof exchangePendingLocked>[2]
): Promise<AndroidOAuthOutcome> => {
  const transactionId = pending.clientTransactionId;
  if (exchangesInFlight.has(transactionId)) return { status: 'duplicate' };
  exchangesInFlight.add(transactionId);
  try {
    return await exchangePendingLocked(pending, storage, dependencies);
  } finally {
    exchangesInFlight.delete(transactionId);
  }
};

export const parseAndroidOAuthCallback = (
  rawUrl: string,
  config: AndroidOAuthConfig
): AndroidOAuthCallback | null => {
  if (!config.enabled || !config.callbackUrl || !rawUrl) return null;
  const hasUnsafeUrlCharacters = Array.from(rawUrl).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x20 || code === 0x7f;
  });
  if (rawUrl.includes('#') || rawUrl.includes('\\') || hasUnsafeUrlCharacters) return null;
  let url: URL;
  let expected: URL;
  try {
    url = new URL(rawUrl);
    expected = new URL(config.callbackUrl);
  } catch {
    return null;
  }
  const authority = rawUrl.match(/^https:\/\/([^/?#]+)/i)?.[1] || '';
  if (
    url.protocol !== 'https:' || url.origin !== expected.origin || url.hostname !== expected.hostname ||
    url.port || url.username || url.password || url.pathname !== expected.pathname || url.hash ||
    authority.includes(':') || authority.includes('@') ||
    /%(?:2f|5c)/i.test(url.pathname)
  ) return null;

  const keys = Array.from(url.searchParams.keys());
  if (keys.some((key) => ['token', 'jwt', 'accesstoken', 'idtoken', 'refreshtoken'].includes(key.toLowerCase().replace(/[^a-z]/g, '')))) return null;
  const transactionIds = url.searchParams.getAll('client_transaction_id');
  if (transactionIds.length !== 1 || !BASE64URL_32_PATTERN.test(transactionIds[0])) return null;
  if (keys.length !== new Set(keys).size) return null;

  const codes = url.searchParams.getAll('code');
  const errors = url.searchParams.getAll('error');
  if (codes.length === 1 && errors.length === 0 && keys.length === 2 && HANDOFF_CODE_PATTERN.test(codes[0])) {
    return { kind: 'handoff', code: codes[0], clientTransactionId: transactionIds[0] };
  }
  if (errors.length === 1 && codes.length === 0 && keys.length === 2 && CALLBACK_ERRORS.has(errors[0])) {
    return { kind: 'error', error: errors[0], clientTransactionId: transactionIds[0] };
  }
  return null;
};

export const handleAndroidOAuthCallback = async (
  rawUrl: string,
  options: {
    config: AndroidOAuthConfig;
    storage: AndroidOAuthSecureStorage;
    exchange: Parameters<typeof exchangePending>[2]['exchange'];
    completeOAuth: Parameters<typeof exchangePending>[2]['completeOAuth'];
    now?: number;
  }
): Promise<AndroidOAuthOutcome> => {
  const callback = parseAndroidOAuthCallback(rawUrl, options.config);
  if (!callback) return { status: 'ignored' };
  const transactionId = callback.clientTransactionId;
  if (exchangesInFlight.has(transactionId)) return { status: 'duplicate' };
  exchangesInFlight.add(transactionId);
  try {
    const pending = await readPendingAndroidOAuth(options.storage, options.now ?? Date.now());
    if (!pending || pending.clientTransactionId !== transactionId) return { status: 'ignored' };

    if (callback.kind === 'error') {
      if (pending.handoffCode) return { status: 'ignored' };
      await clearPendingAndroidOAuth(options.storage, transactionId);
      return { status: 'terminal_error', code: callback.error };
    }

    if (pending.handoffCode && pending.handoffCode !== callback.code) return { status: 'ignored' };
    const now = options.now ?? Date.now();
    const pendingWithCode = pending.handoffCode
      ? pending
      : { ...pending, handoffCode: callback.code, expiresAt: now + HANDOFF_TTL_MS };
    if (!pending.handoffCode) await writePendingAndroidOAuth(options.storage, pendingWithCode);
    return await exchangePendingLocked(pendingWithCode, options.storage, options);
  } finally {
    exchangesInFlight.delete(transactionId);
  }
};

export const resumePendingAndroidOAuth = async (options: {
  storage: AndroidOAuthSecureStorage;
  exchange: Parameters<typeof exchangePending>[2]['exchange'];
  completeOAuth: Parameters<typeof exchangePending>[2]['completeOAuth'];
  now?: number;
}): Promise<AndroidOAuthOutcome> => {
  const pending = await readPendingAndroidOAuth(options.storage, options.now ?? Date.now());
  if (!pending) return { status: 'ignored' };
  if (!pending.handoffCode) return { status: 'pending' };
  return exchangePending(pending, options.storage, options);
};

export const exchangeAndroidOAuthHandoff = async (
  payload: { client: 'android'; code: string; client_transaction_id: string; code_verifier: string }
) => {
  const response = await api.post('/auth/google/v2/exchange', payload);
  return response.data;
};

export { ANDROID_OAUTH_CONFIG, PENDING_STORAGE_KEY, TRANSACTION_TTL_MS };
