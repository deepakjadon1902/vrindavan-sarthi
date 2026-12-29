import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon } from 'lucide-react';
import { resolveBackendAssetUrl } from '@/lib/api';
import OptimizedImage from '@/components/shared/OptimizedImage';

interface ImageCarouselProps {
  images: string[];
  alt: string;
  /** Auto-swap interval in ms. Default 3500. */
  intervalMs?: number;
  /** Container height classes. */
  heightClass?: string;
  /** Show small clickable thumbnails below */
  showThumbnails?: boolean;
}

/**
 * Modern detail-page carousel:
 *  - Auto-advances on a timer.
 *  - On hover, the timer pauses and the active slide follows the mouse position
 *    horizontally (move pointer left ↔ right to swap).
 *  - Includes glass-style nav arrows, gradient overlay, and dot indicators.
 */
const ImageCarousel = ({
  images,
  alt,
  intervalMs = 3500,
  heightClass = 'aspect-[4/3] h-auto min-h-[220px] max-h-[320px] sm:aspect-[16/10] sm:min-h-[260px] sm:max-h-[360px] lg:max-h-[400px]',
  showThumbnails = true,
}: ImageCarouselProps) => {
  const safe = useMemo(
    () => (images && images.length > 0 ? images : ['/placeholder.svg']).map((img) => resolveBackendAssetUrl(img) || '/placeholder.svg'),
    [images],
  );
  const [active, setActive] = useState(0);
  const [hovering, setHovering] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setActive((current) => Math.min(current, Math.max(0, safe.length - 1)));
  }, [safe.length]);

  // Auto-advance when not hovering
  useEffect(() => {
    if (hovering || safe.length <= 1) return;
    timerRef.current = window.setInterval(() => {
      setActive((i) => (i + 1) % safe.length);
    }, intervalMs);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [hovering, safe.length, intervalMs]);

  const prev = () => setActive((i) => (i - 1 + safe.length) % safe.length);
  const next = () => setActive((i) => (i + 1) % safe.length);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || safe.length <= 1) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 40) return;
    if (delta < 0) next();
    else prev();
  };

  return (
    <div className="space-y-3">
      <div
        ref={containerRef}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        role="region"
        aria-label={`${alt} photo gallery`}
        className={`relative w-full ${heightClass} overflow-hidden rounded-2xl premium-surface group`}
      >
        {/* Slides */}
        {safe.map((src, i) => (
          <OptimizedImage
            key={i}
            src={src}
            alt={`${alt} ${i + 1}`}
            width={1200}
            height={800}
            loading={i === 0 ? 'eager' : 'lazy'}
            decoding="async"
            {...(i === 0 ? ({ fetchpriority: 'high' } as any) : {})}
            sizes="(min-width: 1024px) 65vw, 100vw"
            className={`absolute inset-0 w-full h-full object-cover transition-all duration-700 ease-out ${
              i === active ? 'opacity-100 scale-100' : 'opacity-0 scale-105'
            }`}
            fallbackSrc="/placeholder.svg"
          />
        ))}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-foreground/50 via-transparent to-transparent" />

        {/* Empty fallback */}
        {safe[0] === '/placeholder.svg' && (
          <div className="absolute inset-0 flex items-center justify-center text-muted-foreground/40">
            <ImageIcon size={48} />
          </div>
        )}

        {/* Arrows */}
        {safe.length > 1 && (
          <>
            <button
              type="button"
              onClick={prev}
              aria-label="Previous image"
              className="premium-icon-button absolute left-3 top-1/2 h-11 w-11 -translate-y-1/2 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              onClick={next}
              aria-label="Next image"
              className="premium-icon-button absolute right-3 top-1/2 h-11 w-11 -translate-y-1/2 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100"
            >
              <ChevronRight size={18} />
            </button>
          </>
        )}

        {/* Counter */}
        {safe.length > 1 && (
          <div aria-live="polite" aria-label="Image position" className="absolute top-3 right-3 rounded-full border border-white/60 bg-white/95 px-3 py-1 font-body text-xs font-semibold text-foreground shadow-sm">
            {active + 1} / {safe.length}
          </div>
        )}

        {/* Dots */}
        {safe.length > 1 && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
            {safe.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setActive(i)}
                aria-label={`Go to image ${i + 1}`}
                aria-current={i === active ? 'true' : undefined}
                className={`h-1.5 rounded-full transition-all ${
                  i === active ? 'w-6 bg-brand-gold' : 'w-1.5 bg-primary-foreground/70'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Thumbnails */}
      {showThumbnails && safe.length > 1 && (
        <div className="flex gap-2 overflow-x-auto px-0.5 pb-1">
          {safe.map((src, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`Show image ${i + 1}`}
              aria-current={i === active ? 'true' : undefined}
              className={`relative h-14 min-w-[4.5rem] flex-shrink-0 overflow-hidden rounded-xl border bg-white transition-all ${
                i === active ? 'border-brand-gold ring-2 ring-brand-gold/40' : 'border-border opacity-75 hover:opacity-100'
              }`}
            >
              <OptimizedImage src={src} fallbackSrc="/placeholder.svg" alt="" width={160} height={128} loading="lazy" decoding="async" sizes="72px" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ImageCarousel;
