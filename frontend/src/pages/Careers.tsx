import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowRight, BriefcaseBusiness, CalendarDays, CheckCircle2, FileText, MapPin, Search } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import templePhoto from '@/assets/images/temple-about.jpg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/apiError';
import { COMPANY_NAME } from '@/lib/brand';
import { formatCareerDate, RESUME_ACCEPT, RESUME_DESCRIPTION, RESUME_MAX_BYTES } from '@/lib/careers';
import type { CareerJobDetails } from '@/types/career.types';

const JobFacts = ({ job }: { job: CareerJobDetails }) => (
  <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
    <span className="inline-flex items-center gap-1.5"><MapPin className="size-4 shrink-0" aria-hidden="true" />{job.location}</span>
    <span className="inline-flex items-center gap-1.5"><BriefcaseBusiness className="size-4 shrink-0" aria-hidden="true" />
      {[job.employmentType, job.workMode].filter(Boolean).join(' · ')}
    </span>
    {job.deadline && (
      <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4 shrink-0" aria-hidden="true" />
        Apply by {formatCareerDate(job.deadline)}
      </span>
    )}
  </div>
);

const LoadError = ({ children, retry, busy }: { children: ReactNode; retry: () => void; busy: boolean }) => (
  <div className="space-y-3 rounded-xl border border-border bg-card p-5">
    <p role="alert">{children}</p>
    <Button type="button" variant="outline" onClick={retry} disabled={busy}>Try again</Button>
  </div>
);

