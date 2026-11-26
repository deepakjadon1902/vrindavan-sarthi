import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BriefcaseBusiness, ExternalLink, FilePenLine, Pencil, Plus, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api, withAuth } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/apiError';
import { formatCareerDate } from '@/lib/careers';
import { useAuthStore } from '@/store/authStore';
import type { CareerJob, CareerJobStatus } from '@/types/career.types';

const jobsPath = '/admin/careers/jobs';
const jobFields = [
  { name: 'title', label: 'Job title', maxLength: 120, placeholder: 'Travel coordinator', required: true },
  { name: 'department', label: 'Department', maxLength: 100, placeholder: 'Guest services', required: false },
  { name: 'location', label: 'Location', maxLength: 120, placeholder: 'Vrindavan, Uttar Pradesh', required: true },
  { name: 'employmentType', label: 'Employment type', maxLength: 60, placeholder: 'Full-time', required: true },
  { name: 'experience', label: 'Experience', maxLength: 100, placeholder: '1–3 years in hospitality', required: false },
  { name: 'compensation', label: 'Pay range', maxLength: 100, placeholder: '₹25,000–₹35,000 per month', required: false },
] as const;
const textAreas = [
  { name: 'description', label: 'Role overview', placeholder: 'Describe the role and the team it supports.', required: true },
  { name: 'responsibilities', label: 'Responsibilities', placeholder: 'List the main responsibilities.', required: false },
  { name: 'requirements', label: 'Qualifications', placeholder: 'List the skills or qualifications candidates need.', required: false },
] as const;
const postingStatuses = ['open', 'draft', 'closed', 'expired'] as const;
const statusLabels = { open: 'Open', draft: 'Draft', closed: 'Closed', expired: 'Expired' } as const;

