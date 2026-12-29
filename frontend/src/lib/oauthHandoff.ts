import { api, API_BASE_URL } from '@/lib/api';

const PENDING_KEY = 'vvs-google-oauth-v2-pending';
const PENDING_TTL_MS = 10 * 60 * 1000;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

export interface PendingGoogleOAuth {
  verifier: string;
  createdAt: number;
}

export interface GoogleOAuthCallbackPayload {
  code: string | null;
  error: string | null;
  legacyTokenPresent: boolean;
}

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

export const generateGoogleOAuthPkce = async (cryptoApi: Crypto = window.crypto) => {
  if (!cryptoApi?.subtle || !cryptoApi?.getRandomValues) {
    throw new Error('Secure Google sign-in is unavailable in this browser.');
  }
  const random = cryptoApi.getRandomValues(new Uint8Array(32));
  const verifier = toBase64Url(random);
  const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: toBase64Url(new Uint8Array(digest)) };
};

export const clearPendingGoogleOAuth = (storage?: Storage) => {
  try {
    (storage || window.sessionStorage).removeItem(PENDING_KEY);
  } catch {
    // The caller will fail closed if session storage cannot be used.
  }
};

export const storePendingGoogleOAuth = (
  verifier: string,
  storage?: Storage,
  now = Date.now()
) => {
  if (!PKCE_VERIFIER_PATTERN.test(verifier)) throw new Error('Invalid Google sign-in transaction.');
  try {
    (storage || window.sessionStorage).setItem(PENDING_KEY, JSON.stringify({ verifier, createdAt: now }));
  } catch {
    throw new Error('Secure Google sign-in could not be started.');
  }
};

export const takePendingGoogleOAuth = (
  storage?: Storage,
  now = Date.now()
): PendingGoogleOAuth | null => {
  let serialized: string | null = null;
  try {
    const target = storage || window.sessionStorage;
    serialized = target.getItem(PENDING_KEY);
    target.removeItem(PENDING_KEY);
  } catch {
    return null;
  }
  if (!serialized) return null;
  try {
    const pending = JSON.parse(serialized) as Partial<PendingGoogleOAuth>;
    if (
      typeof pending.verifier !== 'string' ||
      !PKCE_VERIFIER_PATTERN.test(pending.verifier) ||
      typeof pending.createdAt !== 'number' ||
      !Number.isFinite(pending.createdAt) ||
      pending.createdAt > now ||
      now - pending.createdAt > PENDING_TTL_MS
    ) return null;
    return { verifier: pending.verifier, createdAt: pending.createdAt };
  } catch {
    return null;
  }
};

export const parseAndCleanGoogleOAuthCallback = (
  location: Pick<Location, 'pathname' | 'search' | 'hash'>,
  replaceAddress: (url: string) => void
): GoogleOAuthCallbackPayload => {
  const search = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.replace(/^#/, ''));
  const payload = {
    code: fragment.get('code'),
    error: fragment.get('error'),
    legacyTokenPresent: search.has('token') || fragment.has('token'),
  };
  // Remove all callback parameters before React performs network requests or
  // renders an error, so a one-time code is not retained in browser history.
  replaceAddress(location.pathname);
  return payload;
};

export const normalizeOAuthRedirectPath = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null;
  const hasUnsafeControlCharacters = Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
  if (value.includes('\\') || value.includes('#') || hasUnsafeControlCharacters || /%(?:2f|5c)/i.test(value)) return null;
  try {
    const parsed = new URL(value, 'https://oauth-redirect.invalid');
    if (parsed.origin !== 'https://oauth-redirect.invalid' || parsed.hash) return null;
    for (const key of ['token', 'code', 'state', 'access_token', 'id_token']) {
      if (new URLSearchParams(parsed.search).has(key)) return null;
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
};

const makeStartUrl = (baseUrl: string, origin: string) => {
  const normalized = baseUrl.replace(/\/+$/, '');
  const url = new URL(`${normalized}/auth/google/v2/start`, origin);
  const localDevelopmentHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && localDevelopmentHost)) ||
    url.username || url.password || url.search || url.hash) {
    throw new Error('Secure Google sign-in is unavailable with this API configuration.');
  }
  return url;
};

export const startWebsiteGoogleOAuth = async (
  redirectPath: string,
  options: {
    baseUrl?: string;
    origin?: string;
    storage?: Storage;
    cryptoApi?: Crypto;
    assign?: (url: string) => void;
    now?: number;
  } = {}
) => {
  const origin = options.origin || window.location.origin;
  const baseUrl = options.baseUrl || API_BASE_URL;
  let storage = options.storage;
  try {
    storage ||= window.sessionStorage;
  } catch {
    throw new Error('Secure Google sign-in could not be started.');
  }
  const { verifier, challenge } = await generateGoogleOAuthPkce(options.cryptoApi || window.crypto);
  storePendingGoogleOAuth(verifier, storage, options.now ?? Date.now());

  try {
    const startUrl = makeStartUrl(baseUrl, origin);
    startUrl.searchParams.set('client', 'web');
    startUrl.searchParams.set('code_challenge', challenge);
    startUrl.searchParams.set('code_challenge_method', 'S256');
    startUrl.searchParams.set('redirect_path', normalizeOAuthRedirectPath(redirectPath) || '/');
    startUrl.searchParams.set('site_origin', new URL(origin).origin);

    (options.assign || ((url) => window.location.assign(url)))(startUrl.toString());
  } catch {
    clearPendingGoogleOAuth(storage);
    throw new Error('Secure Google sign-in could not be started.');
  }
};

export const exchangeWebsiteGoogleOAuth = async (code: string, verifier: string) => {
  const siteOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const response = await api.post('/auth/google/v2/exchange', {
    client: 'web',
    code,
    code_verifier: verifier,
    ...(siteOrigin ? { site_origin: siteOrigin } : {}),
  });
  return response.data;
};
