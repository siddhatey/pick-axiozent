import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Database, FolderCheck, Smartphone, FileSpreadsheet } from 'lucide-react';

const FAQS = [
  {
    q: 'Is Axiozent Pick really free with unlimited galleries?',
    a: 'Yes. Approved studio accounts can create unlimited client galleries with zero per-gallery fees, storage limits, or commissions. Clean, non-overlapping sponsor placements keep the platform free for studios.',
  },
  {
    q: 'How do clients select images from my Google Drive?',
    a: 'Paste any shareable Google Drive folder link in your Studio Dashboard to create a client gallery link. Your photos load directly from Drive without re-uploading your files.',
  },
  {
    q: 'How do I receive my client’s photo selection list?',
    a: 'When your client finishes picking their favorites and taps Submit Selection, you receive an instant alert in your Studio Dashboard with visual previews, a downloadable CSV list, and a one-click ZIP download of only the selected images.',
  },
  {
    q: 'Can I download only the photos my client picked as a ZIP?',
    a: 'Yes. Inside your Studio Dashboard, click ZIP on any submitted gallery to bundle and download only your client’s selected photos—or export the CSV filename list for Lightroom or Capture One.',
  },
  {
    q: 'How do photographers enable Studio Dashboard access?',
    a: 'Go to the Studio Dashboard and enter your email address. If your studio email is not enabled yet, click Request Access to contact the team for quick onboarding.',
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
                Let clients select photos from your Drive and share the list with you.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#64748B] dark:text-[#A9BCD1] sm:text-lg">
                Turn any Google Drive folder into a fast, watermarked mobile gallery. Clients mark their favorites, send the selection list back to your Studio Dashboard, and let you export a CSV or ZIP of only the picked photos.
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
                  alt="Axiozent Pick photography selection workspace"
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
                Extra photo uploads needed
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-[#101E35] dark:text-white tabular-nums">
                Drive
              </p>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                Works directly from your folder
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-[#101E35] dark:text-white tabular-nums">
                ZIP + CSV
              </p>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                Download picked images or list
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
            From your Google Drive folder to final client picks in three steps
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-medium text-[#00C8F0]">01</span>
              <FolderCheck className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
            </div>
            <h3 className="mt-5 font-display text-xl font-semibold text-[#101E35] dark:text-white">
              Link Your Drive Folder
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Paste your shareable Google Drive folder link in the Studio Dashboard and optionally set a target photo count or client password.
            </p>
          </div>

          <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-medium text-[#00C8F0]">02</span>
              <Smartphone className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
            </div>
            <h3 className="mt-5 font-display text-xl font-semibold text-[#101E35] dark:text-white">
              Clients Select &amp; Submit
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Send the gallery link to your client. They view watermarked previews on phone or desktop, mark their favorites, and share the list back with you.
            </p>
          </div>

          <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-medium text-[#00C8F0]">03</span>
              <FileSpreadsheet className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
            </div>
            <h3 className="mt-5 font-display text-xl font-semibold text-[#101E35] dark:text-white">
              Export List or Download ZIP
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Receive instant submission alerts in your Studio app, export the filename CSV, or zip and download only the photos your client selected.
            </p>
          </div>
        </div>
      </section>

      {/* Privacy & Control */}
      <section
        id="privacy"
        className="border-y border-[#DCE6F0] bg-white py-16 dark:border-[#263B55] dark:bg-[#101E35]/60 lg:py-24"
      >
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
              Privacy &amp; Control
            </p>
            <h2
              className="mt-2 font-display text-3xl font-bold tracking-tight text-[#101E35] dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              Your photos stay in your Google Drive. Always under your studio&apos;s control.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Keep your original photography safe inside your own Google Drive account without paying recurring proofing storage fees or re-uploading thousands of frames.
            </p>
            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-[16px] border border-[#DCE6F0] bg-[#F5F8FC] p-5 dark:border-[#263B55] dark:bg-[#0B1425]">
                <Database className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#101E35] dark:text-white">
                  Installable Studio App
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
                  Save Axiozent Pick to your phone or desktop to get instant submission alerts, review client picks visually, and export portable backups.
                </p>
              </div>
              <div className="rounded-[16px] border border-[#DCE6F0] bg-[#F5F8FC] p-5 dark:border-[#263B55] dark:bg-[#0B1425]">
                <FolderCheck className="h-5 w-5 text-[#24517D] dark:text-[#00C8F0]" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#101E35] dark:text-white">
                  Passcodes &amp; Watermarks
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
                  Every client gallery overlays your studio name across previews and supports optional gallery passwords before photos open.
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
