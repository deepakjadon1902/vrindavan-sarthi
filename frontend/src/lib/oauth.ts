import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { startAndroidGoogleOAuth } from '@/lib/androidOAuthV2';
import { startWebsiteGoogleOAuth } from '@/lib/oauthHandoff';
import { api } from '@/lib/api';

let openingAndroidBrowser = false;

export const ensureGoogleSignInReady = async () => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await api.get('/readiness', {
        timeout: 8_000,
        validateStatus: () => true,
      });
      if (response.status >= 200 && response.status < 300 && response.data?.status === 'ready') return;
      lastError = new Error('Backend is still starting');
    } catch (error) {
      lastError = error;
    }
    if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 1_200));
  }
  throw new Error(lastError ? 'Connecting to our secure services took too long. Please try again.' : 'Google sign-in is temporarily unavailable. Please try again.');
};

export const startGoogleSignIn = async (redirect = '/') => {
  const platform = Capacitor.getPlatform();
  if (platform === 'android') {
    if (openingAndroidBrowser) return;
    openingAndroidBrowser = true;
    try {
      await startAndroidGoogleOAuth(redirect, {
        restartPending: true,
        openBrowser: (url) => Browser.open({ url }),
      });
    } finally {
      openingAndroidBrowser = false;
    }
    return;
  }
  if (Capacitor.isNativePlatform()) {
    throw new Error('Google sign-in is unavailable on this native platform.');
  }
  await startWebsiteGoogleOAuth(redirect);
};
