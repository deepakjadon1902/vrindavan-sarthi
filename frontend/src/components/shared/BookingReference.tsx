import { Copy } from 'lucide-react';
import { toast } from 'sonner';

interface BookingReferenceProps {
  value: string;
  copyable?: boolean;
}

export default function BookingReference({ value, copyable }: BookingReferenceProps) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Booking reference copied');
    } catch {
      toast.error('Select the booking reference to copy it.');
    }
  };

  return (
    <div className="flex min-w-0 max-w-full items-center gap-1">
      <span className="select-text font-mono text-xs [overflow-wrap:anywhere]">{value}</span>
      {copyable && (
        <button type="button" onClick={copy} aria-label="Copy booking reference"
          className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-md hover:bg-muted">
          <Copy size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
