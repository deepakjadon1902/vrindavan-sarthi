import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, ExternalLink, Globe2, Mail, MapPin, Phone, ShieldCheck, UserRound, Users } from 'lucide-react';
import templeImg from '@/assets/images/temple-about.jpg';
import heroImg from '@/assets/images/hero-vrindavan.jpg';
import { COMPANY_SUPPORT_HOURS } from '@/lib/brand';

const pillars = [
  { icon: ShieldCheck, title: 'Verified Stay Network', desc: 'Hotels, dharamshalas, rooms, cabs, and tours are reviewed before guests rely on them.' },
  { icon: MapPin, title: 'Local Braj Assistance', desc: 'Support across Vrindavan, Mathura, Govardhan, Barsana, Gokul, Nandgaon, and nearby pilgrimage routes.' },
  { icon: CheckCircle2, title: 'Transparent Booking Flow', desc: 'Guests see clear dates, payment status, terms, invoices, and support details without confusion.' },
  { icon: Clock, title: 'Responsive Support', desc: 'The team stays reachable for booking, payment, cancellation, check-in, and travel support.' },
];

const stats = [
  ['500+', 'Pilgrims assisted'],
  ['50+', 'Braj temple routes'],
  [COMPANY_SUPPORT_HOURS.replace(' IST', ''), 'Help Desk hours (IST)'],
  ['1 place', 'Stays, cabs, tours'],
];

const teamMembers = [
  {
    name: 'Shree Sanjay Sharma',
    role: 'Founder',
    intro: 'Provides the vision, stewardship, and long-term direction that guide Vrindavan Sarthi’s service standards and relationship with the Braj community.',
  },
  {
    name: 'Mr Manoj Sen',
    role: 'Co-founder & Management',
    photo: '/photos/manoj.jpg',
    photoAlt: 'Mr Manoj Sen, Co-founder and Management at Vrindavan Sarthi',
    intro: 'Supports business management, operational planning, and the disciplined delivery of dependable travel and pilgrimage services.',
  },
  {
    name: 'Deepak Jadon',
    role: 'Developer & Designer',
    photo: '/photos/deepak.png',
    photoAlt: 'Deepak Jadon, Developer and Designer at Vrindavan Sarthi',
    intro: 'Designed and developed this application, bringing together the customer experience, booking workflows, administrative tools, and visual system.',
    contact: true,
  },
];

