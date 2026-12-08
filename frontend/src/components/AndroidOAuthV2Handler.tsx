import { useCallback, useEffect } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getAndroidAuthRevision, useAuthStore } from '@/store/authStore';
import {
  ANDROID_OAUTH_CONFIG,
  exchangeAndroidOAuthHandoff,
  handleAndroidOAuthCallback,
  loadAndroidOAuthSecureStorage,
  resumePendingAndroidOAuth,
} from '@/lib/androidOAuthV2';
import type { AndroidOAuthOutcome } from '@/lib/androidOAuthV2';

const showTerminalError = (code?: string) => {
  if (code === 'account_link_required') {
    toast.error('This Google account is already registered. Sign in with your existing method first.');
  } else if (code === 'partner_account_required') {
    toast.error('Google sign-in requires an approved partner account connected to Google. Use your partner password.');
  } else if (code === 'oauth_cancelled') {
    toast.error('Google sign-in was cancelled.');
  } else if (code === 'oauth_expired') {
    toast.error('Google sign-in expired. Please try again.');
  } else {
    toast.error('Google sign-in could not be completed. Please try again.');
  }
};

const AndroidOAuthV2Handler = () => {
  const navigate = useNavigate();

  const finishOutcome = useCallback((outcome: AndroidOAuthOutcome, reportRetryable = true) => {
    if (outcome.status === 'success') {
      navigate(outcome.redirectPath, { replace: true });
    } else if (outcome.status === 'terminal_error') {
      showTerminalError(outcome.code);
    } else if (outcome.status === 'retryable_error' && reportRetryable) {
      toast.error('Google sign-in could not reach the server. Reopen the app when your connection is available to retry.');
    }
  }, [navigate]);

  const processUrl = useCallback(async (rawUrl: string) => {
    if (Capacitor.getPlatform() !== 'android' || !ANDROID_OAUTH_CONFIG.enabled) return;
    const revision = getAndroidAuthRevision();
    try {
      const storage = await loadAndroidOAuthSecureStorage('android');
      const outcome = await handleAndroidOAuthCallback(rawUrl, {
        config: ANDROID_OAUTH_CONFIG,
        storage,
        exchange: exchangeAndroidOAuthHandoff,
        completeOAuth: (token, user) => useAuthStore.getState().completeOAuth(token, user, revision),
      });
      finishOutcome(outcome);
    } catch {
      toast.error('Google sign-in could not be completed securely. Please try again.');
    }
  }, [finishOutcome]);

  const resumePending = useCallback(async (reportRetryable = false) => {
    if (Capacitor.getPlatform() !== 'android' || !ANDROID_OAUTH_CONFIG.enabled) return;
    const revision = getAndroidAuthRevision();
    try {
      const storage = await loadAndroidOAuthSecureStorage('android');
      const outcome = await resumePendingAndroidOAuth({
        storage,
        exchange: exchangeAndroidOAuthHandoff,
        completeOAuth: (token, user) => useAuthStore.getState().completeOAuth(token, user, revision),
      });
      finishOutcome(outcome, reportRetryable);
    } catch {
      // Secure-storage failures stay fail-closed and are not logged.
    }
  }, [finishOutcome]);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || !ANDROID_OAUTH_CONFIG.enabled) return;

    let active = true;
    const listeners: Array<{ remove: () => Promise<void> }> = [];
    const registerListeners = async () => {
      try {
        const urlListener = await App.addListener('appUrlOpen', ({ url }) => {
          if (active) void processUrl(url);
        });
        listeners.push(urlListener);
        if (!active) {
          await urlListener.remove();
          return;
        }
        const stateListener = await App.addListener('appStateChange', ({ isActive }) => {
          if (active && isActive) void resumePending(false);
        });
        listeners.push(stateListener);
        if (!active) {
          await stateListener.remove();
          return;
        }

        const launch = await App.getLaunchUrl();
        if (active && launch?.url) await processUrl(launch.url);
        if (active) await resumePending(false);
      } catch {
        // A missing native listener must not fall back to the legacy token URL flow.
      }
    };

    void registerListeners();
    return () => {
      active = false;
      listeners.forEach((listener) => void listener.remove().catch(() => undefined));
    };
  }, [processUrl, resumePending]);

  return null;
};

export default AndroidOAuthV2Handler;
