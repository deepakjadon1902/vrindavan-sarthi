import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAndroidOAuthStartUrl,
  clearPendingAndroidOAuth,
  generateAndroidOAuthPkce,
  generateAndroidOAuthTransactionId,
  handleAndroidOAuthCallback,
  loadAndroidOAuthSecureStorage,
  parseAndroidOAuthCallback,
  readPendingAndroidOAuth,
  resumePendingAndroidOAuth,
  startAndroidGoogleOAuth,
  writePendingAndroidOAuth,
  type AndroidOAuthConfig,
  type AndroidOAuthSecureStorage,
  type PendingAndroidOAuth,
  PENDING_STORAGE_KEY,
} from './androidOAuthV2';
import { resolveAndroidOAuthConfig } from './androidOAuthConfig';

const cryptoApi = webcrypto as unknown as Crypto;
const config: AndroidOAuthConfig = resolveAndroidOAuthConfig(
  'android',
  'https://login.example.test/oauth/android/callback',
  true
);
const transactionId = 'T'.repeat(43);
const verifier = 'V'.repeat(43);
const handoffCode = 'C'.repeat(43);

class MemorySecureStorage implements AndroidOAuthSecureStorage {
  values = new Map<string, string>();
  async getItem(key: string) { return this.values.get(key) ?? null; }
  async setItem(key: string, value: string) { this.values.set(key, value); }
  async removeItem(key: string) { this.values.delete(key); }
}

const makePending = (overrides: Partial<PendingAndroidOAuth> = {}): PendingAndroidOAuth => ({
  version: 1,
  clientTransactionId: transactionId,
  verifier,
  createdAt: 1000,
  expiresAt: 301000,
  redirectPath: '/profile',
  ...overrides,
});

const callbackUrl = (query = `code=${handoffCode}&client_transaction_id=${transactionId}`) =>
  `https://login.example.test/oauth/android/callback?${query}`;