const About = () => {
  return (
    <div className="phase4-document pb-12">
      <section className="relative min-h-[560px] overflow-hidden">
        <img src={heroImg} alt="Vrindavan temple view" width={1600} height={900} loading="eager" decoding="async" sizes="100vw" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-brand-black/86 via-brand-black/58 to-transparent" />
        <div className="container relative mx-auto flex min-h-[560px] items-center px-4">
          <div className="max-w-3xl py-16 text-white">
            <p className="font-body text-xs font-bold uppercase tracking-[0.22em] text-brand-gold">About Vrindavan Sarthi</p>
            <h1 className="mt-4 font-heading text-4xl font-bold leading-tight sm:text-5xl lg:text-6xl">
              Reliable pilgrimage travel support across Braj.
            </h1>
            <p className="mt-5 max-w-2xl font-body text-base leading-8 text-white/86">
              We help pilgrims find verified stays, practical transport, and guided local support so their energy stays focused on darshan, family, and devotion.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/hotels" className="btn-emerald inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm">
                Explore Stays <ArrowRight size={16} />
              </Link>
              <Link to="/contact" className="inline-flex items-center gap-2 rounded-lg border border-white/35 bg-white/12 px-5 py-3 font-body text-sm font-semibold text-white backdrop-blur hover:bg-white/18">
                <Phone size={16} /> Contact Support
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white py-10 lg:py-14">
        <div className="container mx-auto grid gap-8 px-4 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div className="overflow-hidden rounded-lg border border-border">
            <img src={templeImg} alt="Braj region temple architecture" width={900} height={675} className="aspect-[4/3] h-full w-full object-cover" loading="lazy" decoding="async" sizes="(min-width: 1024px) 45vw, 100vw" />
          </div>
          <div>
            <p className="font-body text-xs font-bold uppercase tracking-[0.2em] text-brand-crimson">Our Work</p>
            <h2 className="mt-3 font-heading text-3xl font-bold leading-tight text-foreground sm:text-4xl">
              A practical bridge between pilgrims and trusted local services.
            </h2>
            <p className="mt-4 font-body text-sm leading-7 text-muted-foreground">
              Vrindavan Sarthi brings verified hotels, dharamshalas, room inventory, cabs, tours, and support workflows into one dependable platform. We care about clear information, reachable people, and fewer last-minute surprises.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              {stats.map(([value, label]) => (
                <div key={label} className="rounded-lg border border-border bg-muted/35 p-4">
                  <p className="font-heading text-3xl font-bold text-brand-crimson">{value}</p>
                  <p className="mt-1 font-body text-xs font-semibold text-muted-foreground">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="bg-background py-10 lg:py-14" aria-labelledby="leadership-heading">
        <div className="container mx-auto px-4">
          <div className="max-w-2xl">
            <p className="font-body text-xs font-bold uppercase tracking-[0.2em] text-brand-crimson">The People Behind Vrindavan Sarthi</p>
            <h2 id="leadership-heading" className="mt-3 font-heading text-3xl font-bold text-foreground sm:text-4xl">Leadership, management, and product craft.</h2>
            <p className="mt-4 font-body text-sm leading-7 text-muted-foreground">
              Our team combines local service leadership with thoughtful operations and dependable technology to make every Braj journey easier to plan.
            </p>
          </div>
          <div className="mx-auto mt-8 grid max-w-5xl gap-4 md:grid-cols-3">
            {teamMembers.map((member) => (
              <article key={member.name} className="flex h-full flex-col rounded-xl border border-border bg-card p-5 shadow-sm">
                <div className="mb-5 flex h-36 items-center justify-center">
                  {member.photo ? (
                    <img src={member.photo} alt={member.photoAlt} width={160} height={160} loading="lazy" decoding="async" className="h-36 w-36 rounded-2xl border border-border object-contain bg-brand-gold/10 shadow-sm" />
                  ) : (
                    <div className="flex size-36 items-center justify-center rounded-2xl border border-border bg-brand-gold/10 text-brand-crimson shadow-sm">
                      <UserRound size={42} strokeWidth={1.5} aria-hidden="true" />
                    </div>
                  )}
                </div>
                <h3 className="mt-5 font-heading text-xl font-bold text-foreground">{member.name}</h3>
                <p className="mt-1 font-body text-sm font-semibold text-brand-crimson">{member.role}</p>
                <p className="mt-4 font-body text-sm leading-6 text-muted-foreground">{member.intro}</p>
                {member.contact && (
                  <address className="mt-5 space-y-2 border-t border-border pt-4 not-italic font-body text-sm">
                    <a href="tel:+919149370081" className="flex items-center gap-2 text-foreground transition-colors hover:text-brand-crimson">
                      <Phone size={15} aria-hidden="true" /> <span>+91 91493 70081</span>
                    </a>
                    <a href="mailto:deepakjadon1907@gmail.com" className="flex items-center gap-2 break-all text-foreground transition-colors hover:text-brand-crimson">
                      <Mail size={15} aria-hidden="true" /> <span>deepakjadon1907@gmail.com</span>
                    </a>
                    <a href="https://djportfoli0.netlify.app" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 break-all text-foreground transition-colors hover:text-brand-crimson">
                      <Globe2 size={15} aria-hidden="true" /> <span>djportfoli0.netlify.app</span> <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  </address>
                )}
              </article>
            ))}
          </div>
          <p className="mt-6 max-w-4xl font-body text-xs leading-5 text-muted-foreground">
            Team information is provided for legitimate business identification and communication purposes. Role descriptions are informational and reflect operational responsibilities; they do not independently create a partnership, agency, employment relationship, or authority to bind the company beyond applicable written authorization.
          </p>
        </div>
      </section>

      <section className="bg-royal-dark py-10 lg:py-14">
        <div className="container mx-auto px-4">
          <div className="max-w-2xl">
            <p className="font-body text-xs font-bold uppercase tracking-[0.2em] text-brand-crimson">How We Help</p>
            <h2 className="mt-3 font-heading text-3xl font-bold text-foreground">Built for trust, clarity, and local care.</h2>
          </div>
          <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {pillars.map((item) => (
              <div key={item.title} className="rounded-lg border border-border bg-white p-5 shadow-sm">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-gold/12 text-brand-crimson">
                  <item.icon size={21} />
                </div>
                <h3 className="mt-4 font-heading text-xl font-bold text-foreground">{item.title}</h3>
                <p className="mt-2 font-body text-sm leading-6 text-muted-foreground">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-background py-10 lg:py-14">
        <div className="container mx-auto px-4">
          <div className="grid overflow-hidden rounded-lg border border-border bg-card lg:grid-cols-[1fr_0.9fr]">
            <div className="p-6 sm:p-8 lg:p-10">
              <p className="font-body text-xs font-bold uppercase tracking-[0.2em] text-brand-crimson">Transparency</p>
              <h2 className="mt-3 font-heading text-3xl font-bold text-foreground">Simple systems behind a smoother Braj visit.</h2>
              <p className="mt-4 font-body text-sm leading-7 text-muted-foreground">
                We keep booking status, payment verification, property policies, support details, and partner operations visible to the right people at the right time. Guests get confidence; partners get structured tools; admins get a clear ledger.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/rooms" className="btn-emerald inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm">
                  Browse Rooms <ArrowRight size={16} />
                </Link>
                <Link to="/cabs" className="rounded-lg border border-border bg-white px-5 py-3 font-body text-sm font-semibold text-foreground hover:border-brand-gold/50">
                  View Cabs
                </Link>
              </div>
            </div>
            <div className="grid border-t border-border bg-muted/30 lg:border-l lg:border-t-0">
              {[
                ['Guest-first', 'Clear booking and support flow from search to check-in.'],
                ['Partner-ready', 'Inventory, payments, notices, bank details, and payout visibility.'],
                ['Admin-controlled', 'Approval, verification, cancellation, and settlement oversight.'],
              ].map(([title, desc]) => (
                <div key={title} className="border-b border-border p-5 last:border-b-0">
                  <div className="flex items-start gap-3">
                    <Users size={18} className="mt-1 text-brand-gold" />
                    <div>
                      <h3 className="font-heading text-lg font-bold text-foreground">{title}</h3>
                      <p className="mt-1 font-body text-sm leading-6 text-muted-foreground">{desc}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default About;
