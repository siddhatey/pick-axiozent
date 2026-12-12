import React from 'react';

export function StickyBottomAd() {
  return (
    <aside
      aria-label="Advertisement"
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#DCE6F0] bg-white/95 backdrop-blur-md dark:border-[#263B55] dark:bg-[#0B1425]/95"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-center px-3 py-1.5 md:py-2">
        <div
          data-ad-slot="bottom-sticky-banner"
          className="flex h-[50px] w-[320px] items-center justify-between rounded-lg border border-dashed border-[#DCE6F0] bg-[#F5F8FC] px-3 text-xs text-[#64748B] dark:border-[#263B55] dark:bg-[#101E35] dark:text-[#A9BCD1] md:h-[90px] md:w-[728px] md:px-5"
        >
          <div className="flex items-center gap-2.5 truncate">
            <span className="font-mono text-[10px] tracking-wider uppercase text-[#24517D] dark:text-[#00C8F0]">
              Ad
            </span>
            <span className="truncate font-medium text-[#101E35] dark:text-white">
              Axiozent Pick Sponsor Slot
            </span>
            <span className="hidden text-[#64748B] dark:text-[#A9BCD1] md:inline">
              · AdSense 728×90 Leaderboard / 320×50 Mobile Banner
            </span>
          </div>
          <span className="shrink-0 font-mono text-[10px] text-[#64748B] dark:text-[#A9BCD1]">
            <span className="md:hidden">320×50</span>
            <span className="hidden md:inline">728×90</span>
          </span>
        </div>
      </div>
    </aside>
  );
}

export function InGridAdCard({ batchNumber }: { batchNumber: number }) {
  return (
    <div
      data-ad-slot="in-grid-24"
      aria-label="Sponsored advertisement"
      className="col-span-2 flex flex-col justify-between rounded-[18px] border border-[#DCE6F0] bg-[#EAF4FA]/70 p-4 dark:border-[#263B55] dark:bg-[#101E35] sm:col-span-1"
    >
      <div className="flex items-center justify-between text-[11px] text-[#64748B] dark:text-[#A9BCD1]">
        <span className="font-mono uppercase tracking-wider">Advertisement</span>
        <span className="font-mono">Slot #{batchNumber}</span>
      </div>
      <div className="my-4 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#DCE6F0] bg-white/80 p-4 text-center dark:border-[#263B55] dark:bg-[#0B1425]/70">
        <p className="font-display text-sm font-semibold text-[#101E35] dark:text-white">
          Sponsored Placement
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
          AdSense in-feed unit keeping Axiozent Pick 100% free and unlimited for studios.
        </p>
      </div>
      <div className="text-right font-mono text-[10px] text-[#64748B] dark:text-[#A9BCD1]">
        Every 24 photos
      </div>
    </div>
  );
}

export function SubmissionRectAd() {
  return (
    <div
      data-ad-slot="submission-confirm-300x250"
      aria-label="Advertisement"
      className="mx-auto flex h-[250px] w-[300px] flex-col justify-between rounded-[16px] border border-[#DCE6F0] bg-[#EAF4FA]/60 p-4 dark:border-[#263B55] dark:bg-[#101E35]"
    >
      <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B] dark:text-[#A9BCD1]">
        <span className="uppercase tracking-wider">Advertisement</span>
        <span>300×250</span>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#DCE6F0] bg-white/90 px-4 text-center dark:border-[#263B55] dark:bg-[#0B1425]/80 my-2.5">
        <p className="font-display text-sm font-semibold text-[#101E35] dark:text-white">
          AdSense Medium Rectangle
        </p>
        <p className="mt-1.5 text-xs text-[#64748B] dark:text-[#A9BCD1]">
          Non-intrusive confirmation placement supporting unlimited free galleries.
        </p>
      </div>
      <div className="text-center font-mono text-[10px] text-[#64748B] dark:text-[#A9BCD1]">
        pick.axiozent.com
      </div>
    </div>
  );
}
