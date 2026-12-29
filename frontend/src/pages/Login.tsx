import { APP_LOGO_URL } from '@/lib/brand';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, KeyRound, ArrowLeft, RotateCcw, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import { toast } from 'sonner';
import templeImg from '@/assets/images/temple-about.jpg';
import PasswordInput from '@/components/shared/PasswordInput';
import { ensureGoogleSignInReady, startGoogleSignIn } from '@/lib/oauth';
import { ANDROID_OAUTH_CONFIG } from '@/lib/androidOAuthRuntimeConfig';

type StaffLoginRole = 'admin' | 'partner';

const hasNativeApkMarker = () => {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem('vrs_native_apk') === '1' || window.localStorage.getItem('vrs_native_apk') === '1';
  } catch {
    return false;
  }
};

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { login, isLoading, logout, isAuthenticated, user } = useAuthStore();
  const settings = useSettingsStore((s) => s.settings);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const roleParam = searchParams.get('role');
  const isStaffLogin = searchParams.get('staff') === '1';
  const isAndroid = Capacitor.getPlatform() === 'android';
  const [openingGoogle, setOpeningGoogle] = useState(false);
  const [isNativeApk, setIsNativeApk] = useState(() => searchParams.get('vrsApk') === '1' || hasNativeApkMarker());
  const [loginRole, setLoginRole] = useState<StaffLoginRole>(roleParam === 'admin' ? 'admin' : 'partner');
  const isPartnerOnlyStaffLogin = isStaffLogin && (roleParam === 'partner' || isNativeApk);

  // Customer OTP vs Password state
  const [customerAuthMode, setCustomerAuthMode] = useState<'otp' | 'password'>('otp');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const { sendLoginOtp, verifyLoginOtp } = useAuthStore();

  // Cooldown countdown
  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setInterval(() => {
      setOtpCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (searchParams.get('vrsApk') !== '1') return;
    setIsNativeApk(true);
    try {
      window.sessionStorage.setItem('vrs_native_apk', '1');
      window.localStorage.setItem('vrs_native_apk', '1');
    } catch {
      // ignore storage restrictions
    }
  }, [searchParams]);

  useEffect(() => {
    if (!isStaffLogin) return;
    if (isPartnerOnlyStaffLogin) {
      setLoginRole('partner');
      return;
    }
    if (roleParam === 'admin' || roleParam === 'partner') setLoginRole(roleParam);
  }, [isPartnerOnlyStaffLogin, isStaffLogin, roleParam]);

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    if (isStaffLogin && user.role === 'admin') {
      navigate('/admin', { replace: true });
      return;
    }
    if (isStaffLogin && user.role === 'partner') {
      navigate('/partner', { replace: true });
      return;
    }
    if (!isStaffLogin && user.role === 'user') {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, isStaffLogin, navigate, user]);

  useEffect(() => {
    const error = searchParams.get('error');
    if (!error) return;
    const message =
      error === 'google_oauth_not_configured'
        ? 'Google sign-in is not configured. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env.'
        : ['google_oauth_unavailable', 'oauth_unavailable', 'android_oauth_unavailable'].includes(error)
          ? 'Google Sign-In is temporarily unavailable. Please try again.'
        : 'Google sign-in could not be completed. Please try again.';
    toast.error(message);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleGoogle = async () => {
    setOpeningGoogle(true);
    try {
      toast.info('Connecting to our secure services. Please wait a moment.');
      await ensureGoogleSignInReady();
      await startGoogleSignIn(isStaffLogin ? '/partner' : '/');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start Google sign-in. Please try again.');
    } finally {
      setOpeningGoogle(false);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      toast.error('Please enter your email address');
      return;
    }
    setIsSendingOtp(true);
    const result = await sendLoginOtp(cleanEmail);
    setIsSendingOtp(false);
    if (result.success) {
      toast.success(result.message || 'Verification code sent to your email');
      setOtpStep('code');
      setOtpCooldown(60);
    } else {
      toast.error(result.error || 'Failed to send verification code');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = otpCode.trim();
    if (!cleanCode || cleanCode.length !== 6) {
      toast.error('Please enter the 6-digit verification code');
      return;
    }
    setIsVerifyingOtp(true);
    const result = await verifyLoginOtp(email.trim(), cleanCode);
    setIsVerifyingOtp(false);
    if (result.success) {
      if (result.linkedBookingsCount && result.linkedBookingsCount > 0) {
        toast.success('Welcome! ' + result.linkedBookingsCount + ' past guest booking(s) linked to your account.');
      } else {
        toast.success('Welcome back, ' + (result.user?.name || 'Devotee') + '!');
      }
      navigate('/', { replace: true });
    } else {
      toast.error(result.error || 'Verification failed. Please check the code.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await login({ email, password });
    if (result.success) {
      const user = useAuthStore.getState().user;
      if (isStaffLogin && loginRole === 'partner' && user?.role !== 'partner') {
        logout();
        toast.error('Please use a partner account to access Partner Login.');
        return;
      }
      if (isStaffLogin && loginRole === 'admin' && user?.role !== 'admin') {
        logout();
        toast.error('Please use an admin account to access Admin Login.');
        return;
      }
      if (user) {
        const displayName =
          user.role === 'partner'
            ? (user.businessName || user.name || 'Partner')
            : (user.name || (user.role === 'admin' ? 'Admin' : 'User'));
        const message =
          user.role === 'admin'
            ? `Welcome back, Admin${displayName && displayName !== 'Admin' ? ` ${displayName}` : ''}!`
            : `Welcome back, ${displayName}!`;
        toast.success(message);
      } else {
        toast.success('Welcome back!');
      }
      if (user?.role === 'partner') {
        navigate('/partner', { replace: true });
      } else if (user?.role === 'admin') {
        navigate('/admin', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } else {
      toast.error(result.error || 'Login failed');
    }
  };

  return (
    <div className="phase4-auth app-viewport grid lg:grid-cols-2" aria-labelledby="auth-heading">
      <div className="hidden lg:flex relative">
        <img src={templeImg} alt="Vrindavan Temple" className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-white/40 flex items-center justify-center">
          <div className="text-center px-8 bg-white/70 backdrop-blur-sm rounded-2xl py-10 border border-border">
            <span className="text-4xl mb-4 block"> </span>
            <h2 className="font-brand text-3xl text-brand-gold mb-2">{settings.siteName}</h2>
            <p className="font-heading italic text-xl text-foreground">{settings.motto}</p>
          </div>
        </div>
      </div>

      <div className="flex min-w-0 w-full justify-center px-4 py-5 sm:p-8 lg:w-full lg:items-center">
        <div className="phase4-auth-card w-full max-w-md p-5 sm:p-8">
          <Link to="/" className="mb-5 inline-flex min-h-11 items-center gap-2 font-body text-sm font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-primary)]">
            <ArrowLeft size={16} aria-hidden="true" /> Back to Braj
          </Link>
          <div className="mb-4 text-center lg:hidden">
            <img src={APP_LOGO_URL} alt={settings.siteName} className="mx-auto size-11 rounded-full border border-brand-gold/30 object-cover" />
            <h2 className="font-brand text-2xl text-brand-gold mt-2">{settings.siteName}</h2>
          </div>

          <h1 id="auth-heading" className="mb-2 font-body text-2xl font-bold text-foreground sm:text-3xl">
            {isStaffLogin ? (loginRole === 'admin' ? 'Admin Login' : 'Partner Login') : 'Welcome Back'}
          </h1>
          <p className="font-body text-muted-foreground mb-4">
            {isStaffLogin
              ? loginRole === 'admin'
                ? 'Sign in to manage the admin panel'
                : 'Sign in to manage your listings and bookings'
              : 'Sign in to continue your booking journey'}
          </p>

          {isStaffLogin && !isPartnerOnlyStaffLogin ? (
          <div className="mb-6 grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-1">
            {([
              ['partner', 'Partner'],
              ['admin', 'Admin'],
            ] as const).map(([role, label]) => (
              <button
                key={role}
                type="button"
                onClick={() => {
                  setLoginRole(role);
                  setSearchParams({ staff: '1', role }, { replace: true });
                }}
                className={`min-h-11 rounded-lg font-body text-sm font-bold transition-colors ${
                  loginRole === role
                    ? 'bg-brand-crimson text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-background hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          ) : isStaffLogin ? (
            <p className="mb-4 rounded-xl border border-brand-gold/30 bg-brand-gold/10 px-4 py-3 font-body text-sm">
              Sign in with your approved partner account.
            </p>
          ) : null}

          {(!isStaffLogin || (isAndroid && loginRole === 'partner' && roleParam !== 'admin')) && (
            <>
              {isAndroid && !ANDROID_OAUTH_CONFIG.enabled ? (
                <div role="status" className="mb-6 rounded-xl border border-brand-gold/30 bg-brand-gold/10 px-4 py-3 font-body text-sm text-muted-foreground">
                  {isStaffLogin ? 'Use your partner password while Google sign-in is unavailable.' : 'Use a one-time code or password while Google sign-in is unavailable.'}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleGoogle}
                    disabled={openingGoogle}
                    className="phase4-google-button flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border py-3 font-body text-sm transition-colors mb-6"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" /></svg>
                    {openingGoogle ? 'Opening Google…' : 'Continue with Google'}
                  </button>

                  <div className="flex items-center gap-4 mb-6">
                    <div className="flex-1 h-px bg-border" />
                    <span className="font-body text-xs text-muted-foreground">OR</span>
                    <div className="flex-1 h-px bg-border" />
                  </div>
                </>
              )}
            </>
          )}

          {isStaffLogin || customerAuthMode === 'password' ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-1" className="font-body text-sm font-medium text-foreground mb-1.5 block">Email</label>
              <input id="login-1" name="login-1" autoComplete="username"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                placeholder="your@email.com"
              />
            </div>
            <div>
              <label htmlFor="login-2" className="font-body text-sm font-medium text-foreground mb-1.5 block">Password</label>
              <PasswordInput id="login-2"
                required
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                placeholder="............."
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              {!isStaffLogin ? (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerAuthMode('otp');
                    setOtpStep('email');
                  }}
                  className="flex min-h-12 items-center gap-1 font-body text-sm text-brand-crimson hover:underline"
                >
                  <Mail className="w-3.5 h-3.5" /> Sign in with One-Time Code
                </button>
              ) : <div />}
              <Link to="/forgot-password" className="inline-flex min-h-12 items-center font-body text-sm text-brand-crimson hover:underline">
                Forgot Password?
              </Link>
            </div>
            <button type="submit" disabled={isLoading} className="btn-crimson w-full py-3.5 rounded-xl text-sm disabled:opacity-50">
              {isLoading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        ) : (
          /* Option A: Customer Email OTP Mode */
          <div className="space-y-5">
            {otpStep === 'email' ? (
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label htmlFor="login-3" className="font-body text-sm font-medium text-foreground mb-1.5 block">Email Address</label>
                  <input id="login-3" name="login-3" autoComplete="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                    placeholder="name@example.com"
                    autoFocus
                  />
                  <p className="mt-1.5 font-body text-xs text-muted-foreground">
                    We will send a 6-digit login code to your email. No password required.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isSendingOtp || !email.trim()}
                  className="btn-crimson w-full py-3.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSendingOtp ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Sending Code...
                    </>
                  ) : (
                    <>
                      <Mail className="w-4 h-4" /> Send Login Code
                    </>
                  )}
                </button>

                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setCustomerAuthMode('password')}
                    className="font-body text-xs text-brand-gold hover:underline inline-flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Or sign in with password
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs">
                  <div>
                    <span className="text-muted-foreground block">Code sent to:</span>
                    <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{email}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpStep('email');
                      setOtpCode('');
                    }}
                    className="text-brand-gold font-semibold hover:underline flex items-center gap-1 text-xs"
                  >
                    <ArrowLeft className="w-3 h-3" /> Change
                  </button>
                </div>

                <div>
                  <label htmlFor="login-4" className="font-body text-sm font-medium text-foreground mb-1.5 block">
                    6-Digit Verification Code
                  </label>
                  <input id="login-4" name="login-4" autoComplete="one-time-code" inputMode="numeric"
                    type="text"
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="w-full text-center tracking-[0.5em] text-xl font-mono font-bold px-4 py-3 rounded-lg border border-border bg-card focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                    autoFocus
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">Expires in 10 minutes</span>
                    {otpCooldown > 0 ? (
                      <span className="text-muted-foreground">Resend in {otpCooldown}s</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSendOtp()}
                        disabled={isSendingOtp}
                        className="text-brand-gold font-semibold hover:underline flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Resend Code
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isVerifyingOtp || otpCode.trim().length !== 6}
                  className="btn-crimson w-full py-3.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isVerifyingOtp ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Verifying...
                    </>
                  ) : (
                    'Verify & Sign In'
                  )}
                </button>

                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setCustomerAuthMode('password')}
                    className="font-body text-xs text-brand-gold hover:underline inline-flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Sign in with password instead
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

          <p className="font-body text-sm text-muted-foreground text-center mt-6">
            {isStaffLogin ? (loginRole === 'partner' ? 'New partner?' : 'Need a partner account?') : `New to ${settings.siteName}?`}{' '}
            <Link to={isStaffLogin ? `/register?role=partner${isNativeApk ? '&vrsApk=1' : ''}` : '/register'} className="text-brand-gold font-semibold hover:underline">
              {isStaffLogin ? 'Register as Partner' : 'Register'}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default Login;
