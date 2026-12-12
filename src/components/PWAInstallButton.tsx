import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  label?: string;
  compact?: boolean;
}

export function PWAInstallButton({
  label = 'Save Studio App',
  compact = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const baseClass = compact
    ? 'inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-1.5 text-xs font-semibold text-[#101E35] whitespace-nowrap shrink-0 transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white dark:hover:bg-[#101E35]'
    : 'inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border border-[#00C8F0]/40 bg-[#00C8F0]/12 px-4 py-2 text-xs font-semibold text-[#101E35] whitespace-nowrap shrink-0 transition-colors hover:bg-[#00C8F0]/22 dark:text-[#00C8F0]';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button type="button" onClick={handleClick} className={baseClass}>
        {isIOS ? <Smartphone className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
        <span>{label}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Save Axiozent Pick as an app"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-[22px] border border-[#DCE6F0] bg-white p-6 shadow-xl dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#101E35] dark:text-white">
                Save Studio App (PWA)
              </h3>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowGuide(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#64748B] hover:bg-[#EAF4FA] dark:text-[#A9BCD1] dark:hover:bg-[#0B1425]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-3 space-y-2 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
                <li>1. Tap the <strong className="text-[#101E35] dark:text-white">Share</strong> button in Safari&apos;s toolbar.</li>
                <li>2. Scroll down and tap <strong className="text-[#101E35] dark:text-white">Add to Home Screen</strong>.</li>
                <li>3. Launch Axiozent Pick from your home screen to manage incoming client submissions.</li>
              </ol>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
                Open your browser menu (or click the install icon in the address bar) and choose <strong className="text-[#101E35] dark:text-white">Install app</strong> / <strong className="text-[#101E35] dark:text-white">Add to Home screen</strong> so your Studio Dashboard stays one tap away.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[44px] w-full rounded-[12px] bg-[#101E35] px-4 py-2 text-xs font-semibold text-white dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
