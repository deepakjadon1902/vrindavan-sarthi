import { AlertTriangle, Check, Info, MapPin, Search, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingIndicator } from '@/components/ui/loading-indicator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

const palette = [
  { name: 'Green 50', token: '--green-50', value: '#F0F6F2' },
  { name: 'Green 100', token: '--green-100', value: '#EAF2ED' },
  { name: 'Green 200', token: '--green-200', value: '#C8DED0' },
  { name: 'Green 300', token: '--green-300', value: '#97BBA6' },
  { name: 'Green 400', token: '--green-400', value: '#63977A' },
  { name: 'Green 500', token: '--green-500', value: '#347052' },
  { name: 'Green 600', token: '--green-600', value: '#174B39' },
  { name: 'Green 700', token: '--green-700', value: '#10382A' },
  { name: 'Green 800', token: '--green-800', value: '#09281D' },
  { name: 'Gold 100', token: '--gold-100', value: '#F5EAD4' },
  { name: 'Gold 200', token: '--gold-200', value: '#E8D2A6' },
  { name: 'Gold 300', token: '--gold-300', value: '#D7B973' },
  { name: 'Gold 400', token: '--gold-400', value: '#C69A45' },
  { name: 'Gold 500', token: '--gold-500', value: '#A57B2D' },
  { name: 'Gold 600', token: '--gold-600', value: '#79581D' },
  { name: 'Gold 700', token: '--gold-700', value: '#513A12' },
];

const statuses = [
  { label: 'Confirmed', variant: 'success' as const, icon: Check },
  { label: 'Pending review', variant: 'warning' as const, icon: AlertTriangle },
  { label: 'Cancelled', variant: 'error' as const, icon: AlertTriangle },
  { label: 'Processing', variant: 'info' as const, icon: Info },
  { label: 'Inactive', variant: 'inactive' as const, icon: Info },
];

