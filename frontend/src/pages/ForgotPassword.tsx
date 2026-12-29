import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useSettingsStore } from '@/store/settingsStore';
import axios from 'axios';
import { ArrowLeft } from 'lucide-react';
import { APP_LOGO_URL } from '@/lib/brand';

const getApiErrorMessage = (err: unknown, fallback: string) => {
  if (axios.isAxiosError(err)) {
    const data: unknown = err.response?.data;
    const message =
      typeof data === 'object' && data !== null && 'message' in data && typeof (data as { message?: unknown }).message === 'string'
        ? String((data as { message?: unknown }).message)
        : '';
    return message || err.message || fallback;
  }
  return err instanceof Error ? (err.message || fallback) : fallback;
};

const ForgotPassword = () => {
  const settings = useSettingsStore((s) => s.settings);
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [loading, setLoading] = useState(false);

  const normalizedEmail = useMemo(() => email.trim().toLowerCase(), [email]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalizedEmail) return toast.error('Please enter your email');
    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email: normalizedEmail });
      toast.success('OTP sent to your email');
      setStep('otp');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to send OTP'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalizedEmail) return toast.error('Please enter your email');
    if (!otp.trim()) return toast.error('Please enter the OTP');
    setLoading(true);
    try {
      const res = await api.post('/auth/verify-reset-otp', { email: normalizedEmail, otp: otp.trim() });
      const resetToken = res.data?.resetToken;
      if (!resetToken) {
        toast.error('OTP verification failed');
        return;
      }
      toast.success('OTP verified');
      navigate(`/reset-password?token=${encodeURIComponent(resetToken)}`);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Invalid OTP'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="phase4-auth app-viewport flex items-start justify-center px-4 py-5 sm:items-center sm:py-10">
      <div className="phase4-auth-card w-full max-w-md p-5 sm:p-7">
        <Link to="/login" className="mb-6 inline-flex min-h-11 items-center gap-2 font-body text-sm font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-primary)]">
          <ArrowLeft size={16} aria-hidden="true" /> Back to login
        </Link>
        <div className="mb-5 flex items-center gap-3">
          <img src={APP_LOGO_URL} alt={settings.siteName} className="size-11 rounded-full border border-brand-gold/30 object-cover" />
          <div>
            <p className="font-brand text-sm text-brand-gold">{settings.siteName}</p>
            <p className="font-body text-xs text-muted-foreground">Secure account recovery</p>
          </div>
        </div>
        <h1 className="font-body text-2xl font-bold text-foreground">Forgot Password</h1>
        <p className="font-body text-sm text-muted-foreground mt-1">
          {step === 'email'
            ? 'Enter your registered email to receive an OTP.'
            : 'Enter the OTP sent to your email to verify.'}
        </p>

        {step === 'email' ? (
          <form onSubmit={handleSendOtp} className="mt-6 space-y-4">
            <div>
              <label htmlFor="forgot-1" className="font-body text-sm font-medium text-foreground mb-1.5 block">Email</label>
              <input id="forgot-1" name="forgot-1" autoComplete="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                placeholder="your@email.com"
              />
            </div>
            <button type="submit" disabled={loading} className="btn-crimson w-full py-3.5 rounded-xl text-sm disabled:opacity-50">
              {loading ? 'Sending…' : 'Send OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="mt-6 space-y-4">
            <div>
              <label htmlFor="forgot-2" className="font-body text-sm font-medium text-foreground mb-1.5 block">Email</label>
              <input id="forgot-2" name="forgot-2" autoComplete="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                placeholder="your@email.com"
              />
            </div>
            <div>
              <label htmlFor="forgot-3" className="font-body text-sm font-medium text-foreground mb-1.5 block">OTP</label>
              <input id="forgot-3" name="forgot-3" autoComplete="one-time-code"
                inputMode="numeric"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                placeholder="6-digit OTP"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => { setStep('email'); setOtp(''); }}
                className="px-4 py-3 rounded-xl border border-border font-body text-sm hover:bg-muted transition-colors"
              >
                Back
              </button>
              <button type="submit" disabled={loading} className="btn-crimson flex-1 py-3.5 rounded-xl text-sm disabled:opacity-50">
                {loading ? 'Verifying…' : 'Verify OTP'}
              </button>
            </div>
          </form>
        )}

        <p className="font-body text-sm text-muted-foreground text-center mt-6">
          Back to{' '}
          <Link to="/login" className="text-brand-gold font-semibold hover:underline">Login</Link>
          {settings.siteName ? ` • ${settings.siteName}` : ''}
        </p>
      </div>
    </div>
  );
};

export default ForgotPassword;
