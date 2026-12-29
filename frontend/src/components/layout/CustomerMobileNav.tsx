import { useEffect, useState } from 'react';
import { CalendarCheck, Compass, UserRound } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { resolveBackendAssetUrl } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

const destinations = [
  { label: 'Explore', path: '/', icon: Compass },
  { label: 'My Bookings', path: '/bookings', icon: CalendarCheck },
  { label: 'Profile', path: '/profile', icon: UserRound },
];

const CustomerMobileNav = () => {
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const avatarUrl = resolveBackendAssetUrl(user?.avatar || user?.profilePicture);
  const avatarInitial = user?.name?.trim().charAt(0).toUpperCase() || 'U';
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  return (
    <nav
      aria-label="Customer navigation"
      data-vrs-fixed-nav="customer"
      className="customer-mobile-nav fixed inset-x-0 bottom-0 z-40 border-t border-[var(--color-border)] bg-white/95 shadow-[0_-6px_20px_rgba(24,40,33,0.08)] backdrop-blur-md md:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid min-h-16 max-w-md grid-cols-3 px-2">
        {destinations.map(({ label, path, icon: Icon }) => {
          const active = isActive(path);
          return (
            <Link
              key={path}
              to={path}
              aria-current={active ? 'page' : undefined}
              className={`mx-1 my-1 flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-small)] px-2 font-ui text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
                active
                  ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-muted)]'
              }`}
            >
              {path === '/profile' && user && avatarUrl && !avatarFailed ? (
                <img
                  src={avatarUrl}
                  alt=""
                  aria-hidden="true"
                  onError={() => setAvatarFailed(true)}
                  className={`h-6 w-6 rounded-full object-cover ring-2 ${active ? 'ring-[var(--color-primary)]' : 'ring-transparent'}`}
                />
              ) : path === '/profile' && user ? (
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${active ? 'bg-[var(--color-primary)] text-white' : 'bg-[var(--color-surface-muted)] text-[var(--color-text-secondary)]'}`}
                >
                  {avatarInitial}
                </span>
              ) : (
                <Icon size={24} strokeWidth={active ? 2.4 : 2} aria-hidden="true" />
              )}
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default CustomerMobileNav;
