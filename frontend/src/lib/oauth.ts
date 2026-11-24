import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { startAndroidGoogleOAuth } from '@/lib/androidOAuthV2';
import { startWebsiteGoogleOAuth } from '@/lib/oauthHandoff';

export const startGoogleSignIn = async (redirect = '/') => {
  const platform = Capacitor.getPlatform();
  if (platform === 'android') {
    await startAndroidGoogleOAuth(redirect, { openBrowser: (url) => Browser.open({ url }) });
    return;
  }
  if (Capacitor.isNativePlatform()) {
    throw new Error('Google sign-in is unavailable on this native platform.');
  }
  await startWebsiteGoogleOAuth(redirect);
};
