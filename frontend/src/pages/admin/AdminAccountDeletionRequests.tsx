import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api, withAuth } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { hasAdminPermission } from '@/lib/adminPermissions';

const CHECKS = [
  ['profile', 'Profile and authentication data'],
  ['bookingsAndGuestDetails', 'Bookings and guest details'],
  ['paymentsAndRefunds', 'Payments and refunds'],
  ['financialRecords', 'Financial records'],
  ['notificationsAndDevices', 'Notifications and registered devices'],
  ['supportRecords', 'Support records'],
  ['propertiesAndActiveBookings', 'Partner properties and active bookings'],
  ['partnerDocumentsAndUploads', 'Partner KYC documents and uploads'],
  ['auditRecords', 'Audit records'],
] as const;

const NEXT_STATUSES: Record<string, string[]> = {
  requested: ['in_review', 'action_required', 'blocked_pending_policy', 'rejected'],
  in_review: ['action_required', 'blocked_pending_policy', 'processing', 'rejected'],
  action_required: ['in_review', 'blocked_pending_policy'],
  blocked_pending_policy: ['in_review', 'action_required'],
  processing: ['action_required', 'blocked_pending_policy', 'ready_for_deletion'],
  ready_for_deletion: ['processing'],
};

const HANDLING_CATEGORIES = [
  { key: 'identity_auth', label: 'Account identity and authentication', actions: ['delete'] },
  { key: 'bookings_guest', label: 'Bookings and guest information', actions: ['anonymize', 'retain', 'not_applicable'] },
  { key: 'payments_finance', label: 'Payments, refunds, and financial records', actions: ['anonymize', 'retain', 'not_applicable'] },
  { key: 'partner_properties', label: 'Partner properties and ownership', actions: ['anonymize', 'retain', 'not_applicable'] },
  { key: 'kyc_documents', label: 'KYC documents and uploaded files', actions: ['delete', 'not_applicable'] },
  { key: 'notifications', label: 'Notification devices and delivery history', actions: ['delete', 'retain', 'not_applicable'] },
  { key: 'support_reviews', label: 'Support messages, reviews, and user content', actions: ['anonymize', 'retain', 'not_applicable'] },
  { key: 'audit_security', label: 'Audit and security records', actions: ['anonymize', 'retain', 'not_applicable'] },
  { key: 'third_party_processors', label: 'Third-party providers and backups', actions: ['provider_deletion', 'retain'] },
] as const;

type HandlingDraft = {
  action: string;
  basis: string;
  policyReference: string;
  retentionPeriod: string;
  evidenceReference: string;
  handlingCompleted: boolean;
  handlingEvidenceReference: string;
};

type Assessment = {
  categoryCounts: Record<string, number | null>;
  blockers: Array<{ code: string; category: string; count?: number }>;
  categoriesRequiringManualHandling: string[];
  ownerApproval: { missing: string[]; invalid: string[] };
};

type DeletionRequest = {
  requestId: string;
  requester: { name?: string; email?: string; role?: string } | null;
  roleAtRequest: string;
  status: string;
  requestedAt: string;
  cleanupChecklist: Record<string, boolean>;
  retainedDataDisposition: string;
  approvedRetentionPeriod: string;
  dataHandling?: Record<string, Partial<HandlingDraft> & { ownerApprovedAt?: string; action?: string }>;
};

type Draft = {
  status: string;
  reasonCode: string;
  cleanupChecklist: Record<string, boolean>;
  retainedDataDisposition: string;
  approvedRetentionPeriod: string;
};

const getReasonCode = (status: string) => ({
  in_review: 'identity_review_started',
  action_required: 'user_action_required',
  blocked_pending_policy: 'retention_policy_unconfirmed',
  processing: 'processing_started',
  ready_for_deletion: 'data_review_complete',
  rejected: 'request_rejected',
}[status] || 'identity_review_started');

