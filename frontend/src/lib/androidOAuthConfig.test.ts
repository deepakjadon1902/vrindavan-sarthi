import { describe, expect, it } from 'vitest';
import { parseAndroidOAuthCallbackUrl, resolveAndroidOAuthConfig } from './androidOAuthConfig';

describe('Android OAuth App Link configuration', () => {
  it('keeps V2 disabled when the callback or verification opt-in is missing', () => {
    expect(resolveAndroidOAuthConfig('android').enabled).toBe(false);
    expect(resolveAndroidOAuthConfig('android', 'https://login.example.test/oauth/android/callback').reason)
      .toBe('app_link_not_verified');
    expect(resolveAndroidOAuthConfig('production', 'https://login.example.test/oauth/android/callback', true).reason)
      .toBe('not_android');
  });

  it('enables only a configured verified HTTPS DNS callback', () => {
    const resolved = resolveAndroidOAuthConfig(
      'android',
      'https://login.example.test/oauth/android/callback',
      'true'
    );
    expect(resolved).toMatchObject({
      enabled: true,
      hostname: 'login.example.test',
      path: '/oauth/android/callback',
      reason: null,
    });
  });

  it.each([
    'http://login.example.test/oauth/android/callback',
    'https://localhost/oauth/android/callback',
    'https://127.0.0.1/oauth/android/callback',
    'https://login.example.test:8443/oauth/android/callback',
    'https://user:pass@login.example.test/oauth/android/callback',
    'https://login.example.test/',
    'https://login.example.test/oauth/%2f/callback',
    'https://login.example.test/oauth/android/callback?next=/login',
    'https://login.example.test/oauth/android/callback#fragment',
    'not a url',
  ])('rejects unsafe callback configuration: %s', (value) => {
    expect(() => parseAndroidOAuthCallbackUrl(value)).toThrow();
  });

  it('rejects verification opt-in without a callback', () => {
    expect(() => resolveAndroidOAuthConfig('android', undefined, true)).toThrow();
  });
});
