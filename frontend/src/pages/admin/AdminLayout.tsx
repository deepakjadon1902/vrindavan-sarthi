import { useNavigationDismiss } from '@/hooks/useNavigationDismiss';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import {
  LayoutDashboard, Hotel, BedDouble, Car, Map, ClipboardList,
  Users, LogOut, Menu, X, Handshake, Settings, CreditCard,
  Landmark, UserCheck, Activity, Network, CalendarDays, QrCode, Bell,
  RotateCcw, TrendingUp, HelpCircle, FileText, ShieldAlert, ShieldCheck, Sliders, UserRoundX, BriefcaseBusiness,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSettingsStore } from '@/store/settingsStore';
import { api, withAuth } from '@/lib/api';
import { APP_LOGO_URL } from '@/lib/brand';
import { getSessionCache, setSessionCache } from '@/lib/panelCache';
import BookingAlarmManager from '@/components/notifications/BookingAlarmManager';
import AndroidApkDownloadPrompt from '@/components/AndroidApkDownloadPrompt';
import { hasAdminPermission, hasAnyAdminPermission } from '@/lib/adminPermissions';

const sidebarLinks = [
  { name: 'Dashboard', path: '/admin', icon: LayoutDashboard },
  { name: 'Hotels & Dharamshalas', path: '/admin/hotels', icon: Hotel },
  { name: 'Room Inventory', path: '/admin/inventory', icon: BedDouble },
  { name: 'Availability Calendar', path: '/admin/availability', icon: CalendarDays },
  { name: 'Taxi Booking', path: '/admin/cabs', icon: Car },
  { name: 'Taxi Rates', path: '/admin/cab-fares', icon: ClipboardList },
  { name: 'Tour Packages', path: '/admin/tours', icon: Map },
  { name: 'Partners & KYC', path: '/admin/partners', icon: UserCheck },
  { name: 'Cancellations & Refunds', path: '/admin/cancellations', icon: RotateCcw },
  { name: 'Business Policies', path: '/admin/policies', icon: Sliders },
  { name: 'Revenue & Commission', path: '/admin/revenue', icon: TrendingUp },
  { name: 'Support & Grievances', path: '/admin/support', icon: HelpCircle },
  { name: 'Reports & Analytics', path: '/admin/reports', icon: FileText },
  { name: 'Audit Logs', path: '/admin/audit-logs', icon: ShieldAlert },
  { name: 'Admin Roles & RBAC', path: '/admin/roles', icon: ShieldCheck },
  { name: 'Listing Requests', path: '/admin/partner-requests', icon: Handshake },
  { name: 'Partner Notices', path: '/admin/notifications', icon: Bell },
  { name: 'Bookings', path: '/admin/bookings', icon: ClipboardList },
  { name: 'Scan & Check-in', path: '/admin/scan', icon: QrCode },
  { name: 'Payments', path: '/admin/payments', icon: CreditCard },
  { name: 'Partner Payouts', path: '/admin/partner-payouts', icon: Landmark },
  { name: 'Bank Verification', path: '/admin/bank-verification', icon: ShieldCheck },
  { name: 'Operations', path: '/admin/operations', icon: Activity },
  { name: 'Channel Manager', path: '/admin/channel-manager', icon: Network },
  { name: 'Products', path: '/admin/products', icon: ClipboardList },
  { name: 'Orders', path: '/admin/orders', icon: ClipboardList },
  { name: 'Users', path: '/admin/users', icon: Users },
  { name: 'Careers', path: '/admin/careers', icon: BriefcaseBusiness },
  { name: 'Account Deletion', path: '/admin/account-deletion-requests', icon: UserRoundX },
  { name: 'Settings', path: '/admin/settings', icon: Settings },
];

