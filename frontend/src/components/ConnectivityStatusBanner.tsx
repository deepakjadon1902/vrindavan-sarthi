import { useEffect } from 'react';
import { CloudOff, RefreshCw, ServerCrash } from 'lucide-react';
import { useNetworkState, startNetworkMonitoring } from '@/lib/networkState';

const ConnectivityStatusBanner = () => {
  const networkState = useNetworkState();

  useEffect(() => startNetworkMonitoring(), []);

  if (networkState === 'online') return null;
  const offline = networkState === 'offline';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 top-0 z-[80] flex min-h-11 items-center justify-center gap-2 px-4 py-2 text-center font-ui text-xs font-semibold shadow-md ${
        offline ? 'bg-slate-900 text-white' : 'bg-amber-950 text-amber-50'
      }`}
    >
      {offline ? <CloudOff size={16} aria-hidden="true" /> : <ServerCrash size={16} aria-hidden="true" />}
      <span>{offline ? "You're offline. Please check your internet connection." : 'Our secure services are temporarily unavailable. Please retry in a moment.'}</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex min-h-8 items-center gap-1 rounded-full border border-current/50 px-3 py-1 hover:bg-white/10"
      >
        <RefreshCw size={13} aria-hidden="true" /> Retry
      </button>
    </div>
  );
};

export default ConnectivityStatusBanner;

