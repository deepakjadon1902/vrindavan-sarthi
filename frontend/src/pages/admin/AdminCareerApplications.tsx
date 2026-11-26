import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, FileText, Search } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import RecordPagination from '@/components/shared/RecordPagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, withAuth } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/apiError';
import { formatCareerDate, formatResumeSize } from '@/lib/careers';
import { downloadBlob } from '@/lib/partnerDocuments';
import { useAuthStore } from '@/store/authStore';
import { careerApplicationStages, type CareerApplication, type CareerApplicationPage, type CareerApplicationStatus } from '@/types/career.types';

const stages = Object.entries(careerApplicationStages);
const stageColors: Record<CareerApplicationStatus, string> = {
  new: 'border-sky-200 bg-sky-50 text-sky-900',
  shortlisted: 'border-violet-200 bg-violet-50 text-violet-900',
  interview: 'border-amber-200 bg-amber-50 text-amber-900',
  hired: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  rejected: 'border-slate-200 bg-slate-100 text-slate-800',
};

const ApplicantCard = ({ application, downloading, busy, onDownload, onStageChange }: {
  application: CareerApplication;
  downloading: string;
  busy: boolean;
  onDownload: (application: CareerApplication) => void;
  onStageChange: (id: string, status: CareerApplicationStatus) => void;
}) => {
  const stage = application.status ?? 'new';
  const contact = [
    { label: 'Email', detail: application.email },
    { label: 'Phone', detail: application.phone },
    { label: 'City', detail: application.location },
    { label: 'Relevant experience', detail: application.experience },
  ].filter(({ detail }) => detail);

  return (
    <li className="space-y-4 rounded-2xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words font-heading text-xl font-semibold">{application.name}</h3>
            <Badge variant="outline" className={stageColors[stage]}>{careerApplicationStages[stage]}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Applied <time dateTime={application.createdAt}>{formatCareerDate(application.createdAt)}</time></p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`stage-${application._id}`} className="text-xs">Review stage<span className="sr-only"> for {application.name}</span></Label>
          <select id={`stage-${application._id}`} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={stage}
            disabled={busy} onChange={(event) => onStageChange(application._id, event.target.value as CareerApplicationStatus)}>
            {stages.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>
      <dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {contact.map(({ label, detail }) => (
          <div key={label} className="min-w-0">
            <dt className="font-semibold">{label}</dt>
            <dd className="break-words text-muted-foreground">{detail}</dd>
          </div>
        ))}
        {application.note && (
          <div className="sm:col-span-2 xl:col-span-4">
            <dt className="font-semibold">Application note</dt>
            <dd className="whitespace-pre-wrap break-words text-muted-foreground">{application.note}</dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/25 p-3">
        <div className="flex min-w-0 max-w-full items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileText className="size-4" aria-hidden="true" /></div>
          <div className="min-w-0">
            <p className="break-all text-sm font-semibold">{application.resumeName}</p>
            <p className="text-xs text-muted-foreground">Resume{application.resumeSize ? ` · ${formatResumeSize(application.resumeSize)}` : ''}</p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={!!downloading} onClick={() => onDownload(application)}
          aria-label={`Download resume for ${application.name}`}>
          <Download aria-hidden="true" /> {downloading === application._id ? 'Downloading…' : 'Download resume'}
        </Button>
      </div>
    </li>
  );
};

const JobApplications = ({ jobId }: { jobId: string }) => {
  const token = useAuthStore((state) => state.token);
  const adminId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [downloading, setDownloading] = useState('');
  const path = `/admin/careers/jobs/${encodeURIComponent(jobId)}/applications`;
  const queryKey = ['admin-career-applications', adminId, jobId];
  const results = useQuery({
    queryKey: [...queryKey, page, search, status],
    queryFn: async ({ signal }) => (await api.get<{ data: CareerApplicationPage }>(path, {
      ...withAuth(token), params: { page, ...(search && { search }), ...(status && { status }) }, signal,
    })).data.data,
    gcTime: 0,
    retry: false,
  });

  const updateStage = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: CareerApplicationStatus }) => {
      await api.patch(`${path}/${id}/status`, { status }, withAuth(token));
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      toast.success('Review stage updated.');
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Could not update the review stage.')),
  });

  const runSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const downloadResume = async (application: CareerApplication) => {
    setDownloading(application._id);
    try {
      const response = await api.get<Blob>(`${path}/${application._id}/resume`, { ...withAuth(token), responseType: 'blob', timeout: 120_000 });
      downloadBlob(response.data, application.resumeName);
    } catch {
      toast.error('Could not download the resume. Try again.');
    } finally {
      setDownloading('');
    }
  };

  return (
    <div className="space-y-5 font-body">
      <Button asChild variant="ghost" className="-ml-3">
        <Link to="/admin/careers"><ArrowLeft aria-hidden="true" /> All job postings</Link>
      </Button>
      {results.isSuccess && (
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 sm:p-6">
          <div>
            <h2 className="break-words font-heading text-3xl font-bold tracking-tight">{results.data.job.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{[results.data.job.department, results.data.job.location].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={results.data.job.status === 'open' ? 'secondary' : 'outline'} className="capitalize">{results.data.job.status}</Badge>
            <span className="rounded-lg bg-muted px-3 py-1.5 text-sm font-semibold">
              {results.data.totalApplications} {results.data.totalApplications === 1 ? 'application' : 'applications'}
            </span>
          </div>
        </header>
      )}
      <section aria-label="Applicant filters" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <form onSubmit={runSearch} className="min-w-0 flex-1 space-y-1.5 sm:min-w-64">
          <Label htmlFor="applicant-search">Search applicants</Label>
          <div className="flex gap-2">
            <Input type="search" id="applicant-search" maxLength={100} placeholder="Name, email, or city" value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)} />
            <Button type="submit" variant="outline" size="icon" className="size-10 shrink-0" aria-label="Search applicants"><Search aria-hidden="true" /></Button>
          </div>
        </form>
        <div className="space-y-1.5">
          <Label htmlFor="stage-filter">Review stage</Label>
          <select id="stage-filter" className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All stages</option>
            {stages.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {(search || status) && <Button type="button" variant="ghost" size="sm" onClick={() => { setSearchInput(''); setSearch(''); setStatus(''); setPage(1); }}>Clear filters</Button>}
      </section>
      {results.isPending && <p role="status" className="text-muted-foreground">Loading applications…</p>}
      {results.isError && (
        <div className="space-y-3 rounded-xl border bg-card p-5">
          <p role="alert">{getApiErrorMessage(results.error, 'Could not load applications.')}</p>
          <Button type="button" variant="outline" onClick={() => void results.refetch()} disabled={results.isFetching}>Try again</Button>
        </div>
      )}
      {results.isSuccess && (
        <>
          {results.data.total === 0 ? (
            <p className="rounded-xl border border-dashed bg-card p-6 text-muted-foreground">
              {search || status ? 'No applicants match the current filters.' : 'No applications for this job yet.'}
            </p>
          ) : (
            <ul className="space-y-3">
              {results.data.applications.map((application) => (
                <ApplicantCard key={application._id} application={application} busy={updateStage.isPending} downloading={downloading}
                  onStageChange={(id, status) => updateStage.mutate({ id, status })} onDownload={(entry) => void downloadResume(entry)} />
              ))}
            </ul>
          )}
          <RecordPagination page={results.data.page} total={results.data.total} pageSize={results.data.pageSize} onPageChange={setPage} />
        </>
      )}
    </div>
  );
};

const AdminCareerApplications = () => {
  const { jobId = '' } = useParams();
  return <JobApplications key={jobId} jobId={jobId} />;
};

export default AdminCareerApplications;