const AdminLayout = () => {
  const { user, token, logout, refreshMe } = useAuthStore();
  const settings = useSettingsStore((s) => s.settings);
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  useNavigationDismiss(sidebarOpen, closeSidebar);
  const [pendingCount, setPendingCount] = useState(0);
  const scopedFinanceRoles = ['finance_viewer', 'refund_operator', 'refund_approver', 'reconciliation_admin', 'settlement_admin', 'bank_verifier'];
  const deletionScoped = user?.adminRole === 'data_protection_officer';
  const financeScoped = scopedFinanceRoles.includes(user?.adminRole || '');
  const currentLink = sidebarLinks.find((link) => link.path === location.pathname || (
    link.path !== '/admin' && location.pathname.startsWith(`${link.path}/`)
  ));
  const visibleSidebarLinks = sidebarLinks.filter((link) => {
    if (deletionScoped) return link.path === '/admin/account-deletion-requests';
    if (link.path === '/admin/careers') return hasAdminPermission(user?.adminRole, 'manage_careers');
    if (link.path === '/admin/account-deletion-requests') return hasAnyAdminPermission(user?.adminRole, ['manage_users', 'view_account_deletion_requests']);
    if (link.path === '/admin/payments' || link.path === '/admin/revenue' || link.path === '/admin/reports') return hasAdminPermission(user?.adminRole, 'view_finance');
    if (link.path === '/admin/partner-payouts') return hasAdminPermission(user?.adminRole, 'view_finance') && hasAdminPermission(user?.adminRole, 'view_partner_bank_details');
    if (link.path === '/admin/bank-verification') return hasAdminPermission(user?.adminRole, 'view_partner_bank_details');
    if (link.path === '/admin/cancellations') return hasAdminPermission(user?.adminRole, 'view_refunds');
    if (link.path === '/admin/operations') return !financeScoped || hasAnyAdminPermission(user?.adminRole, ['view_reconciliation', 'view_refunds']);
    if (financeScoped) return link.path === '/admin';
    return true;
  });

  useEffect(() => {
    if (token && user?.role === 'admin' && !user.adminRole) void refreshMe();
  }, [token, user?.role, user?.adminRole, refreshMe]);

  useEffect(() => {
    if (!token || !hasAdminPermission(user?.adminRole, 'manage_partners')) return;
    const run = async () => {
      try {
        const cached = getSessionCache<number>('vvs_admin_partner_pending_count', 30_000);
        if (typeof cached === 'number') setPendingCount((current) => (current === 0 ? cached : current));
        const res = await api.get('/partner/requests', { ...withAuth(token), params: { limit: 600 } });
        const data = res.data?.data || {};
        const hotels = Array.isArray(data.hotels) ? data.hotels : [];
        const rooms = Array.isArray(data.rooms) ? data.rooms : [];
        const cabs = Array.isArray(data.cabs) ? data.cabs : [];
        const tours = Array.isArray(data.tours) ? data.tours : [];
        const all = [...hotels, ...rooms, ...cabs, ...tours];
        const next = all.filter((i: any) => i?.approvalStatus === 'pending').length;
        setPendingCount(next);
        setSessionCache('vvs_admin_partner_pending_count', next);
      } catch {
        setPendingCount(0);
      }
    };
    void run();
  }, [token, user?.adminRole]);

  if (deletionScoped && location.pathname !== '/admin/account-deletion-requests') {
    return <Navigate to="/admin/account-deletion-requests" replace />;
  }

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  return (
    <div className="app-viewport flex panel-shell">
      <aside
        id="admin-navigation"
        aria-label="Admin navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 max-w-[calc(100%-3rem)] shrink-0 flex-col overflow-y-auto overscroll-y-contain border-r border-brand-gold/20 panel-sidebar lg:static lg:max-w-full lg:overflow-visible ${
          sidebarOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible lg:translate-x-0'
        }`}
      >
        <div className="relative shrink-0 border-b border-brand-gold/20 p-4">
          <Link to="/admin" className="flex items-center gap-2">
            <img src={APP_LOGO_URL} alt={settings.siteName} className="h-8 w-8 rounded-full object-cover border border-brand-gold/30" />
          </Link>
          <p className="font-body text-xs text-white/55 mt-1">Admin Travel Desk</p>
          <button type="button" aria-label="Close navigation" onClick={closeSidebar}
            className="absolute right-2 top-2 inline-flex size-12 items-center justify-center rounded-lg text-white hover:bg-white/10 lg:hidden">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 shrink-0 py-4">
          {visibleSidebarLinks.map((link) => {
            const isActive = currentLink === link;
            const isPartnerReq = link.path === '/admin/partner-requests';
            return (
              <Link
                key={link.path}
                to={link.path}
                onClick={closeSidebar}
                aria-current={isActive ? "page" : undefined}
                className={`flex min-h-12 items-center gap-3 px-4 py-2 font-body text-sm transition-colors ${
                  isActive
                    ? 'bg-brand-gold text-brand-black border-r-2 border-white'
                    : 'text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                <link.icon size={18} className="shrink-0" aria-hidden="true" />
                {link.name}
                {isPartnerReq && pendingCount > 0 && (
                  <span className="ml-auto bg-brand-saffron text-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full">{pendingCount}</span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="shrink-0 p-4 border-t border-brand-gold/20">
          <div className="flex items-center gap-3 mb-3 px-2">
            <div className="w-8 h-8 rounded-full bg-brand-gold/20 flex items-center justify-center">
              <span className="text-brand-gold font-body text-xs font-bold">
                {user?.name?.charAt(0) || 'A'}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-body text-xs text-white truncate">{user?.name}</p>
              <p className="font-body text-[10px] text-white/55 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="flex min-h-12 items-center gap-2 w-full px-4 py-2 font-body text-xs text-white/70 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </aside>

      {sidebarOpen && <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="panel-hero min-h-16 sm:min-h-20 border-b border-brand-gold/20 flex items-center justify-between gap-3 px-3 sm:px-4 lg:px-8">
          <button type="button" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Toggle navigation" aria-expanded={sidebarOpen} aria-controls="admin-navigation" className="lg:hidden inline-flex size-12 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10">
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <h1 className="min-w-0 flex-1 [overflow-wrap:anywhere] font-heading text-lg font-semibold text-white sm:text-2xl">
            {currentLink?.name || 'Admin'}
          </h1>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <BookingAlarmManager token={token} user={user} enabled={user?.role === 'admin' && !deletionScoped} viewPath="/admin/bookings" />
            <a
              href="/?adminView=1"
              target="_blank"
              rel="noreferrer"
              className="hidden rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 font-body text-xs text-white transition-colors hover:bg-white/20 sm:inline-flex"
            >
              View App
            </a>
            <span className="hidden font-body text-xs text-white/75 lg:inline lg:max-w-48 lg:truncate">{user?.email}</span>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-3 sm:p-4 lg:p-8">
          <AndroidApkDownloadPrompt role="admin" />
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
