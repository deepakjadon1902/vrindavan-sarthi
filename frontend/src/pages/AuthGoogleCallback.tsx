import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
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
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="max-w-md w-full bg-card border border-border rounded-2xl p-6 text-center">
          <h1 className="font-heading text-xl font-semibold text-foreground">Google login failed</h1>
          <p className="font-body text-sm text-muted-foreground mt-2">{error}</p>
          <button onClick={() => navigate('/login', { replace: true })} className="btn-gold px-6 py-2.5 rounded-xl text-sm mt-6">
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="max-w-md w-full bg-card border border-border rounded-2xl p-6 text-center">
        <h1 className="font-heading text-xl font-semibold text-foreground">Signing you in…</h1>
        <p className="font-body text-sm text-muted-foreground mt-2">Please wait.</p>
      </div>
    </div>
  );
};

export default AuthGoogleCallback;
