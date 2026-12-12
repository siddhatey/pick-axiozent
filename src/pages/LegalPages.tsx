import React, { useState } from 'react';
import { CheckCircle2, Mail, MessageCircle } from 'lucide-react';
import { isValidEmail } from '../lib/driveUtils';

export function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 pb-24 sm:px-6 md:pb-32">
      <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">Legal</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-[#101E35] dark:text-white">
        Privacy Policy
      </h1>
      <p className="mt-2 text-sm text-[#64748B] dark:text-[#A9BCD1]">
        Effective Date: December 2026 · Axiozent Pick (pick.axiozent.com)
      </p>

      <div className="mt-8 space-y-6 rounded-[20px] border border-[#DCE6F0] bg-white p-6 text-sm leading-relaxed text-[#64748B] dark:border-[#263B55] dark:bg-[#101E35] dark:text-[#A9BCD1] sm:p-8">
        <section>
          <h2 className="font-display text-lg font-semibold text-[#101E35] dark:text-white">
            1. Local-First WebAssembly Storage
          </h2>
          <p className="mt-2">
            Axiozent Pick stores studio profiles, approved photographer email lists, gallery metadata, and photo selection records inside a client-side SQLite WebAssembly database persisted to your browser&apos;s IndexedDB. When you share a client selection link, minimal gallery metadata and selected file IDs may be synced via our API so your client&apos;s browser can load the gallery and return their final selections.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[#101E35] dark:text-white">
            2. Google Drive API v3 Usage
          </h2>
          <p className="mt-2">
            Axiozent Pick accesses only the publicly link-shared Google Drive folder ID provided by the photographer to list image filenames and display thumbnails. We do not modify, delete, or permanently copy your original photographs onto our servers.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[#101E35] dark:text-white">
            3. Advertising &amp; Cookies
          </h2>
          <p className="mt-2">
            To keep Axiozent Pick 100% free and unlimited for studios, we display Google AdSense placements in dedicated, non-overlapping slots. AdSense may use cookies or local identifiers in accordance with Google&apos;s privacy disclosures to serve relevant advertisements.
          </p>
        </section>
      </div>
    </main>
  );
}

export function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 pb-24 sm:px-6 md:pb-32">
      <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">Legal</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-[#101E35] dark:text-white">
        Terms of Service
      </h1>
      <p className="mt-2 text-sm text-[#64748B] dark:text-[#A9BCD1]">
        Effective Date: December 2026 · AXIOZENT
      </p>

      <div className="mt-8 space-y-6 rounded-[20px] border border-[#DCE6F0] bg-white p-6 text-sm leading-relaxed text-[#64748B] dark:border-[#263B55] dark:bg-[#101E35] dark:text-[#A9BCD1] sm:p-8">
        <section>
          <h2 className="font-display text-lg font-semibold text-[#101E35] dark:text-white">
            1. Studio Access &amp; Content Ownership
          </h2>
          <p className="mt-2">
            Photographers and studios retain 100% ownership and copyright over all photographs linked from Google Drive. You are responsible for ensuring you have rights to share the linked folders with your clients.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[#101E35] dark:text-white">
            2. Local Database Backups
          </h2>
          <p className="mt-2">
            Because Axiozent Pick relies heavily on browser-side IndexedDB and SQLite WebAssembly, studios are encouraged to download regular <span className="font-mono text-xs">.sqlite</span> or <span className="font-mono text-xs">.json</span> backups from the Studio Dashboard.
          </p>
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold text-[#101E35] dark:text-white">
            3. Acceptable Use
          </h2>
          <p className="mt-2">
            You agree not to circumvent AdSense placements, automate scraping against the Drive proxy endpoint, or use the service for unlawful content distribution.
          </p>
        </section>
      </div>
    </main>
  );
}

export function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !isValidEmail(email) || message.trim().length < 5) {
      setError('Please enter your name, a valid email address, and a brief message.');
      return;
    }
    setError('');
    setSent(true);
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-12 pb-24 sm:px-6 md:pb-32">
      <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">Support</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-[#101E35] dark:text-white">
        Contact Axiozent Pick
      </h1>
      <p className="mt-2 text-sm text-[#64748B] dark:text-[#A9BCD1]">
        Need studio email approval or technical assistance? Reach the AXIOZENT team directly.
      </p>

      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-12">
        <div className="space-y-4 md:col-span-5">
          <a
            href="mailto:support@axiozent.com?subject=Axiozent%20Pick%20Studio%20Inquiry"
            className="flex items-center gap-3 rounded-[16px] border border-[#DCE6F0] bg-white p-4 text-sm font-medium text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#101E35] dark:text-white dark:hover:bg-[#1A2D4D]"
          >
            <Mail className="h-5 w-5 text-[#00C8F0]" />
            <div>
              <p className="font-semibold">Email Support</p>
              <p className="text-xs text-[#64748B] dark:text-[#A9BCD1]">support@axiozent.com</p>
            </div>
          </a>

          <a
            href="https://wa.me/?text=Hello%20Axiozent%20Team%2C%20I%20would%20like%20assistance%20with%20Axiozent%20Pick."
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-[16px] border border-[#DCE6F0] bg-white p-4 text-sm font-medium text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#101E35] dark:text-white dark:hover:bg-[#1A2D4D]"
          >
            <MessageCircle className="h-5 w-5 text-[#16A36A]" />
            <div>
              <p className="font-semibold">WhatsApp Desk</p>
              <p className="text-xs text-[#64748B] dark:text-[#A9BCD1]">Quick studio onboarding</p>
            </div>
          </a>
        </div>

        <div className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35] md:col-span-7">
          {sent ? (
            <div className="flex flex-col items-center py-6 text-center">
              <CheckCircle2 className="h-10 w-10 text-[#16A36A]" />
              <h2 className="mt-3 font-display text-lg font-semibold text-[#101E35] dark:text-white">
                Inquiry Prepared
              </h2>
              <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                Thank you, {name}. You can also open your mail client directly via the button below.
              </p>
              <a
                href={`mailto:support@axiozent.com?subject=${encodeURIComponent(
                  `Axiozent Pick Inquiry from ${name}`
                )}&body=${encodeURIComponent(`From: ${email}\n\n${message}`)}`}
                className="mt-5 inline-flex min-h-[44px] items-center rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white dark:bg-[#00C8F0] dark:text-[#0B1425]"
              >
                Send via Email App
              </a>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                  Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="studio@example.com"
                  className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                  Message
                </label>
                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us about your photography studio or question..."
                  className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
              </div>
              {error && (
                <p className="text-xs font-medium text-[#E5484D]">{error}</p>
              )}
              <button
                type="submit"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425]"
              >
                Send Message
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
