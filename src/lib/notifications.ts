export interface SubmissionNotificationRecord {
  id: string;
  gallerySlug: string;
  ownerEmail: string;
  studioName: string;
  clientName: string;
  driveFolderId?: string;
  selectedCount: number;
  submittedAt: string;
  read: boolean;
  csv?: string;
  selections?: Array<{
    filename: string;
    drive_file_id: string;
    selected_at: string;
  }>;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function showSubmissionSystemNotification(
  item: SubmissionNotificationRecord
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const title = `New Photo Selection: ${item.clientName}`;
  const body = `${item.selectedCount} photo${
    item.selectedCount === 1 ? '' : 's'
  } submitted for ${item.studioName}. Open Studio Dashboard to review picks.`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon: '/assets/aistudio/android-chrome-192x192_5ed8f5a7.png',
          badge: '/assets/aistudio/favicon-32x32_9a9a0b5d.png',
          tag: `axz-submission-${item.gallerySlug}`,
          data: { url: '/dashboard', slug: item.gallerySlug },
        });
        return;
      }
    }
    new Notification(title, {
      body,
      icon: '/assets/aistudio/android-chrome-192x192_5ed8f5a7.png',
      tag: `axz-submission-${item.gallerySlug}`,
    });
  } catch {
    // ignore OS notification restrictions in preview iframes
  }
}

export function updatePwaBadge(unreadCount: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (unreadCount > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(unreadCount);
    } else if (typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge();
    }
  } catch {
    // ignore unsupported badge APIs
  }
}
