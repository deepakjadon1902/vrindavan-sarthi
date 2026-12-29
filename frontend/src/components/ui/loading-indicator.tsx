import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type LoadingIndicatorProps = {
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
};

const sizeClasses = {
  sm: 'size-4',
  md: 'size-5',
  lg: 'size-6',
} as const;

export const LoadingIndicator = ({ label = 'Loading', size = 'md', className }: LoadingIndicatorProps) => (
  <span className={cn('inline-flex items-center justify-center', className)} role="status" aria-label={label}>
    <Loader2 className={cn('animate-spin', sizeClasses[size])} aria-hidden="true" />
    <span className="sr-only">{label}</span>
  </span>
);