const AdminAccountDeletionRequests = () => {
  const token = useAuthStore((state) => state.token);
  const adminRole = useAuthStore((state) => state.user?.adminRole);
  const canManageRequests = hasAdminPermission(adminRole, 'manage_users');
  const canApproveHandling = hasAdminPermission(adminRole, 'approve_account_data_retention');
  const [items, setItems] = useState<DeletionRequest[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [handlingDrafts, setHandlingDrafts] = useState<Record<string, Record<string, HandlingDraft>>>({});
  const [assessments, setAssessments] = useState<Record<string, Assessment>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState('');
  const [assessingId, setAssessingId] = useState('');
  const [error, setError] = useState('');

  const loadRequests = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/users/account-deletion-requests', { ...withAuth(token), params: { limit: 100 } });
      const rows = Array.isArray(response.data?.data) ? response.data.data as DeletionRequest[] : [];
      setItems(rows);
      setDrafts(Object.fromEntries(rows.map((row) => [row.requestId, {
        status: '',
        reasonCode: '',
        cleanupChecklist: { ...(row.cleanupChecklist || {}) },
        retainedDataDisposition: row.retainedDataDisposition || '',
        approvedRetentionPeriod: row.approvedRetentionPeriod || '',
      }])));
      setHandlingDrafts(Object.fromEntries(rows.map((row) => [row.requestId, Object.fromEntries(HANDLING_CATEGORIES.map(({ key }) => {
        const saved = row.dataHandling?.[key] || {};
        return [key, {
          action: saved.action || '',
          basis: saved.basis || '',
          policyReference: saved.policyReference || '',
          retentionPeriod: saved.retentionPeriod || '',
          evidenceReference: saved.evidenceReference || '',
          handlingCompleted: Boolean(saved.handlingCompleted),
          handlingEvidenceReference: saved.handlingEvidenceReference || '',
        }];
      }))])));
    } catch (loadError) {
      const responseMessage = (loadError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'Could not load deletion requests.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { void loadRequests(); }, [loadRequests]);

  const updateDraft = (requestId: string, change: Partial<Draft>) => {
    setDrafts((current) => ({ ...current, [requestId]: { ...current[requestId], ...change } }));
  };

  const updateChecklist = (requestId: string, key: string, checked: boolean) => {
    const draft = drafts[requestId];
    updateDraft(requestId, { cleanupChecklist: { ...draft.cleanupChecklist, [key]: checked } });
  };

  const updateHandlingDraft = (requestId: string, category: string, change: Partial<HandlingDraft>) => {
    setHandlingDrafts((current) => ({
      ...current,
      [requestId]: {
        ...current[requestId],
        [category]: { ...current[requestId]?.[category], ...change },
      },
    }));
  };

  const loadAssessment = async (row: DeletionRequest) => {
    if (!token) return;
    setAssessingId(row.requestId);
    setError('');
    try {
      const response = await api.get(`/users/account-deletion-requests/${encodeURIComponent(row.requestId)}/assessment`, withAuth(token));
      if (response.data?.data) setAssessments((current) => ({ ...current, [row.requestId]: response.data.data as Assessment }));
    } catch (assessmentError) {
      const responseMessage = (assessmentError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'Could not assess linked account data.');
    } finally {
      setAssessingId('');
    }
  };

  const saveHandlingDecision = async (row: DeletionRequest, category: string) => {
    const decision = handlingDrafts[row.requestId]?.[category];
    if (!token || !decision?.action) return toast.error('Select a data-handling action first.');
    setSavingId(row.requestId);
    setError('');
    try {
      await api.put(`/users/account-deletion-requests/${encodeURIComponent(row.requestId)}/data-handling/${encodeURIComponent(category)}`, decision, withAuth(token));
      toast.success('Data-handling approval recorded.');
      await loadRequests();
      await loadAssessment(row);
    } catch (decisionError) {
      const responseMessage = (decisionError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'Could not record this data-handling decision.');
    } finally {
      setSavingId('');
    }
  };

  const saveRequest = async (row: DeletionRequest) => {
    const draft = drafts[row.requestId];
    if (!token || !draft?.status) return toast.error('Select a next status first.');
    setSavingId(row.requestId);
    setError('');
    try {
      await api.put(`/users/account-deletion-requests/${encodeURIComponent(row.requestId)}`, {
        status: draft.status,
        reasonCode: getReasonCode(draft.status),
        cleanupChecklist: draft.cleanupChecklist,
        retainedDataDisposition: draft.retainedDataDisposition,
        approvedRetentionPeriod: draft.approvedRetentionPeriod,
      }, withAuth(token));
      toast.success('Deletion request updated.');
      await loadRequests();
    } catch (saveError) {
      const responseMessage = (saveError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'Could not update this request.');
    } finally {
      setSavingId('');
    }
  };

  const completeRequest = async (row: DeletionRequest) => {
    if (!token || !window.confirm('Confirm that the recorded data review is complete and the account record should now be removed?')) return;
    setSavingId(row.requestId);
    setError('');
    try {
      await api.post(`/users/account-deletion-requests/${encodeURIComponent(row.requestId)}/complete`, {}, withAuth(token));
      toast.success('Account deletion completed.');
      await loadRequests();
    } catch (completeError) {
      const responseMessage = (completeError as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(responseMessage || 'Could not complete this request.');
    } finally {
      setSavingId('');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground">Account deletion requests</h1>
          <p className="mt-1 font-body text-sm text-muted-foreground">Identity-verified customer and partner requests, with recorded data-handling review.</p>
        </div>
        <button type="button" onClick={() => void loadRequests()} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 py-2 font-body text-sm disabled:opacity-50"><RefreshCw size={15} /> Refresh</button>
      </header>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm leading-6 text-foreground">
        <div className="flex gap-3"><AlertTriangle size={19} className="mt-0.5 shrink-0 text-amber-600" /><p>Record only owner-approved decisions. Never invent a retention period. Active bookings, unsettled payments, open support cases, and partner property ownership block completion. The processor removes account credentials, eligible KYC files, OTP/OAuth records, and notification device tokens; other linked records require category-level handling evidence before the account can be anonymized.</p></div>
      </div>

      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 font-body text-sm text-destructive">{error}</p>}
      {loading ? <p className="p-6 text-center font-body text-sm text-muted-foreground">Loading requests…</p> : items.length === 0 ? <p className="rounded-xl border border-border bg-card p-8 text-center font-body text-sm text-muted-foreground">No deletion requests found.</p> : (
        <div className="space-y-5">
          {items.map((row) => {
            const draft = drafts[row.requestId];
            const nextStatuses = NEXT_STATUSES[row.status] || [];
            const assessment = assessments[row.requestId];
            return (
              <article key={row.requestId} className="rounded-xl border border-border bg-card p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <h2 className="font-heading text-lg font-semibold text-foreground">{row.requestId}</h2>
                    <p className="mt-1 font-body text-sm text-muted-foreground">{row.requester?.name || 'Account unavailable'} · {row.requester?.email || 'no linked account'} · {row.roleAtRequest}</p>
                    <p className="mt-1 font-body text-xs capitalize text-muted-foreground">Current status: {row.status.replaceAll('_', ' ')}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-green/30 bg-brand-green/5 px-3 py-1 font-body text-xs text-foreground"><ShieldCheck size={14} /> identity verified</span>
                </div>

                <div className="mt-4 rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-body text-sm font-semibold text-foreground">Linked data assessment</h3>
                      <p className="mt-1 font-body text-xs text-muted-foreground">Counts only; no document content or payment payload is returned.</p>
                    </div>
                    <button type="button" onClick={() => void loadAssessment(row)} disabled={assessingId === row.requestId} className="min-h-9 rounded-lg border border-border px-3 py-1.5 font-body text-xs disabled:opacity-50">{assessingId === row.requestId ? 'Checking…' : 'Refresh assessment'}</button>
                  </div>
                  {assessment && <>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {Object.entries(assessment.categoryCounts).map(([category, count]) => <div key={category} className="rounded-md bg-muted/40 px-3 py-2 font-body text-xs"><span className="capitalize text-muted-foreground">{category.replaceAll('_', ' ')}</span><strong className="ml-2 text-foreground">{count === null ? 'manual review' : count}</strong></div>)}
                    </div>
                    {(assessment.blockers.length > 0 || assessment.categoriesRequiringManualHandling.length > 0 || assessment.ownerApproval.missing.length > 0) && <p className="mt-3 font-body text-xs leading-5 text-destructive">Blocked: {[...assessment.blockers.map((item) => item.code), ...assessment.categoriesRequiringManualHandling.map((key) => `${key}_handling`), ...assessment.ownerApproval.missing.map((key) => `${key}_approval`)].join(', ')}</p>}
                    {assessment.blockers.length === 0 && assessment.categoriesRequiringManualHandling.length === 0 && assessment.ownerApproval.missing.length === 0 && assessment.ownerApproval.invalid.length === 0 && <p className="mt-3 font-body text-xs text-emerald-700">Assessment is eligible for the independent completion step.</p>}
                  </>}
                </div>

                {canApproveHandling && row.status !== 'ready_for_deletion' && !['completed', 'rejected'].includes(row.status) && (
                  <section className="mt-4 space-y-4 rounded-lg border border-brand-gold/30 bg-brand-gold/5 p-4">
                    <div>
                      <h3 className="font-body text-sm font-semibold text-foreground">Data protection owner decisions</h3>
                      <p className="mt-1 font-body text-xs leading-5 text-muted-foreground">Current property ownership must first be transferred through the partner workflow. For manual categories, record handling only after the approved deletion or anonymization work has actually been completed and reviewed.</p>
                    </div>
                    {HANDLING_CATEGORIES.map(({ key, label, actions }) => {
                      const decision = handlingDrafts[row.requestId]?.[key];
                      const count = assessment?.categoryCounts[key];
                      const needsManual = decision?.action === 'retain' || decision?.action === 'anonymize' || decision?.action === 'provider_deletion'
                        || (key === 'identity_auth' && typeof count === 'number' && count > 1)
                        || (key === 'partner_properties' && decision?.action === 'transfer');
                      const saved = row.dataHandling?.[key];
                      return <div key={key} className="grid gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-2">
                        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
                          <p className="font-body text-sm font-semibold text-foreground">{label}</p>
                          <span className="font-body text-xs text-muted-foreground">Linked records: {count === undefined ? 'refresh assessment' : count === null ? 'manual review' : count}</span>
                        </div>
                        {saved?.ownerApprovedAt && <p className="sm:col-span-2 font-body text-xs text-emerald-700">Approved {saved.action} on {new Date(saved.ownerApprovedAt).toLocaleString()}</p>}
                        <label className="font-body text-xs text-muted-foreground">Handling action
                          <select value={decision?.action || ''} onChange={(event) => updateHandlingDraft(row.requestId, key, { action: event.target.value })} className="mt-1 block min-h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground">
                            <option value="">Choose an action</option>
                            {actions.map((action) => <option key={action} value={action}>{action.replaceAll('_', ' ')}</option>)}
                          </select>
                        </label>
                        <label className="font-body text-xs text-muted-foreground">Approved basis
                          <input value={decision?.basis || ''} onChange={(event) => updateHandlingDraft(row.requestId, key, { basis: event.target.value })} maxLength={1000} className="mt-1 block min-h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground" />
                        </label>
                        <label className="font-body text-xs text-muted-foreground">Policy or owner decision reference
                          <input value={decision?.policyReference || ''} onChange={(event) => updateHandlingDraft(row.requestId, key, { policyReference: event.target.value })} maxLength={300} className="mt-1 block min-h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground" />
                        </label>
                        {decision?.action === 'retain' && <label className="font-body text-xs text-muted-foreground">Approved retention period
                          <input value={decision?.retentionPeriod || ''} onChange={(event) => updateHandlingDraft(row.requestId, key, { retentionPeriod: event.target.value })} maxLength={500} className="mt-1 block min-h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground" placeholder="Only an owner-approved period" />
                        </label>}
                        {['retain', 'provider_deletion', 'not_applicable'].includes(decision?.action || '') && <label className="font-body text-xs text-muted-foreground">Review or provider evidence reference
                          <input value={decision?.evidenceReference || ''} onChange={(event) => updateHandlingDraft(row.requestId, key, { evidenceReference: event.target.value })} maxLength={500} className="mt-1 block min-h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground" />
                        </label>}
                        {needsManual && <div className="sm:col-span-2 space-y-2 rounded-md bg-muted/40 p-3">
                          <label className="flex items-start gap-2 font-body text-xs text-foreground"><input type="checkbox" checked={Boolean(decision?.handlingCompleted)} onChange={(event) => updateHandlingDraft(row.requestId, key, { handlingCompleted: event.target.checked })} className="mt-0.5 h-4 w-4" /><span>I verified the approved handling is complete.</span></label>
                          <input value={decision?.handlingEvidenceReference || ''} onChange={(event) => updateHandlingDraft(row.requestId, key, { handlingEvidenceReference: event.target.value })} maxLength={500} className="min-h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground" placeholder="Manual handling evidence reference" />
                        </div>}
                        <div className="sm:col-span-2"><button type="button" disabled={savingId === row.requestId || !decision?.action} onClick={() => void saveHandlingDecision(row, key)} className="min-h-9 rounded-lg border border-brand-gold/50 px-3 py-1.5 font-body text-xs font-semibold disabled:opacity-50">{savingId === row.requestId ? 'Saving…' : 'Record owner decision'}</button></div>
                      </div>;
                    })}
                  </section>
                )}

                {canManageRequests && <div className="grid gap-5 pt-4 lg:grid-cols-2">
                  <div className="space-y-3">
                    <h3 className="font-body text-sm font-semibold text-foreground">Data handling checklist</h3>
                    {CHECKS.map(([key, label]) => (
                      <label key={key} className="flex items-start gap-3 font-body text-sm text-muted-foreground">
                        <input type="checkbox" checked={Boolean(draft?.cleanupChecklist[key])} onChange={(event) => updateChecklist(row.requestId, key, event.target.checked)} className="mt-1 h-4 w-4 accent-emerald-700" />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="space-y-4">
                    <label className="block font-body text-sm font-medium text-foreground">
                      Retained data disposition and reason
                      <textarea value={draft?.retainedDataDisposition || ''} onChange={(event) => updateDraft(row.requestId, { retainedDataDisposition: event.target.value })} maxLength={2000} rows={4} className="mt-1.5 w-full rounded-lg border border-border bg-background p-3 font-body text-sm" placeholder="Document which data is deleted or retained, and why." />
                    </label>
                    {nextStatuses.length > 0 && (
                      <label className="block font-body text-sm font-medium text-foreground">
                        Next review status
                        <select value={draft?.status || ''} onChange={(event) => updateDraft(row.requestId, { status: event.target.value })} className="mt-1.5 min-h-10 w-full rounded-lg border border-border bg-background px-3 font-body text-sm">
                          <option value="">Choose status</option>
                          {nextStatuses.map((status) => <option value={status} key={status}>{status.replaceAll('_', ' ')}</option>)}
                        </select>
                      </label>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {nextStatuses.length > 0 && <button type="button" disabled={savingId === row.requestId || !draft?.status} onClick={() => void saveRequest(row)} className="min-h-10 rounded-lg bg-primary px-4 py-2 font-body text-sm font-semibold text-primary-foreground disabled:opacity-50">{savingId === row.requestId ? 'Saving…' : 'Save review'}</button>}
                      {row.status === 'ready_for_deletion' && <button type="button" disabled={savingId === row.requestId} onClick={() => void completeRequest(row)} className="min-h-10 rounded-lg bg-destructive px-4 py-2 font-body text-sm font-semibold text-destructive-foreground disabled:opacity-50">Complete account deletion</button>}
                    </div>
                  </div>
                </div>}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminAccountDeletionRequests;
