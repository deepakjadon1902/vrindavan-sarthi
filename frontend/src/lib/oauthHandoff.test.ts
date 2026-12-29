import { beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import {
  clearPendingGoogleOAuth,
  generateGoogleOAuthPkce,
  normalizeOAuthRedirectPath,
  parseAndCleanGoogleOAuthCallback,
  startWebsiteGoogleOAuth,
  storePendingGoogleOAuth,
  takePendingGoogleOAuth,
} from './oauthHandoff';

describe('Google OAuth V2 website handoff', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('creates a verifier and matching S256 challenge using Web Crypto', async () => {
    const cryptoApi = webcrypto as unknown as Crypto;
    const pair = await generateGoogleOAuthPkce(cryptoApi);
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(pair.verifier));
    const bytes = new Uint8Array(digest);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const challenge = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    expect(pair.challenge).toBe(challenge);
  });

  it('stores a short-lived verifier for one callback exchange only', () => {
    storePendingGoogleOAuth('v'.repeat(43), window.sessionStorage, 1000);
    expect(takePendingGoogleOAuth(window.sessionStorage, 2000)).toEqual({ verifier: 'v'.repeat(43), createdAt: 1000 });
    expect(takePendingGoogleOAuth(window.sessionStorage, 2000)).toBeNull();
    storePendingGoogleOAuth('w'.repeat(43), window.sessionStorage, 1000);
    expect(takePendingGoogleOAuth(window.sessionStorage, 1000 + 10 * 60 * 1000 + 1)).toBeNull();
    clearPendingGoogleOAuth(window.sessionStorage);
  });

  it('starts only the V2 web endpoint and keeps the verifier out of the URL', async () => {
    let assigned = '';
    await startWebsiteGoogleOAuth('/bookings?tab=upcoming', {
      baseUrl: '/api',
      origin: 'https://web.example',
      storage: window.sessionStorage,
      cryptoApi: webcrypto as unknown as Crypto,
      assign: (url) => { assigned = url; },
      now: 1234,
    });
    const url = new URL(assigned);
    expect(url.pathname).toBe('/api/auth/google/v2/start');
    expect(url.searchParams.get('client')).toBe('web');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get('redirect_path')).toBe('/bookings?tab=upcoming');
    expect(url.searchParams.get('site_origin')).toBe('https://web.example');
    expect(url.toString()).not.toContain('code_verifier');
    expect(takePendingGoogleOAuth(window.sessionStorage, 1234)?.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('rejects an insecure remote API origin and clears the pending verifier', async () => {
    await expect(startWebsiteGoogleOAuth('/', {
      baseUrl: 'http://api.example/api',
      origin: 'https://web.example',
      storage: window.sessionStorage,
      cryptoApi: webcrypto as unknown as Crypto,
      assign: () => undefined,
      now: 1234,
    })).rejects.toThrow('Secure Google sign-in could not be started.');
    expect(takePendingGoogleOAuth(window.sessionStorage, 1234)).toBeNull();
  });

  it('cleans query and fragment immediately and flags legacy JWT query callbacks', () => {
    const replaceAddress = vi.fn();
    const payload = parseAndCleanGoogleOAuthCallback(
      { pathname: '/auth/google/callback', search: '?token=do-not-use&redirect=%2Fprofile', hash: '#code=one-time-code' },
      replaceAddress
    );
    expect(payload).toEqual({ code: 'one-time-code', error: null, legacyTokenPresent: true });
    expect(replaceAddress).toHaveBeenCalledWith('/auth/google/callback');
  });

  it('allows only internal redirect paths and rejects callback credential parameters', () => {
    expect(normalizeOAuthRedirectPath('/bookings?tab=upcoming')).toBe('/bookings?tab=upcoming');
    expect(normalizeOAuthRedirectPath('https://attacker.example')).toBeNull();
    expect(normalizeOAuthRedirectPath('//attacker.example')).toBeNull();
    expect(normalizeOAuthRedirectPath('/?token=abc')).toBeNull();
  });
});
