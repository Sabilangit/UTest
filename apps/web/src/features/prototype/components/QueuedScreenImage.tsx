import { useEffect, useRef, useState } from 'react';
import { ImageOff, RotateCcw } from 'lucide-react';

const MAX_CONCURRENT = 3;
let activeLoads = 0;
const waitQueue: (() => void)[] = [];

function pumpQueue() {
  while (activeLoads < MAX_CONCURRENT && waitQueue.length > 0) {
    const next = waitQueue.shift();
    if (next) {
      activeLoads++;
      next();
    }
  }
}

function enqueueSlot(onGrant: () => void): () => void {
  let state: 'queued' | 'active' | 'done' = 'queued';
  const start = () => {
    if (state !== 'queued') {
      activeLoads = Math.max(0, activeLoads - 1);
      pumpQueue();
      return;
    }
    state = 'active';
    onGrant();
  };

  waitQueue.push(start);
  pumpQueue();

  return () => {
    if (state === 'done') return;
    const prev = state;
    state = 'done';
    if (prev === 'queued') {
      const idx = waitQueue.indexOf(start);
      if (idx !== -1) waitQueue.splice(idx, 1);
    } else if (prev === 'active') {
      activeLoads = Math.max(0, activeLoads - 1);
      pumpQueue();
    }
  };
}

interface QueuedScreenImageProps {
  src: string;
  alt: string;
  className?: string;
}

/** Lazily loads screen thumbnails through a shared 3-slot queue with 1 auto-retry. */
export function QueuedScreenImage({ src, alt, className = '' }: QueuedScreenImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const [inView, setInView] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [manualTick, setManualTick] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'loaded' | 'failed'>('idle');

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin: '160px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    setRetryCount(0);
    setManualTick(0);
  }, [src]);

  useEffect(() => {
    if (!inView) return;

    let cancelled = false;
    setPhase('idle');
    const release = enqueueSlot(() => {
      if (!cancelled) setPhase('loading');
    });
    releaseRef.current = release;

    return () => {
      cancelled = true;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      release();
      if (releaseRef.current === release) releaseRef.current = null;
    };
  }, [inView, src, retryCount, manualTick]);

  const retrySep = src.includes('?') ? '&' : '?';
  const effectiveSrc =
    manualTick > 0
      ? `${src}${retrySep}r=${manualTick}`
      : retryCount > 0
        ? `${src}${retrySep}r=${retryCount}`
        : src;

  const handleLoad = () => {
    releaseRef.current?.();
    releaseRef.current = null;
    setPhase('loaded');
  };

  const handleError = () => {
    releaseRef.current?.();
    releaseRef.current = null;
    if (retryCount < 1) {
      setPhase('idle');
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        setRetryCount((c) => c + 1);
      }, 900);
    } else {
      setPhase('failed');
    }
  };

  return (
    <div ref={containerRef} className={`relative overflow-hidden ${className}`}>
      {phase !== 'loaded' && phase !== 'failed' && (
        <div className="absolute inset-0 bg-zinc-100 animate-pulse" aria-hidden="true" />
      )}

      {phase === 'failed' ? (
        <button
          type="button"
          onClick={() => {
            setRetryCount(0);
            setManualTick(Date.now());
          }}
          title="Muat ulang gambar screen"
          aria-label={`Muat ulang gambar ${alt}`}
          className="w-full h-full flex flex-col items-center justify-center gap-1 bg-zinc-50 text-zinc-400 hover:text-zinc-700 cursor-pointer"
        >
          <ImageOff className="w-3.5 h-3.5" />
          <RotateCcw className="w-2.5 h-2.5" />
        </button>
      ) : (
        (phase === 'loading' || phase === 'loaded') && (
          <img
            src={effectiveSrc}
            alt={alt}
            loading="lazy"
            decoding="async"
            onLoad={handleLoad}
            onError={handleError}
            className={`w-full h-full object-cover transition-opacity duration-150 ${
              phase === 'loaded' ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )
      )}
    </div>
  );
}
