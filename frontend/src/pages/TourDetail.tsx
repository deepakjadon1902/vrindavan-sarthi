import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, MessageCircle, Phone } from 'lucide-react';
import ImageCarousel from '@/components/shared/ImageCarousel';
import SimpleBookingPanel from '@/components/shared/SimpleBookingPanel';
import SEO from '@/components/SEO';
import { api } from '@/lib/api';
import { getCachedListingItem, getPrefetchedDetail } from '@/lib/detailCache';
import { absoluteAssetUrl, absoluteUrl, truncate } from '@/lib/seo';
import { useSettingsStore } from '@/store/settingsStore';

const getLocalDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export interface TourPriceBreakdown {
  pricePerPerson: number;
  persons: number;
  subtotal: number;
  convenienceFee: number;
  total: number;
  advanceAmount: number;
  balanceAmount: number;
}

export const calculateTourPriceBreakdown = (
  pricePerPerson: number | null | undefined,
  persons: number | null | undefined,
): TourPriceBreakdown => {
  const safePrice = typeof pricePerPerson === 'number' && Number.isFinite(pricePerPerson) && pricePerPerson > 0
    ? pricePerPerson
    : 0;
  const safePersons = typeof persons === 'number' && Number.isFinite(persons) && persons > 0
    ? Math.max(1, Math.floor(persons))
    : 1;

  const subtotal = safePrice * safePersons;
  const convenienceFee = Math.round(subtotal * 0.0445);
  const total = subtotal + convenienceFee;
  const advanceAmount = total > 0 ? Math.round(total * 0.3) : 0;
  const balanceAmount = Math.max(0, total - advanceAmount);

  return {
    pricePerPerson: safePrice,
    persons: safePersons,
    subtotal,
    convenienceFee,
    total,
    advanceAmount,
    balanceAmount,
  };
};

const TourDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const companyPhone = useSettingsStore((s) => s.settings.adminPhone);
  const [tour, setTour] = useState<any>(() => getPrefetchedDetail('tours', id) || getCachedListingItem('tours', id) || null);
  const [isLoading, setIsLoading] = useState(true);
  const [travelDate, setTravelDate] = useState(() => getLocalDateKey());
  const [persons, setPersons] = useState(1);

  useEffect(() => {
    const run = async () => {
      if (!id) return;
      setIsLoading(true);
      try {
        const res = await api.get(`/tours/${id}`);
        const payload = res.data?.data;
        setTour(payload && typeof payload === 'object' && !Array.isArray(payload) && Object.keys(payload).length > 0
          ? payload
          : null);
      } catch {
        setTour(null);
      } finally {
        setIsLoading(false);
      }
    };
    void run();
  }, [id]);

  if (isLoading && !tour) {
    return (
      <div className="pt-20 pb-8 text-center min-h-screen bg-background">
        <p className="font-body text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!tour) {
    return (
      <div className="pt-20 pb-8 text-center min-h-screen bg-background">
        <p className="font-heading text-2xl text-muted-foreground">Tour not found</p>
        <Link to="/tours" className="btn-emerald px-6 py-2 rounded-lg text-sm mt-4 inline-block">Back to Tours</Link>
      </div>
    );
  }

  const { pricePerPerson, subtotal, convenienceFee, total, advanceAmount, balanceAmount } = calculateTourPriceBreakdown(
    Number(tour.pricePerPerson || 0),
    persons,
  );
  const phoneDigits = String(companyPhone || '').replace(/\D/g, '');
  const whatsappDigits = phoneDigits;
  const tourImages = Array.isArray(tour.images)
    ? tour.images
    : typeof tour.images === 'string'
      ? [tour.images]
      : [];
  const placesCovered = Array.isArray(tour.placesCovered)
    ? tour.placesCovered
    : typeof tour.placesCovered === 'string'
      ? tour.placesCovered.split(',').map((place: string) => place.trim()).filter(Boolean)
      : [];
  const includedItems = Array.isArray(tour.includes)
    ? tour.includes
    : typeof tour.includes === 'string'
      ? tour.includes.split(',').map((item: string) => item.trim()).filter(Boolean)
      : [];
  const highlights = Array.isArray(tour.highlights)
    ? tour.highlights
    : typeof tour.highlights === 'string'
      ? [tour.highlights]
      : [];
  const allImages = [tour.image, ...tourImages].filter(Boolean);
  const tourDescription = truncate(tour.description || `${tour.name} guided Braj tour package with booking support from Vrindavan Sarthi.`);
  const whatsappMessage = [
    'Radhe Radhe, I want to confirm a tour booking.',
    `Tour: ${tour.name}`,
    travelDate ? `Travel date: ${travelDate}` : '',
    `Persons: ${persons}`,
    tour.destination ? `Destination: ${tour.destination}` : '',
    tour.duration ? `Duration: ${tour.duration}` : '',
    total > 0 ? `Estimated total: Rs. ${total.toLocaleString('en-IN')}` : '',
    'Please confirm availability and payment amount.',
  ].filter(Boolean).join('\n');
  const tourJsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      '@id': `${absoluteUrl(`/tours/${tour._id}`)}#service`,
      name: tour.name,
      description: tourDescription,
      image: allImages.map(absoluteAssetUrl).filter(Boolean),
      provider: { '@type': 'Organization', name: 'Vrindavan Sarthi', url: absoluteUrl('/') },
      areaServed: ['Braj', 'Vrindavan', 'Mathura', 'Govardhan', 'Barsana', 'Gokul', 'Nandgaon'],
      serviceType: 'Guided spiritual tour package',
      offers: { '@type': 'Offer', url: absoluteUrl(`/tours/${tour._id}`), priceCurrency: 'INR', price: pricePerPerson, availability: 'https://schema.org/InStock' },
    },
    { '@context': 'https://schema.org', '@type': 'TouristTrip', name: tour.name, description: tourDescription, itinerary: tour.itinerary || highlights.join(', ') || undefined },
  ];

  return (
    <div className="braj-page pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-10 min-h-screen">
      <SEO title={`${tour.name} Tour Package`} description={tourDescription} image={allImages[0]} canonicalPath={`/tours/${tour._id}`} jsonLd={tourJsonLd} />
      <div className="container mx-auto px-4 max-w-6xl">
        <button onClick={() => navigate(-1)} className="flex items-center gap-2 font-body text-sm text-muted-foreground hover:text-foreground mb-4 mt-0 transition-colors">
          <ArrowLeft size={16} /> Back
        </button>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_385px]">
          <div className="space-y-5">
            <ImageCarousel images={allImages} alt={tour.name} />
            <div className="premium-surface p-5 sm:p-6">
              <p className="font-body text-[11px] font-bold uppercase tracking-[0.18em] text-brand-crimson">Guided tour</p>
              <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h1 className="font-display text-3xl font-bold leading-tight text-foreground md:text-4xl">{tour.name}</h1>
                  <p className="mt-2 font-body text-sm text-muted-foreground">{tour.destination || 'Braj and nearby pilgrimage route'}</p>
                </div>
                <div className="rounded-lg border border-brand-gold/30 bg-brand-gold/10 px-4 py-3 font-body text-sm">
                  <p className="text-muted-foreground">Payment</p>
                  <p className="font-bold text-foreground">After plan confirmation</p>
                </div>
              </div>
              <div className="mt-5 grid gap-3 border-t border-border pt-4 font-body text-sm sm:grid-cols-4">
                <div className="border-l-2 border-brand-gold/60 pl-3"><p className="text-xs text-muted-foreground">Duration</p><p className="mt-1 font-semibold">{tour.duration || 'On request'}</p></div>
                <div className="border-l-2 border-brand-gold/60 pl-3"><p className="text-xs text-muted-foreground">Group</p><p className="mt-1 font-semibold">Max {tour.groupSize || 'custom'}</p></div>
                <div className="border-l-2 border-brand-gold/60 pl-3"><p className="text-xs text-muted-foreground">Cab</p><p className="mt-1 font-semibold">{tour.cabType || 'As required'}</p></div>
                <div className="border-l-2 border-brand-gold/60 pl-3"><p className="text-xs text-muted-foreground">Advance</p><p className="mt-1 font-semibold">30% or full</p></div>
              </div>
            </div>

            {placesCovered.length > 0 && (
              <div className="premium-surface p-5 sm:p-6">
                <h3 className="font-display text-xl font-semibold text-foreground">Places Covered</h3>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {placesCovered.map((place: string) => (
                    <span key={place} className="rounded-lg border border-border bg-secondary/45 px-3 py-2 font-body text-sm text-foreground">{place}</span>
                  ))}
                </div>
              </div>
            )}

            {tour.description && (
              <div className="premium-surface p-5 sm:p-6">
                <h3 className="font-display text-xl font-semibold text-foreground">About this Tour</h3>
                <p className="font-body text-sm text-muted-foreground leading-relaxed">{tour.description}</p>
              </div>
            )}

            {tour.itinerary && (
              <div className="premium-surface p-5 sm:p-6">
                <h3 className="font-display text-xl font-semibold text-foreground">Itinerary</h3>
                <p className="font-body text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{tour.itinerary}</p>
              </div>
            )}

            {includedItems.length > 0 && (
              <div className="premium-surface p-5 sm:p-6">
                <h3 className="font-display text-xl font-semibold text-foreground">Included</h3>
                <div className="mt-4 flex flex-wrap gap-2">
                  {includedItems.map((item: string) => (
                    <span key={item} className="font-body text-sm bg-secondary px-3 py-1.5 rounded-lg border border-border text-secondary-foreground">{item}</span>
                  ))}
                </div>
              </div>
            )}

            <SimpleBookingPanel service="tour" className="bg-white shadow-[0_14px_34px_rgba(15,23,42,0.05)]" />
          </div>

          <div>
            <div className="premium-surface border-brand-gold/45 p-5 shadow-[0_18px_42px_rgba(15,23,42,0.12)] sm:p-6 lg:sticky lg:top-24">
              <p className="font-body text-[11px] font-bold uppercase tracking-[0.18em] text-brand-crimson">Tour request</p>
              <h2 className="mt-1 font-display text-2xl font-bold text-foreground">Check availability</h2>
              <p className="mt-2 font-body text-sm leading-6 text-muted-foreground">Choose your date and group size. Pickup, vehicle, and payment details are confirmed next.</p>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-secondary/50 p-1.5 text-center font-body text-[11px] font-bold text-muted-foreground">
                {['Date', 'Guests', 'Confirm'].map((step, index) => (
                  <div key={step} className="rounded-xl bg-white px-2 py-2 shadow-sm">
                    <span className="mr-1 inline-grid h-5 w-5 place-items-center rounded-full bg-brand-gold/20 text-brand-crimson">{index + 1}</span>
                    {step}
                  </div>
                ))}
              </div>

              <div className="mt-5 space-y-3">
                <div><label className="font-body text-sm font-medium text-foreground mb-1.5 block">Travel date</label><input aria-label="Travel date" type="date" min={getLocalDateKey()} value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="phase3-control w-full px-4 font-body" /></div>
                <div><label className="font-body text-sm font-medium text-foreground mb-1.5 block">Guests</label><input aria-label="Number of guests" type="number" min={1} max={tour.groupSize || 50} value={persons} onChange={(e) => setPersons(Math.max(1, Number(e.target.value || 1)))} className="phase3-control w-full px-4 font-body" /></div>
              </div>

              <div className="mt-5 rounded-lg border border-border bg-secondary/45 p-4">
                <div className="flex justify-between gap-3 font-body text-sm"><span className="text-muted-foreground">Estimated total</span><span className="phase3-money font-bold text-brand-green">{total > 0 ? `Rs. ${total.toLocaleString('en-IN')}` : 'On confirmation'}</span></div>
                {total > 0 && (
                  <div className="mt-2 space-y-1 font-body text-[11px] text-muted-foreground">
                    <p>Base: Rs. {subtotal.toLocaleString('en-IN')}</p>
                    <p>Platform fee: Rs. {convenienceFee.toLocaleString('en-IN')}</p>
                    <p>After confirmation: pay 30% advance Rs. {advanceAmount.toLocaleString('en-IN')} or full amount.</p>
                    <p>Balance if advance paid: Rs. {balanceAmount.toLocaleString('en-IN')}</p>
                  </div>
                )}
              </div>

              <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                <a href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(whatsappMessage)}`} target="_blank" rel="noreferrer" className="btn-emerald min-h-[52px] inline-flex items-center justify-center gap-2 rounded-lg px-5 font-body text-sm font-bold shadow-md">
                  <MessageCircle size={17} /> Confirm on WhatsApp
                </a>
                <a href={`tel:${phoneDigits}`} className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-lg border border-border bg-background px-5 font-body text-sm font-bold text-foreground hover:border-brand-gold/50">
                  <Phone size={17} /> Call Tour Desk
                </a>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2 border-t border-border pt-4 font-body text-xs sm:grid-cols-2">
                <div><p className="text-muted-foreground">Payment</p><p className="font-bold text-foreground">After confirmation</p></div>
                <div><p className="text-muted-foreground">Advance</p><p className="font-bold text-foreground">30% or full</p></div>
              </div>
            </div>
          </div>
        </div>
        {/* Mobile Sticky Booking Bar */}
        <div className="phase3-sticky-bar lg:hidden fixed left-0 right-0 bg-white/95 backdrop-blur-md border-t border-[var(--color-border)] px-4 py-2.5 shadow-[0_-4px_20px_rgba(24,40,33,0.10)] flex items-center justify-between gap-3">
          <div>
            <p className="font-body text-[11px] text-neutral-500 font-medium">Estimated Total ({persons} {persons === 1 ? 'Guest' : 'Guests'})</p>
            <p className="phase3-money font-body text-base font-bold text-slate-900">
              {total > 0 ? `₹${total.toLocaleString('en-IN')}` : 'On Confirmation'}
            </p>
          </div>
          <a
            href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(whatsappMessage)}`}
            target="_blank"
            rel="noreferrer"
            className="btn-emerald min-h-[52px] inline-flex items-center gap-1.5 px-4 text-xs font-bold rounded-xl shadow-sm"
          >
            <MessageCircle size={15} /> Confirm on WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
};

export default TourDetail;
