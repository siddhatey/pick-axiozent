import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  Lock,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  type GalleryRecord,
  getGalleryBySlug,
  getSelections,
  getWasmDb,
  markGallerySubmitted,
  replaceSelections,
  saveGallery,
  toggleSelection,
} from '../lib/wasmDb';
import { InGridAdCard, SubmissionRectAd } from '../components/AdSlot';
import { downloadSelectionsCsv } from '../lib/csvExport';
import {
  type DrivePhoto,
  decodeGalleryShareParam,
  encodeGalleryShareParam,
  fetchDriveFilesClient,
  resolvePhotoUrls,
  safeFetchJson,
} from '../lib/driveClient';
import { hashGalleryPasscode } from '../lib/passcode';

export function GalleryViewPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [gallery, setGallery] = useState<GalleryRecord | null>(null);
  const [photos, setPhotos] = useState<DrivePhoto[]>([]);
  const [selectedMap, setSelectedMap] = useState<
    Record<string, { filename: string; selectedAt: string }>
  >({});
  const [filter, setFilter] = useState<'all' | 'selected'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [compactGrid, setCompactGrid] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedScreen, setSubmittedScreen] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [verifyingPasscode, setVerifyingPasscode] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);

  const touchStartX = useRef<number | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSyncPayloadRef = useRef<string | null>(null);
  const syncNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unlockTokenRef = useRef<string>('');

  const notifyDashboardChannel = useCallback((gallerySlug: string, submitted: boolean) => {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('axiozent_pick_sync');
        bc.postMessage({ type: 'selections-updated', slug: gallerySlug, submitted, ts: Date.now() });
        bc.close();
      }
    } catch {
      // ignore unsupported BroadcastChannel
    }
  }, []);

  useEffect(() => {
    const flushPendingSync = () => {
      const payload = pendingSyncPayloadRef.current;
      if (!payload) return;
      pendingSyncPayloadRef.current = null;
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (unlockTokenRef.current) {
          headers['X-Gallery-Token'] = unlockTokenRef.current;
        }
        void fetch('/api/selections', {
          method: 'POST',
          headers,
          body: payload,
          keepalive: true,
          cache: 'no-store',
        });
      } catch {
        // ignore keepalive failure during unload
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSync();
      }
    };

    window.addEventListener('pagehide', flushPendingSync);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushPendingSync);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (syncNoticeTimerRef.current) clearTimeout(syncNoticeTimerRef.current);
      flushPendingSync();
    };
  }, []);

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 600);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    let active = true;

    async function loadAll() {
      setLoading(true);
      setErrorMsg('');
      setSubmittedScreen(false);
      setUnlocked(false);
      unlockTokenRef.current = '';
      setSelectedMap({});
      setPasscodeInput('');
      setPasscodeError('');
      setPhotos([]);
      await getWasmDb();

      const localGal = await getGalleryBySlug(slug);
      let gal = localGal;
      let serverSelections: Array<{
        filename: string;
        drive_file_id: string;
        selected_at: string;
      }> = [];

      const res = await safeFetchJson<{
        gallery?: GalleryRecord;
        selections?: Array<{
          filename: string;
          drive_file_id: string;
          selected_at: string;
        }>;
      }>(`/api/galleries/${encodeURIComponent(slug)}`);

      const sharedParam = searchParams.get('d');
      const decodedShare = sharedParam ? decodeGalleryShareParam(slug, sharedParam) : null;

      if (res.isJsonApi && res.ok && res.data?.gallery) {
        const srvGal = res.data.gallery;
        const hasPass = Boolean(srvGal.hasPasscode);
        gal = {
          ...srvGal,
          ownerEmail:
            srvGal.ownerEmail ||
            localGal?.ownerEmail ||
            decodedShare?.ownerEmail ||
            '',
          driveFolderId: srvGal.driveFolderId || localGal?.driveFolderId || '',
          driveFolderUrl: srvGal.driveFolderUrl || localGal?.driveFolderUrl || '',
          whatsappNumber: srvGal.whatsappNumber || '',
          passcodeHash: hasPass ? localGal?.passcodeHash || '' : '',
          hasPasscode: hasPass,
        };
        await saveGallery(gal);
        if (Array.isArray(res.data.selections) && res.data.selections.length > 0) {
          serverSelections = res.data.selections;
        }
      } else if (decodedShare) {
        gal = {
          ...decodedShare,
          driveFolderId: decodedShare.driveFolderId || localGal?.driveFolderId || '',
          driveFolderUrl: decodedShare.driveFolderUrl || localGal?.driveFolderUrl || '',
          passcodeHash: localGal?.passcodeHash || '',
          hasPasscode: Boolean(decodedShare.hasPasscode || localGal?.hasPasscode || localGal?.passcodeHash),
        };
        await saveGallery(gal);
      }

      if (!gal) {
        if (active) {
          setErrorMsg(
            sharedParam
              ? 'This gallery link appears incomplete or invalid. Request a fresh link from the studio.'
              : 'This gallery link was not found on this device. Open the gallery in the studio browser and use Copy Link to get the full shareable URL.'
          );
          setLoading(false);
        }
        return;
      }

      const requiresPasscode = Boolean(gal.hasPasscode || gal.passcodeHash);
      if (!sharedParam && !requiresPasscode && gal.driveFolderId) {
        const shareToken = encodeGalleryShareParam(gal);
        const nextUrl = `${window.location.pathname}?d=${shareToken}`;
        window.history.replaceState(null, '', nextUrl);
      }

      if (requiresPasscode) {
        if (active) {
          setGallery(gal);
          setSelectedMap({});
          setUnlocked(false);
          setLoading(false);
        }
        return;
      }

      const localSelections = await getSelections(slug);
      if (localSelections.length === 0 && serverSelections.length > 0) {
        await replaceSelections(slug, serverSelections);
      }

      const finalSelections = await getSelections(slug);
      const map: Record<string, { filename: string; selectedAt: string }> = {};
      for (const s of finalSelections) {
        map[s.driveFileId] = { filename: s.filename, selectedAt: s.selectedAt };
      }

      const driveRes = await fetchDriveFilesClient(gal.driveFolderId);
      if (!driveRes.ok) {
        if (active) {
          setGallery(gal);
          setSelectedMap(map);
          setErrorMsg(
            driveRes.error || 'Could not load photos from Google Drive folder.'
          );
          setLoading(false);
        }
        return;
      }

      if (active) {
        setGallery(gal);
        setSelectedMap(map);
        setPhotos(driveRes.files || []);
        setUnlocked(true);
        setLoading(false);
      }
    }

    loadAll();
    return () => {
      active = false;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [slug, searchParams]);

  const selectedCount = useMemo(() => Object.keys(selectedMap).length, [selectedMap]);

  const displayedPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return photos.filter((p) => {
      if (filter === 'selected' && !selectedMap[p.id]) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [filter, photos, searchQuery, selectedMap]);

  const scheduleAutoSync = useCallback(
    (
      galSnapshot: GalleryRecord,
      nextMap: Record<string, { filename: string; selectedAt: string }>
    ) => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      if (syncNoticeTimerRef.current) clearTimeout(syncNoticeTimerRef.current);
      setSyncNotice('Saving...');

      const rows = Object.entries(nextMap).map(([driveId, info]) => ({
        filename: info.filename,
        drive_file_id: driveId,
        selected_at: info.selectedAt,
      }));
      const ownerEmail =
        galSnapshot.ownerEmail && galSnapshot.ownerEmail !== 'shared@axiozent.com'
          ? galSnapshot.ownerEmail
          : undefined;
      const bodyStr = JSON.stringify({
        slug: galSnapshot.slug,
        studioName: galSnapshot.studioName,
        clientName: galSnapshot.clientName,
        ownerEmail,
        driveFolderId: galSnapshot.driveFolderId,
        targetCount: galSnapshot.targetCount,
        selections: rows,
        submitted: false,
      });
      pendingSyncPayloadRef.current = bodyStr;
      notifyDashboardChannel(galSnapshot.slug, false);

      syncTimerRef.current = setTimeout(async () => {
        pendingSyncPayloadRef.current = null;
        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (unlockTokenRef.current) {
            headers['X-Gallery-Token'] = unlockTokenRef.current;
          }
          const res = await safeFetchJson('/api/selections', {
            method: 'POST',
            headers,
            body: bodyStr,
          });
          if (res.status === 401) {
            unlockTokenRef.current = '';
            setUnlocked(false);
            setSelectedMap({});
            setPhotos([]);
            setPasscodeError(
              'Your gallery session expired or the password was updated. Enter the password to continue.'
            );
            setSyncNotice('');
            return;
          }
          if (res.ok) {
            notifyDashboardChannel(galSnapshot.slug, false);
          }
          setSyncNotice(res.ok ? 'Saved' : 'Saved locally');
          syncNoticeTimerRef.current = setTimeout(() => setSyncNotice(''), 1200);
        } catch {
          setSyncNotice('Saved locally');
          syncNoticeTimerRef.current = setTimeout(() => setSyncNotice(''), 1200);
        }
      }, 200);
    },
    [notifyDashboardChannel]
  );

  const handleTogglePhoto = useCallback(
    async (photo: DrivePhoto) => {
      if (!gallery) return;
      const nowSelected = await toggleSelection(gallery.slug, {
        id: photo.id,
        name: photo.name,
      });
      setSelectedMap((prev) => {
        const next = { ...prev };
        if (nowSelected) {
          next[photo.id] = {
            filename: photo.name,
            selectedAt: new Date().toISOString(),
          };
        } else {
          delete next[photo.id];
        }
        scheduleAutoSync(gallery, next);
        return next;
      });
    },
    [gallery, scheduleAutoSync]
  );

  // Lightbox keyboard shortcuts
  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((i) =>
          i !== null && i < displayedPhotos.length - 1 ? i + 1 : i
        );
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((i) => (i !== null && i > 0 ? i - 1 : i));
      } else if (e.key === ' ') {
        e.preventDefault();
        const photo = displayedPhotos[lightboxIndex];
        if (photo) {
          handleTogglePhoto(photo);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, displayedPhotos, handleTogglePhoto]);

  const handleSubmitSelection = async () => {
    if (!gallery || selectedCount === 0) return;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    pendingSyncPayloadRef.current = null;
    setSubmitting(true);
    setSubmitError('');
    try {
      const now = new Date().toISOString();
      const rows = Object.entries(selectedMap).map(([driveId, info]) => ({
        filename: String(info.filename || '').trim() || `${driveId}.jpg`,
        drive_file_id: driveId,
        selected_at: String(info.selectedAt || '').trim() || now,
      }));
      const ownerEmail =
        gallery.ownerEmail && gallery.ownerEmail !== 'shared@axiozent.com'
          ? gallery.ownerEmail
          : undefined;

      await replaceSelections(gallery.slug, rows);
      await markGallerySubmitted(gallery.slug, now);

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (unlockTokenRef.current) {
        headers['X-Gallery-Token'] = unlockTokenRef.current;
      }

      const submitRes = await safeFetchJson<{
        ok?: boolean;
        count?: number;
        submittedAt?: string | null;
        error?: string;
      }>('/api/selections', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug: gallery.slug,
          studioName: gallery.studioName,
          clientName: gallery.clientName,
          ownerEmail,
          driveFolderId: gallery.driveFolderId,
          targetCount: gallery.targetCount,
          selections: rows,
          submitted: true,
        }),
      });

      if (submitRes.status === 401) {
        unlockTokenRef.current = '';
        setUnlocked(false);
        setSelectedMap({});
        setPhotos([]);
        setPasscodeError(
          'Your gallery session expired or the password was updated. Enter the password to continue.'
        );
        return;
      }

      if (!submitRes.isJsonApi || !submitRes.ok || !submitRes.data?.ok) {
        setSubmitError(
          submitRes.data?.error ||
            'Could not deliver your selection to the studio right now. Check your connection and tap Submit Selection again.'
        );
        return;
      }

      const confirmedAt = submitRes.data.submittedAt || now;
      await markGallerySubmitted(gallery.slug, confirmedAt);
      notifyDashboardChannel(gallery.slug, true);
      setGallery((g) => (g ? { ...g, submittedAt: confirmedAt } : g));
      setSubmittedScreen(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setSubmitError(
        'Could not deliver your selection to the studio right now. Check your connection and tap Submit Selection again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gallery) return;
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setPasscodeError('Enter the gallery password.');
      return;
    }

    setVerifyingPasscode(true);
    setPasscodeError('');

    try {
      let valid = false;
      let nextGallery = gallery;
      let serverSelections: Array<{
        filename: string;
        drive_file_id: string;
        selected_at: string;
      }> = [];

      const verifyRes = await safeFetchJson<{
        valid?: boolean;
        unlockToken?: string;
        gallery?: GalleryRecord;
        selections?: Array<{ filename: string; drive_file_id: string; selected_at: string }>;
        error?: string;
      }>(`/api/galleries/${encodeURIComponent(gallery.slug)}/verify-passcode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });

      if (verifyRes.status === 429) {
        setPasscodeError(
          verifyRes.data?.error ||
            'Too many incorrect password attempts. Please try again in 15 minutes.'
        );
        return;
      }

      if (verifyRes.isJsonApi && verifyRes.ok && verifyRes.data) {
        valid = Boolean(verifyRes.data.valid);
        if (valid) {
          unlockTokenRef.current = verifyRes.data.unlockToken || '';
          if (verifyRes.data.gallery) {
            nextGallery = {
              ...gallery,
              ...verifyRes.data.gallery,
              whatsappNumber: verifyRes.data.gallery.whatsappNumber || '',
              passcodeHash: gallery.passcodeHash || '',
              hasPasscode: Boolean(verifyRes.data.gallery.hasPasscode ?? gallery.hasPasscode),
            };
            await saveGallery(nextGallery);
          }
          if (Array.isArray(verifyRes.data.selections)) {
            serverSelections = verifyRes.data.selections;
          }
        }
      } else if (!verifyRes.isJsonApi && gallery.passcodeHash && gallery.driveFolderId) {
        const candidateHash = await hashGalleryPasscode(gallery.slug, trimmed);
        valid = candidateHash === gallery.passcodeHash;
      } else {
        setPasscodeError(
          verifyRes.data?.error ||
            'Unable to verify gallery password with server. Check your connection and try again.'
        );
        return;
      }

      if (!valid) {
        setPasscodeError('Incorrect password. Please try again or contact the studio.');
        return;
      }

      const localSelections = await getSelections(nextGallery.slug);
      if (serverSelections.length > 0 && (localSelections.length === 0 || serverSelections.length >= localSelections.length)) {
        await replaceSelections(nextGallery.slug, serverSelections);
      }
      const effectiveSelections = await getSelections(nextGallery.slug);
      const map: Record<string, { filename: string; selectedAt: string }> = {};
      for (const s of effectiveSelections) {
        map[s.driveFileId] = { filename: s.filename, selectedAt: s.selectedAt };
      }

      if (!nextGallery.driveFolderId) {
        setErrorMsg('Gallery folder details could not be loaded. Please request a fresh link.');
        setUnlocked(true);
        return;
      }

      const driveRes = await fetchDriveFilesClient(nextGallery.driveFolderId);
      if (!driveRes.ok) {
        setGallery(nextGallery);
        setSelectedMap(map);
        setErrorMsg(driveRes.error || 'Could not load photos from Google Drive folder.');
        setUnlocked(true);
        return;
      }

      setGallery(nextGallery);
      setSelectedMap(map);
      setPhotos(driveRes.files || []);
      setPasscodeInput('');
      setUnlocked(true);
    } finally {
      setVerifyingPasscode(false);
    }
  };

  const handleClientCsvDownload = () => {
    if (!gallery) return;
    const rows = Object.entries(selectedMap).map(([driveId, info]) => ({
      filename: info.filename,
      drive_file_id: driveId,
      selected_at: info.selectedAt,
    }));
    downloadSelectionsCsv(gallery.slug, rows);
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 pb-24 sm:px-6 md:pb-32">
        <div className="h-7 w-56 animate-pulse rounded bg-[#EAF4FA] dark:bg-[#263B55]" />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[4/3] animate-pulse rounded-[16px] bg-[#EAF4FA] dark:bg-[#101E35]"
            />
          ))}
        </div>
      </main>
    );
  }

  if (errorMsg || !gallery) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 pb-24 text-center sm:px-6 md:pb-32">
        <div className="rounded-[24px] border border-[#DCE6F0] bg-white p-8 dark:border-[#263B55] dark:bg-[#101E35]">
          <h1 className="font-display text-2xl font-bold text-[#101E35] dark:text-white">
            Gallery Unavailable
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-[#A9BCD1]">{errorMsg}</p>
          <Link
            to="/"
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white dark:bg-[#00C8F0] dark:text-[#0B1425]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Home</span>
          </Link>
        </div>
      </main>
    );
  }

  if (!unlocked) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 pb-24 sm:px-6 md:pb-32">
        <div className="rounded-[24px] border border-[#DCE6F0] bg-white p-7 shadow-sm dark:border-[#263B55] dark:bg-[#101E35] sm:p-9">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#00C8F0]/15 text-[#24517D] dark:text-[#00C8F0]">
            <Lock className="h-5 w-5" />
          </div>
          <p className="mt-4 text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
            {gallery.studioName}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#101E35] dark:text-white">
            {gallery.clientName}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-[#A9BCD1]">
            This proof gallery is password protected. Enter the studio passcode to view and select photos.
          </p>

          <form onSubmit={handleUnlockSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="gallery-passcode-entry"
                className="block text-xs font-medium text-[#101E35] dark:text-white"
              >
                Gallery Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="gallery-passcode-entry"
                  type={showPasscode ? 'text' : 'password'}
                  required
                  autoFocus
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-[12px] border border-[#DCE6F0] bg-[#F5F8FC] py-3 pl-4 pr-11 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-label={showPasscode ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
                >
                  {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {passcodeError && (
              <p className="text-xs font-medium text-[#E5484D]">{passcodeError}</p>
            )}

            <button
              type="submit"
              disabled={verifyingPasscode}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#101E35] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] disabled:opacity-60 dark:bg-[#00C8F0] dark:text-[#0B1425] dark:hover:bg-[#33D6F5]"
            >
              <Lock className="h-4 w-4" />
              <span>{verifyingPasscode ? 'Verifying...' : 'Unlock Gallery'}</span>
            </button>
          </form>

          <Link
            to="/"
            className="mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] underline underline-offset-4 hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>
      </main>
    );
  }

  if (submittedScreen) {
    const selectedEntries = Object.entries(selectedMap)
      .map(([driveFileId, info]) => ({
        driveFileId,
        filename: info.filename,
        ...resolvePhotoUrls(driveFileId),
      }))
      .sort((a, b) => a.filename.localeCompare(b.filename));
    const previewItems = selectedEntries.slice(0, 12);

    return (
      <main className="mx-auto max-w-2xl px-4 py-10 pb-24 sm:px-6 md:pb-32">
        <div className="rounded-[24px] border border-[#DCE6F0] bg-white p-6 text-center shadow-sm dark:border-[#263B55] dark:bg-[#101E35] sm:p-9">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#16A36A]/15 text-[#16A36A]">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#101E35] dark:text-white sm:text-3xl">
            Sent to Studio Dashboard
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-[#A9BCD1]">
            <span className="font-semibold text-[#101E35] dark:text-white">
              {selectedCount} photo{selectedCount === 1 ? '' : 's'}
            </span>{' '}
            recorded for <span className="font-semibold">{gallery.clientName}</span> and delivered straight to{' '}
            <span className="font-semibold text-[#101E35] dark:text-white">
              {gallery.studioName}
            </span>
            .
          </p>

          {previewItems.length > 0 && (
            <div className="mt-6 text-left">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#A9BCD1]">
                Submitted Selection Preview ({selectedEntries.length})
              </p>
              <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {previewItems.map((item) => {
                  const isPreviewBroken = Boolean(brokenImages[item.driveFileId]);
                  return (
                    <div
                      key={item.driveFileId}
                      className="overflow-hidden rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] dark:border-[#263B55] dark:bg-[#0B1425]"
                    >
                      {isPreviewBroken ? (
                        <div className="flex aspect-[4/3] w-full items-center justify-center bg-[#EAF4FA] text-[#64748B] dark:bg-[#101E35] dark:text-[#A9BCD1]">
                          <ImageIcon className="h-5 w-5 opacity-60" />
                        </div>
                      ) : (
                        <img
                          src={item.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [item.driveFileId]: true }))
                          }
                          className="aspect-[4/3] w-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <p className="truncate px-1.5 py-1 font-mono text-[10px] text-[#101E35] dark:text-white">
                        {item.filename}
                      </p>
                    </div>
                  );
                })}
              </div>
              {selectedEntries.length > previewItems.length && (
                <p className="mt-2 text-center font-mono text-[11px] text-[#64748B] dark:text-[#A9BCD1]">
                  +{selectedEntries.length - previewItems.length} additional photos delivered
                </p>
              )}
            </div>
          )}

          <div className="my-7">
            <SubmissionRectAd />
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => setSubmittedScreen(false)}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Return to Gallery</span>
            </button>

            <button
              type="button"
              onClick={handleClientCsvDownload}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] border border-[#DCE6F0] bg-[#F5F8FC] px-5 py-2.5 text-sm font-semibold text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
            >
              <Download className="h-4 w-4" />
              <span>Download Personal Copy (CSV)</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  const targetProgress = gallery.targetCount
    ? Math.min(100, Math.round((selectedCount / gallery.targetCount) * 100))
    : 0;
  const activeLightboxPhoto =
    lightboxIndex !== null ? displayedPhotos[lightboxIndex] ?? null : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 pb-24 sm:px-6 md:pb-32">
      {/* Gallery Header & Controls */}
      <section className="rounded-[20px] border border-[#DCE6F0] bg-white p-5 dark:border-[#263B55] dark:bg-[#101E35] sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
              <span>{gallery.studioName}</span>
              {syncNotice && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-[#64748B] dark:text-[#A9BCD1]">
                    {syncNotice}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#101E35] dark:text-white sm:text-3xl">
              {gallery.clientName}
            </h1>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#A9BCD1]">
              {photos.length} proofs available · Tap the check circle to select, or tap any photo to inspect fullscreen
            </p>
          </div>

          {/* Progress Counter + Filter + Submit */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-[175px] rounded-[12px] border border-[#DCE6F0] bg-[#F5F8FC] px-4 py-2.5 dark:border-[#263B55] dark:bg-[#0B1425]">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs text-[#64748B] dark:text-[#A9BCD1]">
                  {gallery.targetCount && selectedCount >= gallery.targetCount
                    ? selectedCount === gallery.targetCount
                      ? 'Target reached'
                      : `+${selectedCount - gallery.targetCount} over target`
                    : 'Progress'}
                </span>
                <span className="font-mono text-sm font-semibold text-[#101E35] dark:text-white tabular-nums">
                  {selectedCount}
                  {gallery.targetCount ? ` / ${gallery.targetCount}` : ''}
                </span>
              </div>
              {gallery.targetCount ? (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#DCE6F0] dark:bg-[#263B55]">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      selectedCount >= gallery.targetCount ? 'bg-[#16A36A]' : 'bg-[#00C8F0]'
                    }`}
                    style={{ width: `${targetProgress}%` }}
                  />
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-1 rounded-[12px] border border-[#DCE6F0] bg-[#EAF4FA]/70 p-1 dark:border-[#263B55] dark:bg-[#0B1425]">
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setLightboxIndex(null);
                }}
                className={`min-h-[40px] rounded-[8px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  filter === 'all'
                    ? 'bg-white text-[#101E35] shadow-sm dark:bg-[#00C8F0] dark:text-[#0B1425]'
                    : 'text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white'
                }`}
              >
                All ({photos.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilter('selected');
                  setLightboxIndex(null);
                }}
                className={`min-h-[40px] rounded-[8px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  filter === 'selected'
                    ? 'bg-white text-[#101E35] shadow-sm dark:bg-[#00C8F0] dark:text-[#0B1425]'
                    : 'text-[#64748B] hover:text-[#101E35] dark:text-[#A9BCD1] dark:hover:text-white'
                }`}
              >
                Selected ({selectedCount})
              </button>
            </div>

            <button
              type="button"
              disabled={selectedCount === 0 || submitting}
              onClick={handleSubmitSelection}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#24517D] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#00C8F0] dark:text-[#0B1425] dark:hover:bg-[#33D6F5]"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? 'Submitting...' : 'Submit Selection'}</span>
            </button>
          </div>
        </div>

        {/* Secondary Toolbar: Filename search & grid density */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE6F0] pt-4 dark:border-[#263B55]">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B] dark:text-[#A9BCD1]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setLightboxIndex(null);
              }}
              placeholder="Search filename..."
              className="w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] py-2 pl-8 pr-3 font-mono text-xs text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
            />
          </div>

          <button
            type="button"
            onClick={() => setCompactGrid((v) => !v)}
            aria-label={compactGrid ? 'Switch to comfortable grid' : 'Switch to compact grid'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3 py-1.5 text-xs font-medium text-[#101E35] whitespace-nowrap transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
          >
            {compactGrid ? (
              <>
                <Grid2x2 className="h-3.5 w-3.5" />
                <span>Comfortable</span>
              </>
            ) : (
              <>
                <Grid3x3 className="h-3.5 w-3.5" />
                <span>Compact Grid</span>
              </>
            )}
          </button>
        </div>

        {submitError && (
          <div
            role="alert"
            className="mt-4 rounded-[12px] border border-[#E5484D]/40 bg-[#E5484D]/10 px-4 py-3 text-xs font-medium text-[#E5484D]"
          >
            {submitError}
          </div>
        )}
      </section>

      {/* Photo Grid */}
      {displayedPhotos.length === 0 ? (
        <div className="mt-6 rounded-[20px] border border-[#DCE6F0] bg-white p-12 text-center dark:border-[#263B55] dark:bg-[#101E35]">
          <p className="font-display text-lg font-semibold text-[#101E35] dark:text-white">
            {filter === 'selected'
              ? 'No photos selected yet'
              : searchQuery
                ? 'No matching filenames'
                : 'No photos found in this folder'}
          </p>
          <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#A9BCD1]">
            {filter === 'selected'
              ? 'Switch back to All and tap the selection circle on photos you would like to keep.'
              : searchQuery
                ? 'Clear your search query to show all photos in this gallery.'
                : 'Verify that the linked Google Drive folder contains image files.'}
          </p>
          {(filter === 'selected' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setFilter('all');
                setSearchQuery('');
              }}
              className="mt-5 inline-flex min-h-[44px] items-center rounded-[12px] bg-[#101E35] px-5 py-2.5 text-sm font-semibold text-white dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              Show All Photos
            </button>
          )}
        </div>
      ) : (
        <section aria-label="Photo proof grid" className="mt-6">
          <div
            className={`grid gap-3 lg:gap-4 ${
              compactGrid
                ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5'
                : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'
            }`}
          >
            {displayedPhotos.map((photo, idx) => {
              const isSelected = Boolean(selectedMap[photo.id]);
              const showInGridAd =
                filter === 'all' && !searchQuery && (idx + 1) % 24 === 0;
              const isBroken = Boolean(brokenImages[photo.id]);

              return (
                <React.Fragment key={photo.id}>
                  <article
                    className={`group relative overflow-hidden rounded-[16px] border transition-colors ${
                      isSelected
                        ? 'border-[#00C8F0] bg-[#EAF4FA]/50 ring-2 ring-[#00C8F0]/50 dark:bg-[#101E35]'
                        : 'border-[#DCE6F0] bg-white dark:border-[#263B55] dark:bg-[#101E35]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      aria-label={`Preview ${photo.name}`}
                      className="relative block aspect-[4/3] w-full overflow-hidden bg-[#EAF4FA] text-left dark:bg-[#0B1425]"
                    >
                      {isBroken ? (
                        <div className="flex h-full w-full flex-col items-center justify-center p-3 text-center text-[#64748B] dark:text-[#A9BCD1]">
                          <ImageIcon className="h-6 w-6 opacity-60" />
                          <span className="mt-1.5 truncate font-mono text-[10px]">
                            {photo.name}
                          </span>
                        </div>
                      ) : (
                        <img
                          src={photo.thumbnailUrl}
                          alt={photo.name}
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                          onContextMenu={(e) => e.preventDefault()}
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [photo.id]: true }))
                          }
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                          referrerPolicy="no-referrer"
                        />
                      )}

                      {/* Subtle Proof Watermark Overlay */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex items-end justify-start bg-gradient-to-t from-black/55 via-transparent to-transparent p-2.5 select-none"
                      >
                        <span className="text-[10px] font-medium tracking-wide text-white/80">
                          {gallery.studioName}
                        </span>
                      </div>
                    </button>

                    {/* 44x44px Touch Hitbox Selection Toggle */}
                    <button
                      type="button"
                      onClick={() => handleTogglePhoto(photo)}
                      aria-label={
                        isSelected ? `Deselect ${photo.name}` : `Select ${photo.name}`
                      }
                      aria-pressed={isSelected}
                      className="absolute right-1 top-1 flex min-h-[44px] min-w-[44px] items-center justify-center"
                    >
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                          isSelected
                            ? 'border-[#00C8F0] bg-[#00C8F0] text-[#0B1425] shadow-sm'
                            : 'border-white/80 bg-[#101E35]/55 text-white backdrop-blur-sm hover:bg-[#101E35]/80'
                        }`}
                      >
                        <Check className="h-4 w-4 stroke-[2.5]" />
                      </span>
                    </button>

                    <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                      <span className="truncate font-mono text-[11px] text-[#101E35] dark:text-white">
                        {photo.name}
                      </span>
                      {isSelected && (
                        <span className="shrink-0 text-[11px] font-semibold text-[#24517D] dark:text-[#00C8F0]">
                          Picked
                        </span>
                      )}
                    </div>
                  </article>

                  {showInGridAd && (
                    <InGridAdCard batchNumber={Math.floor((idx + 1) / 24)} />
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {submitError && (
            <div
              role="alert"
              className="mt-6 rounded-[14px] border border-[#E5484D]/40 bg-[#E5484D]/10 px-4 py-3 text-xs font-medium text-[#E5484D]"
            >
              {submitError}
            </div>
          )}

          <div className="mt-8 flex flex-col items-center justify-between gap-4 rounded-[20px] border border-[#DCE6F0] bg-white p-5 dark:border-[#263B55] dark:bg-[#101E35] sm:flex-row">
            <div>
              <p className="font-display text-base font-semibold text-[#101E35] dark:text-white">
                Ready to finalize your selection?
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A9BCD1]">
                {selectedCount} photo{selectedCount === 1 ? '' : 's'} currently selected
                {gallery.targetCount ? ` out of ${gallery.targetCount} target` : ''}.
              </p>
            </div>
            <button
              type="button"
              disabled={selectedCount === 0 || submitting}
              onClick={handleSubmitSelection}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#101E35] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#24517D] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#00C8F0] dark:text-[#0B1425] sm:w-auto"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? 'Submitting...' : 'Submit Selection'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Jump-to-top button safely above StickyBottomAd */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Scroll back to top"
          className="fixed bottom-20 right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-[#DCE6F0] bg-white/95 text-[#101E35] shadow-md backdrop-blur-sm transition-transform hover:scale-105 dark:border-[#263B55] dark:bg-[#101E35]/95 dark:text-white md:bottom-28"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      )}

      {/* Fullscreen Lightbox Modal with Watermark Overlay, Swipe Gestures & Tap-to-Select */}
      {activeLightboxPhoto && lightboxIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fullscreen preview of ${activeLightboxPhoto.name}`}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
            const delta = endX - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(delta) < 45) return;
            if (delta < 0 && lightboxIndex < displayedPhotos.length - 1) {
              setLightboxIndex(lightboxIndex + 1);
            } else if (delta > 0 && lightboxIndex > 0) {
              setLightboxIndex(lightboxIndex - 1);
            }
          }}
          className="fixed inset-0 z-50 flex flex-col bg-[#0B1425]/96 text-white backdrop-blur-md"
        >
          {/* Top Lightbox Bar */}
          <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-mono text-xs text-white">
                {activeLightboxPhoto.name}
              </p>
              <p className="font-mono text-[11px] text-[#A9BCD1] tabular-nums">
                {lightboxIndex + 1} of {displayedPhotos.length} · {selectedCount} selected
              </p>
            </div>
            <button
              type="button"
              aria-label="Close fullscreen preview"
              onClick={() => setLightboxIndex(null)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Image Stage with Watermark Overlay */}
          <div className="relative flex flex-1 items-center justify-center overflow-hidden p-3 sm:p-6">
            <div className="relative flex max-h-full max-w-full items-center justify-center">
              <img
                src={activeLightboxPhoto.previewUrl}
                alt={activeLightboxPhoto.name}
                draggable={false}
                onContextMenu={(e) => e.preventDefault()}
                className="max-h-[72vh] w-auto max-w-full rounded-[12px] object-contain select-none"
                referrerPolicy="no-referrer"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
              >
                <span className="-rotate-12 font-display text-xl font-bold tracking-widest text-white/20 sm:text-3xl">
                  {gallery.studioName} · PROOF
                </span>
              </div>
            </div>
          </div>

          {/* Bottom Thumb-Zone Lightbox Controls */}
          <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-[#0B1425] px-4 py-3 sm:justify-center sm:gap-6">
            <button
              type="button"
              disabled={lightboxIndex <= 0}
              onClick={() => setLightboxIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
              aria-label="Previous photo"
              className="inline-flex min-h-[46px] min-w-[46px] items-center justify-center gap-1.5 rounded-[12px] border border-white/15 bg-white/5 px-4 text-xs font-semibold text-white disabled:opacity-35"
            >
              <ChevronLeft className="h-5 w-5" />
              <span className="hidden sm:inline">Prev</span>
            </button>

            <button
              type="button"
              onClick={() => handleTogglePhoto(activeLightboxPhoto)}
              className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[12px] px-6 text-sm font-semibold transition-colors sm:flex-initial sm:min-w-[200px] ${
                selectedMap[activeLightboxPhoto.id]
                  ? 'bg-[#00C8F0] text-[#0B1425]'
                  : 'border border-white/25 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Check className="h-4 w-4 stroke-[2.5]" />
              <span>
                {selectedMap[activeLightboxPhoto.id] ? 'Selected' : 'Select Photo'}
              </span>
            </button>

            <button
              type="button"
              disabled={lightboxIndex >= displayedPhotos.length - 1}
              onClick={() =>
                setLightboxIndex((i) =>
                  i !== null && i < displayedPhotos.length - 1 ? i + 1 : i
                )
              }
              aria-label="Next photo"
              className="inline-flex min-h-[46px] min-w-[46px] items-center justify-center gap-1.5 rounded-[12px] border border-white/15 bg-white/5 px-4 text-xs font-semibold text-white disabled:opacity-35"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
