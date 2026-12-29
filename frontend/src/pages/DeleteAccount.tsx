import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { AlertTriangle, CheckCircle2, Clock3, ShieldCheck } from 'lucide-react';
import { api, withAuth } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

type DeletionStatus = {
  requestId: string;
  status: string;
  requestedAt?: string;
  updatedAt?: string;
  completedAt?: string | null;
};

type SavedStatusAccess = { requestId: string; token: string; status: DeletionStatus };
const STATUS_STORAGE_KEY = 'vrs-account-deletion-status-access';

const readSavedStatus = (): SavedStatusAccess | null => {
  try {
    const value = JSON.parse(sessionStorage.getItem(STATUS_STORAGE_KEY) || 'null') as Partial<SavedStatusAccess> | null;
    return value && typeof value.requestId === 'string' && typeof value.token === 'string' && value.status
      ? value as SavedStatusAccess
      : null;
  } catch {
    return null;
  }
};

const statusLabel = (status: string) => status.replaceAll('_', ' ');

const DeleteAccount = () => {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const logout = useAuthStore((state) => state.logout);
  const [email, setEmail] = useState(user?.email || '');
  const [otp, setOtp] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [savedStatus, setSavedStatus] = useState<SavedStatusAccess | null>(() => readSavedStatus());
  const [statusBusy, setStatusBusy] = useState(false);

  const saveStatusAccess = (data: { requestId?: unknown; statusToken?: unknown; status?: unknown; statusTokenExpiresAt?: unknown; message?: unknown }) => {
    if (typeof data.requestId !== 'string' || typeof data.statusToken !== 'string') {
      setMessage(typeof data.message === 'string' ? data.message : 'If the verified address matches an account, the request can be checked after review.');
      return;
    }
    const state: SavedStatusAccess = {
      requestId: data.requestId,
      token: data.statusToken,
      status: { requestId: data.requestId, status: typeof data.status === 'string' ? data.status : 'requested' },
    };
    try {
      sessionStorage.setItem(STATUS_STORAGE_KEY, JSON.stringify({ ...state, expiresAt: data.statusTokenExpiresAt }));
    } catch {
      // The status can be recovered later by verifying the account email again.
    }
    setSavedStatus(state);
    setMessage(typeof data.message === 'string' ? data.message : 'Your request has been recorded.');
  };

  const requestSignedInAccountDeletion = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!confirmed || !token) return;
    setBusy(true);
    try {
      const response = await api.post('/auth/account-deletion/request', {
        confirm: true,
        channel: Capacitor.isNativePlatform() ? 'app' : 'web',
      }, withAuth(token));
      saveStatusAccess(response.data || {});
      // Remove this device's persisted authenticated session after the verified request is recorded.
      logout();
    } catch (requestError) {
      const responseMessage = (requestError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'We could not submit your request. Please retry or use email verification below.');
    } finally {
      setBusy(false);
    }
  };

  const sendEmailCode = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const response = await api.post('/auth/account-deletion/send-code', { email: email.trim().toLowerCase() });
      setCodeSent(true);
      setMessage(response.data?.message || 'If an account matches, a verification code will be sent.');
    } catch (requestError) {
      const responseMessage = (requestError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'Could not request a verification code. Please try again later.');
    } finally {
      setBusy(false);
    }
  };

  const confirmEmailCode = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!confirmed) return setError('Please confirm that you want to submit a deletion request.');
    setBusy(true);
    try {
      const response = await api.post('/auth/account-deletion/confirm', {
        email: email.trim().toLowerCase(),
        otp: otp.trim(),
        channel: Capacitor.isNativePlatform() ? 'app' : 'web',
      });
      saveStatusAccess(response.data || {});
      if (response.data?.requestId) logout();
      setOtp('');
    } catch (requestError) {
      const responseMessage = (requestError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'The code could not be verified. Request a new code and try again.');
    } finally {
      setBusy(false);
    }
  };

  const refreshStatus = async () => {
    if (!savedStatus) return;
    setStatusBusy(true);
    setError('');
    try {
      const response = await api.get(`/auth/account-deletion/status/${encodeURIComponent(savedStatus.requestId)}`, {
        headers: { Authorization: `DeletionStatus ${savedStatus.token}` },
      });
      const data = response.data?.data as DeletionStatus | undefined;
      if (data) {
        const updated = { ...savedStatus, status: data };
        setSavedStatus(updated);
        setMessage('Request status refreshed.');
      }
    } catch (requestError) {
      const responseMessage = (requestError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'Could not refresh the request status. Verify your email again if this status link has expired.');
    } finally {
      setStatusBusy(false);
    }
  };

  return (
    <main className="phase4-document min-h-screen bg-background px-4 py-10 sm:py-14">
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <p className="font-body text-xs font-bold uppercase tracking-[0.18em] text-brand-gold">Privacy controls</p>
          <h1 className="mt-2 font-heading text-3xl font-bold text-foreground sm:text-4xl">Delete your Vrindavan Sarthi account</h1>
          <p className="mt-3 font-body text-sm leading-6 text-muted-foreground">
            You can submit a request here without signing in. We verify the account email before accepting it. This page is also available from the app profile and website footer.
          </p>
        </header>

        <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
          <h2 className="font-heading text-xl font-semibold text-foreground">What happens after you request deletion</h2>
          <ol className="mt-4 list-decimal space-y-2 pl-5 font-body text-sm leading-6 text-muted-foreground">
            <li>We verify that you control the email address on the account, or use your currently authenticated session.</li>
            <li>A reviewer checks active bookings, pending payments or refunds, partner property ownership, support records, and uploaded documents.</li>
            <li>Account access is blocked when processing begins. After all required data-handling decisions and checks are complete, direct profile, credential, contact, bank, and eligible private document information is removed. A minimal pseudonymous account record and deletion-review record may remain under an owner-approved basis and retention period so historical references and the review trail do not break; existing authentication tokens are rejected.</li>
            <li>Completed booking and support history can be anonymized while preserving operational facts. Payment, ledger, audit, deletion-review, provider, backup, or dispute records are handled only under a documented owner decision; any retained category needs an approved basis and retention period. Unresolved categories keep the request blocked. No fixed processing time is promised here.</li>
          </ol>
          <div className="mt-5 flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 font-body text-sm leading-6 text-foreground">
            <AlertTriangle size={19} className="mt-0.5 shrink-0 text-amber-600" />
            <p>For partner accounts, ownership must be transferred before deletion can complete. Active stays, unresolved payouts, KYC files, and linked records need review. Do not submit a request as a way to cancel a booking or payment; use the booking and support flows for those issues.</p>
          </div>
          <p className="mt-4 font-body text-sm text-muted-foreground">
            See the <Link to="/privacy" className="text-brand-gold underline underline-offset-2">Privacy Policy</Link> for the data categories used by the service. For help, visit <Link to="/contact" className="text-brand-gold underline underline-offset-2">Contact</Link>.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
          <div className="flex items-start gap-3">
            <ShieldCheck size={22} className="mt-0.5 text-brand-green" />
            <div>
              <h2 className="font-heading text-xl font-semibold text-foreground">Submit a deletion request</h2>
              <p className="mt-1 font-body text-sm text-muted-foreground">The request is idempotent. Submitting it records a request for review; it does not immediately erase booking or financial history.</p>
            </div>
          </div>

          {user && token ? (
            <form onSubmit={requestSignedInAccountDeletion} className="mt-5 space-y-4">
              <p className="font-body text-sm text-foreground">Signed in as <strong>{user.email}</strong></p>
              <label className="flex items-start gap-3 font-body text-sm leading-5 text-muted-foreground">
                <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-red-700" />
                <span>I understand that this submits a verified deletion request and that bookings, payments, partner records, or other information may require review before account deletion is completed.</span>
              </label>
              <button disabled={busy || !confirmed} className="min-h-11 rounded-lg bg-destructive px-5 py-2.5 font-body text-sm font-semibold text-destructive-foreground disabled:cursor-not-allowed disabled:opacity-50">
                {busy ? 'Submitting…' : 'Submit account deletion request'}
              </button>
            </form>
          ) : (
            <form onSubmit={codeSent ? confirmEmailCode : sendEmailCode} className="mt-5 space-y-4">
              <div>
                <label htmlFor="deletion-email" className="mb-1.5 block font-body text-sm font-medium text-foreground">Account email</label>
                <input id="deletion-email" type="email" required autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 font-body text-sm text-foreground" />
              </div>
              {codeSent && (
                <div>
                  <label htmlFor="deletion-otp" className="mb-1.5 block font-body text-sm font-medium text-foreground">6-digit email code</label>
                  <input id="deletion-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} className="min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 font-body text-sm text-foreground" />
                </div>
              )}
              <label className="flex items-start gap-3 font-body text-sm leading-5 text-muted-foreground">
                <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-red-700" />
                <span>I understand that this submits a deletion request for review and that associated bookings, payments, partner records, or other linked information may need a documented owner decision before deletion is complete.</span>
              </label>
              <div className="flex flex-wrap gap-3">
                <button disabled={busy || !confirmed || (codeSent && otp.length !== 6)} className="min-h-11 rounded-lg bg-destructive px-5 py-2.5 font-body text-sm font-semibold text-destructive-foreground disabled:cursor-not-allowed disabled:opacity-50">
                  {busy ? 'Please wait…' : codeSent ? 'Verify code and submit request' : 'Send verification code'}
                </button>
                {codeSent && <button type="button" disabled={busy} onClick={() => { setCodeSent(false); setOtp(''); }} className="min-h-11 rounded-lg border border-border px-4 py-2 font-body text-sm">Use a different email</button>}
              </div>
            </form>
          )}
          {error && <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 font-body text-sm text-destructive">{error}</p>}
          {message && <p role="status" className="mt-4 rounded-lg border border-brand-green/30 bg-brand-green/5 p-3 font-body text-sm text-foreground">{message}</p>}
        </section>

        {savedStatus && (
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-7" aria-live="polite">
            <div className="flex items-start gap-3">
              <Clock3 size={22} className="mt-0.5 text-brand-gold" />
              <div className="min-w-0 flex-1">
                <h2 className="font-heading text-xl font-semibold text-foreground">Request status</h2>
                <p className="mt-2 font-body text-sm text-muted-foreground">Reference: <span className="font-mono text-foreground">{savedStatus.requestId}</span></p>
                <p className="mt-1 font-body text-sm capitalize text-foreground">Status: {statusLabel(savedStatus.status.status)}</p>
                {savedStatus.status.requestedAt && <p className="mt-1 font-body text-xs text-muted-foreground">Submitted {new Date(savedStatus.status.requestedAt).toLocaleString()}</p>}
                <button type="button" disabled={statusBusy} onClick={() => void refreshStatus()} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 py-2 font-body text-sm font-medium disabled:opacity-50">
                  <CheckCircle2 size={16} /> {statusBusy ? 'Checking…' : 'Refresh status'}
                </button>
              </div>
            </div>
            <p className="mt-4 font-body text-xs leading-5 text-muted-foreground">Status access is kept only in this browser/app session. If you lose it or the link expires, verify the account email again. Do not share the status link or code.</p>
          </section>
        )}
      </div>
    </main>
  );
};

export default DeleteAccount;
