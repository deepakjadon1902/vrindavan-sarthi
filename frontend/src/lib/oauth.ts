import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { startAndroidGoogleOAuth } from '@/lib/androidOAuthV2';
import { startWebsiteGoogleOAuth } from '@/lib/oauthHandoff';

let openingAndroidBrowser = false;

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