const CareersIndex = () => {
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [employmentType, setEmploymentType] = useState('');
  const jobs = useQuery({
    queryKey: ['career-jobs'],
    queryFn: async ({ signal }) => (await api.get<{ data: CareerJobDetails[] }>('/careers/jobs', { signal })).data.data,
    retry: false,
  });

  const openings = jobs.data ?? [];
  const departments = [...new Set(openings.flatMap((job) => job.department ? [job.department] : []))].sort();
  const employmentTypes = [...new Set(openings.map((job) => job.employmentType))].sort();
  const term = search.trim().toLowerCase();
  const matches = openings.filter((job) =>
    (!department || job.department === department) &&
    (!employmentType || job.employmentType === employmentType) &&
    (!term || [job.title, job.location, job.department, job.workMode].some((value) => value?.toLowerCase().includes(term))),
  );

  return (
    <>
      <section className="border-b border-amber-900/10 bg-[#f8f3e9] text-slate-950">
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[1.06fr_1fr] lg:gap-14 lg:px-8">
          <div>
            <h1 className="max-w-2xl text-balance font-heading text-4xl font-bold leading-[1.06] tracking-tight sm:text-5xl lg:text-6xl">
              Careers at {COMPANY_NAME}
            </h1>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-700 sm:text-lg">
              Help pilgrims explore Braj with confidence, from finding a welcoming place to stay to planning journeys with local guides and drivers.
            </p>
            <Button asChild className="mt-7">
              <a href="#open-positions">Explore openings <ArrowDown aria-hidden="true" /></a>
            </Button>
          </div>
          <img src={templePhoto} alt="A temple in Braj lit at dusk" width={1280} height={720}
            className="aspect-[16/9] w-full rounded-[1.25rem] object-cover shadow-lg ring-1 ring-black/5 lg:aspect-[1.65]" />
        </div>
      </section>

      <section id="open-positions" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-10 sm:px-6 sm:py-14 lg:px-8" aria-labelledby="openings-title">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <h2 id="openings-title" className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">Open positions</h2>
          {jobs.isSuccess && <p aria-live="polite" className="text-sm text-muted-foreground">{matches.length} {matches.length === 1 ? 'opening' : 'openings'}</p>}
        </div>
        {jobs.isPending && <p role="status" className="text-muted-foreground">Loading open positions…</p>}
        {jobs.isError && <LoadError retry={() => void jobs.refetch()} busy={jobs.isFetching}>Open positions could not be loaded.</LoadError>}
        {jobs.isSuccess && !openings.length && (
          <div className="flex items-start gap-4 rounded-2xl border bg-card p-6 sm:p-8">
            <BriefcaseBusiness className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <h3 className="font-heading text-xl font-semibold">No open positions right now</h3>
              <p className="mt-1 text-sm text-muted-foreground">Check back for new openings at {COMPANY_NAME}.</p>
            </div>
          </div>
        )}
        {jobs.isSuccess && openings.length > 0 && (
          <>
            <div className="mb-5 grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-[2fr_1fr_1fr]">
              <div className="space-y-1.5">
                <Label htmlFor="careers-search">Search openings</Label>
                <div className="relative">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                  <Input id="careers-search" type="search" placeholder="Job title or location" className="pl-9" value={search}
                    onChange={(event) => setSearch(event.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="careers-department">Department</Label>
                <select id="careers-department" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={department}
                  onChange={(event) => setDepartment(event.target.value)}>
                  <option value="">All departments</option>
                  {departments.map((entry) => <option key={entry}>{entry}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="careers-employment">Employment type</Label>
                <select id="careers-employment" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={employmentType}
                  onChange={(event) => setEmploymentType(event.target.value)}>
                  <option value="">All types</option>
                  {employmentTypes.map((entry) => <option key={entry}>{entry}</option>)}
                </select>
              </div>
            </div>
            {matches.length ? (
              <ul className="space-y-3">
                {matches.map((job) => (
                  <li key={job._id}>
                    <Link to={`/careers/job/${job._id}`} className="group flex items-center justify-between gap-4 rounded-2xl border bg-card p-5 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-6">
                      <div className="min-w-0">
                        {job.department && <p className="mb-1 text-sm font-semibold text-primary">{job.department}</p>}
                        <h3 className="mb-2 break-words font-heading text-xl font-semibold sm:text-2xl">{job.title}</h3>
                        <JobFacts job={job} />
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary">
                        <span className="hidden sm:inline">View role</span>
                        <ArrowRight className="size-5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="space-y-3 rounded-2xl border bg-card p-6">
                <p>No openings match your search.</p>
                <Button type="button" variant="outline" onClick={() => { setSearch(''); setDepartment(''); setEmploymentType(''); }}>Clear filters</Button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
};

const ApplicationForm = ({ job }: { job: CareerJobDetails }) => {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const application = new FormData(event.currentTarget);
    const resume = application.get('resume');
    if (!(resume instanceof File) || !/\.(pdf|docx?)$/i.test(resume.name) || !resume.size || resume.size >= RESUME_MAX_BYTES) {
      setError('Choose a PDF, DOC, or DOCX resume smaller than 10 MB.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await api.post(`/careers/jobs/${job._id}/applications`, application, { timeout: 120_000 });
      setSubmitted(true);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Could not send your application.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="apply" className="scroll-mt-24 rounded-2xl border bg-card p-5 shadow-sm sm:p-6" aria-labelledby="apply-title">
      <h2 id="apply-title" className="font-heading text-2xl font-semibold">Apply for this role</h2>
      {submitted ? (
        <div role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
          <CheckCircle2 className="mb-2 size-5" aria-hidden="true" />
          <p className="font-semibold">Application received</p>
          <p className="mt-1 text-sm leading-relaxed">Your application for {job.title} has been submitted. Our hiring team may contact you at the email address you provided.</p>
          <Link className="mt-3 inline-block text-sm font-semibold underline underline-offset-2" to="/careers">Browse other openings</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-4">
          <fieldset disabled={submitting} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="career-name">Full name</Label>
              <Input id="career-name" name="name" autoComplete="name" maxLength={120} required />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="career-email">Email address</Label>
              <Input id="career-email" name="email" type="email" autoComplete="email" maxLength={254} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="career-phone">Phone (optional)</Label>
              <Input id="career-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="career-location">City (optional)</Label>
              <Input id="career-location" name="location" autoComplete="address-level2" maxLength={120} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="career-experience">Relevant experience (optional)</Label>
              <Input id="career-experience" name="experience" maxLength={100} placeholder="e.g. 2 years in guest services" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="career-resume">Resume</Label>
              <div className="rounded-xl border border-dashed border-primary/35 bg-muted/30 px-3 py-3">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <p id="career-resume-help">{RESUME_DESCRIPTION}</p>
                </div>
                <Input id="career-resume" name="resume" type="file" accept={RESUME_ACCEPT} aria-describedby="career-resume-help"
                  className="mt-2 bg-background file:mr-2 file:text-sm file:font-semibold file:text-primary" required />
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="career-note">Application note (optional)</Label>
              <Textarea id="career-note" name="note" maxLength={2000} rows={3} />
            </div>
          </fieldset>
          <p className="text-xs leading-relaxed text-muted-foreground">The hiring team uses these details and your resume to review your application.</p>
          {error && <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={submitting} className="w-full">{submitting ? 'Submitting application…' : 'Submit application'} <ArrowRight aria-hidden="true" /></Button>
        </form>
      )}
    </section>
  );
};

const JobDetails = ({ jobId }: { jobId: string }) => {
  const result = useQuery({
    queryKey: ['career-jobs', jobId],
    queryFn: async ({ signal }) => (await api.get<{ data: CareerJobDetails }>(`/careers/jobs/${encodeURIComponent(jobId)}`, { signal })).data.data,
    retry: false,
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
      <Button asChild variant="ghost" className="-ml-3 mb-4">
        <Link to="/careers"><ArrowLeft aria-hidden="true" /> All openings</Link>
      </Button>
      {result.isPending && <p role="status" className="py-8 text-muted-foreground">Loading job details…</p>}
      {result.isError && (
        <LoadError retry={() => void result.refetch()} busy={result.isFetching}>
          {getApiErrorMessage(result.error, 'Could not load this role.')}
        </LoadError>
      )}
      {result.isSuccess && (
        <>
          <header className="rounded-2xl border border-amber-900/10 bg-[#f8f3e9] p-6 text-slate-950 sm:p-8 lg:p-10">
            {result.data.department && <p className="mb-2 text-sm font-semibold text-primary">{result.data.department}</p>}
            <h1 className="mb-4 break-words font-heading text-3xl font-bold tracking-tight sm:text-5xl">{result.data.title}</h1>
            <JobFacts job={result.data} />
            <Button asChild className="mt-5 lg:hidden">
              <a href="#apply">Apply for this role <ArrowDown aria-hidden="true" /></a>
            </Button>
          </header>
          <div className="mt-6 grid items-start gap-6 pb-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(365px,1fr)]">
            <article className="space-y-7 rounded-2xl border bg-card p-5 sm:p-7">
              {[
                { heading: 'About the role', text: result.data.description },
                { heading: 'What you’ll do', text: result.data.responsibilities },
                { heading: 'What you’ll bring', text: result.data.requirements },
                { heading: 'Experience', text: result.data.experience },
                { heading: 'Pay range', text: result.data.compensation },
              ].filter(({ text }) => text).map(({ heading, text }) => (
                <section key={heading}>
                  <h2 className="mb-2 font-heading text-2xl font-semibold">{heading}</h2>
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground sm:text-base">{text}</p>
                </section>
              ))}
            </article>
            <ApplicationForm key={jobId} job={result.data} />
          </div>
        </>
      )}
    </div>
  );
};

const Careers = () => {
  const { jobId } = useParams();
  return <div className="bg-background font-body">{jobId ? <JobDetails jobId={jobId} /> : <CareersIndex />}</div>;
};

export default Careers;
