import { useNavigationDismiss } from '@/hooks/useNavigationDismiss';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import {
  LayoutDashboard, Hotel, BedDouble, LogOut, Menu, X, ClipboardList, CreditCard, Car,
  Bell, UserCog, Landmark, ShieldCheck, FileText, CalendarDays, QrCode,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useBookingStore } from '@/store/bookingStore';
import { useSettingsStore } from '@/store/settingsStore';
import { APP_LOGO_URL } from '@/lib/brand';
import { api, resolveBackendAssetUrl, withAuth } from '@/lib/api';
import BookingAlarmManager from '@/components/notifications/BookingAlarmManager';
import AndroidApkDownloadPrompt from '@/components/AndroidApkDownloadPrompt';

const sidebarLinks = [
  { name: 'Dashboard', path: '/partner', icon: LayoutDashboard },
  { name: 'My Hotels', path: '/partner/hotels', icon: Hotel },
  { name: 'My Cabs', path: '/partner/cabs', icon: Car },
  { name: 'Inventory', path: '/partner/inventory', icon: BedDouble },
  { name: 'Rates', path: '/partner/rates', icon: CalendarDays },
  { name: 'Availability Calendar', path: '/partner/availability', icon: CalendarDays },
  { name: 'Bookings', path: '/partner/bookings', icon: ClipboardList },
  { name: 'Scan & Check-in', path: '/partner/scan', icon: QrCode },
  { name: 'Payments', path: '/partner/payments', icon: CreditCard },
  { name: 'Bank Details', path: '/partner/bank-details', icon: Landmark },
  { name: 'Partner T&C', path: '/partner/terms', icon: FileText },
  { name: 'Profile Settings', path: '/partner/profile-settings', icon: UserCog },
  { name: 'Notices', path: '/partner/communications', icon: Bell },
];

const PartnerLayout = () => {
  const { user, token, logout, refreshMe } = useAuthStore();
  const { partnerBookings, fetchPartnerBookings } = useBookingStore();
  const settings = useSettingsStore((s) => s.settings);
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [approvedListing, setApprovedListing] = useState(false);
  const partnerAvatarUrl = resolveBackendAssetUrl(user?.avatar || user?.profilePicture);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  useNavigationDismiss(sidebarOpen, closeSidebar);

  useEffect(() => {
    if (!token) return;
    void refreshMe();
    let active = true;
    api.get('/partner/onboarding-status', withAuth(token))
      .then((res) => {
        if (active) setApprovedListing(Boolean(res.data?.data?.isApproved));
      })
      .catch(() => {
        if (active) setApprovedListing(false);
      });
    return () => { active = false; };
  }, [refreshMe, token]);

  useEffect(() => {
    if (!token || user?.partnerStatus !== 'approved') return;
    void fetchPartnerBookings();
  }, [fetchPartnerBookings, token, user?.partnerStatus]);

  const bookingCount = partnerBookings.length;
  const isApproved = user?.partnerStatus === 'approved' && approvedListing;
  const operationalRoutes = ['/partner/bookings', '/partner/scan', '/partner/payments'];
  const showApprovalGate = user?.role === 'partner' && !isApproved && operationalRoutes.includes(location.pathname);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="app-viewport flex panel-shell partner-panel-shell">
      <aside
        id="partner-navigation"
        aria-label="Partner navigation"
        className={`partner-panel-sidebar fixed inset-y-0 left-0 z-50 flex w-64 max-w-[calc(100%-3rem)] shrink-0 flex-col overflow-y-auto overscroll-y-contain border-r lg:static lg:max-w-full lg:overflow-visible ${
          sidebarOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible lg:translate-x-0'
        }`}
      >
        <div className="relative flex shrink-0 justify-center border-b border-brand-gold/20 p-4">
          <div className="flex items-center justify-center">
            <img src={APP_LOGO_URL} alt={settings.siteName} className="h-12 w-12 rounded-full object-cover border border-brand-gold/30" />
          </div>
          <button type="button" aria-label="Close navigation" onClick={closeSidebar}
            className="absolute right-2 top-2 inline-flex size-12 items-center justify-center rounded-lg text-white hover:bg-white/10 lg:hidden">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 shrink-0 py-4">
          {sidebarLinks.map((link) => {
            const isActive = location.pathname === link.path;
            const isBookings = link.path === '/partner/bookings';
            return (
              <Link
                key={link.path}
                to={link.path}
                onClick={closeSidebar}
                aria-current={isActive ? "page" : undefined}
                className={`partner-sidebar-link flex min-h-12 items-center gap-3 px-4 py-2 font-body text-sm transition-colors ${
                  isActive ? 'is-active' : ''
                }`}
              >
                <link.icon size={18} className="shrink-0" aria-hidden="true" />
                {link.name}
                {isBookings && bookingCount > 0 && (
                  <span className="ml-auto bg-brand-saffron text-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full">{bookingCount}</span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="shrink-0 p-4 border-t border-brand-gold/20">
          <div className="flex items-center gap-3 mb-3 px-2">
            <div className="w-8 h-8 overflow-hidden rounded-full bg-brand-gold/20 flex items-center justify-center">
              {partnerAvatarUrl ? (
                <img src={partnerAvatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="text-brand-gold font-body text-xs font-bold">{user?.name?.charAt(0) || 'P'}</span>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-body text-xs truncate text-foreground">{user?.name}</p>
              <p className="font-body text-[10px] truncate text-muted-foreground">{user?.businessName}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="partner-sidebar-signout flex min-h-12 items-center gap-2 w-full px-4 py-2 font-body text-xs rounded-lg transition-colors"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </aside>

      {sidebarOpen && <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="partner-panel-hero min-h-16 sm:min-h-20 flex items-center justify-between gap-3 px-3 sm:px-4 lg:px-8">
          <button type="button" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Toggle navigation" aria-expanded={sidebarOpen} aria-controls="partner-navigation" className="partner-header-button lg:hidden inline-flex size-12 shrink-0 items-center justify-center rounded-lg">
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <h1 className="phase5-page-title min-w-0 flex-1 [overflow-wrap:anywhere] font-body text-lg font-semibold sm:text-2xl">
            {sidebarLinks.find((l) => l.path === location.pathname)?.name || 'Partner'}
          </h1>
          <BookingAlarmManager
            token={token}
            user={user}
            enabled={user?.role === 'partner' && user?.partnerStatus === 'approved'}
            viewPath="/partner/bookings"
            onNewBooking={() => void fetchPartnerBookings()}
            className="partner-alarm-manager"
          />
        </header>
        <main className="min-w-0 flex-1 p-3 sm:p-4 lg:p-8">
          <AndroidApkDownloadPrompt role="partner" />
          {showApprovalGate ? (
            <div className="max-w-3xl bg-card border border-border rounded-xl p-6">
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-xl bg-brand-saffron/10 flex items-center justify-center shrink-0">
                  <ShieldCheck size={22} className="text-brand-saffron" />
                </div>
                <div>
                  <h2 className="font-heading text-xl font-semibold text-foreground">Live Operations Locked</h2>
                  <p className="font-body text-sm text-muted-foreground mt-2">
                    Your partner account is currently {user?.partnerStatus || 'pending'}. Complete your onboarding setup from your Dashboard and submit your property for review. Live guest bookings, QR check-in, and payouts unlock once verified and approved.
                  </p>
                  <button onClick={() => navigate('/partner')} className="mt-4 btn-gold px-5 py-2.5 rounded-lg text-sm">
                    Back to Onboarding Checklist
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
};

export default PartnerLayout;
