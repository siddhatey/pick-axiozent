import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

const ADSENSE_CLIENT =
  (import.meta.env.VITE_ADSENSE_CLIENT as string | undefined)?.trim() ||
  'ca-pub-6532388685238628';

const SLOT_BANNER = (import.meta.env.VITE_ADSENSE_SLOT_BANNER as string | undefined)?.trim() || '';
const SLOT_INGRID = (import.meta.env.VITE_ADSENSE_SLOT_INGRID as string | undefined)?.trim() || '';
const SLOT_CONFIRM = (import.meta.env.VITE_ADSENSE_SLOT_CONFIRM as string | undefined)?.trim() || '';

interface AdSenseUnitProps {
  slot: string;
  format?: string;
  fullWidthResponsive?: boolean;
  className?: string;
}

function AdSenseUnit({
  slot,
  format = 'auto',
  fullWidthResponsive = true,
  className = '',
}: AdSenseUnitProps) {
  const insRef = useRef<HTMLModElement | null>(null);
  const pushedRef = useRef(false);

  useEffect(() => {
    if (!slot || pushedRef.current) return;
    const el = insRef.current;
    if (!el || el.getAttribute('data-adsbygoogle-status')) return;
    pushedRef.current = true;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // Ignore AdSense initialization errors when blocked by browser extensions
    }
  }, [slot]);

  return (
    <ins
      ref={insRef}
      className={`adsbygoogle block ${className}`.trim()}
      data-ad-client={ADSENSE_CLIENT}
      data-ad-slot={slot}
      data-ad-format={format}
      data-full-width-responsive={fullWidthResponsive ? 'true' : 'false'}
    />
  );
}

export function StickyBottomAd() {
  const { pathname } = useLocation();

  // Keep studio dashboard and auth/admin workspaces free of manual ad banners
  if (!SLOT_BANNER || pathname.startsWith('/dashboard')) {
    return null;
  }

  return (
    <aside
      aria-label="Advertisement"
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#DCE6F0] bg-white/95 backdrop-blur-md dark:border-[#263B55] dark:bg-[#0B1425]/95"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-center px-3 py-1.5 md:py-2">
        <div className="w-[320px] min-h-[50px] overflow-hidden md:w-[728px] md:min-h-[90px]">
          <AdSenseUnit
            slot={SLOT_BANNER}
            format="horizontal"
            className="h-[50px] w-[320px] md:h-[90px] md:w-[728px]"
          />
        </div>
      </div>
    </aside>
  );
}

export function InGridAdCard({ batchNumber }: { batchNumber: number }) {
  if (!SLOT_INGRID) {
    return null;
  }

  return (
    <div
      data-ad-batch={batchNumber}
      aria-label="Advertisement"
      className="col-span-2 flex flex-col justify-between overflow-hidden rounded-[18px] border border-[#DCE6F0] bg-[#EAF4FA]/70 p-3 dark:border-[#263B55] dark:bg-[#101E35] sm:col-span-1"
    >
      <div className="mb-2 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#64748B] dark:text-[#A9BCD1]">
        <span>Advertisement</span>
      </div>
      <div className="flex flex-1 items-center justify-center overflow-hidden rounded-xl bg-white/80 dark:bg-[#0B1425]/70">
        <AdSenseUnit slot={SLOT_INGRID} format="fluid" className="min-h-[200px] w-full" />
      </div>
    </div>
  );
}

export function SubmissionRectAd() {
  if (!SLOT_CONFIRM) {
    return null;
  }

  return (
    <div
      aria-label="Advertisement"
      className="mx-auto flex w-[300px] flex-col overflow-hidden rounded-[16px] border border-[#DCE6F0] bg-[#EAF4FA]/60 p-2.5 dark:border-[#263B55] dark:bg-[#101E35]"
    >
      <div className="mb-1.5 text-left font-mono text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#A9BCD1]">
        Advertisement
      </div>
      <div className="h-[250px] w-full overflow-hidden rounded-xl bg-white/90 dark:bg-[#0B1425]/80">
        <AdSenseUnit
          slot={SLOT_CONFIRM}
          format="rectangle"
          fullWidthResponsive={false}
          className="h-[250px] w-full"
        />
      </div>
    </div>
  );
}
