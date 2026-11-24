import { useEffect, useMemo, useState } from 'react';
import { Download, Landmark, Search } from 'lucide-react';
import { toast } from 'sonner';
import { api, withAuth } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { getApiErrorMessage } from '@/lib/apiError';
import RecordPagination, { useRecordPagination } from '@/components/shared/RecordPagination';
import { hasAdminPermission } from '@/lib/adminPermissions';

type PayoutPartner = {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  businessName?: string;
  bankDetails?: {
    account_holder_name?: string;
    bank_name?: string;
    account_number?: string;
    ifsc_code?: string;
    verified?: boolean;
    verificationStatus?: 'pending' | 'verified' | 'unverified';
    updatedAt?: string;
  };
  ledger?: {
    hotelRoomAmount: number;
    hotelGstCollected: number;
    platformConvenienceFee: number;
    totalIngestedVolume: number;
    grossForHotel: number;
    deductedPlatformCommission: number;
    paymentGatewayCharges: number;
    advanceReceived: number;
    balanceAtProperty: number;
    netPayableRemittanceBalance: number;
    excessPartnerCollection?: number;
    partnerLiability?: number;
    netPayableToPartner?: number;
    refunds: number;
    tdsTcs: number;
    bookingCount: number;
    minimumThreshold?: number;
    eligibleForPayout?: boolean;
    rolloverAmount?: number;
    payoutCycleDays?: string[];
    isPayoutCycleToday?: boolean;
    isPaid: boolean;
    paidAt?: string | null;
    note?: string;
  };
};

const csvEscape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const money = (value: unknown) => `Rs. ${Number(value || 0).toLocaleString('en-IN')}`;

