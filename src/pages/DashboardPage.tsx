import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  Bell,
  BellRing,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Images,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type ApprovedEmailRecord,
  type GalleryRecord,
  type SelectionRecord,
  checkEmailAccess,
  deleteGalleryBySlug,
  exportJsonBackup,
  exportSqliteBinary,
  getActiveSuperAdminEmailSync,
  getGalleryCountsByEmail,
  getSelections,
  getStudioProfile,
  getWasmDb,
  importJsonBackup,
  importSqliteBinary,
  listApprovedEmails,
  listGalleries,
  markGallerySubmitted,
  replaceApprovedEmails,
  replaceSelections,
  saveGallery,
  saveStudioProfile,
  setActiveSuperAdminEmail,
  upsertApprovedEmail,
} from '../lib/wasmDb';
import { extractDriveFolderId, isValidEmail, slugify } from '../lib/driveUtils';
import { downloadRawCsvString, downloadSelectionsCsv } from '../lib/csvExport';
import { downloadSelectedPhotosZip } from '../lib/zipExport';
import {
  type DrivePhoto,
  encodeGalleryShareParam,
  fetchDriveFilesClient,
  resolvePhotoUrls,
  safeFetchJson,
} from '../lib/driveClient';
import {
  clearInMemorySession,
  getAuthHeaders,
  getInMemorySession,
  setInMemorySession,
} from '../lib/authMemory';
import { hashGalleryPasscode } from '../lib/passcode';
import {
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  showSubmissionSystemNotification,
  type SubmissionNotificationRecord,
  updatePwaBadge,
} from '../lib/notifications';
import { AdminPanel } from '../components/AdminPanel';
import { PWAInstallButton } from '../components/PWAInstallButton';

type DashboardTab = 'galleries' | 'backup' | 'admin';
type GalleryFilter = 'all' | 'submitted' | 'active';

