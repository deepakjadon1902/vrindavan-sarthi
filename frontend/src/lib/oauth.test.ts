import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  platform: 'android' as string,
  isNative: true,
  browserOpen: vi.fn(),
  startAndroid: vi.fn(),
  startWebsite: vi.fn(),
}));

vi.mock('@capacitor/browser', () => ({ Browser: { open: mocks.browserOpen } }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => mocks.platform, isNativePlatform: () => mocks.isNative },
}));
vi.mock('@/lib/androidOAuthV2', () => ({ startAndroidGoogleOAuth: mocks.startAndroid }));
vi.mock('@/lib/oauthHandoff', () => ({ startWebsiteGoogleOAuth: mocks.startWebsite }));

import { startGoogleSignIn } from './oauth';

describe('Google sign-in routing', () => {
  beforeEach(() => {
    mocks.platform = 'android';
    mocks.isNative = true;
    mocks.browserOpen.mockReset();
    mocks.startAndroid.mockReset().mockResolvedValue(undefined);
    mocks.startWebsite.mockReset().mockResolvedValue(undefined);
  });

  it('uses Android V2 only and never falls back to the legacy browser URL', async () => {
    await startGoogleSignIn('/profile');
    expect(mocks.startAndroid).toHaveBeenCalledWith('/profile', expect.objectContaining({ openBrowser: expect.any(Function) }));
    expect(mocks.startWebsite).not.toHaveBeenCalled();
    expect(mocks.browserOpen).not.toHaveBeenCalled();
  });

  it('keeps website Google sign-in on the existing website handoff', async () => {
    mocks.platform = 'web';
    mocks.isNative = false;
    await startGoogleSignIn('/bookings');
    expect(mocks.startWebsite).toHaveBeenCalledWith('/bookings');
    expect(mocks.startAndroid).not.toHaveBeenCalled();
  });

  it('does not fall back to a token-bearing legacy route on other native platforms', async () => {
    mocks.platform = 'ios';
    mocks.isNative = true;
    await expect(startGoogleSignIn('/')).rejects.toThrow(/unavailable/);
    expect(mocks.startAndroid).not.toHaveBeenCalled();
    expect(mocks.startWebsite).not.toHaveBeenCalled();
    expect(mocks.browserOpen).not.toHaveBeenCalled();
  });
});
