import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { api } from '@/lib/api';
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

const ResetPassword = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const token = useMemo(() => String(searchParams.get('token') || '').trim(), [searchParams]);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return toast.error('Reset token missing. Please restart the forgot password flow.');
    if (!newPassword || newPassword.length < 6) return toast.error('Password must be at least 6 characters');
    if (newPassword !== confirmPassword) return toast.error('Passwords do not match');

    setLoading(true);
    try {
      await api.post('/auth/reset-password', { resetToken: token, newPassword });
      toast.success('Password reset successful. Please login with your new password.');
      navigate('/login');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to reset password'));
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
          <img src={APP_LOGO_URL} alt="Vrindavan Sarthi" className="size-11 rounded-full border border-brand-gold/30 object-cover" />
          <div>
            <p className="font-brand text-sm text-brand-gold">Vrindavan Sarthi</p>
            <p className="font-body text-xs text-muted-foreground">Secure account recovery</p>
          </div>
        </div>
        <h1 className="font-body text-2xl font-bold text-foreground">Reset Password</h1>
        <p className="font-body text-sm text-muted-foreground mt-1">Set a new password for your account.</p>

        <form onSubmit={handleReset} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reset-1" className="font-body text-sm font-medium text-foreground mb-1.5 block">New Password</label>
            <input id="reset-1" name="reset-1" autoComplete="new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
              placeholder="Enter new password"
            />
          </div>
          <div>
            <label htmlFor="reset-2" className="font-body text-sm font-medium text-foreground mb-1.5 block">Confirm Password</label>
            <input id="reset-2" name="reset-2" autoComplete="new-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
              placeholder="Confirm new password"
            />
          </div>
          <button type="submit" disabled={loading} className="btn-crimson w-full py-3.5 rounded-xl text-sm disabled:opacity-50">
            {loading ? 'Saving…' : 'Save New Password'}
          </button>
        </form>

        <p className="font-body text-sm text-muted-foreground text-center mt-6">
          <Link to="/login" className="text-brand-gold font-semibold hover:underline">Back to Login</Link>
        </p>
      </div>
    </div>
  );
};

export default ResetPassword;
