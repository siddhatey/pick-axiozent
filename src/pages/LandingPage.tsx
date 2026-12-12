import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Database, FolderCheck, Smartphone, FileSpreadsheet } from 'lucide-react';

const FAQS = [
  {
    q: 'Is Axiozent Pick truly 100% free with unlimited galleries?',
    a: 'Yes. Approved studio emails can create unlimited client galleries with zero per-gallery fees, storage markups, or commission cuts. The platform is sustained solely by clean, non-overlapping AdSense slots.',
  },
  {
    q: 'How does Google Drive integration work without re-uploading?',
    a: 'Share a public or link-viewable Google Drive folder URL in your Studio Dashboard. Axiozent Pick extracts the folder ID and reads filenames and thumbnails via Google Drive API v3 without copying your RAW or high-res files.',
  },
  {
    q: 'Where are my gallery records and selections stored?',
    a: 'Your studio profile, approved email list, galleries, and selections run inside a WebAssembly SQLite database persisted locally in your browser IndexedDB, with one-click .sqlite/.json backup exports and optional server sync for client link sharing.',
  },
  {
    q: 'What format does the CSV export use?',
    a: 'Every gallery exports a standard UTF-8 CSV containing exact columns: filename,drive_file_id,selected_at—ready for Lightroom, Capture One, or Finder/Explorer filtering.',
  },
  {
    q: 'How do photographers get their email approved?',
    a: 'Visit the Studio Dashboard and enter your email. If your studio email is not yet enabled, use the one-click WhatsApp or Email request button to notify the studio administrator.',
  },
];

