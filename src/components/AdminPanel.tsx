import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  type ApprovedEmailRecord,
  exportAllowlistJson,
  importAllowlistJson,
  removeApprovedEmail,
  toggleApprovedEmail,
  upsertApprovedEmail,
} from '../lib/wasmDb';
import { isValidEmail } from '../lib/driveUtils';

type AuthedFetchFn = <T = unknown>(
  url: string,
  init?: RequestInit
) => Promise<{ ok: boolean; status: number; isJsonApi: boolean; data: T | null }>;

interface AdminPanelProps {
  emails: ApprovedEmailRecord[];
  galleryCounts: Record<string, number>;
  superAdminEmail: string;
  authedFetchJson: AuthedFetchFn;
  onRefresh: () => Promise<void>;
}

export function AdminPanel({
  emails,
  galleryCounts,
  superAdminEmail,
  authedFetchJson,
  onRefresh,
}: AdminPanelProps) {
  const [newEmail, setNewEmail] = useState('');
  const [newStudio, setNewStudio] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredEmails = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return emails;
    return emails.filter(
      (e) =>
        e.email.toLowerCase().includes(q) ||
        e.studioName.toLowerCase().includes(q)
    );
  }, [emails, searchQuery]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const normalized = newEmail.trim().toLowerCase();
    if (!isValidEmail(normalized)) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    setBusy(true);
    try {
      await upsertApprovedEmail(normalized, newStudio.trim(), true);
      const res = await authedFetchJson<{ error?: string }>('/api/admin/allowlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalized,
          studioName: newStudio.trim(),
          enabled: true,
        }),
      });
      if (res.isJsonApi && !res.ok) {
        setErrorMsg(res.data?.error || 'Could not save studio email to server.');
        return;
      }

      setNewEmail('');
      setNewStudio('');
      setStatusMsg(`Approved ${normalized}`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (record: ApprovedEmailRecord) => {
    if (record.email === superAdminEmail) return;
    setErrorMsg('');
    const nextEnabled = !record.enabled;
    await toggleApprovedEmail(record.email, nextEnabled);
    const res = await authedFetchJson<{ error?: string }>(
      `/api/admin/allowlist/${encodeURIComponent(record.email)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      }
    );
    if (res.isJsonApi && !res.ok) {
      setErrorMsg(res.data?.error || `Could not update status for ${record.email}.`);
    }
    await onRefresh();
  };

  const handleRemove = async (record: ApprovedEmailRecord) => {
    if (record.email === superAdminEmail) return;
    setErrorMsg('');
    await removeApprovedEmail(record.email);
    const res = await authedFetchJson<{ error?: string }>(
      `/api/admin/allowlist/${encodeURIComponent(record.email)}`,
      {
        method: 'DELETE',
      }
    );
    if (res.isJsonApi && !res.ok) {
      setErrorMsg(res.data?.error || `Could not remove ${record.email} from server.`);
    } else {
      setStatusMsg(`Removed ${record.email}`);
    }
    await onRefresh();
  };

  const handleExportAllowlist = async () => {
    const json = await exportAllowlistJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `axiozent-pick-allowlist-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleImportAllowlist = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const text = await file.text();
      const count = await importAllowlistJson(text);
      const parsed = JSON.parse(text) as {
        allowlist?: Array<{ email?: string; studioName?: string; enabled?: boolean }>;
      };
      const list = Array.isArray(parsed) ? parsed : parsed.allowlist;
      if (Array.isArray(list)) {
        const res = await authedFetchJson<{ error?: string }>('/api/admin/allowlist/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ allowlist: list }),
        });
        if (res.isJsonApi && !res.ok) {
          setErrorMsg(res.data?.error || 'Failed to sync imported allowlist to server.');
          return;
        }
      }
      setStatusMsg(`Imported ${count} studio email${count === 1 ? '' : 's'} into allowlist.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import allowlist JSON.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#24517D] dark:text-[#00C8F0]">
            <ShieldCheck className="h-4 w-4" />
            <span>Super Admin Controls</span>
          </div>
          <h2 className="mt-1 font-display text-xl font-bold text-[#101E35] dark:text-white">
            Approved Photographer Emails ({emails.length})
          </h2>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#A9BCD1]">
            Manage which studio emails can unlock the Studio Dashboard and inspect gallery activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportAllowlist}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2 text-xs font-semibold text-[#101E35] whitespace-nowrap shrink-0 transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white dark:hover:bg-[#1A2D4D]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Allowlist</span>
          </button>

          <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2 text-xs font-semibold text-[#101E35] whitespace-nowrap shrink-0 transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white dark:hover:bg-[#1A2D4D]">
            <Upload className="h-3.5 w-3.5" />
            <span>Import Allowlist</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportAllowlist}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* Add Email Form */}
      <form
        onSubmit={handleAdd}
        className="rounded-[20px] border border-[#DCE6F0] bg-white p-6 dark:border-[#263B55] dark:bg-[#101E35]"
      >
        <h3 className="font-display text-base font-semibold text-[#101E35] dark:text-white">
          Approve New Studio Email
        </h3>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-[#64748B] dark:text-[#A9BCD1]">
              Photographer Email
            </label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="photographer@studio.com"
              className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
            />
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-[#64748B] dark:text-[#A9BCD1]">
              Studio Name (Optional)
            </label>
            <input
              type="text"
              value={newStudio}
              onChange={(e) => setNewStudio(e.target.value)}
              placeholder="Lumiere Frames Studio"
              className="mt-1.5 w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-[12px] bg-[#101E35] px-4 py-2.5 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#24517D] disabled:opacity-60 dark:bg-[#00C8F0] dark:text-[#0B1425]"
            >
              <Plus className="h-4 w-4" />
              <span>{busy ? 'Saving...' : 'Approve'}</span>
            </button>
          </div>
        </div>
        {errorMsg && <p className="mt-3 text-xs font-medium text-[#E5484D]">{errorMsg}</p>}
        {statusMsg && <p className="mt-3 text-xs font-medium text-[#16A36A]">{statusMsg}</p>}
      </form>

      {/* Search + Allowlist Table */}
      <div className="overflow-hidden rounded-[20px] border border-[#DCE6F0] bg-white dark:border-[#263B55] dark:bg-[#101E35]">
        <div className="border-b border-[#DCE6F0] px-5 py-3.5 dark:border-[#263B55]">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B] dark:text-[#A9BCD1]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by email or studio name..."
              className="w-full rounded-[10px] border border-[#DCE6F0] bg-[#F5F8FC] py-2 pl-9 pr-3 text-xs text-[#101E35] focus:border-[#00C8F0] focus:outline-none dark:border-[#263B55] dark:bg-[#0B1425] dark:text-white"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#DCE6F0] bg-[#F5F8FC] text-xs font-medium text-[#64748B] dark:border-[#263B55] dark:bg-[#0B1425] dark:text-[#A9BCD1]">
              <tr>
                <th className="px-5 py-3.5">Email Address</th>
                <th className="px-5 py-3.5">Studio</th>
                <th className="px-5 py-3.5 text-right">Galleries</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE6F0] dark:divide-[#263B55]">
              {filteredEmails.map((row) => {
                const isOwner = row.email === superAdminEmail;
                const count = galleryCounts[row.email] || 0;
                return (
                  <tr
                    key={row.email}
                    className="transition-colors hover:bg-[#F5F8FC]/60 dark:hover:bg-[#0B1425]/40"
                  >
                    <td className="px-5 py-3.5 font-mono text-xs text-[#101E35] dark:text-white">
                      <div>{row.email}</div>
                      {isOwner && (
                        <div className="mt-0.5 font-sans text-[11px] font-medium text-[#24517D] dark:text-[#00C8F0]">
                          Super Admin
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-sm text-[#64748B] dark:text-[#A9BCD1]">
                      {row.studioName || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs font-medium text-[#101E35] dark:text-white tabular-nums">
                      {count}
                    </td>
                    <td className="px-5 py-3.5">
                      {row.enabled ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#16A36A]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Enabled</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E5484D]">
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Disabled</span>
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {isOwner ? (
                        <span className="text-xs text-[#64748B] dark:text-[#A9BCD1]">
                          Protected
                        </span>
                      ) : (
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggle(row)}
                            className="min-h-[34px] rounded-[8px] border border-[#DCE6F0] px-2.5 py-1 text-xs font-medium text-[#101E35] transition-colors hover:bg-[#EAF4FA] dark:border-[#263B55] dark:text-white dark:hover:bg-[#0B1425]"
                          >
                            {row.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${row.email}`}
                            onClick={() => handleRemove(row)}
                            className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-[8px] border border-[#DCE6F0] text-[#E5484D] transition-colors hover:bg-[#E5484D]/10 dark:border-[#263B55]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredEmails.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-8 text-center text-xs text-[#64748B] dark:text-[#A9BCD1]"
                  >
                    No matching email addresses found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
