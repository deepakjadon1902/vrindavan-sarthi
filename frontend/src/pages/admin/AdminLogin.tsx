import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import { toast } from 'sonner';
import { APP_LOGO_URL } from '@/lib/brand';
import PasswordInput from '@/components/shared/PasswordInput';

const AdminLogin = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { login, isLoading } = useAuthStore();
  const settings = useSettingsStore((s) => s.settings);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await login({ email, password });
    if (result.success) {
      const user = useAuthStore.getState().user;
      if (user?.role === 'admin') {
        toast.success(`Welcome back, Admin${user.name ? ` ${user.name}` : ''}!`);
        navigate('/admin');
      } else {
        useAuthStore.getState().logout();
        toast.error('Access denied. Admin credentials required.');
      }
    } else {
      toast.error(result.error || 'Login failed');
    }
  };

  return (
    <div className="app-viewport flex items-start justify-center bg-foreground px-4 py-5 sm:items-center">
      <div className="w-full max-w-md">
        <div className="mb-4 text-center">
          <img src={APP_LOGO_URL} alt={settings.siteName} className="h-14 w-14 rounded-full object-cover border border-brand-gold/30 mx-auto mb-3" />
          <h1 className="font-brand text-2xl text-brand-gold mb-1">{settings.siteName}</h1>
          <p className="font-heading italic text-lg text-primary-foreground/60">Admin Portal</p>
        </div>

        <div className="bg-card rounded-2xl p-4 sm:p-8 border border-border">
          <h2 className="font-heading text-2xl font-semibold text-foreground mb-6">Admin Sign In</h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-1" className="font-body text-sm font-medium text-foreground mb-1.5 block">Email</label>
              <input id="admin-1" name="admin-1" autoComplete="username"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                placeholder="admin@email.com"
              />
            </div>
            <div>
              <label htmlFor="admin-2" className="font-body text-sm font-medium text-foreground mb-1.5 block">Password</label>
              <PasswordInput id="admin-2"
                required
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                className="w-full px-4 py-3 rounded-lg border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                placeholder="Password"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="btn-crimson w-full py-3.5 rounded-xl text-sm disabled:opacity-50"
            >
              {isLoading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default AdminLogin;
