import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api, withAuth } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/apiError';
import { useAuthStore } from '@/store/authStore';
import { hasAdminPermission } from '@/lib/adminPermissions';

type BankReview = {
  _id: string;
  name: string;
  businessName?: string;
  bankDetails: {
    account_holder_name?: string;
    bank_name?: string;
    account_number?: string;
    ifsc_code?: string;
    verificationStatus?: 'pending' | 'verified' | 'unverified';
    updatedAt?: string;
  };
};

const AdminBankVerification = () => {
  const token = useAuthStore((s) => s.token);
  const adminRole = useAuthStore((s) => s.user?.adminRole);
  const canVerify = hasAdminPermission(adminRole, 'verify_partner_bank_details');
  const [items, setItems] = useState<BankReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState('');

  const load = useCallback(async () => {
    if (!token || !hasAdminPermission(adminRole, 'view_partner_bank_details')) return;
    setLoading(true);
    try {
      const res = await api.get('/partner/admin/bank-details', withAuth(token));
      setItems(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err: unknown) {
      setItems([]);
      toast.error(getApiErrorMessage(err, 'Could not load bank details for review'));
    } finally {
      setLoading(false);
    }
  }, [adminRole, token]);

  useEffect(() => { void load(); }, [load]);

  const verify = async (partnerId: string, verified: boolean) => {
    if (!token || !canVerify) return;
    setActiveId(partnerId);
    try {
      await api.put(`/partner/admin/partners/${partnerId}/verify-bank`, { verified }, withAuth(token));
      toast.success(verified ? 'Bank details verified' : 'Bank details marked unverified');
      await load();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Bank verification failed'));
    } finally {
      setActiveId('');
    }
  };

  if (!hasAdminPermission(adminRole, 'view_partner_bank_details')) {
    return <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">You do not have permission to review partner bank details.</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-heading text-2xl font-bold text-foreground">Partner Bank Verification</h2>
          <p className="mt-1 text-sm text-muted-foreground">Bank submissions remain pending until an authorized reviewer verifies them.</p>
        </div>
        <button onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {loading ? <p className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">Loading bank reviews…</p>
        : items.length === 0 ? <p className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">No unverified bank submissions.</p>
          : <div className="space-y-3">{items.map((item) => (
            <section key={item._id} className="rounded-xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="font-semibold text-foreground">{item.businessName || item.name}</h3>
                  <p className="text-xs text-muted-foreground">{item.name}</p>
                </div>
                <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium capitalize text-amber-700">{item.bankDetails?.verificationStatus || 'unverified'}</span>
              </div>
              <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-muted-foreground">Account holder</dt><dd>{item.bankDetails?.account_holder_name || '—'}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Bank</dt><dd>{item.bankDetails?.bank_name || '—'}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Account number</dt><dd className="font-mono">{item.bankDetails?.account_number || '—'}</dd></div>
                <div><dt className="text-xs text-muted-foreground">IFSC</dt><dd className="font-mono">{item.bankDetails?.ifsc_code || '—'}</dd></div>
              </dl>
              {canVerify && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                  <button onClick={() => void verify(item._id, true)} disabled={activeId === item._id} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                    <ShieldCheck size={14} /> Verify account
                  </button>
                </div>
              )}
            </section>
          ))}</div>}
    </div>
  );
};

export default AdminBankVerification;
