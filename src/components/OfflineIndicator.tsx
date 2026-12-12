import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 left-4 z-40 flex items-center gap-2 rounded-[10px] border border-[#F59E0B]/40 bg-[#101E35] px-3.5 py-2 text-xs font-medium text-white shadow-lg md:bottom-28"
    >
      <WifiOff className="h-3.5 w-3.5 text-[#F59E0B]" />
      <span>Offline Mode — Changes are saved on this device</span>
    </div>
  );
}
