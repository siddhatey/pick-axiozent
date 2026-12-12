import React from 'react';
import { Link } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';

interface SiteFooterProps {
  darkMode: boolean;
  onToggleDark: () => void;
}

export function SiteFooter({ darkMode, onToggleDark }: SiteFooterProps) {
  return (
    <footer className="border-t border-[#DCE6F0] bg-white pb-20 pt-10 dark:border-[#263B55] dark:bg-[#0B1425] md:pb-28">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/aistudio/favicon-32x32_9a9a0b5d.png"
              alt="Axiozent"
              className="h-5 w-5 rounded-sm object-contain"
              referrerPolicy="no-referrer"
            />
            <span className="font-display text-base font-bold text-[#101E35] dark:text-white">
              Axiozent Pick
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#64748B] dark:text-[#A9BCD1]">
            AXIOZENT Tools · Intelligence. Innovation. Impact. · pick.axiozent.com
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-sm text-[#64748B] dark:text-[#A9BCD1]">
          <Link
            to="/privacy"
            className="whitespace-nowrap transition-colors hover:text-[#101E35] dark:hover:text-white"
          >
            Privacy Policy
          </Link>
          <Link
            to="/terms"
            className="whitespace-nowrap transition-colors hover:text-[#101E35] dark:hover:text-white"
          >
            Terms
          </Link>
          <Link
            to="/contact"
            className="whitespace-nowrap transition-colors hover:text-[#101E35] dark:hover:text-white"
          >
            Contact
          </Link>
          <a
            href="https://axiozent.com"
            target="_blank"
            rel="noopener noreferrer"
            className="whitespace-nowrap transition-colors hover:text-[#101E35] dark:hover:text-white"
          >
            axiozent.com
          </a>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] px-3 py-1.5 text-xs font-medium text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:text-white dark:hover:bg-[#101E35]"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5 text-[#00C8F0]" /> : <Moon className="h-3.5 w-3.5 text-[#24517D]" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