const AdminPartnerPayouts = () => {
  const token = useAuthStore((s) => s.token);
  const adminRole = useAuthStore((s) => s.user?.adminRole);
  const canViewPayouts = hasAdminPermission(adminRole, 'view_finance') && hasAdminPermission(adminRole, 'view_partner_bank_details');
  const canManageSettlements = hasAdminPermission(adminRole, 'manage_settlements');
  const [items, setItems] = useState<PayoutPartner[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');

  const load = async () => {
    if (!token || !canViewPayouts) return;
    try {
      setIsLoading(true);
      const res = await api.get('/partner/payouts', withAuth(token));
      setItems(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to load partner payouts'));
      setItems([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewPayouts, token]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((p) =>
      [p.name, p.email, p.phone, p.businessName, p.bankDetails?.bank_name, p.bankDetails?.account_holder_name]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [items, search]);
  const { page, setPage, pageItems } = useRecordPagination(filtered, [search]);

  const exportCsv = () => {
    const rows = [
      ['Partner Name', 'Business Name', 'Email', 'Phone', 'Account Holder', 'Bank Name', 'Account Number', 'IFSC Code', 'Bookings', 'Hotel Room Amount', 'Hotel GST Collected', 'Platform Convenience Fee', 'Gross for Hotel', 'OTA Commission', 'Payment Gateway Charges', 'Advance Received', 'Balance at Property', 'Hotel Net Remittance', 'Excess Collection / Liability', 'Refunds', 'TDS/TCS', 'Settlement Status', 'Paid At', 'Updated At'],
      ...filtered.map((p) => [
        p.name,
        p.businessName || '',
        p.email,
        p.phone || '',
        p.bankDetails?.account_holder_name || '',
        p.bankDetails?.bank_name || '',
        p.bankDetails?.account_number || '',
        p.bankDetails?.ifsc_code || '',
        p.ledger?.bookingCount || 0,
        p.ledger?.hotelRoomAmount || 0,
        p.ledger?.hotelGstCollected || 0,
        p.ledger?.platformConvenienceFee || 0,
        p.ledger?.grossForHotel || 0,
        p.ledger?.deductedPlatformCommission || 0,
        p.ledger?.paymentGatewayCharges || 0,
        p.ledger?.advanceReceived || 0,
        p.ledger?.balanceAtProperty || 0,
        p.ledger?.netPayableRemittanceBalance || 0,
        p.ledger?.excessPartnerCollection || (p.ledger?.netPayableRemittanceBalance && p.ledger.netPayableRemittanceBalance < 0 ? Math.abs(p.ledger.netPayableRemittanceBalance) : 0),
        p.ledger?.refunds || 0,
        p.ledger?.tdsTcs || 0,
        p.ledger?.isPaid ? 'Settled' : 'Pending',
        p.ledger?.paidAt ? new Date(p.ledger.paidAt).toLocaleString('en-IN') : '',
        p.bankDetails?.updatedAt ? new Date(p.bankDetails.updatedAt).toLocaleString('en-IN') : '',
      ]),
    ];
    const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `partner-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const toggleSettled = async (partner: PayoutPartner) => {
    if (!token) return;
    const nextPaid = !partner.ledger?.isPaid;
    try {
      await api.put(`/partner/payouts/${partner._id}/settled`, { isPaid: nextPaid }, withAuth(token));
      toast.success(nextPaid ? 'Marked as settled' : 'Marked as pending');
      await load();
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Settlement update failed'));
    }
  };

  if (!canViewPayouts) {
    return <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">You do not have permission to view partner payout and bank records.</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-2xl font-bold text-foreground">Partner Payouts</h2>
          <p className="font-body text-xs text-muted-foreground">Partner settlement ledger and bank verification status. Only verified accounts can be marked settled. Minimum payout: Rs. 1,000. Cycles: Monday and Wednesday.</p>
        </div>
        <button onClick={exportCsv} disabled={filtered.length === 0} className="btn-crimson px-5 py-2.5 rounded-lg text-sm inline-flex items-center gap-2 disabled:opacity-50">
          <Download size={16} /> Download CSV
        </button>
      </div>

      <div className="relative max-w-sm">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search partners..."
          className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
        />
      </div>

      <div className="bg-card rounded-xl border border-border overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center font-body text-sm text-muted-foreground">Loading payouts...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Landmark size={42} className="mx-auto mb-3 text-muted-foreground/30" />
            <p className="font-body text-sm text-muted-foreground">No partner bank details found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  {['Partner', 'Business', 'Bank', 'Gross Booking', 'GST & Gateway', 'Commission', 'Net Payable', 'Eligibility', 'Status', 'Action'].map((h) => (
                    <th key={h} className="text-left px-4 py-3 font-body text-xs font-medium text-muted-foreground">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageItems.map((p) => (
                  <tr key={p._id} className="border-b border-border last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3 font-body text-sm">
                      <p className="font-medium text-foreground">{p.name}</p>
                      <p className="text-xs text-muted-foreground">{p.email}</p>
                    </td>
                    <td className="px-4 py-3 font-body text-sm text-muted-foreground">{p.businessName || '-'}</td>
                    <td className="px-4 py-3 font-body text-xs text-foreground">
                      <p>{p.bankDetails?.bank_name || '-'}</p>
                      <p className="text-muted-foreground">{p.bankDetails?.account_holder_name || '-'}</p>
                      <p className="text-muted-foreground">{p.bankDetails?.account_number || '-'}</p>
                      <p className="text-muted-foreground">{p.bankDetails?.ifsc_code || '-'}</p>
                      <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] capitalize ${p.bankDetails?.verificationStatus === 'pending' ? 'bg-amber-500/10 text-amber-700' : p.bankDetails?.verificationStatus === 'unverified' || p.bankDetails?.verified === false ? 'bg-destructive/10 text-destructive' : 'bg-emerald-500/10 text-emerald-700'}`}>
                        {p.bankDetails?.verificationStatus || (p.bankDetails?.verified === false ? 'unverified' : 'verified')}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-body text-sm font-semibold text-foreground">{money(p.ledger?.grossForHotel)}</td>
                    <td className="px-4 py-3 font-body text-sm text-muted-foreground">
                      <p>GST: {money(p.ledger?.hotelGstCollected)}</p>
                      <p>Gateway: {money(p.ledger?.paymentGatewayCharges)}</p>
                    </td>
                    <td className="px-4 py-3 font-body text-sm text-muted-foreground">{money(p.ledger?.deductedPlatformCommission)}</td>
                    <td className="px-4 py-3 font-body text-sm font-semibold">
                      {(p.ledger?.netPayableRemittanceBalance ?? 0) >= 0 ? (
                        <span className="text-brand-green">{money(p.ledger?.netPayableRemittanceBalance)}</span>
                      ) : (
                        <div>
                          <span className="text-destructive font-bold">-{money(Math.abs(p.ledger?.netPayableRemittanceBalance || 0))}</span>
                          <span className="block text-[10px] text-destructive/80 font-normal">Excess Collected (Partner Debt)</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-body text-xs">
                      {(p.ledger?.netPayableRemittanceBalance ?? 0) < 0 ? (
                        <span className="rounded-full px-2 py-1 bg-destructive/10 text-destructive font-semibold">
                          Partner Liability
                        </span>
                      ) : (
                        <span className={`rounded-full px-2 py-1 ${p.ledger?.eligibleForPayout ? 'bg-brand-green/10 text-brand-green' : 'bg-muted text-muted-foreground'}`}>
                          {p.ledger?.eligibleForPayout ? 'Eligible' : 'Rollover'}
                        </span>
                      )}
                      {(p.ledger?.netPayableRemittanceBalance ?? 0) >= 0 && !p.ledger?.eligibleForPayout && (
                        <p className="mt-1 text-muted-foreground">Below Rs. {Number(p.ledger?.minimumThreshold || 1000).toLocaleString('en-IN')}</p>
                      )}
                      {(p.ledger?.netPayableRemittanceBalance ?? 0) < 0 && (
                        <p className="mt-1 text-destructive/80">Excess desk collection</p>
                      )}
                      {!p.ledger?.isPayoutCycleToday && (
                        <p className="mt-1 text-muted-foreground">Release only Mon/Wed</p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-body text-xs">
                      <span className={`px-2 py-1 rounded-full ${p.ledger?.isPaid ? 'bg-brand-green/10 text-brand-green' : 'bg-brand-saffron/10 text-brand-saffron'}`}>
                        {p.ledger?.isPaid ? 'Settled' : 'Pending'}
                      </span>
                      {p.ledger?.bookingCount ? <p className="mt-1 text-muted-foreground">{p.ledger.bookingCount} bookings</p> : null}
                    </td>
                    <td className="px-4 py-3">
                      {canManageSettlements ? (
                      <button
                        onClick={() => void toggleSettled(p)}
                        disabled={!p.ledger?.eligibleForPayout || !p.ledger?.isPayoutCycleToday || (!p.ledger?.isPaid && (p.bankDetails?.verificationStatus ? p.bankDetails.verificationStatus !== 'verified' || p.bankDetails.verified === false : p.bankDetails?.verified === false))}
                        className="px-3 py-1.5 rounded-lg text-xs font-body border border-border hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {p.ledger?.isPaid ? 'Mark Pending' : 'Mark as Paid'}
                      </button>
                      ) : <span className="text-xs text-muted-foreground">Read only</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="p-4">
              <RecordPagination page={page} total={filtered.length} onPageChange={setPage} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminPartnerPayouts;