const AdminCareers = () => {
  const token = useAuthStore((state) => state.token);
  const adminId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<CareerJob | 'new' | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CareerJobStatus | ''>('');
  const editorTrigger = useRef<HTMLButtonElement | null>(null);
  const editingJob = editor === 'new' ? null : editor;
  const jobQueryKey = ['admin-career-jobs', adminId];

  const jobs = useQuery({
    queryKey: jobQueryKey,
    queryFn: async ({ signal }) => (await api.get<{ data: CareerJob[] }>(jobsPath, { ...withAuth(token), signal })).data.data,
    retry: false,
  });

  const postings = jobs.data ?? [];
  const match = search.trim().toLowerCase();
  const visibleJobs = postings.filter((job) =>
    (!status || job.status === status) &&
    (!match || [job.title, job.department, job.location].some((value) => value?.toLowerCase().includes(match))),
  );
  const metrics = [
    { label: 'Open postings', value: postings.filter((job) => job.status === 'open').length, icon: BriefcaseBusiness },
    { label: 'Drafts', value: postings.filter((job) => job.status === 'draft').length, icon: FilePenLine },
    { label: 'Applications', value: postings.reduce((total, job) => total + (job.applicationCount ?? 0), 0), icon: Users },
  ];

  const refreshJobs = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: jobQueryKey }),
      queryClient.invalidateQueries({ queryKey: ['career-jobs'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-career-applications', adminId] }),
    ]);
  };

  const saveJob = useMutation({
    mutationFn: async ({ values, publish }: { values: FormData; publish: boolean }) => {
      const fields = Object.fromEntries(values.entries());
      if (editingJob) {
        await api.put(`${jobsPath}/${editingJob._id}`, fields, withAuth(token));
      } else {
        await api.post(jobsPath, { ...fields, isOpen: publish }, withAuth(token));
      }
    },
    onSuccess: async (_result, { publish }) => {
      await refreshJobs();
      toast.success(editingJob ? 'Job updated.' : publish ? 'Job published.' : 'Draft saved.');
      setEditor(null);
    },
  });

  const updateStatus = useMutation({
    mutationFn: async (job: CareerJob) => {
      await api.patch(`${jobsPath}/${job._id}/status`, { isOpen: job.status !== 'open' }, withAuth(token));
    },
    onSuccess: async (_result, job) => {
      await refreshJobs();
      toast.success(job.status === 'open' ? 'Job closed.' : 'Job published.');
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Could not update the job status.')),
  });

  const openEditor = (job: CareerJob | 'new', trigger: HTMLButtonElement) => {
    editorTrigger.current = trigger;
    saveJob.reset();
    setEditor(job);
  };

  const submitJob = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saveJob.isPending) return;
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    saveJob.mutate({ values: new FormData(event.currentTarget), publish: action !== 'draft' });
  };

  return (
    <div className="space-y-5 font-body">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-heading text-3xl font-bold tracking-tight">Job postings</h2>
          <p className="mt-1 text-sm text-muted-foreground">Publish openings and review applicants for each role.</p>
        </div>
        {jobs.isSuccess && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/careers" target="_blank" rel="noreferrer">View Careers page <ExternalLink aria-hidden="true" /></Link>
            </Button>
            <Button type="button" onClick={(event) => openEditor('new', event.currentTarget)}><Plus aria-hidden="true" /> Post a job</Button>
          </div>
        )}
      </header>

      {jobs.isPending && <p role="status" className="text-muted-foreground">Loading jobs…</p>}
      {jobs.isError && (
        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <p role="alert">{getApiErrorMessage(jobs.error, 'Could not load job postings.')}</p>
          <Button type="button" variant="outline" onClick={() => void jobs.refetch()} disabled={jobs.isFetching}>Try again</Button>
        </div>
      )}
      {jobs.isSuccess && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {metrics.map(({ icon: Icon, value, label }) => (
              <div key={label} className="flex items-center gap-4 rounded-2xl border bg-card px-4 py-4 sm:px-5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-5" aria-hidden="true" /></div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</p>
                  <p className="mt-0.5 text-2xl font-bold tabular-nums">{value}</p>
                </div>
              </div>
            ))}
          </div>
          {postings.length > 0 && (
            <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
              <div className="min-w-52 flex-1 space-y-1.5">
                <Label htmlFor="admin-career-search">Search job postings</Label>
                <Input id="admin-career-search" type="search" placeholder="Job title, department, or location" value={search}
                  onChange={(event) => setSearch(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="admin-career-status">Status</Label>
                <select id="admin-career-status" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={status}
                  onChange={(event) => setStatus(event.target.value as CareerJobStatus | '')}>
                  <option value="">All statuses</option>
                  {postingStatuses.map((entry) => <option key={entry} value={entry}>{statusLabels[entry]}</option>)}
                </select>
              </div>
            </div>
          )}
          {!visibleJobs.length && (
            <p className="rounded-xl border border-dashed bg-card p-6 text-muted-foreground">
              {postings.length ? 'No jobs match the current filters.' : 'No jobs have been posted yet.'}
            </p>
          )}
          <ul className="space-y-3">
            {visibleJobs.map((job) => (
              <li key={job._id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4 sm:p-5">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words font-heading text-xl font-semibold">{job.title}</h3>
                    <Badge variant={job.status === 'open' ? 'secondary' : 'outline'}>{statusLabels[job.status]}</Badge>
                  </div>
                  <p className="break-words text-sm text-muted-foreground">
                    {[job.department, job.location, job.employmentType, job.workMode].filter(Boolean).join(' · ')}
                  </p>
                  {job.deadline && <p className="text-xs text-muted-foreground">Application deadline {formatCareerDate(job.deadline)}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/careers/job/${job._id}`} target="_blank" rel="noreferrer" aria-label={`View ${job.title} on the Careers page`}>
                      <ExternalLink aria-hidden="true" /> View job
                    </Link>
                  </Button>
                  <Button asChild size="sm">
                    <Link to={`/admin/careers/jobs/${job._id}/applications`} aria-label={`Applicants for ${job.title}`}>
                      <Users aria-hidden="true" /> Applicants ({job.applicationCount ?? 0})
                    </Link>
                  </Button>
                  <Button type="button" variant="outline" size="sm" aria-label={`Edit ${job.title}`} onClick={(event) => openEditor(job, event.currentTarget)}>
                    <Pencil aria-hidden="true" /> Edit
                  </Button>
                  {job.status !== 'expired' && (
                    <Button type="button" variant="outline" size="sm" disabled={updateStatus.isPending} onClick={() => updateStatus.mutate(job)}>
                      {updateStatus.isPending && updateStatus.variables?._id === job._id ? 'Updating…' :
                        { open: 'Close job', draft: 'Publish', closed: 'Reopen job' }[job.status]}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Dialog open={editor !== null} onOpenChange={(open) => { if (!open && !saveJob.isPending) setEditor(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-xl"
          onCloseAutoFocus={(event) => { event.preventDefault(); editorTrigger.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl">{editingJob ? 'Edit job posting' : 'Post a job'}</DialogTitle>
            <DialogDescription>{editingJob ? 'Update the role details and application deadline.' : 'Enter the role details, then publish the opening or save it as a draft.'}</DialogDescription>
          </DialogHeader>
          <form key={editingJob?._id || 'new'} onSubmit={submitJob} className="space-y-4">
            <fieldset disabled={saveJob.isPending} className="grid gap-4 sm:grid-cols-2">
              {jobFields.map(({ name, label, maxLength, placeholder, required }) => (
                <div key={name} className="space-y-1.5">
                  <Label htmlFor={`job-${name}`}>{label}{required ? '' : ' (optional)'}</Label>
                  <Input id={`job-${name}`} name={name} defaultValue={editingJob?.[name]} maxLength={maxLength} placeholder={placeholder} required={required} />
                </div>
              ))}
              <div className="space-y-1.5">
                <Label htmlFor="job-work-mode">Work arrangement (optional)</Label>
                <select id="job-work-mode" name="workMode" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  defaultValue={editingJob?.workMode || ''}>
                  <option value="">Select a work arrangement</option>
                  {['On-site', 'Hybrid', 'Remote'].map((mode) => <option key={mode}>{mode}</option>)}
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="job-deadline">Application deadline (optional)</Label>
                <Input id="job-deadline" name="deadline" type="date" defaultValue={editingJob?.deadline} aria-describedby="job-deadline-help" />
                <p id="job-deadline-help" className="text-xs text-muted-foreground">Applications close at the end of this date in India.</p>
              </div>
              {textAreas.map(({ name, label, required, placeholder }) => (
                <div key={name} className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={`job-${name}`}>{label}{required ? '' : ' (optional)'}</Label>
                  <Textarea id={`job-${name}`} name={name} defaultValue={editingJob?.[name]} maxLength={8000} rows={3} placeholder={placeholder} required={required} />
                </div>
              ))}
            </fieldset>
            {saveJob.isError && <p role="alert" className="text-sm text-destructive">{getApiErrorMessage(saveJob.error, 'Could not save the job.')}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" value="publish" disabled={saveJob.isPending}>{saveJob.isPending ? 'Saving…' : editingJob ? 'Save changes' : 'Publish job'}</Button>
              {!editingJob && <Button type="submit" variant="outline" value="draft" disabled={saveJob.isPending}>Save draft</Button>}
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminCareers;