const DesignSystemPreview = () => (
  <main data-design-system-preview className="min-h-screen bg-[var(--color-background)] px-4 py-8 text-[var(--color-text-primary)] sm:px-6 lg:px-10">
    <div className="mx-auto max-w-[var(--container-max-width)] space-y-8">
      <header className="rounded-[var(--radius-dialog)] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-[var(--shadow-elevated)] sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-ui text-sm font-semibold uppercase tracking-[0.12em] text-[var(--color-accent-text)]">
              VRS Phase 1 · Development only
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold leading-tight sm:text-4xl">Design system preview</h1>
            <p className="mt-3 max-w-2xl font-ui text-base leading-6 text-[var(--color-text-secondary)]">
              Modern Indian Heritage Luxury foundation for customer, partner and administrator interfaces. Illustrative content only.
            </p>
          </div>
          <Badge variant="info">No production data</Badge>
        </div>
      </header>

      <section aria-labelledby="palette-heading">
        <div className="mb-4">
          <h2 id="palette-heading" className="font-display text-2xl font-semibold">Color palette</h2>
          <p className="mt-1 font-ui text-sm text-[var(--color-text-secondary)]">Central green scale with restrained heritage gold accents.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {palette.map((color) => (
            <div key={color.token} className="overflow-hidden rounded-[var(--radius-small)] border border-[var(--color-border)] bg-white">
              <div className="h-16" style={{ backgroundColor: color.value }} aria-hidden="true" />
              <div className="p-2">
                <p className="font-ui text-xs font-semibold">{color.name}</p>
                <p className="mt-0.5 font-mono text-[10px] text-[var(--color-text-secondary)]">{color.value}</p>
                <p className="font-mono text-[10px] text-[var(--color-text-secondary)]">{color.token}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]" aria-label="Typography and controls">
        <Card>
          <CardHeader>
            <p className="font-ui text-sm font-semibold text-[var(--color-accent-text)]">Typography hierarchy</p>
            <CardTitle className="font-display text-3xl">Sacred stays across Braj</CardTitle>
            <CardDescription>Inter keeps operational information clear; Lora adds a calm editorial layer for selected headings.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="font-ui text-xl font-semibold">Property and section title</p>
              <p className="mt-1 font-ui text-base leading-6">Verified accommodation near the temple corridor with readable, accessible body text.</p>
              <p className="mt-1 font-ui text-sm text-[var(--color-text-secondary)]">Secondary metadata · 14px minimum · readable on light surfaces</p>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-small)] bg-[var(--color-surface-muted)] p-4 sm:grid-cols-4">
              <div><p className="font-ui text-xs text-[var(--color-text-secondary)]">Price</p><p className="mt-1 font-ui text-2xl font-bold tabular-nums">₹1,850</p></div>
              <div><p className="font-ui text-xs text-[var(--color-text-secondary)]">Body</p><p className="mt-1 font-ui text-base">16px</p></div>
              <div><p className="font-ui text-xs text-[var(--color-text-secondary)]">Radius</p><p className="mt-1 font-ui text-base">12px</p></div>
              <div><p className="font-ui text-xs text-[var(--color-text-secondary)]">Target</p><p className="mt-1 font-ui text-base">48px</p></div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Button variants</CardTitle>
            <CardDescription>Shared buttons retain existing events and support accessible states.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button>Search stays</Button>
            <Button variant="outline">View details</Button>
            <Button variant="secondary">Alternative</Button>
            <Button variant="ghost">Tertiary</Button>
            <Button className="bg-[var(--gold-400)] text-[var(--color-text-primary)] hover:bg-[var(--gold-500)]">Gold accent</Button>
            <Button variant="destructive">Delete</Button>
            <Button disabled>Disabled</Button>
            <Button aria-busy="true"><LoadingIndicator label="Saving" size="sm" /> Saving</Button>
            <Button size="icon" aria-label="Search preview"><Search aria-hidden="true" /></Button>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-2" aria-label="Forms and status badges">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Form controls</CardTitle>
            <CardDescription>Labels remain above controls, with 52px inputs and visible focus treatment.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="preview-destination">Where in Braj</Label>
              <div className="relative"><MapPin className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-[var(--color-text-secondary)]" aria-hidden="true" /><Input id="preview-destination" className="pl-11" placeholder="Vrindavan, Mathura or Govardhan" /></div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="preview-note">Support note</Label>
              <Textarea id="preview-note" placeholder="Add a short note" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="success"><ShieldCheck aria-hidden="true" /> Verified</Badge>
              <Badge variant="outline">Optional field</Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Semantic status system</CardTitle>
            <CardDescription>Status uses color, text and icon together; labels remain tied to existing backend meaning.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-start gap-3">
            {statuses.map(({ label, variant, icon: Icon }) => <Badge key={label} variant={variant}><Icon aria-hidden="true" /> {label}</Badge>)}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-2" aria-label="Loading and responsive table examples">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Loading and empty surfaces</CardTitle>
            <CardDescription>Stable placeholders avoid layout shifts while existing data is loading.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <div className="flex items-center gap-2 pt-2 font-ui text-sm text-[var(--color-text-secondary)]"><LoadingIndicator label="Loading stays" /> Loading stays</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Responsive table baseline</CardTitle>
            <CardDescription>Operational tables can scroll as a unit on narrow screens without compressing values.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-[var(--radius-small)] border border-[var(--color-border)]">
              <table className="min-w-full text-left font-ui text-sm">
                <thead className="bg-[var(--color-surface-muted)] text-xs uppercase tracking-wide text-[var(--color-text-secondary)]"><tr><th className="px-4 py-3">Stay</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Amount</th></tr></thead>
                <tbody className="divide-y divide-[var(--color-border)] bg-white"><tr><td className="whitespace-nowrap px-4 py-3 font-medium">Illustrative Braj Stay</td><td className="px-4 py-3"><Badge variant="success">Confirmed</Badge></td><td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">₹1,850</td></tr><tr><td className="whitespace-nowrap px-4 py-3 font-medium">Illustrative Dharamshala</td><td className="px-4 py-3"><Badge variant="warning">Pending</Badge></td><td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">₹2,400</td></tr></tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  </main>
);

export default DesignSystemPreview;
