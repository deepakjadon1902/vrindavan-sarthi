import { useNavigationDismiss } from '@/hooks/useNavigationDismiss';
import { useState, useEffect, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X, User, LogOut, ChevronDown, Hotel, MessageCircle, Phone, ShieldCheck, Heart } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import { APP_LOGO_URL, COMPANY_NAME, COMPANY_PHONE_DIGITS, COMPANY_TAGLINE, COMPANY_SUPPORT_HOURS } from '@/lib/brand';
import { resolveBackendAssetUrl } from '@/lib/api';

interface NavLinkItem {
  name: string;
  path: string;
  badge?: string;
}

const navLinks: NavLinkItem[] = [
  { name: 'Stays', path: '/hotels' },
  { name: 'Dharamshalas', path: '/hotels?type=dharamshala', badge: 'Ashrams' },
  { name: 'Rooms', path: '/rooms' },
  { name: 'Cabs', path: '/cabs' },
  { name: 'Tours', path: '/tours' },
  { name: 'Explore Braj', path: '/about' },
  { name: 'Careers', path: '/careers' },
];

const Navbar = () => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobileMenu = useCallback(() => setMobileOpen(false), []);
  useNavigationDismiss(mobileOpen, closeMobileMenu);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, user, logout } = useAuthStore();
  const { shopEnabled } = useSettingsStore((s) => s.settings);
  const avatarUrl = user?.avatar || user?.profilePicture ? resolveBackendAssetUrl(user.avatar || user.profilePicture) : '';
  const avatarInitial = user?.name?.trim().charAt(0).toUpperCase() || 'U';
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setDropdownOpen(false);
  }, [location.pathname, location.search]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.user-menu-container')) {
        setDropdownOpen(false);
      }
    };
    if (dropdownOpen) {
      document.addEventListener('click', handleOutsideClick);
    }
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [dropdownOpen]);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const isCurrentActive = (linkPath: string) => {
    if (linkPath === '/careers') return location.pathname === linkPath || location.pathname.startsWith('/careers/');
    if (linkPath.includes('?')) {
      return location.pathname + location.search === linkPath;
    }
    return location.pathname === linkPath && !location.search.includes('type=dharamshala');
  };

  return (
    <>
      <nav
        className={`fixed top-0 left-0 right-0 z-50 border-b border-[var(--color-border)] bg-white/95 backdrop-blur-md transition-shadow duration-200 ${
          scrolled
            ? 'shadow-[var(--shadow-card)]'
            : ''
        }`}
      >
        <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 xl:h-[72px] items-center justify-between gap-3">
            {/* Brand Logo & Name */}
            <Link to="/" className="group flex items-center gap-3 shrink-0" aria-label={COMPANY_NAME}>
              <img
                src={APP_LOGO_URL}
                alt={COMPANY_NAME}
                width={44}
                height={44}
                loading="eager"
                decoding="async"
                className="h-10 w-10 xl:h-11 xl:w-11 rounded-full border border-[var(--color-accent)]/50 object-cover shadow-sm transition-transform duration-200 group-hover:scale-105"
              />
              <div className="flex flex-col">
                <span className="font-brand text-lg sm:text-xl font-bold tracking-tight text-[var(--color-text-primary)] group-hover:text-[var(--color-primary)] transition-colors">
                  {COMPANY_NAME}
                </span>
                <span className="hidden sm:inline font-ui text-[10px] font-semibold text-[var(--color-text-secondary)] tracking-wider uppercase">
                  {COMPANY_TAGLINE}
                </span>
              </div>
            </Link>

            {/* Desktop Navigation Links — Natural, balanced text links (NOT in a giant pill container) */}
            <div className="hidden xl:flex items-center gap-1">
              {navLinks.map((link) => {
                const active = isCurrentActive(link.path);
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    className={`relative inline-flex min-h-12 items-center gap-1.5 rounded-[var(--radius-small)] px-3 font-ui text-[14px] font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-[var(--color-primary-soft)] font-semibold text-[var(--color-primary)]'
                        : 'text-[var(--color-text-primary)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-primary)]'
                    }`}
                  >
                    <span>{link.name}</span>
                    {link.badge && (
                      <span className="rounded-full bg-[var(--gold-100)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--color-accent-text)]">
                        {link.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>

            {/* Right Action Cluster */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {/* WhatsApp / Call Helpdesk */}
              <a
                href={`https://wa.me/${COMPANY_PHONE_DIGITS}?text=Jai%20Shree%20Krishna!%20Need%20guidance%20with%20Braj%20stay.`}
                target="_blank"
                rel="noreferrer"
                className="hidden sm:inline-flex min-h-12 items-center gap-1.5 rounded-[var(--radius-small)] px-3 font-ui text-xs font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] transition-colors"
                title={`Customer Help Desk (${COMPANY_SUPPORT_HOURS})`}
              >
                <MessageCircle size={15} className="text-[var(--color-primary)] fill-[var(--color-primary-soft)]" />
                <span className="hidden md:inline">Help Desk</span>
              </a>

              {/* My Bookings link */}
              <Link
                to="/bookings"
                className="hidden sm:inline-flex min-h-12 items-center rounded-[var(--radius-small)] px-3 font-ui text-xs sm:text-sm font-medium text-[var(--color-text-primary)] hover:text-[var(--color-primary)] hover:bg-[var(--color-surface-muted)] transition-colors"
              >
                My Bookings
              </Link>

              {/* Airbnb-style User Menu Capsule */}
              <div className="relative user-menu-container hidden sm:block">
                <button
                  type="button"
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex min-h-12 min-w-12 items-center gap-2.5 rounded-full border border-[var(--color-border)] bg-white py-1.5 pl-3 pr-2 shadow-sm hover:shadow-md transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
                  aria-label="User navigation menu"
                  aria-expanded={dropdownOpen}
                >
                  <Menu size={16} className="text-slate-600" />
                  {isAuthenticated && user ? (
                    <div className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-slate-900 text-white font-body text-xs font-bold">
                      {avatarUrl && !avatarFailed ? (
                        <img
                          src={avatarUrl}
                          alt=""
                          className="h-full w-full object-cover"
                          onError={() => setAvatarFailed(true)}
                        />
                      ) : (
                        avatarInitial
                      )}
                    </div>
                  ) : (
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-neutral-100 text-slate-500">
                      <User size={15} />
                    </div>
                  )}
                </button>

                <AnimatePresence>
                  {dropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -4 }}
                      transition={{ duration: 0.12 }}
                      className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-neutral-200 bg-white py-2 shadow-xl z-50 text-left"
                    >
                      {isAuthenticated && user ? (
                        <>
                          <div className="flex items-center gap-3 px-4 py-3 border-b border-neutral-100">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-900 text-white font-body text-sm font-bold">
                              {avatarUrl && !avatarFailed ? (
                                <img
                                  src={avatarUrl}
                                  alt=""
                                  className="h-full w-full object-cover"
                                  onError={() => setAvatarFailed(true)}
                                />
                              ) : (
                                avatarInitial
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-body text-xs text-slate-400">Signed in as</p>
                              <p className="font-body text-sm font-bold text-slate-900 truncate">{user.name}</p>
                              <p className="font-body text-[11px] text-slate-400 truncate">{user.phone || user.email}</p>
                            </div>
                          </div>

                          <div className="py-1">
                            <Link
                              to="/profile"
                              className="flex items-center gap-2.5 px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              Profile Settings
                            </Link>
                            <Link
                              to="/bookings"
                              className="flex items-center gap-2.5 px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              My Bookings
                            </Link>
                            {shopEnabled && (
                              <Link
                                to="/my-orders"
                                className="flex items-center gap-2.5 px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                              >
                                Sacred Store Orders
                              </Link>
                            )}
                          </div>

                          {(user.role === 'partner' || user.role === 'admin') && (
                            <div className="py-1 border-t border-neutral-100">
                              {user.role === 'partner' && (
                                <Link
                                  to="/partner"
                                  className="flex items-center gap-2.5 px-4 py-2 font-body text-sm font-semibold text-amber-800 hover:bg-amber-50 transition-colors"
                                >
                                  <Hotel size={14} />
                                  Partner Portal
                                </Link>
                              )}
                              {user.role === 'admin' && (
                                <Link
                                  to="/admin"
                                  className="flex items-center gap-2.5 px-4 py-2 font-body text-sm font-semibold text-brand-crimson hover:bg-red-50 transition-colors"
                                >
                                  <ShieldCheck size={14} />
                                  Admin Dashboard
                                </Link>
                              )}
                            </div>
                          )}

                          <div className="pt-1 border-t border-neutral-100">
                            <button
                              onClick={handleLogout}
                              className="flex items-center gap-2.5 w-full text-left px-4 py-2 font-body text-sm font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                            >
                              <LogOut size={14} />
                              Sign Out
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="py-1">
                            <Link
                              to="/login"
                              className="flex items-center px-4 py-2 font-body text-sm font-bold text-slate-900 hover:bg-neutral-50 transition-colors"
                            >
                              Log in
                            </Link>
                            <Link
                              to="/register"
                              className="flex items-center px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              Sign up
                            </Link>
                          </div>
                          <div className="my-1 border-t border-neutral-100" />
                          <div className="py-1">
                            <Link
                              to="/bookings"
                              className="flex items-center px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              Find my booking
                            </Link>
                            <Link
                              to="/register?role=partner&businessType=hotel"
                              className="flex items-center px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              Become a Hotel Partner
                            </Link>
                            <Link
                              to="/register?role=partner&businessType=cab"
                              className="flex items-center px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              Become a Cab Partner
                            </Link>
                            <Link
                              to="/login?staff=1&role=partner"
                              className="flex items-center px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              Partner Login
                            </Link>
                            <Link
                              to="/contact"
                              className="flex items-center px-4 py-2 font-body text-sm font-medium text-slate-700 hover:bg-neutral-50 transition-colors"
                            >
                              Help Center
                            </Link>
                          </div>
                        </>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Mobile Menu Toggle Button */}
              <button
                type="button"
                onClick={() => setMobileOpen(!mobileOpen)}
                className="xl:hidden inline-flex h-12 w-12 items-center justify-center rounded-full text-[var(--color-text-primary)] hover:bg-[var(--color-surface-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
                aria-label="Toggle mobile menu"
              >
                {mobileOpen ? <X size={22} /> : <Menu size={22} />}
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Clean Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[60] bg-[var(--green-800)]/40 backdrop-blur-sm xl:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
              className="absolute right-0 top-0 bottom-0 w-4/5 max-w-sm bg-white p-4 sm:p-6 shadow-2xl flex flex-col overflow-y-auto overscroll-y-contain pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-neutral-100">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={APP_LOGO_URL}
                      alt={COMPANY_NAME}
                      className="h-9 w-9 rounded-full border border-amber-500/30 object-cover"
                    />
                    <div>
                      <p className="font-brand text-sm font-bold text-slate-900">{COMPANY_NAME}</p>
                      <p className="font-body text-[10px] leading-tight text-slate-400">{COMPANY_TAGLINE}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setMobileOpen(false)}
                    className="flex h-12 w-12 items-center justify-center rounded-full text-slate-400 hover:bg-neutral-100"
                    aria-label="Close menu"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div className="py-4 space-y-1">
                  <p className="px-3 pb-1 font-body text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Explore Braj
                  </p>
                  {navLinks.map((link) => {
                    const active = isCurrentActive(link.path);
                    return (
                      <Link
                        key={link.path}
                        to={link.path}
                        className={`flex min-h-12 items-center justify-between rounded-xl px-3.5 py-2.5 font-body text-sm font-semibold transition-colors ${
                          active
                            ? 'bg-neutral-100 text-slate-900 font-bold'
                            : 'text-slate-700 hover:bg-neutral-50'
                        }`}
                      >
                        <span>{link.name}</span>
                        {link.badge && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                            {link.badge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>

                <div className="py-3 border-t border-neutral-100 space-y-1">
                  <p className="px-3 pb-1 font-body text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Account & Trips
                  </p>
                  {isAuthenticated && user && (
                    <Link
                      to="/profile"
                      className="flex min-h-12 items-center gap-3 rounded-xl px-3.5 py-2.5 hover:bg-neutral-50"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-900 text-white font-body text-sm font-bold">
                        {avatarUrl && !avatarFailed ? (
                          <img
                            src={avatarUrl}
                            alt=""
                            className="h-full w-full object-cover"
                            onError={() => setAvatarFailed(true)}
                          />
                        ) : (
                          avatarInitial
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-body text-sm font-bold text-slate-900">{user.name}</p>
                        <p className="truncate font-body text-[11px] text-slate-400">View profile</p>
                      </div>
                    </Link>
                  )}
                  <Link
                    to="/bookings"
                    className="flex min-h-12 items-center px-3.5 py-2 font-body text-sm font-semibold text-slate-700 hover:bg-neutral-50 rounded-xl"
                  >
                    My Bookings
                  </Link>
                  {isAuthenticated && (
                    <Link
                      to="/profile"
                      className="flex min-h-12 items-center px-3.5 py-2 font-body text-sm font-semibold text-slate-700 hover:bg-neutral-50 rounded-xl"
                    >
                      Profile Settings
                    </Link>
                  )}
                  {isAuthenticated && user?.role === 'partner' && (
                    <Link
                      to="/partner"
                      className="flex min-h-12 items-center px-3.5 py-2 font-body text-sm font-semibold text-amber-800 hover:bg-amber-50 rounded-xl"
                    >
                      Partner Portal
                    </Link>
                  )}
                  {isAuthenticated && user?.role === 'admin' && (
                    <Link
                      to="/admin"
                      className="flex min-h-12 items-center px-3.5 py-2 font-body text-sm font-semibold text-brand-crimson hover:bg-red-50 rounded-xl"
                    >
                      Admin Panel
                    </Link>
                  )}
                </div>

                {!isAuthenticated && (
                  <div className="border-t border-neutral-100 py-3 space-y-1">
                    <p className="px-3 pb-1 font-body text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Partner access
                    </p>
                    <Link to="/register?role=partner&businessType=hotel" className="flex min-h-12 items-center rounded-xl px-3.5 py-2.5 font-body text-sm font-semibold text-slate-700 hover:bg-neutral-50">
                      Become a Hotel Partner
                    </Link>
                    <Link to="/register?role=partner&businessType=cab" className="flex min-h-12 items-center rounded-xl px-3.5 py-2.5 font-body text-sm font-semibold text-slate-700 hover:bg-neutral-50">
                      Become a Cab Partner
                    </Link>
                    <Link to="/login?staff=1&role=partner" className="flex min-h-12 items-center rounded-xl px-3.5 py-2.5 font-body text-sm font-semibold text-amber-800 hover:bg-amber-50">
                      Partner Login
                    </Link>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-neutral-100 space-y-2">
                <a
                  href={`https://wa.me/${COMPANY_PHONE_DIGITS}?text=Jai%20Shree%20Krishna!%20Need%20help.`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-12 items-center justify-center gap-2 w-full rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 font-body text-sm font-bold text-emerald-800"
                >
                  <MessageCircle size={18} className="text-emerald-600" />
                  WhatsApp Support ({COMPANY_SUPPORT_HOURS})
                </a>

                {isAuthenticated ? (
                  <button
                    onClick={handleLogout}
                    className="flex min-h-12 items-center justify-center gap-2 w-full rounded-xl border border-neutral-200 px-4 py-2.5 font-body text-sm font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut size={16} />
                    Sign Out
                  </button>
                ) : (
                  <Link
                    to="/login"
                    className="flex min-h-12 items-center justify-center gap-2 w-full rounded-xl bg-slate-900 px-4 py-2.5 font-body text-sm font-bold text-white shadow-sm"
                  >
                    <User size={16} />
                    Login / Sign Up
                  </Link>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Navbar;
