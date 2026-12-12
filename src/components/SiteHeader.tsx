import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

export function SiteHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const isHome = location.pathname === '/';

  return (
    <header className="sticky top-0 z-40 border-b border-[#DCE6F0] bg-white/85 backdrop-blur-md dark:border-[#263B55] dark:bg-[#0B1425]/85">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        {/* Zone 1: Brand mark */}
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-[#101E35] dark:text-white"
        >
          <img
            src="/assets/aistudio/android-chrome-192x192_5ed8f5a7.png"
            alt="Axiozent Pick"
            className="h-7 w-7 rounded-md object-contain"
            referrerPolicy="no-referrer"
          />
          <span className="font-display text-lg font-bold tracking-tight">
            Axiozent Pick
          </span>
        </Link>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-7 text-sm font-medium text-[#64748B] dark:text-[#A9BCD1] md:flex"
        >
          <a
            href={isHome ? '#how-it-works' : '/#how-it-works'}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#101E35] hover:underline hover:underline-offset-4 dark:hover:text-white"
          >
            How It Works
          </a>
          <a
            href={isHome ? '#privacy' : '/#privacy'}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#101E35] hover:underline hover:underline-offset-4 dark:hover:text-white"
          >
            Privacy
          </a>
          <a
            href={isHome ? '#faq' : '/#faq'}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#101E35] hover:underline hover:underline-offset-4 dark:hover:text-white"
          >
            FAQ
          </a>
          <Link
            to="/g/demo-editorial-wedding"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#101E35] hover:underline hover:underline-offset-4 dark:hover:text-white"
          >
            Demo Gallery
          </Link>
        </nav>

        {/* Zone 3: Single primary action + optional PWA install */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden md:block">
            <PWAInstallButton compact label="Install App" />
          </div>
          <Link
            to="/dashboard"
            className="hidden min-h-[40px] items-center justify-center rounded-[12px] bg-[#101E35] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#24517D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00C8F0] dark:bg-[#00C8F0] dark:text-[#0B1425] dark:hover:bg-[#33D6F5] md:inline-flex"
          >
            Studio Dashboard
          </Link>
          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] border border-[#DCE6F0] text-[#101E35] dark:border-[#263B55] dark:text-white md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-[#DCE6F0] bg-white px-4 py-4 dark:border-[#263B55] dark:bg-[#0B1425] md:hidden">
          <nav className="flex flex-col gap-1 text-sm font-medium text-[#101E35] dark:text-white">
            <a
              href={isHome ? '#how-it-works' : '/#how-it-works'}
              onClick={() => setMobileOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-2 hover:bg-[#EAF4FA] dark:hover:bg-[#101E35]"
            >
              How It Works
            </a>
            <a
              href={isHome ? '#privacy' : '/#privacy'}
              onClick={() => setMobileOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-2 hover:bg-[#EAF4FA] dark:hover:bg-[#101E35]"
            >
              Privacy
            </a>
            <a
              href={isHome ? '#faq' : '/#faq'}
              onClick={() => setMobileOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-2 hover:bg-[#EAF4FA] dark:hover:bg-[#101E35]"
            >
              FAQ
            </a>
            <Link
              to="/g/demo-editorial-wedding"
              onClick={() => setMobileOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-2 hover:bg-[#EAF4FA] dark:hover:bg-[#101E35]"
            >
              Demo Gallery
            </Link>
            <Link
              to="/dashboard"
              onClick={() => setMobileOpen(false)}
              className="mt-2 flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#101E35] px-4 py-2.5 text-sm font-semibold text-white dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              Studio Dashboard
            </Link>
            <div className="mt-2 flex justify-center">
              <PWAInstallButton compact label="Save App to Device" />
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