export function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <main className="pb-20 md:pb-28">
      {/* Hero Section */}
      <section className="axz-surface-gradient border-b border-[#DCE6F0] dark:border-[#263B55]">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-20">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-xs font-medium tracking-wide text-[#24517D] dark:text-[#00C8F0]">
                AXIOZENT Tools · pick.axiozent.com
              </p>
              <h1
                className="mt-3 font-display text-4xl font-bold tracking-tight text-[#101E35] dark:text-white sm:text-5xl"
                style={{ textWrap: 'balance' }}
              >
                Zero-commission photo selection straight from Google Drive.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#64748B] dark:text-[#A9BCD1] sm:text-lg">
                Give clients a fast, watermarked mobile gallery linked to your Drive folder, track live picks in WebAssembly SQLite, and export clean CSV lists in one click.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  to="/dashboard"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-[12px] bg-[#101E35] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00C8F0] dark:bg-[#00C8F0] dark:text-[#0B1425] dark:hover:bg-[#33D6F5]"
                >
                  <span>Open Studio Dashboard</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/g/demo-editorial-wedding"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-[12px] border border-[#DCE6F0] bg-white px-5 py-3 text-sm font-semibold text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#101E35] dark:text-white dark:hover:bg-[#1A2D4D]"
                >
                  <span>Try Demo Gallery</span>
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[260px] overflow-hidden rounded-[24px] border border-[#DCE6F0] bg-white shadow-sm dark:border-[#263B55] dark:bg-[#101E35]">
                <img
                  src="/src/assets/images/hero_studio_culling_1797083684236.jpg"
                  alt="Axiozent Pick photography culling studio workspace"
                  className="h-full w-full object-cover lg:h-full"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
          </div>

          {/* 4-column summary strip */}
          <div className="mt-12 grid grid-cols-2 gap-6 border-t border-[#DCE6F0] pt-8 dark:border-[#263B55] lg:grid-cols-4">
            <div>
              <p className="font-mono text-2xl font-semibold text-[#101E35] dark:text-white tabular-nums">
                100%
              </p>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                Free &amp; unlimited galleries
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-[#101E35] dark:text-white tabular-nums">
                0 MB
              </p>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                Duplicate cloud uploads needed
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-[#101E35] dark:text-white tabular-nums">
                WASM
              </p>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                SQLite + IndexedDB local storage
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-[#101E35] dark:text-white tabular-nums">
                CSV
              </p>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                Instant filename &amp; Drive ID export
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
            Workflow
          </p>
          <h2
            className="mt-2 font-display text-3xl font-bold tracking-tight text-[#101E35] dark:text-white"
            style={{ textWrap: 'balance' }}
          >
            Built for fast client culling in three clear steps
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-medium text-[#00C8F0]">01</span>
              <FolderCheck className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
            </div>
            <h3 className="mt-5 font-display text-xl font-semibold text-[#101E35] dark:text-white">
              Connect Drive Folder
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Paste any link-shared Google Drive folder URL on your Studio Dashboard. Axiozent Pick extracts the folder ID and verifies image access instantly.
            </p>
          </div>

          <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-medium text-[#00C8F0]">02</span>
              <Smartphone className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
            </div>
            <h3 className="mt-5 font-display text-xl font-semibold text-[#101E35] dark:text-white">
              Clients Pick on Mobile
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Send your short shareable link. Clients browse a responsive proof grid with studio watermark overlays, filter picks, and submit with one tap.
            </p>
          </div>

          <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-medium text-[#00C8F0]">03</span>
              <FileSpreadsheet className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
            </div>
            <h3 className="mt-5 font-display text-xl font-semibold text-[#101E35] dark:text-white">
              Export Final CSV
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Download a clean CSV containing <span className="font-mono text-xs">filename,drive_file_id,selected_at</span> to pull your client&apos;s exact selects into editing.
            </p>
          </div>
        </div>
      </section>

      {/* Privacy & Architecture */}
      <section
        id="privacy"
        className="border-y border-[#DCE6F0] bg-white py-16 dark:border-[#263B55] dark:bg-[#101E35]/60 lg:py-24"
      >
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
              Privacy &amp; Architecture
            </p>
            <h2
              className="mt-2 font-display text-3xl font-bold tracking-tight text-[#101E35] dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              Client-first WebAssembly SQLite. Zero media lock-in.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Unlike traditional proofing platforms that store your client galleries behind recurring subscriptions, Axiozent Pick runs SQLite compiled to WebAssembly directly in your browser and persists records to IndexedDB.
            </p>
            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-[16px] border border-[#DCE6F0] bg-[#F5F8FC] p-5 dark:border-[#263B55] dark:bg-[#0B1425]">
                <Database className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#101E35] dark:text-white">
                  Portable .sqlite &amp; .json Backups
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
                  Export your entire studio database or email allowlist anytime, and restore it across machines with zero lock-in.
                </p>
              </div>
              <div className="rounded-[16px] border border-[#DCE6F0] bg-[#F5F8FC] p-5 dark:border-[#263B55] dark:bg-[#0B1425]">
                <FolderCheck className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#101E35] dark:text-white">
                  Read-Only Drive Streaming
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
                  Photos stream straight from Google Drive thumbnails. Your original files never leave your own Drive account.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-[22px] border border-[#DCE6F0] bg-[#F5F8FC] p-6 dark:border-[#263B55] dark:bg-[#0B1425]">
              <img
                src="/src/assets/images/sample_wedding_ceremony_1797083683625.jpg"
                alt="Editorial wedding proof preview"
                className="aspect-[4/3] w-full rounded-[14px] object-cover"
                referrerPolicy="no-referrer"
              />
              <div className="mt-4 flex items-center justify-between text-xs text-[#64748B] dark:text-[#A9BCD1]">
                <span className="font-mono">AXZ_001_Ceremony_Arch.JPG</span>
                <span>Watermark protected preview</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="text-center">
          <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
            Common Questions
          </p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#101E35] dark:text-white">
            Frequently Asked Questions
          </h2>
        </div>

        <div className="mt-10 divide-y divide-[#DCE6F0] rounded-[20px] border border-[#DCE6F0] bg-white dark:divide-[#263B55] dark:border-[#263B55] dark:bg-[#101E35]">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q} className="px-6 py-4">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="flex min-h-[44px] w-full items-center justify-between gap-4 text-left font-display text-base font-semibold text-[#101E35] dark:text-white"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-[#64748B] transition-transform duration-200 dark:text-[#A9BCD1] ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="pb-2 pt-1 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
