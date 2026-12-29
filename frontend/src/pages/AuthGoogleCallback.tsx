import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import { APP_LOGO_URL } from '@/lib/brand';
import { Loader2, ShieldAlert } from 'lucide-react';
import {
  clearPendingGoogleOAuth,
  exchangeWebsiteGoogleOAuth,
  normalizeOAuthRedirectPath,
  parseAndCleanGoogleOAuthCallback,
  takePendingGoogleOAuth,
} from '@/lib/oauthHandoff';

const callbackErrorMessage = (code: string | null) => {
  switch (code) {
    case 'oauth_cancelled': return 'Google sign-in was cancelled.';
    case 'oauth_expired': return 'This Google sign-in attempt expired. Please try again.';
    case 'account_link_required': return 'This email already has an account. Sign in with your existing method; Google linking is not available yet.';
    case 'google_oauth_unavailable':
    case 'oauth_unavailable':
    case 'android_oauth_unavailable': return 'Google Sign-In is temporarily unavailable. Please try again.';
    default: return 'Google sign-in could not be completed. Please try again.';
  }
};

const AuthGoogleCallback = () => {
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let active = true;

    const run = async () => {
      let callback;
      try {
        callback = parseAndCleanGoogleOAuthCallback(window.location, (url) => {
          window.history.replaceState({}, document.title, url);
        });
      } catch {
        clearPendingGoogleOAuth();
        if (active) setError(callbackErrorMessage(null));
        return;
      }

      const pending = takePendingGoogleOAuth();
      if (callback.legacyTokenPresent) {
        clearPendingGoogleOAuth();
        if (active) setError('This callback is not valid for website sign-in. Please start again.');
        return;
      }
      if (callback.error) {
        if (active) setError(callbackErrorMessage(callback.error));
        return;
      }
      if (!callback.code || !pending) {
        if (active) setError(callbackErrorMessage(null));
        return;
      }

      try {
        const result = await exchangeWebsiteGoogleOAuth(callback.code, pending.verifier);
        if (typeof result?.token !== 'string' || !result.token) throw new Error('Invalid handoff response');
        const completed = await useAuthStore.getState().completeOAuth(result.token);
        if (!active) return;
        if (!completed.success) {
          setError(callbackErrorMessage(null));
          return;
        }

        const redirectPath = normalizeOAuthRedirectPath(result.redirectPath);
        if (redirectPath) return navigate(redirectPath, { replace: true });
        const user = useAuthStore.getState().user;
        if (user?.role === 'partner') return navigate('/partner', { replace: true });
        if (user?.role === 'admin') return navigate('/admin', { replace: true });
        return navigate('/', { replace: true });
      } catch {
        if (active) setError(callbackErrorMessage(null));
      }
    };

    void run();
    return () => { active = false; };
  }, [navigate]);

  if (error) {
    return (
      <div className="phase4-auth min-h-screen flex items-center justify-center px-4">
        <div className="phase4-auth-card max-w-md w-full p-6 text-center">
          <ShieldAlert className="mx-auto size-10 text-[var(--color-error)]" aria-hidden="true" />
          <h1 className="mt-4 font-body text-xl font-bold text-foreground">Google login failed</h1>
          <p className="font-body text-sm text-muted-foreground mt-2">{error}</p>
          <button onClick={() => navigate('/login', { replace: true })} className="btn-gold px-6 py-2.5 rounded-xl text-sm mt-6">
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="phase4-auth min-h-screen flex items-center justify-center px-4">
      <div className="phase4-auth-card max-w-md w-full p-6 text-center">
        <img src={APP_LOGO_URL} alt="Vrindavan Sarthi" className="mx-auto size-12 rounded-full border border-brand-gold/30 object-cover" />
        <Loader2 className="mx-auto mt-4 size-6 animate-spin text-[var(--color-primary)]" aria-hidden="true" />
        <h1 className="font-heading text-xl font-semibold text-foreground">Signing you in…</h1>
        <p className="font-body text-sm text-muted-foreground mt-2">Please wait.</p>
      </div>
    </div>
  );
};

export default AuthGoogleCallback;