export function DashboardPage() {
  const initialSession = getInMemorySession();
  const [signedInEmail, setSignedInEmail] = useState<string>(initialSession.email);
  const [emailInput, setEmailInput] = useState(initialSession.email);
  const [checking, setChecking] = useState(true);
  const [backendApiActive, setBackendApiActive] = useState(true);
  const [persistentStorageEnabled, setPersistentStorageEnabled] = useState<boolean | null>(null);
  const [realtimeCapabilities, setRealtimeCapabilities] = useState<{ sse: boolean; ws: boolean }>({
    sse: false,
    ws: false,
  });
  const [accessState, setAccessState] = useState<{
    checkedEmail: string;
    approved: boolean;
    isAdmin: boolean;
  } | null>(null);
  const [signInError, setSignInError] = useState('');
  const [superAdminEmail, setSuperAdminEmail] = useState(getActiveSuperAdminEmailSync());
  const didAutoInitRef = useRef(false);

  const [activeTab, setActiveTab] = useState<DashboardTab>('galleries');

  // Studio & Galleries State
  const [studioName, setStudioName] = useState('');
  const [clientName, setClientName] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [targetCount, setTargetCount] = useState('');
  const [clientPasscode, setClientPasscode] = useState('');
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    source?: string;
    count?: number;
    previews?: DrivePhoto[];
  } | null>(null);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const [galleries, setGalleries] = useState<GalleryRecord[]>([]);
  const [gallerySearch, setGallerySearch] = useState('');
  const [galleryFilter, setGalleryFilter] = useState<GalleryFilter>('all');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [copiedFilenamesSlug, setCopiedFilenamesSlug] = useState<string | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);
  const [syncingSlug, setSyncingSlug] = useState<string | null>(null);
  const [editingGallery, setEditingGallery] = useState<GalleryRecord | null>(null);
  const [editPasscode, setEditPasscode] = useState('');
  const [editClearPasscode, setEditClearPasscode] = useState(false);
  const [editSaving, setEditSaving] = useState(false);

  // Submission notifications & Visual Review Modal state
  const [notifications, setNotifications] = useState<SubmissionNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotificationsPanel, setShowNotificationsPanel] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const [reviewModal, setReviewModal] = useState<{
    gallery: GalleryRecord;
    selections: SelectionRecord[];
    loading: boolean;
  } | null>(null);
  const [brokenReviewImages, setBrokenReviewImages] = useState<Record<string, boolean>>({});
  const [clearingNotifId, setClearingNotifId] = useState<string | null>(null);
  const [bufferNotice, setBufferNotice] = useState('');
  const knownNotifIdsRef = useRef<Set<string> | null>(null);
  const notifPollInFlightRef = useRef(false);
  const reviewModalSlugRef = useRef<string | null>(null);

  // Admin state
  const [approvedEmails, setApprovedEmails] = useState<ApprovedEmailRecord[]>([]);
  const [galleryCounts, setGalleryCounts] = useState<Record<string, number>>({});

  const [backupNotice, setBackupNotice] = useState('');
  const [csvNotice, setCsvNotice] = useState('');
  const [refreshingWorkspace, setRefreshingWorkspace] = useState(false);
  const [zipProgress, setZipProgress] = useState<{
    slug: string;
    completed: number;
    total: number;
  } | null>(null);
  const galleriesRef = useRef<GalleryRecord[]>([]);
  const sqliteInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    galleriesRef.current = galleries;
  }, [galleries]);

  useEffect(() => {
    reviewModalSlugRef.current = reviewModal?.gallery.slug ?? null;
  }, [reviewModal]);

  const extractedFolderId = useMemo(() => extractDriveFolderId(driveUrl), [driveUrl]);

  const filteredGalleries = useMemo(() => {
    const q = gallerySearch.trim().toLowerCase();
    return galleries.filter((g) => {
      if (galleryFilter === 'submitted' && !g.submittedAt) return false;
      if (galleryFilter === 'active' && g.submittedAt) return false;
      if (!q) return true;
      return (
        g.clientName.toLowerCase().includes(q) ||
        g.studioName.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q)
      );
    });
  }, [galleries, galleryFilter, gallerySearch]);

  const authedFetchJson = useCallback(
    async <T = unknown,>(
      url: string,
      init?: RequestInit,
      emailOverride?: string
    ): Promise<{ ok: boolean; status: number; isJsonApi: boolean; data: T | null }> => {
      const first = await safeFetchJson<T>(url, {
        ...init,
        headers: {
          ...(init?.headers || {}),
          ...getAuthHeaders(),
        },
      });
      if (first.status !== 401) {
        return first;
      }

      const activeEmail = (
        emailOverride ||
        accessState?.checkedEmail ||
        signedInEmail ||
        ''
      )
        .trim()
        .toLowerCase();
      if (!activeEmail) return first;

      const refreshRes = await safeFetchJson<{
        approved?: boolean;
        token?: string;
      }>('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: activeEmail }),
      });

      if (!refreshRes.isJsonApi || !refreshRes.ok || !refreshRes.data?.approved || !refreshRes.data?.token) {
        return first;
      }

      setInMemorySession(activeEmail, refreshRes.data.token);
      return safeFetchJson<T>(url, {
        ...init,
        headers: {
          ...(init?.headers || {}),
          Authorization: `Bearer ${refreshRes.data.token}`,
        },
      });
    },
    [accessState?.checkedEmail, signedInEmail]
  );

  const loadNotifications = useCallback(
    async (slugList: string[], notifyNew: boolean) => {
      if (notifPollInFlightRef.current) return;
      notifPollInFlightRef.current = true;
      try {
        const slugsParam = slugList.slice(0, 100).join(',');
        const res = await authedFetchJson<{
          notifications?: SubmissionNotificationRecord[];
          unreadCount?: number;
          galleryStates?: Array<{
            slug: string;
            ownerEmail: string;
            studioName: string;
            clientName: string;
            driveFolderId: string;
            targetCount: number | null;
            selectionCount: number;
            submittedAt: string | null;
          }>;
        }>(`/api/notifications?slugs=${encodeURIComponent(slugsParam)}`);
        if (!res.isJsonApi || !res.ok || !res.data) return;

        const list = Array.isArray(res.data.notifications) ? res.data.notifications : [];
        const unread = typeof res.data.unreadCount === 'number' ? res.data.unreadCount : 0;
        const galleryStates = Array.isArray(res.data.galleryStates)
          ? res.data.galleryStates
          : [];
        setNotifications(list);
        setUnreadCount(unread);
        updatePwaBadge(unread);

        const currentMap = new Map(galleriesRef.current.map((g) => [g.slug, g]));
        const slugsNeedingFetch = new Set<string>();
        const clearedLiveSlugs = new Set<string>();
        let localChanged = false;

        if (knownNotifIdsRef.current === null) {
          knownNotifIdsRef.current = new Set(list.map((n) => n.id));
        } else {
          for (const item of list) {
            if (!knownNotifIdsRef.current.has(item.id)) {
              knownNotifIdsRef.current.add(item.id);
              if (notifyNew && !item.read) {
                void showSubmissionSystemNotification(item);
              }
            }
          }
        }

        // Apply latest submitted notifications directly into SQLite WASM without extra roundtrips
        const notifSelectionsBySlug = new Map<string, SubmissionNotificationRecord>();
        for (const item of list) {
          if (!notifSelectionsBySlug.has(item.gallerySlug)) {
            notifSelectionsBySlug.set(item.gallerySlug, item);
          }
        }

        for (const [slug, item] of notifSelectionsBySlug.entries()) {
          const existingGal = currentMap.get(slug);
          if (!existingGal) {
            await saveGallery({
              id: `gal_notif_${slug}`,
              slug,
              ownerEmail: item.ownerEmail || accessState?.checkedEmail || '',
              studioName: item.studioName,
              clientName: item.clientName,
              driveFolderId: item.driveFolderId || 'demo',
              driveFolderUrl: `https://drive.google.com/drive/folders/${item.driveFolderId || 'demo'}`,
              targetCount: null,
              createdAt: item.submittedAt,
              submittedAt: item.submittedAt,
              whatsappNumber: '',
            });
            localChanged = true;
          } else if (existingGal.submittedAt !== item.submittedAt) {
            await markGallerySubmitted(slug, item.submittedAt);
            localChanged = true;
          }

          if (Array.isArray(item.selections) && item.selections.length > 0) {
            if (!existingGal || (existingGal.selectionCount ?? 0) !== item.selections.length) {
              await replaceSelections(slug, item.selections);
              localChanged = true;
            }
          } else if (!existingGal || (existingGal.selectionCount ?? 0) !== item.selectedCount) {
            slugsNeedingFetch.add(slug);
          }
        }

        // Detect live picks (submitted: false) or newly recovered galleries via galleryStates
        for (const gs of galleryStates) {
          const existingGal = currentMap.get(gs.slug);
          if (!existingGal) {
            await saveGallery({
              id: `gal_srv_${gs.slug}`,
              slug: gs.slug,
              ownerEmail: gs.ownerEmail,
              studioName: gs.studioName,
              clientName: gs.clientName,
              driveFolderId: gs.driveFolderId,
              driveFolderUrl: `https://drive.google.com/drive/folders/${gs.driveFolderId}`,
              targetCount: gs.targetCount,
              createdAt: gs.submittedAt || new Date().toISOString(),
              submittedAt: gs.submittedAt,
              whatsappNumber: '',
            });
            localChanged = true;
            if (gs.selectionCount > 0) {
              slugsNeedingFetch.add(gs.slug);
            }
            continue;
          }

          if (gs.submittedAt && existingGal.submittedAt !== gs.submittedAt) {
            await markGallerySubmitted(gs.slug, gs.submittedAt);
            localChanged = true;
          }

          const localCount = existingGal.selectionCount ?? 0;
          if (gs.selectionCount > 0 && gs.selectionCount !== localCount) {
            slugsNeedingFetch.add(gs.slug);
          } else if (!gs.submittedAt && gs.selectionCount === 0 && localCount > 0) {
            // Client deselected all photos during active live picking
            clearedLiveSlugs.add(gs.slug);
          }
        }

        for (const slug of clearedLiveSlugs) {
          await replaceSelections(slug, []);
          localChanged = true;
        }

        if (slugsNeedingFetch.size > 0) {
          const fetched = await Promise.all(
            Array.from(slugsNeedingFetch).map(async (slug) => {
              const selRes = await authedFetchJson<{
                selections?: Array<{ filename: string; drive_file_id: string; selected_at: string }>;
                submittedAt?: string | null;
              }>(`/api/selections?slug=${encodeURIComponent(slug)}`);
              return { slug, selRes };
            })
          );
          for (const { slug, selRes } of fetched) {
            if (selRes.isJsonApi && selRes.ok && selRes.data) {
              if (Array.isArray(selRes.data.selections) && selRes.data.selections.length > 0) {
                await replaceSelections(slug, selRes.data.selections);
                localChanged = true;
              }
              if (selRes.data.submittedAt) {
                await markGallerySubmitted(slug, selRes.data.submittedAt);
                localChanged = true;
              }
            }
          }
        }

        if (localChanged) {
          const refreshed = await listGalleries(
            accessState?.isAdmin ? undefined : accessState?.checkedEmail
          );
          setGalleries(refreshed);

          const openSlug = reviewModalSlugRef.current;
          if (openSlug && (slugsNeedingFetch.has(openSlug) || clearedLiveSlugs.has(openSlug) || notifSelectionsBySlug.has(openSlug))) {
            const latestSels = await getSelections(openSlug);
            const refreshedGal = refreshed.find((g) => g.slug === openSlug);
            setReviewModal((prev) =>
              prev && prev.gallery.slug === openSlug
                ? {
                    gallery: refreshedGal || prev.gallery,
                    selections: latestSels,
                    loading: false,
                  }
                : prev
            );
          }
        }
      } finally {
        notifPollInFlightRef.current = false;
      }
    },
    [accessState, authedFetchJson]
  );

  const loadWorkspaceData = useCallback(
    async (email: string, isAdmin: boolean) => {
      const profile = await getStudioProfile(email);
      setStudioName(profile.studioName || '');

      const serverGalRes = await authedFetchJson<{ galleries?: GalleryRecord[] }>(
        '/api/galleries',
        undefined,
        email
      );
      const serverGalleries =
        serverGalRes.isJsonApi && serverGalRes.ok && serverGalRes.data?.galleries
          ? serverGalRes.data.galleries
          : [];
      const serverGalMap = new Map(serverGalleries.map((g) => [g.slug, g]));

      for (const g of serverGalleries) {
        await saveGallery({
          ...g,
          whatsappNumber: g.whatsappNumber || '',
        });
      }

      const localBeforePush = await listGalleries(isAdmin ? undefined : email);
      if (serverGalRes.isJsonApi && serverGalRes.ok) {
        const missingOnServer = localBeforePush.filter(
          (localGal) =>
            !serverGalMap.has(localGal.slug) && localGal.slug !== 'demo-editorial-wedding'
        );
        if (missingOnServer.length > 0) {
          await Promise.all(
            missingOnServer.map((localGal) =>
              authedFetchJson(
                '/api/galleries',
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(localGal),
                },
                email
              )
            )
          );
        }
      }

      const localCountMap = new Map(
        localBeforePush.map((g) => [g.slug, g.selectionCount ?? 0])
      );
      const slugsNeedingSync = serverGalleries
        .filter((g) => {
          const srvCount = g.selectionCount ?? 0;
          const localCount = localCountMap.get(g.slug) ?? 0;
          return srvCount > 0 && srvCount !== localCount;
        })
        .map((g) => g.slug);

      if (slugsNeedingSync.length > 0) {
        const results = await Promise.all(
          slugsNeedingSync.map(async (slug) => {
            const selRes = await authedFetchJson<{
              selections?: Array<{ filename: string; drive_file_id: string; selected_at: string }>;
              submittedAt?: string | null;
            }>(`/api/selections?slug=${encodeURIComponent(slug)}`, undefined, email);
            return { slug, selRes };
          })
        );
        for (const { slug, selRes } of results) {
          if (selRes.isJsonApi && selRes.ok && selRes.data) {
            if (Array.isArray(selRes.data.selections) && selRes.data.selections.length > 0) {
              await replaceSelections(slug, selRes.data.selections);
            }
            if (selRes.data.submittedAt) {
              await markGallerySubmitted(slug, selRes.data.submittedAt);
            }
          }
        }
      }

      const list = await listGalleries(isAdmin ? undefined : email);
      setGalleries(list);

      const slugList = list.map((g) => g.slug);
      const notifRes = await authedFetchJson<{
        notifications?: SubmissionNotificationRecord[];
        unreadCount?: number;
      }>(
        `/api/notifications?slugs=${encodeURIComponent(slugList.slice(0, 100).join(','))}`,
        undefined,
        email
      );
      if (notifRes.isJsonApi && notifRes.ok && notifRes.data) {
        const nList = Array.isArray(notifRes.data.notifications) ? notifRes.data.notifications : [];
        const unread = typeof notifRes.data.unreadCount === 'number' ? notifRes.data.unreadCount : 0;
        const seenNotifSlugs = new Set<string>();
        for (const n of nList) {
          if (!seenNotifSlugs.has(n.gallerySlug)) {
            seenNotifSlugs.add(n.gallerySlug);
            await markGallerySubmitted(n.gallerySlug, n.submittedAt);
            if (Array.isArray(n.selections) && n.selections.length > 0) {
              const existingLocal = await getSelections(n.gallerySlug);
              if (existingLocal.length === 0 || existingLocal.length !== n.selections.length) {
                await replaceSelections(n.gallerySlug, n.selections);
              }
            }
          }
        }
        const syncedList = await listGalleries(isAdmin ? undefined : email);
        setGalleries(syncedList);
        setNotifications(nList);
        setUnreadCount(unread);
        updatePwaBadge(unread);
        knownNotifIdsRef.current = new Set(nList.map((n) => n.id));
      }

      if (isAdmin) {
        let serverCounts: Record<string, number> = {};
        const adminRes = await authedFetchJson<{
          allowlist?: Array<{
            email: string;
            studioName: string;
            enabled: boolean;
            isAdmin: boolean;
            createdAt: string;
          }>;
          galleryCounts?: Record<string, number>;
        }>('/api/admin/allowlist', undefined, email);

        if (adminRes.isJsonApi && adminRes.ok && adminRes.data) {
          if (Array.isArray(adminRes.data.allowlist)) {
            await replaceApprovedEmails(adminRes.data.allowlist);
          }
          if (adminRes.data.galleryCounts) {
            serverCounts = adminRes.data.galleryCounts;
          }
        }

        const [emails, localCounts] = await Promise.all([
          listApprovedEmails(),
          getGalleryCountsByEmail(),
        ]);
        const mergedCounts: Record<string, number> = { ...localCounts };
        for (const [k, v] of Object.entries(serverCounts)) {
          mergedCounts[k] = Math.max(mergedCounts[k] || 0, v);
        }
        setApprovedEmails(emails);
        setGalleryCounts(mergedCounts);
      }
    },
    [authedFetchJson]
  );

  const verifyEmail = useCallback(
    async (rawEmail: string) => {
      const normalized = rawEmail.trim().toLowerCase();
      setSignInError('');
      if (!normalized || !isValidEmail(normalized)) {
        setAccessState(null);
        setChecking(false);
        return;
      }
      setChecking(true);
      await getWasmDb();
      const admin = getActiveSuperAdminEmailSync();
      setSuperAdminEmail(admin);

      let approved = false;
      let isAdmin = false;

      const authRes = await safeFetchJson<{
        approved?: boolean;
        isAdmin?: boolean;
        studioName?: string;
        token?: string;
        superAdminEmail?: string;
        error?: string;
      }>('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalized }),
      });

      if (authRes.status === 429) {
        setSignInError(
          authRes.data?.error || 'Too many sign-in attempts. Please wait a minute and try again.'
        );
        setAccessState(null);
        setChecking(false);
        return;
      }

      if (authRes.isJsonApi && authRes.ok && authRes.data) {
        setBackendApiActive(true);
        if (authRes.data.superAdminEmail) {
          setActiveSuperAdminEmail(authRes.data.superAdminEmail);
          setSuperAdminEmail(authRes.data.superAdminEmail);
        }
        if (authRes.data.approved && authRes.data.token) {
          approved = true;
          isAdmin = Boolean(authRes.data.isAdmin);
          setInMemorySession(normalized, authRes.data.token);
          const srvStudioName = (authRes.data.studioName || '').trim();
          await upsertApprovedEmail(normalized, srvStudioName, true);
          if (srvStudioName) {
            const existingProfile = await getStudioProfile(normalized);
            if (!existingProfile.studioName.trim()) {
              await saveStudioProfile(normalized, srvStudioName, '');
            }
          }
        } else {
          approved = false;
          isAdmin = false;
          clearInMemorySession();
        }
      } else {
        setBackendApiActive(false);
        const localRes = await checkEmailAccess(normalized);
        approved = localRes.approved;
        isAdmin = localRes.isAdmin;
      }

      setAccessState({
        checkedEmail: normalized,
        approved,
        isAdmin,
      });

      if (approved) {
        setSignedInEmail(normalized);
        await loadWorkspaceData(normalized, isAdmin);
      } else {
        setSignedInEmail('');
      }
      setChecking(false);
    },
    [loadWorkspaceData]
  );

  useEffect(() => {
    if (didAutoInitRef.current) return;
    didAutoInitRef.current = true;

    safeFetchJson<{
      persistentStorage?: boolean;
      realtimeSse?: boolean;
      realtimeWs?: boolean;
    }>('/api/config').then((cfg) => {
      if (cfg.isJsonApi && cfg.ok && cfg.data) {
        if (typeof cfg.data.persistentStorage === 'boolean') {
          setPersistentStorageEnabled(cfg.data.persistentStorage);
        }
        setRealtimeCapabilities({
          sse: Boolean(cfg.data.realtimeSse),
          ws: Boolean(cfg.data.realtimeWs),
        });
      }
    });

    const initialEmail = getInMemorySession().email;
    if (initialEmail) {
      void verifyEmail(initialEmail);
    } else {
      getWasmDb().then(() => {
        setSuperAdminEmail(getActiveSuperAdminEmailSync());
        setChecking(false);
      });
    }
  }, [verifyEmail]);

  // Instant real-time sync (BroadcastChannel + SSE + Durable Object WebSocket + 2.5s active poll)
  useEffect(() => {
    if (!accessState?.approved || !backendApiActive) return;

    let active = true;
    const sseAbort = new AbortController();
    let ws: WebSocket | null = null;
    let bc: BroadcastChannel | null = null;

    const checkNow = () => {
      if (!active) return;
      const slugList = galleriesRef.current.map((g) => g.slug);
      void loadNotifications(slugList, true);
    };

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('axiozent_pick_sync');
        bc.onmessage = () => checkNow();
      }
    } catch {
      // ignore unsupported BroadcastChannel
    }

    const token = getInMemorySession().token;
    if (token) {
      // 1) Cloudflare Durable Object WebSocket push (only when Worker DO is active)
      if (realtimeCapabilities.ws) {
        try {
          const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          ws = new WebSocket(`${wsProto}//${window.location.host}/api/live`);
          ws.addEventListener('open', () => {
            ws?.send(JSON.stringify({ type: 'auth', token }));
          });
          ws.addEventListener('message', (ev) => {
            try {
              const msg = JSON.parse(String(ev.data)) as { type?: string };
              if (msg.type === 'sync') checkNow();
            } catch {
              // ignore
            }
          });
        } catch {
          ws = null;
        }
      }

      // 2) Express SSE live stream (only when Node/Express SSE is active)
      if (realtimeCapabilities.sse) {
        void (async () => {
          try {
            const res = await fetch('/api/events', {
              headers: { Authorization: `Bearer ${token}` },
              signal: sseAbort.signal,
              cache: 'no-store',
            });
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!res.ok || !ct.includes('text/event-stream') || !res.body) return;
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buf = '';
            while (active) {
              const { value, done } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              const frames = buf.split('\n\n');
              buf = frames.pop() || '';
              for (const frame of frames) {
                if (frame.includes('"type":"sync"')) {
                  checkNow();
                }
              }
            }
          } catch {
            // SSE closed or aborted
          }
        })();
      }
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkNow();
      }
    }, 2500);
    const onFocus = () => checkNow();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkNow();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      sseAbort.abort();
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [accessState?.approved, backendApiActive, loadNotifications, realtimeCapabilities.sse, realtimeCapabilities.ws]);

  const handleEnableNotifications = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermission(res);
  };

  const handleMarkAllNotificationsRead = async () => {
    const slugs = galleries.map((g) => g.slug);
    await authedFetchJson('/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ all: true, slugs }),
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    updatePwaBadge(0);
  };

  const handleClearNotification = async (notifId?: string) => {
    setClearingNotifId(notifId || 'all');
    setBufferNotice('');
    try {
      const slugs = galleries.map((g) => g.slug);
      const res = await authedFetchJson<{ ok?: boolean; unreadCount?: number }>('/api/notifications/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(notifId ? { id: notifId } : { all: true }),
          slugs,
          clearSelections: true,
        }),
      });
      if (res.isJsonApi && res.ok) {
        setNotifications((prev) => (notifId ? prev.filter((n) => n.id !== notifId) : []));
        const nextUnread = typeof res.data?.unreadCount === 'number' ? res.data.unreadCount : 0;
        setUnreadCount(nextUnread);
        updatePwaBadge(nextUnread);
        setBufferNotice(
          notifId
            ? 'Cleared delivery buffer on server. Selected photos remain saved in Studio Dashboard.'
            : 'Cleared cloud CSV delivery buffer. All selections remain saved in Studio Dashboard.'
        );
      }
    } finally {
      setClearingNotifId(null);
    }
  };

  const handleDownloadNotificationCsvAndClear = async (notif: SubmissionNotificationRecord) => {
    setClearingNotifId(notif.id);
    setBufferNotice('');
    try {
      if (Array.isArray(notif.selections) && notif.selections.length > 0) {
        await replaceSelections(notif.gallerySlug, notif.selections);
        await markGallerySubmitted(notif.gallerySlug, notif.submittedAt);
      }

      if (notif.csv && notif.csv.trim()) {
        downloadRawCsvString(notif.gallerySlug, notif.csv);
      } else {
        const rows = await resolveEffectiveSelections(notif.gallerySlug);
        if (rows.length > 0) {
          downloadSelectionsCsv(notif.gallerySlug, rows);
        }
      }

      const res = await authedFetchJson<{ ok?: boolean; unreadCount?: number }>('/api/notifications/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: notif.id,
          slugs: [notif.gallerySlug],
          clearSelections: true,
        }),
      });
      if (res.isJsonApi && res.ok) {
        setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
        const nextUnread = typeof res.data?.unreadCount === 'number' ? res.data.unreadCount : 0;
        setUnreadCount(nextUnread);
        updatePwaBadge(nextUnread);
        if (accessState) {
          const list = await listGalleries(accessState.isAdmin ? undefined : accessState.checkedEmail);
          setGalleries(list);
        }
        setBufferNotice(
          `Downloaded CSV for ${notif.clientName} and cleared its temporary server storage.`
        );
      }
    } finally {
      setClearingNotifId(null);
    }
  };

  const handleRefreshSubmissions = async () => {
    if (!accessState?.approved || refreshingWorkspace) return;
    setRefreshingWorkspace(true);
    try {
      await loadWorkspaceData(accessState.checkedEmail, accessState.isAdmin);
    } finally {
      setRefreshingWorkspace(false);
    }
  };

  const handleOpenReviewModal = async (gal: GalleryRecord, notifId?: string) => {
    setBrokenReviewImages({});
    const initialSelections = await getSelections(gal.slug);
    setReviewModal({ gallery: gal, selections: initialSelections, loading: true });

    const matchedNotif = notifications.find(
      (n) =>
        (notifId && n.id === notifId) ||
        (n.gallerySlug === gal.slug && Array.isArray(n.selections) && n.selections.length > 0)
    );
    const selRes = await authedFetchJson<{
      selections?: Array<{ filename: string; drive_file_id: string; selected_at: string }>;
    }>(`/api/selections?slug=${encodeURIComponent(gal.slug)}`);
    const serverSelections =
      selRes.isJsonApi && selRes.ok && Array.isArray(selRes.data?.selections)
        ? selRes.data.selections
        : [];

    if (serverSelections.length > 0) {
      await replaceSelections(gal.slug, serverSelections);
      const updated = await getSelections(gal.slug);
      setReviewModal({ gallery: gal, selections: updated, loading: false });
      if (accessState) {
        const list = await listGalleries(accessState.isAdmin ? undefined : accessState.checkedEmail);
        setGalleries(list);
      }
    } else if (
      initialSelections.length === 0 &&
      matchedNotif?.selections &&
      matchedNotif.selections.length > 0
    ) {
      await replaceSelections(gal.slug, matchedNotif.selections);
      const updated = await getSelections(gal.slug);
      setReviewModal({ gallery: gal, selections: updated, loading: false });
      if (accessState) {
        const list = await listGalleries(accessState.isAdmin ? undefined : accessState.checkedEmail);
        setGalleries(list);
      }
    } else {
      setReviewModal({ gallery: gal, selections: initialSelections, loading: false });
    }

    if (notifId) {
      await authedFetchJson('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: notifId, slugs: galleries.map((g) => g.slug) }),
      });
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === notifId ? { ...n, read: true } : n));
        const unread = next.filter((n) => !n.read).length;
        setUnreadCount(unread);
        updatePwaBadge(unread);
        return next;
      });
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await verifyEmail(emailInput);
  };

  const handleSignOut = () => {
    clearInMemorySession();
    setSignedInEmail('');
    setAccessState(null);
    setEmailInput('');
    setActiveTab('galleries');
    setGalleries([]);
    setNotifications([]);
    setUnreadCount(0);
    updatePwaBadge(0);
    setReviewModal(null);
    setCsvNotice('');
    setBackupNotice('');
    setZipProgress(null);
    setApprovedEmails([]);
    setGalleryCounts({});
    setShowNotificationsPanel(false);
    knownNotifIdsRef.current = null;
  };

  const handleTestFolder = async (useSample = false) => {
    const folderId = useSample ? 'demo' : extractedFolderId;
    if (!folderId) {
      setTestResult({
        ok: false,
        message: 'Paste a valid Google Drive folder URL or ID (or click Use Sample Folder).',
      });
      return;
    }

    setTestLoading(true);
    setTestResult(null);
    const res = await fetchDriveFilesClient(folderId, useSample);
    setBackendApiActive(res.backendAvailable);

    if (!res.ok) {
      setTestResult({
        ok: false,
        message: res.error || 'Unable to verify Google Drive folder.',
      });
    } else {
      setTestResult({
        ok: true,
        source: res.source,
        count: res.files.length,
        previews: res.files.slice(0, 4),
        message:
          res.source === 'sample-fallback'
            ? `Ready with ${res.files.length} sample proof images.`
            : `Verified ${res.files.length} images from Google Drive folder.`,
      });
    }
    setTestLoading(false);
  };

  const handleCreateGallery = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    if (!accessState?.approved) return;

    const cleanStudio = studioName.trim();
    const cleanClient = clientName.trim();
    const folderId = extractedFolderId;

    if (!cleanStudio || !cleanClient) {
      setCreateError('Please enter both your Studio Name and Client / Event Name.');
      return;
    }
    if (!folderId) {
      setCreateError('Enter a valid Google Drive Folder URL or Folder ID (or "demo").');
      return;
    }

    setCreating(true);
    try {
      const parsedTarget = targetCount.trim() ? Number(targetCount.trim()) : null;
      const validTarget =
        parsedTarget !== null && Number.isFinite(parsedTarget) && parsedTarget > 0
          ? Math.round(parsedTarget)
          : null;

      const slug = slugify(cleanClient);
      const now = new Date().toISOString();
      const passcodeHash = clientPasscode.trim()
        ? await hashGalleryPasscode(slug, clientPasscode)
        : '';
      const gallery: GalleryRecord = {
        id: `gal_${Date.now()}`,
        slug,
        ownerEmail: accessState.checkedEmail,
        studioName: cleanStudio,
        clientName: cleanClient,
        driveFolderId: folderId,
        driveFolderUrl:
          driveUrl.trim() || `https://drive.google.com/drive/folders/${folderId}`,
        targetCount: validTarget,
        createdAt: now,
        submittedAt: null,
        whatsappNumber: '',
        passcodeHash,
        hasPasscode: Boolean(passcodeHash),
      };

      await saveStudioProfile(accessState.checkedEmail, cleanStudio, '');
      await saveGallery(gallery);

      const syncRes = await authedFetchJson<{ ok?: boolean; error?: string }>('/api/galleries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(gallery),
      });
      if (syncRes.isJsonApi && !syncRes.ok) {
        await deleteGalleryBySlug(slug);
        setCreateError(
          syncRes.data?.error ||
            'Could not save gallery to the studio server. Please sign in again and retry.'
        );
        return;
      }
      if (!syncRes.isJsonApi) {
        setCsvNotice(
          'Gallery saved locally, but could not reach the studio server right now. Tap Refresh once connected before sharing the link.'
        );
      }

      setClientName('');
      setDriveUrl('');
      setTargetCount('');
      setClientPasscode('');
      setTestResult(null);

      await loadWorkspaceData(accessState.checkedEmail, accessState.isAdmin);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEditGallery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGallery || !accessState?.approved) return;
    const folderId = extractDriveFolderId(editingGallery.driveFolderUrl);
    if (!folderId) return;

    setEditSaving(true);
    try {
      let nextPasscodeHash = editingGallery.passcodeHash || '';
      let nextHasPasscode = Boolean(editingGallery.hasPasscode || editingGallery.passcodeHash);
      if (editClearPasscode) {
        nextPasscodeHash = '';
        nextHasPasscode = false;
      } else if (editPasscode.trim()) {
        nextPasscodeHash = await hashGalleryPasscode(editingGallery.slug, editPasscode);
        nextHasPasscode = true;
      }

      const updated: GalleryRecord = {
        ...editingGallery,
        driveFolderId: folderId,
        studioName: editingGallery.studioName.trim(),
        clientName: editingGallery.clientName.trim(),
        passcodeHash: nextPasscodeHash,
        hasPasscode: nextHasPasscode,
      };
      await saveGallery(updated);

      const payload: Record<string, unknown> = {
        ...updated,
        clearPasscode: editClearPasscode,
      };
      if (!editClearPasscode && !editPasscode.trim()) {
        delete payload.passcodeHash;
      }

      await authedFetchJson('/api/galleries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      setEditingGallery(null);
      setEditPasscode('');
      setEditClearPasscode(false);
      await loadWorkspaceData(accessState.checkedEmail, accessState.isAdmin);
    } finally {
      setEditSaving(false);
    }
  };

  const buildSharePath = (gal: GalleryRecord) =>
    `/g/${gal.slug}?d=${encodeGalleryShareParam(gal)}`;

  const handleCopyLink = async (gal: GalleryRecord) => {
    const shareUrl = `${window.location.origin}${buildSharePath(gal)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // ignore
    }
    setCopiedSlug(gal.slug);
    setTimeout(() => setCopiedSlug((curr) => (curr === gal.slug ? null : curr)), 2000);
  };

  const handleCopyFilenames = async (slug: string) => {
    await handleSyncGallerySelections(slug);
    const rows = await getSelections(slug);
    if (rows.length === 0) return;
    const names = rows.map((r) => r.filename).join(', ');
    try {
      await navigator.clipboard.writeText(names);
    } catch {
      // ignore
    }
    setCopiedFilenamesSlug(slug);
    setTimeout(() => setCopiedFilenamesSlug((curr) => (curr === slug ? null : curr)), 2000);
  };

  const handleSyncGallerySelections = async (slug: string) => {
    setSyncingSlug(slug);
    try {
      const res = await authedFetchJson<{
        selections?: Array<{ filename: string; drive_file_id: string; selected_at: string }>;
        submittedAt?: string | null;
      }>(`/api/selections?slug=${encodeURIComponent(slug)}`);
      if (res.isJsonApi && res.ok && res.data) {
        if (Array.isArray(res.data.selections) && res.data.selections.length > 0) {
          await replaceSelections(slug, res.data.selections);
        }
        if (res.data.submittedAt) {
          await markGallerySubmitted(slug, res.data.submittedAt);
        }
        if (accessState) {
          const list = await listGalleries(
            accessState.isAdmin ? undefined : accessState.checkedEmail
          );
          setGalleries(list);
          await loadNotifications(
            list.map((g) => g.slug),
            false
          );
        }
      }
    } finally {
      setSyncingSlug(null);
    }
  };

  const resolveEffectiveSelections = async (slug: string) => {
    let serverRows: Array<{ filename: string; drive_file_id: string; selected_at: string }> = [];
    const res = await authedFetchJson<{
      selections?: Array<{ filename: string; drive_file_id: string; selected_at: string }>;
    }>(`/api/selections?slug=${encodeURIComponent(slug)}`);
    if (
      res.isJsonApi &&
      res.ok &&
      Array.isArray(res.data?.selections) &&
      res.data.selections.length > 0
    ) {
      serverRows = res.data.selections;
      await replaceSelections(slug, serverRows);
      if (accessState) {
        const list = await listGalleries(
          accessState.isAdmin ? undefined : accessState.checkedEmail
        );
        setGalleries(list);
      }
    }

    const localRows = await getSelections(slug);
    const notifRows =
      notifications.find(
        (n) => n.gallerySlug === slug && Array.isArray(n.selections) && n.selections.length > 0
      )?.selections || [];
    const modalRows =
      reviewModal && reviewModal.gallery.slug === slug ? reviewModal.selections : [];

    return localRows.length > 0
      ? localRows.map((r) => ({
          filename: r.filename,
          drive_file_id: r.driveFileId,
          selected_at: r.selectedAt,
        }))
      : serverRows.length > 0
        ? serverRows
        : modalRows.length > 0
          ? modalRows.map((r) => ({
              filename: r.filename,
              drive_file_id: r.driveFileId,
              selected_at: r.selectedAt,
            }))
          : notifRows;
  };

  const handleDownloadCsv = async (slug: string) => {
    setCsvNotice('');
    const effectiveRows = await resolveEffectiveSelections(slug);

    if (effectiveRows.length === 0) {
      setCsvNotice(
        `No selected photos found yet for "${slug}". Ask your client to tap Submit Selection on the gallery link, or tap Sync to refresh.`
      );
      return;
    }

    downloadSelectionsCsv(slug, effectiveRows);
  };

  const handleDownloadZip = async (slug: string) => {
    if (zipProgress) return;
    setCsvNotice('');
    const effectiveRows = await resolveEffectiveSelections(slug);

    if (effectiveRows.length === 0) {
      setCsvNotice(
        `No selected photos found yet for "${slug}". Ask your client to tap Submit Selection on the gallery link, or tap Sync to refresh.`
      );
      return;
    }

    setZipProgress({ slug, completed: 0, total: effectiveRows.length });
    try {
      const result = await downloadSelectedPhotosZip(
        slug,
        effectiveRows,
        getAuthHeaders(),
        (completed, total) => setZipProgress({ slug, completed, total })
      );
      if (result.addedCount === 0) {
        setCsvNotice(
          'Could not package the selected Drive images into a ZIP. Confirm the Google Drive folder is shared as "Anyone with the link can view".'
        );
      } else if (result.skippedCount > 0) {
        setCsvNotice(
          `Downloaded ZIP with ${result.addedCount} selected photos (${result.skippedCount} skipped because Drive access was unavailable).`
        );
      }
    } finally {
      setZipProgress(null);
    }
  };

  const handleDeleteGallery = async (slug: string) => {
    await deleteGalleryBySlug(slug);
    await authedFetchJson(`/api/galleries/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    });
    setConfirmDeleteSlug(null);
    if (accessState) {
      await loadWorkspaceData(accessState.checkedEmail, accessState.isAdmin);
    }
  };

  const handleExportSqlite = async () => {
    const bytes = await exportSqliteBinary();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/x-sqlite3' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `axiozent-pick-${new Date().toISOString().slice(0, 10)}.sqlite`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setBackupNotice('Downloaded studio backup (.sqlite).');
  };

  const handleExportJson = async () => {
    const json = await exportJsonBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `axiozent-pick-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setBackupNotice('Downloaded studio backup (.json).');
  };

  const handleImportSqlite = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      await importSqliteBinary(new Uint8Array(buf));
      setBackupNotice('Restored studio galleries and selections from backup file.');
      if (accessState) {
        await loadWorkspaceData(accessState.checkedEmail, accessState.isAdmin);
      }
    } catch {
      setBackupNotice('Could not restore backup file. Ensure it is a valid .sqlite backup.');
    } finally {
      if (sqliteInputRef.current) sqliteInputRef.current.value = '';
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const summary = await importJsonBackup(text);
      setBackupNotice(
        `Restored ${summary.galleries} galleries and ${summary.emails} approved emails from JSON.`
      );
      if (accessState) {
        await loadWorkspaceData(accessState.checkedEmail, accessState.isAdmin);
      }
    } catch {
      setBackupNotice('Could not restore JSON backup. Ensure it matches the exported format.');
    } finally {
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    }
  };

  if (checking) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-16 pb-24 sm:px-6 md:pb-32">
        <div className="rounded-[24px] border border-[#DCE6F0] bg-white p-8 dark:border-[#263B55] dark:bg-[#101E35]">
          <div className="h-6 w-48 animate-pulse rounded bg-[#EAF4FA] dark:bg-[#263B55]" />
          <div className="mt-4 h-4 w-72 animate-pulse rounded bg-[#F5F8FC] dark:bg-[#0B1425]" />
        </div>
      </main>
    );
  }

  // Gate 1: Sign-in screen
  if (!accessState) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 pb-24 sm:px-6 md:pb-32">
        <div className="rounded-[24px] border border-[#DCE6F0] bg-white p-7 shadow-sm dark:border-[#263B55] dark:bg-[#101E35] sm:p-9">
          <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
            Studio Access
          </p>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#101E35] dark:text-white sm:text-3xl">
            Sign in to Studio Dashboard
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
            Enter your approved photographer email address to let clients select photos from your Google Drive folders, receive their picked list, and export CSV or ZIP.
          </p>

          <form onSubmit={handleSignInSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="studio-email"
                className="block text-xs font-medium text-[#101E35] dark:text-white"
              >
                Studio Email Address
              </label>
              <input
                id="studio-email"
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="studio@axiozent.com"
                className="mt-1.5 w-full rounded-[12px] border border-[#DCE6F0] bg-[#F5F8FC] px-4 py-3 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
              />
            </div>

            {signInError && (
              <p role="alert" className="text-xs font-medium text-[#E5484D]">
                {signInError}
              </p>
            )}

            <button
              type="submit"
              className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[12px] bg-[#101E35] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425] dark:hover:bg-[#33D6F5]"
            >
              Continue with Email
            </button>
          </form>

          <div className="mt-6 border-t border-[#DCE6F0] pt-4 text-xs text-[#64748B] dark:border-[#263B55] dark:text-[#A9BCD1]">
            <p>
              Pre-approved studio preview:{' '}
              <button
                type="button"
                onClick={() => verifyEmail('studio@axiozent.com')}
                className="font-mono font-medium text-[#24517D] underline underline-offset-2 hover:text-[#00C8F0] dark:text-[#00C8F0]"
              >
                studio@axiozent.com
              </button>
            </p>
          </div>
        </div>
      </main>
    );
  }

  // Gate 2: Access Not Enabled screen
  if (!accessState.approved) {
    const requestMessage = `Hello Axiozent Team, please enable Studio Dashboard access on Axiozent Pick for my email: ${accessState.checkedEmail}`;
    const whatsappHref = `https://wa.me/?text=${encodeURIComponent(requestMessage)}`;
    const mailtoHref = `mailto:studio@axiozent.com?subject=${encodeURIComponent(
      'Axiozent Pick Studio Access Request'
    )}&body=${encodeURIComponent(requestMessage)}`;

    return (
      <main className="mx-auto max-w-xl px-4 py-16 pb-24 sm:px-6 md:pb-32">
        <div className="rounded-[24px] border border-[#DCE6F0] bg-white p-7 shadow-sm dark:border-[#263B55] dark:bg-[#101E35] sm:p-9">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#F59E0B]/15 text-[#F59E0B]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#101E35] dark:text-white">
            Access Not Enabled
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
            The email <span className="font-mono text-[#101E35] dark:text-white">{accessState.checkedEmail}</span> is not yet on the Approved Photographer Emails list. Request studio activation below in one click.
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#16A36A] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Request via WhatsApp</span>
            </a>
            <a
              href={mailtoHref}
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#101E35] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              <Mail className="h-4 w-4" />
              <span>Request via Email</span>
            </a>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="mt-6 text-xs font-medium text-[#64748B] underline underline-offset-4 hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
          >
            Sign in with a different email
          </button>
        </div>
      </main>
    );
  }

  // Unlocked Studio Dashboard
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 pb-24 sm:px-6 md:pb-32">
      {/* Studio Workspace Header */}
      <div className="flex flex-col gap-4 border-b border-[#DCE6F0] pb-6 dark:border-[#263B55] md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-[#A9BCD1]">
            <span className="font-mono text-[#101E35] dark:text-white">
              {accessState.checkedEmail}
            </span>
            <span aria-hidden="true">·</span>
            <span>{accessState.isAdmin ? 'Super Admin' : 'Approved Studio'}</span>
            <span aria-hidden="true">·</span>
            <span>Unlimited Free Tier</span>
          </div>
          <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#101E35] dark:text-white sm:text-3xl">
            Studio Dashboard
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-[12px] border border-[#DCE6F0] bg-[#EAF4FA]/70 p-1 dark:border-[#263B55] dark:bg-[#101E35]">
            <button
              type="button"
              onClick={() => setActiveTab('galleries')}
              className={`min-h-[38px] rounded-[8px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'galleries'
                  ? 'bg-white text-[#101E35] shadow-sm dark:bg-[#00C8F0] dark:text-[#0B1425]'
                  : 'text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white'
              }`}
            >
              Galleries
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className={`min-h-[38px] rounded-[8px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'backup'
                  ? 'bg-white text-[#101E35] shadow-sm dark:bg-[#00C8F0] dark:text-[#0B1425]'
                  : 'text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white'
              }`}
            >
              Backup &amp; Export
            </button>
            {accessState.isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`min-h-[38px] rounded-[8px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'admin'
                    ? 'bg-white text-[#101E35] shadow-sm dark:bg-[#00C8F0] dark:text-[#0B1425]'
                    : 'text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white'
                }`}
              >
                Admin Panel
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowNotificationsPanel((v) => !v)}
            aria-label="Toggle submission notifications"
            className="relative inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#101E35] whitespace-nowrap shrink-0 transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#101E35] dark:text-white dark:hover:bg-[#0B1425]"
          >
            {unreadCount > 0 ? (
              <BellRing className="h-4 w-4 text-[#00C8F0]" />
            ) : (
              <Bell className="h-4 w-4 text-[#64748B] dark:text-[#A9BCD1]" />
            )}
            <span>Alerts</span>
            {unreadCount > 0 && (
              <span className="inline-flex min-w-[20px] items-center justify-center rounded-md bg-[#00C8F0] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#0B1425]">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] bg-white px-3.5 py-2 text-xs font-medium text-[#64748B] whitespace-nowrap shrink-0 transition-colors hover:text-[#101E35] dark:border-[#263B55] dark:bg-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* PWA App & Submission Notifications Strip */}
      <div className="mt-5 flex flex-col gap-3 rounded-[16px] border border-[#DCE6F0] bg-[#EAF4FA]/70 px-4 py-3.5 dark:border-[#263B55] dark:bg-[#101E35] sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#101E35] dark:text-white">
            Receive client submissions directly in Studio Dashboard
          </p>
          <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#A9BCD1]">
            Install Axiozent Pick on your phone or desktop and allow alerts to get notified as soon as clients share their selected photo list.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <PWAInstallButton label="Install Studio App" compact />
          {notifPermission === 'granted' ? (
            <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#16A36A]/35 bg-[#16A36A]/10 px-3 py-1.5 text-xs font-semibold text-[#16A36A]">
              <Check className="h-3.5 w-3.5" />
              <span>Alerts Enabled</span>
            </span>
          ) : notifPermission === 'denied' ? (
            <span className="text-xs font-medium text-[#64748B] dark:text-[#A9BCD1]">
              Enable alerts in browser site settings
            </span>
          ) : notifPermission === 'default' ? (
            <button
              type="button"
              onClick={handleEnableNotifications}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-[#101E35] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Enable Submission Alerts</span>
            </button>
          ) : null}
        </div>
      </div>

      {persistentStorageEnabled === false && (
        <div
          role="alert"
          className="mt-4 rounded-[14px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-xs leading-relaxed text-[#92400E] dark:text-[#FCD34D]"
        >
          Server cloud storage is not bound on this deployment yet, so cross-device client submissions cannot persist across edge instances. Redeploy with the included SQLite Durable Object configuration (or bind <span className="font-mono">AXIOZENT_KV</span>) to receive all client submissions automatically.
        </div>
      )}

      {bufferNotice && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-[14px] border border-[#16A36A]/35 bg-[#16A36A]/10 px-4 py-3 text-xs font-medium text-[#101E35] dark:text-white">
          <span>{bufferNotice}</span>
          <button
            type="button"
            aria-label="Dismiss buffer notice"
            onClick={() => setBufferNotice('')}
            className="shrink-0 text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Incoming Submission Notifications & Cloud CSV Buffer */}
      {(showNotificationsPanel || unreadCount > 0) && notifications.length > 0 && (
        <section
          aria-label="Submission notifications"
          className="mt-4 rounded-[18px] border border-[#DCE6F0] bg-white p-5 dark:border-[#263B55] dark:bg-[#101E35]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-[#00C8F0]" />
              <h2 className="font-display text-base font-bold text-[#101E35] dark:text-white">
                Client Submissions &amp; Cloud CSV Inbox
              </h2>
              {unreadCount > 0 && (
                <span className="font-mono text-xs font-semibold text-[#24517D] dark:text-[#00C8F0]">
                  · {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllNotificationsRead}
                  className="text-xs font-medium text-[#24517D] hover:underline dark:text-[#00C8F0]"
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                disabled={clearingNotifId !== null}
                onClick={() => handleClearNotification()}
                className="text-xs font-medium text-[#64748B] hover:text-[#E5484D] disabled:opacity-50 dark:text-[#A9BCD1] dark:hover:text-[#E5484D]"
              >
                {clearingNotifId === 'all' ? 'Clearing...' : 'Clear Server Buffer'}
              </button>
              {showNotificationsPanel && (
                <button
                  type="button"
                  onClick={() => setShowNotificationsPanel(false)}
                  className="text-xs text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
                >
                  Hide
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 divide-y divide-[#DCE6F0] dark:divide-[#263B55]">
            {notifications.slice(0, 12).map((notif) => {
              const matchedGal = galleries.find((g) => g.slug === notif.gallerySlug);
              const reviewGal: GalleryRecord = matchedGal ?? {
                id: notif.gallerySlug,
                slug: notif.gallerySlug,
                ownerEmail: notif.ownerEmail || accessState.checkedEmail,
                studioName: notif.studioName,
                clientName: notif.clientName,
                driveFolderId: notif.driveFolderId || 'demo',
                driveFolderUrl: notif.driveFolderId
                  ? `https://drive.google.com/drive/folders/${notif.driveFolderId}`
                  : '',
                targetCount: null,
                createdAt: notif.submittedAt,
                submittedAt: notif.submittedAt,
                whatsappNumber: '',
              };
              const isClearingThis = clearingNotifId === notif.id || clearingNotifId === 'all';
              return (
                <div
                  key={notif.id}
                  className="flex flex-col gap-2.5 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#101E35] dark:text-white">
                      {notif.clientName}
                      {!notif.read && (
                        <span className="ml-2 font-mono text-[11px] font-semibold text-[#00C8F0]">
                          New
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#A9BCD1]">
                      <span className="font-mono font-medium text-[#101E35] dark:text-white">
                        {notif.selectedCount} photo{notif.selectedCount === 1 ? '' : 's'}
                      </span>{' '}
                      submitted · {notif.studioName} ·{' '}
                      {new Date(notif.submittedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenReviewModal(reviewGal, notif.id)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] bg-[#101E35] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425]"
                    >
                      <Images className="h-3.5 w-3.5" />
                      <span>View Picks</span>
                    </button>
                    <button
                      type="button"
                      disabled={isClearingThis}
                      onClick={() => handleDownloadNotificationCsvAndClear(notif)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-1.5 text-xs font-semibold text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] disabled:opacity-50 dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white dark:hover:bg-[#1A2D4D]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Save CSV &amp; Clear</span>
                    </button>
                    <button
                      type="button"
                      disabled={isClearingThis}
                      aria-label={`Clear ${notif.clientName} from server buffer`}
                      onClick={() => handleClearNotification(notif.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] border border-[#DCE6F0] px-2.5 py-1.5 text-xs font-medium text-[#64748B] whitespace-nowrap transition-colors hover:border-[#E5484D]/40 hover:text-[#E5484D] disabled:opacity-50 dark:border-[#263B55] dark:text-[#A9BCD1]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tab Content */}
      <div className="mt-8">
        {activeTab === 'admin' && accessState.isAdmin && (
          <AdminPanel
            emails={approvedEmails}
            galleryCounts={galleryCounts}
            superAdminEmail={superAdminEmail}
            authedFetchJson={authedFetchJson}
            onRefresh={() => loadWorkspaceData(accessState.checkedEmail, accessState.isAdmin)}
          />
        )}

        {activeTab === 'backup' && (
          <section className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35] sm:p-8">
            <div className="flex items-center gap-2 text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
              <Database className="h-4 w-4" />
              <span>Studio Data Portability</span>
            </div>
            <h2 className="mt-2 font-display text-xl font-bold text-[#101E35] dark:text-white">
              Gallery Backup &amp; Restore
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
              Keep portable offline backups of your studio galleries, approved emails, and client selection lists anytime—or restore from a previous backup.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleExportSqlite}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425]"
              >
                <Download className="h-4 w-4" />
                <span>Download Studio Backup (.sqlite)</span>
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border border-[#DCE6F0] bg-[#F5F8FC] px-5 py-2.5 text-sm font-semibold text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
              >
                <Download className="h-4 w-4" />
                <span>Download JSON Backup</span>
              </button>

              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border border-[#DCE6F0] bg-[#F5F8FC] px-5 py-2.5 text-sm font-semibold text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white">
                <Upload className="h-4 w-4" />
                <span>Restore .sqlite</span>
                <input
                  ref={sqliteInputRef}
                  type="file"
                  accept=".sqlite,.db,application/x-sqlite3"
                  onChange={handleImportSqlite}
                  className="sr-only"
                />
              </label>

              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border border-[#DCE6F0] bg-[#F5F8FC] px-5 py-2.5 text-sm font-semibold text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white">
                <Upload className="h-4 w-4" />
                <span>Restore .json</span>
                <input
                  ref={jsonInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportJson}
                  className="sr-only"
                />
              </label>
            </div>

            {backupNotice && (
              <p className="mt-4 text-xs font-medium text-[#16A36A]">{backupNotice}</p>
            )}
          </section>
        )}

        {activeTab === 'galleries' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Left: Create Gallery Form */}
            <section className="lg:col-span-5">
              <form
                onSubmit={handleCreateGallery}
                className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]"
              >
                <h2 className="font-display text-lg font-bold text-[#101E35] dark:text-white">
                  Create Client Gallery
                </h2>
                <p className="mt-1 text-xs text-[#64748B] dark:text-[#A9BCD1]">
                  Let clients browse and pick photos from your Google Drive folder and share the final list back with you.
                </p>

                <div className="mt-5 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                      Studio Name
                    </label>
                    <input
                      type="text"
                      required
                      value={studioName}
                      onChange={(e) => setStudioName(e.target.value)}
                      placeholder="Axiozent Studio"
                      className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                      Client / Event Name
                    </label>
                    <input
                      type="text"
                      required
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="Maya & Liam — Sunset Portraits"
                      className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                        Google Drive Folder URL or ID
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setDriveUrl('https://drive.google.com/drive/folders/demo');
                          handleTestFolder(true);
                        }}
                        className="text-[11px] font-medium text-[#24517D] hover:underline dark:text-[#00C8F0]"
                      >
                        Use Sample Folder
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={driveUrl}
                      onChange={(e) => setDriveUrl(e.target.value)}
                      placeholder="https://drive.google.com/drive/folders/1AbCdEf..."
                      className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 font-mono text-xs text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[#64748B] dark:text-[#A9BCD1]">
                        {extractedFolderId
                          ? `Folder ID: ${extractedFolderId}`
                          : 'Paste a Drive folder link to extract ID'}
                      </span>
                      <button
                        type="button"
                        disabled={testLoading}
                        onClick={() => handleTestFolder(false)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-[#DCE6F0] bg-[#EAF4FA] px-3 py-1 text-xs font-semibold text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#D9F6FF] disabled:opacity-50 dark:border-[#263B55] dark:bg-[#0B1425] dark:text-[#00C8F0]"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>{testLoading ? 'Testing...' : 'Test Folder'}</span>
                      </button>
                    </div>

                    {testResult && (
                      <div
                        className={`mt-3 rounded-[12px] border p-3 text-xs ${
                          testResult.ok
                            ? 'border-[#16A36A]/30 bg-[#16A36A]/10 text-[#101E35] dark:text-white'
                            : 'border-[#E5484D]/30 bg-[#E5484D]/10 text-[#E5484D]'
                        }`}
                      >
                        <p className="font-medium">{testResult.message}</p>
                        {testResult.previews && testResult.previews.length > 0 && (
                          <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                            {testResult.previews.map((img) => (
                              <img
                                key={img.id}
                                src={img.thumbnailUrl}
                                alt={img.name}
                                className="aspect-square w-full rounded-[6px] object-cover"
                                referrerPolicy="no-referrer"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                      Selection Target (Optional)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={targetCount}
                      onChange={(e) => setTargetCount(e.target.value)}
                      placeholder="e.g. 50"
                      className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 font-mono text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="client-gallery-passcode"
                      className="block text-xs font-medium text-[#101E35] dark:text-white"
                    >
                      Client Gallery Password (Optional)
                    </label>
                    <input
                      id="client-gallery-passcode"
                      type="text"
                      autoComplete="off"
                      maxLength={128}
                      value={clientPasscode}
                      onChange={(e) => setClientPasscode(e.target.value)}
                      placeholder="Leave blank for open access"
                      className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                    />
                    <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#A9BCD1]">
                      Require clients to enter this passcode before viewing or selecting photos.
                    </p>
                  </div>
                </div>

                {createError && (
                  <p className="mt-4 text-xs font-medium text-[#E5484D]">{createError}</p>
                )}

                <button
                  type="submit"
                  disabled={creating}
                  className="mt-6 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#101E35] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] disabled:opacity-60 dark:bg-[#00C8F0] dark:text-[#0B1425] dark:hover:bg-[#33D6F5]"
                >
                  <Plus className="h-4 w-4" />
                  <span>{creating ? 'Creating Gallery...' : 'Create Shareable Gallery'}</span>
                </button>
              </form>
            </section>

            {/* Right: Galleries List */}
            <section className="lg:col-span-7">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="font-display text-lg font-bold text-[#101E35] dark:text-white">
                  Studio Galleries ({filteredGalleries.length})
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRefreshSubmissions}
                    disabled={refreshingWorkspace}
                    title="Check for new client submissions"
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-[#DCE6F0] bg-white px-2.5 py-1 text-xs font-medium text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] disabled:opacity-50 dark:border-[#263B55] dark:bg-[#101E35] dark:text-white dark:hover:bg-[#0B1425]"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshingWorkspace ? 'animate-spin' : ''}`}
                    />
                    <span>{refreshingWorkspace ? 'Refreshing...' : 'Refresh'}</span>
                  </button>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B] dark:text-[#A9BCD1]" />
                    <input
                      type="search"
                      value={gallerySearch}
                      onChange={(e) => setGallerySearch(e.target.value)}
                      placeholder="Search client..."
                      className="w-40 rounded-[8px] border border-[#DCE6F0] bg-white py-1.5 pl-8 pr-2.5 text-xs text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#101E35] dark:text-white"
                    />
                  </div>
                  <div className="flex items-center gap-1 rounded-[10px] border border-[#DCE6F0] bg-[#EAF4FA]/70 p-0.5 dark:border-[#263B55] dark:bg-[#101E35]">
                    {(['all', 'active', 'submitted'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setGalleryFilter(tab)}
                        className={`rounded-[7px] px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors ${
                          galleryFilter === tab
                            ? 'bg-white text-[#101E35] shadow-sm dark:bg-[#00C8F0] dark:text-[#0B1425]'
                            : 'text-[#64748B] dark:text-[#A9BCD1]'
                        }`}
                      >
                        {tab === 'active' ? 'In Progress' : tab}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {csvNotice && (
                <div className="mt-4 flex items-start justify-between gap-3 rounded-[14px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#101E35] dark:text-white">
                  <p>{csvNotice}</p>
                  <button
                    type="button"
                    aria-label="Dismiss notice"
                    onClick={() => setCsvNotice('')}
                    className="shrink-0 text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {filteredGalleries.length === 0 ? (
                <div className="mt-4 rounded-[20px] border border-[#DCE6F0] bg-white p-10 text-center dark:border-[#263B55] dark:bg-[#101E35]">
                  <p className="font-display text-base font-semibold text-[#101E35] dark:text-white">
                    {galleries.length === 0 ? 'No galleries created yet' : 'No matching galleries'}
                  </p>
                  <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                    {galleries.length === 0
                      ? 'Create your first client gallery on the left using any public Google Drive folder URL or the sample dataset.'
                      : 'Clear your search or filter to view all galleries.'}
                  </p>
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {filteredGalleries.map((gal) => {
                    const count = gal.selectionCount ?? 0;
                    const isCopied = copiedSlug === gal.slug;
                    const isCopiedNames = copiedFilenamesSlug === gal.slug;
                    const isConfirmingDelete = confirmDeleteSlug === gal.slug;
                    return (
                      <article
                        key={gal.slug}
                        className="rounded-[20px] border border-[#DCE6F0] bg-white p-5 transition-colors dark:border-[#263B55] dark:bg-[#101E35]"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <h3 className="truncate font-display text-lg font-semibold text-[#101E35] dark:text-white">
                              {gal.clientName}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-[#A9BCD1]">
                              <span>{gal.studioName}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">/g/{gal.slug}</span>
                              {(gal.hasPasscode || gal.passcodeHash) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 font-medium text-[#24517D] dark:text-[#00C8F0]">
                                    <Lock className="h-3 w-3" />
                                    <span>Password Protected</span>
                                  </span>
                                </>
                              )}
                              {gal.submittedAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#16A36A]">
                                    Client Submitted
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 text-left sm:text-right">
                            <p className="font-mono text-base font-semibold text-[#101E35] dark:text-white tabular-nums">
                              {count}
                              {gal.targetCount ? ` / ${gal.targetCount}` : ''} selected
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-[#64748B] dark:text-[#A9BCD1]">
                              Drive: {gal.driveFolderId.slice(0, 14)}
                              {gal.driveFolderId.length > 14 ? '…' : ''}
                            </p>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#DCE6F0] pt-4 dark:border-[#263B55]">
                          <button
                            type="button"
                            onClick={() => handleOpenReviewModal(gal)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] bg-[#101E35] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425]"
                          >
                            <Images className="h-3.5 w-3.5" />
                            <span>View Picks ({count})</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyLink(gal)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-1.5 text-xs font-semibold text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#16A36A]" />
                                <span>Copied Link</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy Link</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadCsv(gal.slug)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] px-3 py-1.5 text-xs font-medium text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:text-white dark:hover:bg-[#0B1425]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>CSV</span>
                          </button>

                          <button
                            type="button"
                            disabled={zipProgress !== null}
                            onClick={() => handleDownloadZip(gal.slug)}
                            title="Download a ZIP archive containing only the client's selected photos"
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] px-3 py-1.5 text-xs font-medium text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] disabled:opacity-50 dark:border-[#263B55] dark:text-white dark:hover:bg-[#0B1425]"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            <span>
                              {zipProgress?.slug === gal.slug
                                ? `Zipping ${zipProgress.completed}/${zipProgress.total}`
                                : 'ZIP'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyFilenames(gal.slug)}
                            title="Copy selected filenames for Lightroom / Capture One search"
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] px-3 py-1.5 text-xs font-medium text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:text-white dark:hover:bg-[#0B1425]"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>{isCopiedNames ? 'Copied Names' : 'Copy Filenames'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSyncGallerySelections(gal.slug)}
                            disabled={syncingSlug === gal.slug}
                            title="Sync client selections from server"
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] px-2.5 py-1.5 text-xs font-medium text-[#64748B] whitespace-nowrap transition-colors hover:text-[#101E35] dark:border-[#263B55] dark:text-[#A9BCD1] dark:hover:text-white"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                syncingSlug === gal.slug ? 'animate-spin' : ''
                              }`}
                            />
                            <span>Sync</span>
                          </button>

                          <Link
                            to={buildSharePath(gal)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] px-2.5 py-1.5 text-xs font-medium text-[#24517D] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:text-[#00C8F0] dark:hover:bg-[#0B1425]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Open</span>
                          </Link>

                          <div className="ml-auto flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Edit ${gal.clientName}`}
                              onClick={() => {
                                setEditingGallery({ ...gal });
                                setEditPasscode('');
                                setEditClearPasscode(false);
                              }}
                              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-[10px] border border-[#DCE6F0] text-[#64748B] transition-colors hover:text-[#101E35] dark:border-[#263B55] dark:text-[#A9BCD1] dark:hover:text-white"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>

                            {isConfirmingDelete ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGallery(gal.slug)}
                                  className="min-h-[36px] rounded-[8px] bg-[#E5484D] px-2.5 py-1 text-xs font-semibold text-white"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSlug(null)}
                                  className="min-h-[36px] rounded-[8px] border border-[#DCE6F0] px-2.5 py-1 text-xs font-medium text-[#64748B] dark:border-[#263B55]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Delete ${gal.clientName}`}
                                onClick={() => setConfirmDeleteSlug(gal.slug)}
                                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-[10px] border border-[#DCE6F0] text-[#64748B] transition-colors hover:border-[#E5484D]/40 hover:text-[#E5484D] dark:border-[#263B55] dark:text-[#A9BCD1]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Edit Gallery Modal */}
      {editingGallery && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit gallery settings"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleSaveEditGallery}
            className="w-full max-w-md rounded-[22px] border border-[#DCE6F0] bg-white p-6 shadow-xl dark:border-[#263B55] dark:bg-[#101E35]"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#101E35] dark:text-white">
                Edit Gallery
              </h3>
              <button
                type="button"
                aria-label="Close edit modal"
                onClick={() => setEditingGallery(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#64748B] hover:bg-[#EAF4FA] dark:text-[#A9BCD1] dark:hover:bg-[#0B1425]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                  Studio Name
                </label>
                <input
                  type="text"
                  required
                  value={editingGallery.studioName}
                  onChange={(e) =>
                    setEditingGallery({ ...editingGallery, studioName: e.target.value })
                  }
                  className="mt-1 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-2 text-sm text-[#101E35] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                  Client / Event Name
                </label>
                <input
                  type="text"
                  required
                  value={editingGallery.clientName}
                  onChange={(e) =>
                    setEditingGallery({ ...editingGallery, clientName: e.target.value })
                  }
                  className="mt-1 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-2 text-sm text-[#101E35] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                  Google Drive Folder URL or ID
                </label>
                <input
                  type="text"
                  required
                  value={editingGallery.driveFolderUrl}
                  onChange={(e) =>
                    setEditingGallery({ ...editingGallery, driveFolderUrl: e.target.value })
                  }
                  className="mt-1 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-2 font-mono text-xs text-[#101E35] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                  Target Count
                </label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={editingGallery.targetCount ?? ''}
                  onChange={(e) =>
                    setEditingGallery({
                      ...editingGallery,
                      targetCount: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="mt-1 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-2 font-mono text-sm text-[#101E35] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
              </div>

              <div className="border-t border-[#DCE6F0] pt-3 dark:border-[#263B55]">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#101E35] dark:text-white">
                    Client Gallery Password
                  </label>
                  {(editingGallery.hasPasscode || editingGallery.passcodeHash) && !editClearPasscode && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditClearPasscode(true);
                        setEditPasscode('');
                      }}
                      className="text-[11px] font-medium text-[#E5484D] hover:underline"
                    >
                      Remove Password
                    </button>
                  )}
                </div>
                {editClearPasscode ? (
                  <div className="mt-1.5 flex items-center justify-between rounded-[10px] border border-[#E5484D]/30 bg-[#E5484D]/10 px-3 py-2 text-xs text-[#E5484D]">
                    <span>Password will be removed when saved.</span>
                    <button
                      type="button"
                      onClick={() => setEditClearPasscode(false)}
                      className="font-semibold underline"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <input
                    type="text"
                    autoComplete="off"
                    maxLength={128}
                    value={editPasscode}
                    onChange={(e) => setEditPasscode(e.target.value)}
                    placeholder={
                      editingGallery.hasPasscode || editingGallery.passcodeHash
                        ? 'Enter new password to replace existing'
                        : 'Set optional client password'
                    }
                    className="mt-1 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-2 text-sm text-[#101E35] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                  />
                )}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingGallery(null)}
                className="min-h-[40px] rounded-[10px] border border-[#DCE6F0] px-4 py-2 text-xs font-semibold text-[#64748B] dark:border-[#263B55] dark:text-[#A9BCD1]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="min-h-[40px] rounded-[10px] bg-[#101E35] px-4 py-2 text-xs font-semibold text-white dark:bg-[#00C8F0] dark:text-[#0B1425]"
              >
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Visual Client Selection Review Modal */}
      {reviewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Submitted picks for ${reviewModal.gallery.clientName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-[#DCE6F0] bg-white shadow-2xl dark:border-[#263B55] dark:bg-[#101E35]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE6F0] px-6 py-4 dark:border-[#263B55]">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
                  {reviewModal.gallery.studioName}
                  {reviewModal.gallery.submittedAt
                    ? ` · Submitted ${new Date(reviewModal.gallery.submittedAt).toLocaleString()}`
                    : ' · In progress'}
                </p>
                <h3 className="truncate font-display text-lg font-bold text-[#101E35] dark:text-white">
                  {reviewModal.gallery.clientName} — {reviewModal.selections.length}
                  {reviewModal.gallery.targetCount ? ` / ${reviewModal.gallery.targetCount}` : ''} Selected Photos
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyFilenames(reviewModal.gallery.slug)}
                  disabled={reviewModal.selections.length === 0}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] px-3 py-1.5 text-xs font-semibold text-[#101E35] transition-colors hover:bg-[#EAF4FA] disabled:opacity-45 dark:border-[#263B55] dark:text-white dark:hover:bg-[#0B1425]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>
                    {copiedFilenamesSlug === reviewModal.gallery.slug
                      ? 'Copied Names'
                      : 'Copy Filenames'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadCsv(reviewModal.gallery.slug)}
                  disabled={reviewModal.selections.length === 0}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-1.5 text-xs font-semibold text-[#101E35] transition-colors hover:bg-[#EAF4FA] disabled:opacity-45 dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white dark:hover:bg-[#1A2D4D]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadZip(reviewModal.gallery.slug)}
                  disabled={reviewModal.selections.length === 0 || zipProgress !== null}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] bg-[#101E35] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#24517D] disabled:opacity-45 dark:bg-[#00C8F0] dark:text-[#0B1425]"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>
                    {zipProgress?.slug === reviewModal.gallery.slug
                      ? `Zipping ${zipProgress.completed}/${zipProgress.total}`
                      : 'Download ZIP'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Close submission review"
                  onClick={() => setReviewModal(null)}
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#64748B] hover:bg-[#EAF4FA] dark:text-[#A9BCD1] dark:hover:bg-[#0B1425]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {csvNotice && (
                <div className="mb-4 flex items-start justify-between gap-3 rounded-[12px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#101E35] dark:text-white">
                  <p>{csvNotice}</p>
                  <button
                    type="button"
                    aria-label="Dismiss notice"
                    onClick={() => setCsvNotice('')}
                    className="shrink-0 text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
              {reviewModal.loading ? (
                <p className="text-sm text-[#64748B] dark:text-[#A9BCD1]">
                  Syncing latest submitted photos...
                </p>
              ) : reviewModal.selections.length === 0 ? (
                <div className="rounded-[16px] border border-[#DCE6F0] bg-[#F5F8FC] p-8 text-center dark:border-[#263B55] dark:bg-[#0B1425]">
                  <p className="font-display text-base font-semibold text-[#101E35] dark:text-white">
                    No photos selected yet
                  </p>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#A9BCD1]">
                    When the client selects and submits photos from the gallery link, their thumbnails and filenames appear here automatically.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {reviewModal.selections.map((item) => {
                    const urls = resolvePhotoUrls(item.driveFileId);
                    const isThumbBroken = Boolean(brokenReviewImages[item.driveFileId]);
                    return (
                      <article
                        key={item.driveFileId}
                        className="overflow-hidden rounded-[14px] border border-[#DCE6F0] bg-[#F5F8FC] dark:border-[#263B55] dark:bg-[#0B1425]"
                      >
                        {isThumbBroken ? (
                          <div className="flex aspect-[4/3] w-full items-center justify-center bg-[#EAF4FA] text-[#64748B] dark:bg-[#101E35] dark:text-[#A9BCD1]">
                            <ImageIcon className="h-6 w-6 opacity-60" />
                          </div>
                        ) : (
                          <img
                            src={urls.thumbnailUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            onError={() =>
                              setBrokenReviewImages((prev) => ({
                                ...prev,
                                [item.driveFileId]: true,
                              }))
                            }
                            className="aspect-[4/3] w-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <div className="px-2.5 py-2">
                          <p className="truncate font-mono text-xs font-medium text-[#101E35] dark:text-white">
                            {item.filename}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[10px] text-[#64748B] dark:text-[#A9BCD1]">
                            {new Date(item.selectedAt).toLocaleDateString()}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
