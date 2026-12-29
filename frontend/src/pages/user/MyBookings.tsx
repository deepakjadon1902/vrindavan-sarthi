import BookingReference from '@/components/shared/BookingReference';
import type { MouseEvent } from 'react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BedDouble,
  Calendar,
  Car,
  CheckCircle2,
  Download,
  ClipboardList,
  Clock,
  Hotel,
  IndianRupee,
  Map as MapIcon,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { useBookingStore } from '@/store/bookingStore';
import { formatBookingStatus } from '@/lib/bookingStatus';
import { BookingCountdownTimer } from '@/components/BookingCountdownTimer';

const typeIcon: Record<string, typeof Hotel> = {
  hotel: Hotel,
  room: BedDouble,
  room_type: BedDouble,
  cab: Car,
  tour: MapIcon,
};

const filters = ['All', 'Upcoming', 'Current', 'Pending', 'Waitlist', 'Completed', 'Expired', 'Cancelled'];

const typeLabels: Record<string, string> = {
  cab: 'Cab',
  hotel: 'Hotel',
  room: 'Room',
  room_type: 'Room',
  tour: 'Tour',
};

const formatDate = (date?: string) => {
  if (!date) return '';
  return new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const formatStatus = (status: string) => formatBookingStatus(status);

const pendingStatuses = new Set(['pending', 'pending_property_confirmation', 'awaiting_customer_payment']);

const MyBookings = () => {
  const { user } = useAuthStore();
  const { myBookings, fetchMyBookings, cancelBooking, isLoading } = useBookingStore();
  const [filter, setFilter] = useState('All');
  const [cancelBookingId, setCancelBookingId] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelDetails, setCancelDetails] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const downloadInvoice = async (e: MouseEvent, id: string, bookingId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const token = useAuthStore.getState().token;
    if (!token) return;
    const targetId = id || bookingId;
    if (!targetId) return;
    try {
      setDownloadingId(targetId);
      const res = await api.get(`/bookings/${targetId}/invoice`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.setAttribute('download', `booking-receipt-${bookingId || targetId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
      toast.success('Booking receipt downloaded successfully');
    } catch (err: any) {
      let msg = 'Could not download receipt. Please try again.';
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.message && typeof parsed.message === 'string') {
            msg = parsed.message;
          }
        } catch {
          // Keep safe generic fallback
        }
      } else if (typeof err?.response?.data?.message === 'string') {
        msg = err.response.data.message;
      }
      toast.error(msg);
    } finally {
      setDownloadingId(null);
    }
  };

  useEffect(() => {
    if (!user) return;
    void fetchMyBookings();
  }, [fetchMyBookings, user]);

  useEffect(() => {
    if (!user) return;
    const onFocus = () => void fetchMyBookings();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchMyBookings, user]);

  useEffect(() => {
    if (!user) return;
    const hasPendingWaitlist = myBookings.some((b) => Boolean(b.isWaitlisted) && !b.waitlistAssignedAt && b.bookingStatus !== 'cancelled');
    if (!hasPendingWaitlist) return;
    const id = window.setInterval(() => void fetchMyBookings(), 15000);
    return () => window.clearInterval(id);
  }, [fetchMyBookings, myBookings, user]);

  useEffect(() => {
    if (!user) return;
    const assigned = myBookings.filter((b) => Boolean(b.waitlistAssignedAt) && b.bookingStatus !== 'cancelled');
    if (!assigned.length) return;

    const storageKey = `vvs_waitlist_notified_${user.id || user.email || 'user'}`;
    const seen = new Set(
      String(window.localStorage.getItem(storageKey) || '')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    );

    let changed = false;
    for (const booking of assigned) {
      if (!booking.id || seen.has(booking.id)) continue;
      toast.success(`Your room booking ${booking.bookingId} is now confirmed. You can check in on your booked date.`);
      seen.add(booking.id);
      changed = true;
    }

    if (changed) window.localStorage.setItem(storageKey, Array.from(seen).join(','));
  }, [myBookings, user]);

  const bookings = [...myBookings].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const filtered =
    filter === 'All' ? bookings :
    filter === 'Waitlist' ? bookings.filter(b => Boolean(b.isWaitlisted) && !['cancelled', 'expired', 'payment_failed'].includes(b.bookingStatus)) :
    filter === 'Upcoming' ? bookings.filter(b => b.bookingStatus === 'confirmed') :
    filter === 'Current' ? bookings.filter(b => b.bookingStatus === 'checked_in') :
    filter === 'Pending' ? bookings.filter(b => pendingStatuses.has(b.bookingStatus)) :
    filter === 'Completed' ? bookings.filter(b => ['completed', 'checked_out', 'settled'].includes(b.bookingStatus)) :
    filter === 'Expired' ? bookings.filter(b => b.bookingStatus === 'expired' || b.bookingStatus === 'payment_failed') :
    bookings.filter(b => b.bookingStatus === 'cancelled');

  const stats = [
    { label: 'Total bookings', value: bookings.length, tone: 'text-foreground' },
    { label: 'Confirmed', value: bookings.filter(b => ['confirmed', 'checked_in'].includes(b.bookingStatus)).length, tone: 'text-brand-green' },
    { label: 'Pending', value: bookings.filter(b => pendingStatuses.has(b.bookingStatus)).length, tone: 'text-brand-saffron' },
    {
      label: 'Total spent',
      value: bookings
        .filter((b) => b.paymentStatus === 'paid')
        .reduce((s, b) => s + (Number(b.amountPaidOnline ?? b.advanceAmount ?? b.totalAmount ?? 0) + Number(b.amountPaidToProperty || 0)), 0)
        .toLocaleString('en-IN'),
      tone: 'text-brand-crimson',
      currency: true,
    },
  ];

  const countForFilter = (tab: string) => {
    if (tab === 'All') return bookings.length;
    if (tab === 'Waitlist') return bookings.filter(b => Boolean(b.isWaitlisted) && !['cancelled', 'expired', 'payment_failed'].includes(b.bookingStatus)).length;
    if (tab === 'Upcoming') return bookings.filter(b => b.bookingStatus === 'confirmed').length;
    if (tab === 'Current') return bookings.filter(b => b.bookingStatus === 'checked_in').length;
    if (tab === 'Pending') return bookings.filter(b => pendingStatuses.has(b.bookingStatus)).length;
    if (tab === 'Completed') return bookings.filter(b => ['completed', 'checked_out', 'settled'].includes(b.bookingStatus)).length;
    if (tab === 'Expired') return bookings.filter(b => b.bookingStatus === 'expired' || b.bookingStatus === 'payment_failed').length;
    return bookings.filter(b => b.bookingStatus === 'cancelled').length;
  };

  const statusBadge = (s: string) => {
    if (s === 'confirmed') return { cls: 'bg-brand-green/12 text-brand-green border-brand-green/25', icon: CheckCircle2 };
    if (s === 'checked_in') return { cls: 'bg-blue-50 text-blue-700 border-blue-200', icon: CheckCircle2 };
    if (s === 'checked_out') return { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: CheckCircle2 };
    if (s === 'awaiting_customer_payment') return { cls: 'bg-brand-gold/15 text-brand-crimson border-brand-gold/30', icon: IndianRupee };
    if (s === 'cancelled') return { cls: 'bg-destructive/12 text-destructive border-destructive/25', icon: XCircle };
    if (s === 'expired' || s === 'payment_failed') return { cls: 'bg-destructive/12 text-destructive border-destructive/25', icon: XCircle };
    if (s === 'completed' || s === 'settled') return { cls: 'bg-brand-gold/15 text-brand-crimson border-brand-gold/30', icon: CheckCircle2 };
    return { cls: 'bg-muted text-muted-foreground border-border', icon: Clock };
  };

  const openCancel = (e: MouseEvent, id: string) => {
    e.stopPropagation();
    e.preventDefault();
    setCancelBookingId(id);
    setCancelReason('');
    setCancelDetails('');
  };

  const submitCancel = async () => {
    if (!cancelBookingId || !cancelReason.trim()) return toast.error('Cancellation reason is required');
    if (!cancelDetails.trim()) return toast.error('Cancellation details are required');
    const res = await cancelBooking(cancelBookingId, cancelReason.trim(), cancelDetails.trim());
    if (res.success) {
      toast.success('Cancellation submitted');
      setCancelBookingId('');
      setCancelReason('');
      setCancelDetails('');
    }
    else toast.error(res.error || 'Cancel failed');
  };

  return (
      <div className="phase4-account px-4 pb-16 pt-28 xl:pt-32">
        <div className="container relative mx-auto max-w-6xl">
          <div className="mb-6 flex flex-col gap-4 border-b border-border/70 pb-6 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="premium-kicker">Travel Desk</p>
              <h1 className="mt-1 font-display text-4xl font-bold leading-tight text-foreground md:text-5xl">My Bookings</h1>
              <p className="mt-2 max-w-2xl font-body text-sm leading-6 text-muted-foreground">
                Track stays, Dharamshala requests, cab rides, and tour reservations in one place.
              </p>
            </div>
            <Link
              to="/rooms"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-border bg-white px-4 font-body text-sm font-bold text-foreground shadow-[0_10px_24px_hsl(224_34%_12%_/_0.06)] transition-colors hover:border-brand-gold/55 hover:text-brand-crimson"
            >
              Book Again <ArrowRight size={16} />
            </Link>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.label} className="rounded-lg border border-border bg-white p-4 shadow-[0_12px_30px_hsl(224_34%_12%_/_0.05)]">
                <p className="font-body text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{stat.label}</p>
                <p className={`mt-2 flex items-center font-display text-3xl font-bold leading-none ${stat.tone}`}>
                  {'currency' in stat && stat.currency && <IndianRupee size={19} />}
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          <div className="mb-6 rounded-lg border border-border bg-white p-1 shadow-[0_12px_30px_hsl(224_34%_12%_/_0.05)]">
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter bookings">
              {filters.map((tab) => (
                <button
                  key={tab}
                  onClick={() => setFilter(tab)}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab}
                  className={`inline-flex min-h-12 items-center gap-2 rounded-md px-3.5 py-2 font-body text-sm font-bold whitespace-nowrap transition-colors ${
                    filter === tab
                      ? 'bg-brand-black text-white shadow-[0_8px_18px_hsl(224_38%_10%_/_0.16)]'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                  }`}
                >
                  <span>{tab}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${filter === tab ? 'bg-white/15 text-white' : 'bg-secondary text-muted-foreground'}`}>
                    {countForFilter(tab)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div className="rounded-lg border border-border bg-white p-12 text-center shadow-[0_12px_30px_hsl(224_34%_12%_/_0.05)]">
              <p className="font-body text-muted-foreground">Loading bookings...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-border bg-white p-12 text-center shadow-[0_12px_30px_hsl(224_34%_12%_/_0.05)]">
              <ClipboardList size={48} className="mx-auto mb-5 text-brand-gold/70" />
              <h2 className="font-display text-3xl font-semibold text-foreground mb-2">No bookings yet</h2>
              <p className="font-body text-muted-foreground mb-6">
                Choose a stay, cab, or tour and your bookings will appear here.
              </p>
              <Link to="/hotels" className="btn-emerald px-6 py-3 rounded-lg text-sm inline-flex items-center gap-2 font-semibold">
                Find a Stay <ArrowRight size={16} />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              {cancelBookingId && (
                <div className="rounded-lg border border-destructive/25 bg-white p-5 shadow-[0_12px_30px_hsl(224_34%_12%_/_0.05)] lg:col-span-2">
                  <h2 className="mb-3 font-display text-2xl font-semibold text-foreground">Cancel booking</h2>
                  <div className="grid gap-3 md:grid-cols-2">
                    <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Reason for cancellation" className="h-11 rounded-lg border border-border bg-background/70 px-3 font-body text-sm" />
                    <input value={cancelDetails} onChange={(e) => setCancelDetails(e.target.value)} placeholder="Full details for cancellation request" className="h-11 rounded-lg border border-border bg-background/70 px-3 font-body text-sm" />
                  </div>
                  <p className="mt-3 font-body text-xs leading-5 text-muted-foreground">A 12% cancellation charge will be deducted from the total payment. The remaining amount will be refundable after review.</p>
                  <div className="mt-4 flex gap-2">
                    <button onClick={submitCancel} className="h-10 rounded-lg bg-destructive px-4 font-body text-xs font-bold text-destructive-foreground">Submit Cancellation</button>
                    <button onClick={() => { setCancelBookingId(''); setCancelReason(''); setCancelDetails(''); }} className="h-10 rounded-lg border border-border px-4 font-body text-xs font-bold">Close</button>
                  </div>
                </div>
              )}
              {filtered.map((b) => {
                const Icon = typeIcon[b.bookingType] || ClipboardList;
                const sb = statusBadge(b.bookingStatus);
                const SIcon = sb.icon;
                const isDharamshala = String(b.propertyType || '').toLowerCase() === 'dharamshala';
                const paymentCopy = b.paymentMethod === 'doorstep' ? 'Doorstep payment' : `Online - ${b.paymentStatus.replace(/_/g, ' ')}`;
                const canShowDharamshalaAmount = !isDharamshala || ['awaiting_customer_payment', 'confirmed', 'checked_in', 'checked_out', 'completed', 'settled'].includes(String(b.bookingStatus || ''));
                const canShowDharamshalaContact = isDharamshala && ['awaiting_customer_payment', 'confirmed', 'checked_in', 'checked_out', 'completed', 'settled'].includes(String(b.bookingStatus || ''));
                const acceptedOnlineAmount = Number(isDharamshala ? b.amountPaidOnline : b.advanceAmount || b.totalAmount || 0);

                return (
                  <Link
                    key={b.id}
                    to={`/bookings/${b.id}`}
                    className="group block min-h-[220px] overflow-hidden rounded-2xl border border-border bg-white shadow-[0_4px_16px_rgba(16,24,44,0.06)] transition-all hover:-translate-y-0.5 hover:border-brand-gold/50 hover:shadow-[0_8px_24px_rgba(16,24,44,0.09)]"
                  >
                    <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-stretch">
                      <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-muted sm:h-auto sm:min-h-[168px] sm:w-40 sm:flex-none lg:w-44 xl:w-40">
                        {b.itemImage && b.itemImage !== '/placeholder.svg' ? (
                          <img src={b.itemImage} alt={b.itemName} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-crimson/10 to-brand-gold/10">
                            <Icon size={28} className="text-muted-foreground/50" />
                          </div>
                        )}
                        <div className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/70 bg-white/[0.94] px-2.5 py-1 font-body text-[10px] font-bold text-foreground shadow-sm">
                          <Icon size={11} /> {typeLabels[b.bookingType] || 'Booking'}
                        </div>
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="booking-heading">
                          <div className="booking-heading-details text-brand-crimson"><BookingReference value={b.bookingId} /></div>
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            {b.isWaitlisted && !b.waitlistAssignedAt && (
                              <span className="rounded-full border border-brand-saffron/30 bg-brand-saffron/10 px-2 py-1 font-body text-[10px] font-bold text-brand-saffron">
                                Waitlist
                              </span>
                            )}
                            <span className={`booking-status border font-body font-semibold ${sb.cls}`}>
                              <SIcon size={11} className="shrink-0" aria-hidden="true" /> {formatStatus(b.bookingStatus)}
                            </span>
                          </div>
                        </div>
                        <h3 className="mt-2 [overflow-wrap:anywhere] font-body text-[18px] font-bold leading-6 text-foreground">
                          {b.itemName}
                        </h3>

                        {b.isWaitlisted && !b.waitlistAssignedAt && (
                          <p className="mt-2 font-body text-xs font-semibold text-brand-saffron">
                            Waiting for room assignment
                          </p>
                        )}
                        {b.bookingStatus === 'pending_property_confirmation' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-brand-saffron/25 bg-brand-saffron/10 p-3">
                            <p className="font-body text-xs font-semibold leading-5 text-brand-saffron">
                              Request sent. Host is reviewing availability.
                            </p>
                            {b.requestExpiresAt && (
                              <BookingCountdownTimer
                                timerType="request_approval"
                                expiresAt={b.requestExpiresAt}
                                compact={true}
                              />
                            )}
                          </div>
                        )}
                        {b.bookingStatus === 'awaiting_customer_payment' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-brand-gold/30 bg-brand-gold/10 p-3">
                            <p className="font-body text-xs font-semibold leading-5 text-brand-crimson">
                              Request accepted! Pay {acceptedOnlineAmount > 0 ? `Rs. ${acceptedOnlineAmount.toLocaleString('en-IN')}` : 'the shown amount'} to secure room.
                            </p>
                            {b.paymentHoldExpiresAt && (
                              <BookingCountdownTimer
                                timerType="payment_hold"
                                expiresAt={b.paymentHoldExpiresAt}
                                compact={true}
                              />
                            )}
                          </div>
                        )}
                        {canShowDharamshalaContact && (b.partnerName || b.partnerPhone) && (
                          <div className="mt-2 rounded-lg border border-brand-green/20 bg-brand-green/10 px-3 py-2 font-body text-xs leading-5 text-foreground">
                            <p className="font-bold text-brand-green">Accepted. Dharamshala contact is now available.</p>
                            <p className="mt-0.5 font-semibold">{b.partnerName || 'Dharamshala partner'}{b.partnerPhone ? ` - ${b.partnerPhone}` : ''}</p>
                            <p className="mt-0.5 text-muted-foreground">Any remaining contribution is payable according to the Dharamshala's terms.</p>
                          </div>
                        )}

                        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-body text-[13px] font-semibold text-muted-foreground">
                          {b.checkIn && (
                            <span className="inline-flex items-center gap-1.5"><Calendar size={13} /> {formatDate(b.checkIn)}</span>
                          )}
                          {b.checkOut && <span>to {formatDate(b.checkOut)}</span>}
                        </div>

                        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
                          {canShowDharamshalaAmount && b.totalAmount > 0 && (
                            <div>
                              <span className="flex items-center font-body text-[22px] font-bold leading-none text-brand-crimson">
                                <IndianRupee size={17} />{b.totalAmount.toLocaleString('en-IN')}
                              </span>
                              {Number(b.balanceAmount || b.amountPayableAtProperty || 0) > 0 && ['confirmed', 'checked_in'].includes(b.bookingStatus) && (
                                <p className="mt-1 text-[11px] font-medium text-amber-700">
                                  ₹{(Number(b.balanceAmount || b.amountPayableAtProperty)).toLocaleString('en-IN')} due at check-in
                                </p>
                              )}
                            </div>
                          )}
                          <span className="text-right font-body text-[11px] font-semibold capitalize text-muted-foreground">{paymentCopy}</span>
                        </div>

                        {(() => {
                          const rawStatus = String(b.bookingStatus || '').toLowerCase();
                          const isEligible = Boolean(
                            b.paymentStatus === 'paid' ||
                            ['confirmed', 'checked_in', 'checked_out', 'completed', 'settled'].includes(rawStatus)
                          ) && !(
                            ['pending', 'pending_property_confirmation', 'awaiting_customer_payment', 'rejected_by_property', 'expired', 'expired_property_no_response', 'payment_failed'].includes(rawStatus) &&
                            b.paymentStatus !== 'paid'
                          );
                          const canCancel = rawStatus === 'confirmed';

                          if (!isEligible && !canCancel) return null;

                          return (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                              {isEligible ? (
                                <button
                                  onClick={(e) => downloadInvoice(e, b.id, b.bookingId)}
                                  disabled={downloadingId === (b.id || b.bookingId)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 text-emerald-900 px-3 py-1.5 font-body text-xs font-bold hover:bg-emerald-100 transition-colors disabled:opacity-50 shadow-2xs"
                                >
                                  <Download size={12} className={downloadingId === (b.id || b.bookingId) ? 'animate-bounce' : ''} />
                                  <span>{downloadingId === (b.id || b.bookingId) ? 'Downloading...' : 'PDF Receipt'}</span>
                                </button>
                              ) : <span />}
                              {canCancel && (
                                <button onClick={(e) => openCancel(e, b.id)} className="inline-flex items-center gap-1.5 rounded-md px-0 font-body text-xs font-bold text-destructive hover:underline">
                                  <XCircle size={13} /> Cancel
                                </button>
                              )}
                            </div>
                          );
                        })()}
                        {b.bookingStatus === 'awaiting_customer_payment' && (
                          <span className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-md font-body text-xs font-bold text-brand-crimson group-hover:underline">
                            Pay & confirm <ArrowRight size={13} />
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
  );
};

export default MyBookings;