describe('Android OAuth V2 PKCE and secure transaction storage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('generates a 43-character verifier and its correct S256 challenge', async () => {
    const result = await generateAndroidOAuthPkce(cryptoApi);
    expect(result.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(result.verifier));
    const expected = Buffer.from(digest).toString('base64url');
    expect(result.challenge).toBe(expected);
    expect(result.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('generates the client transaction identifier from cryptographic bytes', () => {
    expect(generateAndroidOAuthTransactionId(cryptoApi)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('saves, retrieves, binds and clears only the matching pending transaction', async () => {
    const storage = new MemorySecureStorage();
    const pending = makePending();
    await writePendingAndroidOAuth(storage, pending);
    expect(JSON.parse(storage.values.get(PENDING_STORAGE_KEY) || '{}')).toEqual(pending);
    expect(await readPendingAndroidOAuth(storage, 2000)).toEqual(pending);
    expect(await clearPendingAndroidOAuth(storage, 'X'.repeat(43))).toBe(false);
    expect(await readPendingAndroidOAuth(storage, 2000)).toEqual(pending);
    expect(await clearPendingAndroidOAuth(storage, transactionId)).toBe(true);
    expect(await readPendingAndroidOAuth(storage, 2000)).toBeNull();
  });

  it('clears expired or malformed secure transactions and treats missing storage as no transaction', async () => {
    const storage = new MemorySecureStorage();
    expect(await readPendingAndroidOAuth(storage, 2000)).toBeNull();
    await writePendingAndroidOAuth(storage, makePending());
    expect(await readPendingAndroidOAuth(storage, 301000)).toBeNull();
    storage.values.set(PENDING_STORAGE_KEY, '{broken');
    expect(await readPendingAndroidOAuth(storage, 2000)).toBeNull();
    expect(storage.values.has(PENDING_STORAGE_KEY)).toBe(false);
  });

  it('never invokes secure storage on a non-Android platform', async () => {
    await expect(loadAndroidOAuthSecureStorage('web')).rejects.toThrow(/unavailable/);
  });

  it('builds the exact Android start contract using an absolute HTTPS API URL', () => {
    const result = new URL(buildAndroidOAuthStartUrl(
      'https://api.example.test/api',
      'S'.repeat(43),
      transactionId,
      '/profile'
    ));
    expect(result.pathname).toBe('/api/auth/google/v2/start');
    expect(result.searchParams.get('client')).toBe('android');
    expect(result.searchParams.get('code_challenge')).toBe('S'.repeat(43));
    expect(result.searchParams.get('code_challenge_method')).toBe('S256');
    expect(result.searchParams.get('client_transaction_id')).toBe(transactionId);
    expect(result.searchParams.get('redirect_path')).toBe('/profile');
    expect(() => buildAndroidOAuthStartUrl('/api', 'S'.repeat(43), transactionId, '/')).toThrow();
    expect(() => buildAndroidOAuthStartUrl('http://api.example.test/api', 'S'.repeat(43), transactionId, '/')).toThrow();
  });

  it('refuses to replace an existing unexpired transaction', async () => {
    const storage = new MemorySecureStorage();
    await writePendingAndroidOAuth(storage, makePending());
    const openBrowser = vi.fn(async () => undefined);
    await expect(startAndroidGoogleOAuth('/', {
      platform: 'android', config, storage, cryptoApi, now: 2000,
      apiBaseUrl: 'https://api.example.test/api', openBrowser,
    })).rejects.toThrow(/already pending/);
    expect(openBrowser).not.toHaveBeenCalled();
  });

  it('does not open legacy or any browser flow when Android App Links are not enabled', async () => {
    const storage = new MemorySecureStorage();
    const openBrowser = vi.fn(async () => undefined);
    const disabled = resolveAndroidOAuthConfig('android');
    await expect(startAndroidGoogleOAuth('/', {
      platform: 'android', config: disabled, storage, cryptoApi,
      apiBaseUrl: 'https://api.example.test/api', openBrowser,
    })).rejects.toThrow(/disabled/);
    expect(openBrowser).not.toHaveBeenCalled();
    expect(storage.values.size).toBe(0);
  });

  it('removes a verifier if opening the authorization browser fails', async () => {
    const storage = new MemorySecureStorage();
    await expect(startAndroidGoogleOAuth('/', {
      platform: 'android', config, storage, cryptoApi, now: 1000,
      apiBaseUrl: 'https://api.example.test/api',
      openBrowser: async () => { throw new Error('native browser unavailable'); },
    })).rejects.toThrow(/could not be opened/);
    expect(storage.values.has(PENDING_STORAGE_KEY)).toBe(false);
  });
});

describe('Android OAuth V2 callback validation and handoff', () => {
  it.each([
    `http://login.example.test/oauth/android/callback?code=${handoffCode}&client_transaction_id=${transactionId}`,
    `https://evil.example.test/oauth/android/callback?code=${handoffCode}&client_transaction_id=${transactionId}`,
    `https://login.example.test/other?code=${handoffCode}&client_transaction_id=${transactionId}`,
    `https://login.example.test:8443/oauth/android/callback?code=${handoffCode}&client_transaction_id=${transactionId}`,
    `https://login.example.test:443/oauth/android/callback?code=${handoffCode}&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?token=jwt&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?access_token=x&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?accessToken=x&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?id_token=x&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?idToken=x&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?jwt=x&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?code=${handoffCode}`,
    `https://login.example.test/oauth/android/callback?code=${handoffCode}&code=${handoffCode}&client_transaction_id=${transactionId}`,
    `https://login.example.test/oauth/android/callback?code=${handoffCode}&client_transaction_id=${transactionId}&extra=1`,
    `https://login.example.test/oauth/android/callback?code=${handoffCode}&client_transaction_id=${transactionId}#`,
  ])('rejects malformed or unsafe callback URLs', (url) => {
    expect(parseAndroidOAuthCallback(url, config)).toBeNull();
  });

  it('accepts only the backend handoff and safe error callback shapes', () => {
    expect(parseAndroidOAuthCallback(callbackUrl(), config)).toEqual({
      kind: 'handoff', code: handoffCode, clientTransactionId: transactionId,
    });
    expect(parseAndroidOAuthCallback(
      callbackUrl(`error=oauth_cancelled&client_transaction_id=${transactionId}`), config
    )).toEqual({ kind: 'error', error: 'oauth_cancelled', clientTransactionId: transactionId });
    expect(parseAndroidOAuthCallback(
      callbackUrl(`error=unknown&client_transaction_id=${transactionId}`), config
    )).toBeNull();
  });

  it('ignores a callback for a different transaction without exchanging or clearing', async () => {
    const storage = new MemorySecureStorage();
    await writePendingAndroidOAuth(storage, makePending());
    const exchange = vi.fn(async () => ({ token: 'never-returned' }));
    const outcome = await handleAndroidOAuthCallback(
      callbackUrl(`code=${handoffCode}&client_transaction_id=${'X'.repeat(43)}`),
      { config, storage, exchange, completeOAuth: async () => ({ success: true }), now: 2000 }
    );
    expect(outcome).toEqual({ status: 'ignored' });
    expect(exchange).not.toHaveBeenCalled();
    expect(await readPendingAndroidOAuth(storage, 2000)).not.toBeNull();
  });

  it('exchanges the client-bound handoff, completes existing auth validation, and clears on success', async () => {
    const storage = new MemorySecureStorage();
    await writePendingAndroidOAuth(storage, makePending());
    const exchange = vi.fn(async () => ({ token: 'JWT_FROM_RESPONSE_BODY', redirectPath: '/bookings' }));
    const completeOAuth = vi.fn(async () => ({ success: true }));
    const outcome = await handleAndroidOAuthCallback(callbackUrl(), {
      config, storage, exchange, completeOAuth, now: 2000,
    });
    expect(exchange).toHaveBeenCalledWith({
      client: 'android', code: handoffCode, client_transaction_id: transactionId, code_verifier: verifier,
    });
    expect(completeOAuth).toHaveBeenCalledWith('JWT_FROM_RESPONSE_BODY');
    expect(outcome).toEqual({ status: 'success', redirectPath: '/profile' });
    expect(await readPendingAndroidOAuth(storage, 2000)).toBeNull();
  });

  it('clears terminal wrong-verifier, expired, replayed and provider error callbacks', async () => {
    const storage = new MemorySecureStorage();
    await writePendingAndroidOAuth(storage, makePending());
    const exchange = vi.fn(async () => { throw { response: { status: 400 } }; });
    const result = await handleAndroidOAuthCallback(callbackUrl(), {
      config, storage, exchange, completeOAuth: async () => ({ success: true }), now: 2000,
    });
    expect(result).toEqual({ status: 'terminal_error' });
    expect(await readPendingAndroidOAuth(storage, 2000)).toBeNull();

    await writePendingAndroidOAuth(storage, makePending({ clientTransactionId: 'R'.repeat(43) }));
    const cancelledId = 'R'.repeat(43);
    const cancellation = await handleAndroidOAuthCallback(
      `https://login.example.test/oauth/android/callback?error=oauth_expired&client_transaction_id=${cancelledId}`,
      { config, storage, exchange: vi.fn(), completeOAuth: async () => ({ success: true }), now: 2000 }
    );
    expect(cancellation).toEqual({ status: 'terminal_error', code: 'oauth_expired' });
    expect(await readPendingAndroidOAuth(storage, 2000)).toBeNull();
  });

  it('retains a handoff after transient network failure and recovers after process restart', async () => {
    const storage = new MemorySecureStorage();
    await writePendingAndroidOAuth(storage, makePending());
    const transient = vi.fn(async () => { throw new Error('network unavailable'); });
    const first = await handleAndroidOAuthCallback(callbackUrl(), {
      config, storage, exchange: transient, completeOAuth: async () => ({ success: true }), now: 2000,
    });
    expect(first).toEqual({ status: 'retryable_error' });
    expect(await readPendingAndroidOAuth(storage, 2000)).toMatchObject({ handoffCode });

    const recovered = await resumePendingAndroidOAuth({
      storage,
      exchange: async (payload) => {
        expect(payload.code).toBe(handoffCode);
        expect(payload.code_verifier).toBe(verifier);
        return { token: 'JWT_AFTER_RETRY', redirectPath: '/profile' };
      },
      completeOAuth: async () => ({ success: true }),
      now: 2000,
    });
    expect(recovered).toEqual({ status: 'success', redirectPath: '/profile' });
    expect(await readPendingAndroidOAuth(storage, 2000)).toBeNull();
  });

  it('retains a late-issued handoff for its backend two-minute lifetime', async () => {
    const storage = new MemorySecureStorage();
    await writePendingAndroidOAuth(storage, makePending());
    const result = await handleAndroidOAuthCallback(callbackUrl(), {
      config,
      storage,
      exchange: async () => { throw new Error('temporary connection failure'); },
      completeOAuth: async () => ({ success: true }),
      now: 300000,
    });
    expect(result).toEqual({ status: 'retryable_error' });
    expect(await readPendingAndroidOAuth(storage, 350000)).toMatchObject({
      handoffCode,
      expiresAt: 420000,
    });
  });

  it('prevents duplicate simultaneous callback exchanges', async () => {
    const storage = new MemorySecureStorage();
    await writePendingAndroidOAuth(storage, makePending());
    let finishExchange!: (value: { token: string }) => void;
    const exchange = vi.fn(() => new Promise<{ token: string }>((resolve) => { finishExchange = resolve; }));
    const options = { config, storage, exchange, completeOAuth: async () => ({ success: true }), now: 2000 };
    const first = handleAndroidOAuthCallback(callbackUrl(), options);
    await vi.waitFor(() => expect(exchange).toHaveBeenCalledTimes(1));
    const second = await handleAndroidOAuthCallback(callbackUrl(), options);
    expect(second).toEqual({ status: 'duplicate' });
    finishExchange({ token: 'JWT_ONCE' });
    expect(await first).toEqual({ status: 'success', redirectPath: '/profile' });
    expect(exchange).toHaveBeenCalledTimes(1);
  });
});
