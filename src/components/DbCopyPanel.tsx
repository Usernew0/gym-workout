import { readableDate } from './admin/formatDate';
import { rowTime } from '../lib/activityText';
import { useLang } from '../lib/lang';
import { translateServerMessage } from '../lib/i18n';
import React, { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../lib/authClient';
import { Dialog } from './admin/Dialog';

/**
 * Cross-database copy: target credentials, connection test and (later) the copy itself.
 *
 * Credentials are typed here and sent once to the server, which encrypts and stores them.
 * Nothing secret ever comes back: the list shows the label, the project/host identifier, the
 * last four characters of the key, and the last test result.
 */

type TargetKind = 'supabase' | 'firebase';

interface TargetView {
  id: string;
  label: string;
  kind: TargetKind;
  identifier: string;
  keyHint: string;
  createdAt: string;
  updatedAt: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
}

interface Props {
  showToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const emptySupabase = { projectUrl: '', serviceRoleKey: '' };
const emptyFirebase = { projectId: '', clientEmail: '', privateKey: '' };

/**
 * The "?" that opens a hint. The hint itself is not a floating bubble: it opens inside the card
 * and pushes the controls down, so on a phone it can never cover a button or run off the screen.
 * One hint is open at a time; Escape or the button again closes it. Explanations only.
 */
const HintButton: React.FC<{ open: boolean; label: string; onClick: () => void }> = ({ open, label, onClick }) => (
  <button
    type="button"
    aria-label={label}
    aria-expanded={open}
    onClick={onClick}
    className={`inline-flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded-full border text-[11px] font-bold leading-none transition-colors ${
      open
        ? 'border-indigo-400/70 bg-indigo-500/25 text-indigo-100'
        : 'border-white/20 text-neutral-400 hover:border-indigo-400/50 hover:text-indigo-200'
    }`}
  >
    {open ? '\u00d7' : '?'}
  </button>
);

const HintPanel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    role="note"
    className="flex w-full max-w-3xl flex-col gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2.5 text-[11px] leading-relaxed text-indigo-50"
  >
    {children}
  </div>
);

export const DbCopyPanel: React.FC<Props> = ({ showToast }) => {
  const { t, lang } = useLang();
  const trErr = (message: string) => translateServerMessage(lang, message);
  const [targets, setTargets] = useState<TargetView[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [kind, setKind] = useState<TargetKind>('supabase');
  const [label, setLabel] = useState('');
  const [supabase, setSupabase] = useState({ ...emptySupabase });
  const [firebase, setFirebase] = useState({ ...emptyFirebase });
  const [error, setError] = useState<string | null>(null);
  /** Adding a target is a dialog: the credentials form does not sit above the saved list. */
  const [addOpen, setAddOpen] = useState(false);
  const [dryRunning, setDryRunning] = useState<string | null>(null);
  const [dryRun, setDryRun] = useState<any>(null);
  const [mode, setMode] = useState<'skip' | 'overwrite'>('skip');
  const [copying, setCopying] = useState<string | null>(null);
  const [runState, setRunState] = useState<any>(null);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [cleaning, setCleaning] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [takingSnapshot, setTakingSnapshot] = useState(false);
  const [confirmSnapshot, setConfirmSnapshot] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [lastRestore, setLastRestore] = useState<any>(null);
  const [openHint, setOpenHint] = useState<string | null>(null);

  const toggleHint = useCallback((id: string) => {
    setOpenHint((prev) => (prev === id ? null : id));
  }, []);

  useEffect(() => {
    if (!openHint) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenHint(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openHint]);

  const call = useCallback(async (action: string, body: any) => {
    const res = await authFetch(`/api/seo?action=${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(trErr(json?.error || `Request failed (${res.status})`));
    }
    return json;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const json = await call('dbcopy-target-list', {});
      setTargets(Array.isArray(json.targets) ? json.targets : []);
      setError(null);
    } catch (err: any) {
      setError(trErr(String(err?.message || err)));
    } finally {
      setLoading(false);
    }
  }, [call]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const credentials = kind === 'supabase' ? { ...supabase } : { ...firebase };
      await call('dbcopy-target-save', { label: label.trim(), kind, credentials });
      setLabel('');
      setSupabase({ ...emptySupabase });
      setFirebase({ ...emptyFirebase });
      showToast('success', t('dbcopy.toastSaved'));
      setAddOpen(false);
      await refresh();
    } catch (err: any) {
      setError(trErr(String(err?.message || err)));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (target: TargetView) => {
    setTestingId(target.id);
    try {
      const json = await call('dbcopy-target-test', { id: target.id });
      showToast('success', `Connected to ${target.identifier}`);
      setTargets((prev) =>
        prev.map((t) =>
          t.id === target.id
            ? { ...t, lastTestedAt: new Date().toISOString(), lastTestOk: true, lastTestMessage: json.message || 'Connected' }
            : t
        )
      );
    } catch (err: any) {
      const message = String(err?.message || err);
      showToast('error', message);
      setTargets((prev) =>
        prev.map((t) =>
          t.id === target.id ? { ...t, lastTestedAt: new Date().toISOString(), lastTestOk: false, lastTestMessage: message } : t
        )
      );
    } finally {
      setTestingId(null);
    }
  };

  const handleDryRun = async (target?: TargetView) => {
    setDryRunning(target ? target.id : 'source');
    setError(null);
    try {
      const json = await call('dbcopy-dry-run', target ? { targetId: target.id } : {});
      setDryRun(json);
      /* The result block is at the bottom of a long panel, so a dry run pressed near the top
         wrote nothing the eye could reach. The toast carries the one line that matters. */
      const totals = json?.totals || {};
      showToast(
        'success',
        `Dry run: would create ${totals.wouldCreate ?? 0}, replace ${totals.wouldOverwrite ?? 0}, skip ${totals.wouldSkip ?? 0}, wrote ${totals.wrote ?? 0}`,
      );
    } catch (err: any) {
      setError(trErr(String(err?.message || err)));
    } finally {
      setDryRunning(null);
    }
  };

  // Native confirm/alert dialogs block the page and cannot be answered by a synthetic
  // click, so every destructive control arms itself in-panel and needs a second click.
  const requireArm = (key: string, message: string) => {
    if (armed === key) {
      setArmed(null);
      return true;
    }
    setArmed(key);
    showToast('info', message);
    return false;
  };

  const handleCopy = async (target: TargetView, direction: 'to_target' | 'from_target') => {
    if (direction === 'from_target') {
      const ok = requireArm(
        `copy:${target.id}`,
        'Click again to confirm copying from the target into this database. A snapshot of the five tables is written first.'
      );
      if (!ok) return;
    }
    setCopying(target.id);
    setError(null);
    setRunState(null);
    try {
      let runId: string | null = null;
      let finished = false;
      let guard = 0;
      while (!finished && guard < 500) {
        guard++;
        const json = await call('dbcopy-run', {
          targetId: target.id,
          direction,
          mode,
          batchSize: 20,
          ...(runId ? { runId } : {}),
          ...(direction === 'from_target' ? { confirm: 'copy-into-current' } : {}),
        });
        runId = json.run?.id || runId;
        finished = Boolean(json.finished);
        setRunState({ ...json, finished });
        if (!finished && !runId) throw new Error(t('dbcopy.errNoRun'));
      }
      showToast('success', direction === 'to_target' ? t('dbcopy.toastCopyTarget') : t('dbcopy.toastCopyHere'));
      await refresh();
    } catch (err: any) {
      setError(trErr(String(err?.message || err)));
    } finally {
      setCopying(null);
    }
  };

  const refreshOps = useCallback(async () => {
    try {
      const [snapJson, runJson] = await Promise.all([call('dbcopy-snapshot-list', {}), call('dbcopy-run-list', {})]);
      setSnapshots(Array.isArray(snapJson.snapshots) ? snapJson.snapshots : []);
      setRuns(Array.isArray(runJson.runs) ? runJson.runs : []);
    } catch {
      // informational lists: a failure here must not block the rest of the panel
    }
  }, [call]);

  useEffect(() => {
    void refreshOps();
  }, [refreshOps]);

  const handleTakeSnapshot = async () => {
    // Two-step in-panel confirmation. A window.confirm() blocks the page and cannot be
    // answered by a synthetic click, which made the button look dead.
    if (!confirmSnapshot) {
      setConfirmSnapshot(true);
      showToast('info', t('dbcopy.toastConfirmSnapshot'));
      return;
    }
    setConfirmSnapshot(false);
    setTakingSnapshot(true);
    try {
      const json = await call('dbcopy-snapshot-create', { confirm: 'take-snapshot' });
      showToast('success', `Snapshot ${json.snapshotId} taken: ${json.documents} documents, kept ${json.ttlDays} days.`);
      await refreshOps();
    } catch (err: any) {
      showToast('error', trErr(String(err?.message || err)));
    } finally {
      setTakingSnapshot(false);
    }
  };

  const handleCleanup = async () => {
    setCleaning(true);
    try {
      const json = await call('dbcopy-cleanup', {});
      showToast('success', `Deleted ${json.runsDeleted} run(s) and ${json.snapshotsDeleted} expired snapshot document(s).`);
      await refreshOps();
    } catch (err: any) {
      showToast('error', trErr(String(err?.message || err)));
    } finally {
      setCleaning(false);
    }
  };

  const handleDeleteRun = async (runId: string) => {
    if (!requireArm(`run:${runId}`, 'Click again to delete this run record. The run history entry is removed; no documents are touched.')) return;
    try {
      await call('dbcopy-run-delete', { runId });
      await refreshOps();
    } catch (err: any) {
      showToast('error', trErr(String(err?.message || err)));
    }
  };

  const handleDeleteSnapshot = async (snapshotId: string) => {
    if (!requireArm(`snapshot:${snapshotId}`, `Click again to delete the stored copy ${snapshotId}. No document in any table is touched.`)) return;
    try {
      const json = await call('dbcopy-snapshot-delete', { snapshotId, confirm: 'delete-snapshot' });
      showToast('success', `Deleted snapshot ${snapshotId} (${json.deleted} stored document(s)).`);
      await refreshOps();
    } catch (err: any) {
      showToast('error', trErr(String(err?.message || err)));
    }
  };

  const handleRestore = async (snapshotId: string) => {
    const ok = requireArm(
      `restore:${snapshotId}`,
      `Click again to confirm restoring ${snapshotId}. This writes the snapshot documents back over the five tables.`
    );
    if (!ok) return;
    setRestoring(snapshotId);
    try {
      let cursor = '';
      let finished = false;
      let total = 0;
      let extras: Record<string, string[]> = {};
      let guard = 0;
      while (!finished && guard < 500) {
        guard++;
        const json = await call('dbcopy-restore', { snapshotId, confirm: 'restore-snapshot', cursor, batchSize: 20 });
        total += json.written || 0;
        if (json.notInSnapshot) extras = json.notInSnapshot;
        cursor = json.cursor || cursor;
        finished = Boolean(json.finished);
      }
      const extraIds = Object.entries(extras || {}).flatMap(([table, ids]) =>
        (ids as string[]).map((id) => `${table}/${id}`)
      );
      setLastRestore({ snapshotId, total, extraIds });
      showToast('success', `Restored ${total} document(s) from ${snapshotId}.`);
      if (extraIds.length) {
        showToast('info', `Left in place, not in the snapshot: ${extraIds.join(', ')}`);
      }
      await refreshOps();
    } catch (err: any) {
      showToast('error', trErr(String(err?.message || err)));
    } finally {
      setRestoring(null);
    }
  };

  const handleDelete = async (target: TargetView) => {
    if (!requireArm(`delete:${target.id}`, `Click again to delete the target "${target.label}". Its stored credentials are removed with it.`)) return;
    try {
      await call('dbcopy-target-delete', { id: target.id });
      showToast('success', t('dbcopy.toastTargetDeleted'));
      await refresh();
    } catch (err: any) {
      showToast('error', trErr(String(err?.message || err)));
    }
  };

  const field =
    'w-full bg-neutral-900/70 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-indigo-500/50';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="open-dbcopy-add"
          onClick={() => setAddOpen(true)}
          className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 hover:bg-indigo-500/30 cursor-pointer"
        >
          {t('dbcopy.addTarget')}
        </button>
        <HintButton open={openHint === 'addTarget'} label={t('dbcopy.hintOpen')} onClick={() => toggleHint('addTarget')} />
      </div>
      {addOpen && (
      <Dialog title={t('dbcopy.addTarget')} subtitle={t('dbcopy.credsNote')} onClose={() => setAddOpen(false)}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-1.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-neutral-300">{t('dbcopy.addTarget')}</div>
        </div>
        {openHint === 'addTarget' && <HintPanel>{t('dbcopy.hintAddTarget')}</HintPanel>}
        <p className="text-[11px] text-neutral-500">
          {t('dbcopy.credsNote')}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {(['supabase', 'firebase'] as TargetKind[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setKind(option)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                kind === option
                  ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                  : 'border-white/10 text-neutral-400 hover:text-white'
              }`}
            >
              {option === 'supabase' ? 'Supabase' : 'Firebase'}
            </button>
          ))}
        </div>

        <input className={field} placeholder={t('dbcopy.labelPlaceholder')} value={label} onChange={(e) => setLabel(e.target.value)} />

        {kind === 'supabase' ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              className={field}
              placeholder={t('dbcopy.phProjectUrl')}
              value={supabase.projectUrl}
              onChange={(e) => setSupabase((prev) => ({ ...prev, projectUrl: e.target.value }))}
            />
            <input
              className={field}
              type="password"
              placeholder={t('dbcopy.phServiceKey')}
              value={supabase.serviceRoleKey}
              onChange={(e) => setSupabase((prev) => ({ ...prev, serviceRoleKey: e.target.value }))}
            />
          </div>
        ) : (
          <div className="grid gap-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                className={field}
                placeholder={t('dbcopy.phProjectId')}
                value={firebase.projectId}
                onChange={(e) => setFirebase((prev) => ({ ...prev, projectId: e.target.value }))}
              />
              <input
                className={field}
                placeholder={t('dbcopy.phClientEmail')}
                value={firebase.clientEmail}
                onChange={(e) => setFirebase((prev) => ({ ...prev, clientEmail: e.target.value }))}
              />
            </div>
            <textarea
              className={`${field} min-h-[90px] font-mono`}
              placeholder={t('dbcopy.phJson')}
              onChange={(e) => {
                // Accept the whole JSON file and pull the three fields out of it.
                const raw = e.target.value;
                try {
                  const parsed = JSON.parse(raw);
                  if (parsed && typeof parsed === 'object') {
                    setFirebase({
                      projectId: String(parsed.project_id || ''),
                      clientEmail: String(parsed.client_email || ''),
                      privateKey: String(parsed.private_key || ''),
                    });
                    return;
                  }
                } catch {
                  // Not JSON yet: ignore until it parses.
                }
              }}
            />
          </div>
        )}

        {error && <div className="text-[11px] text-rose-300">{error}</div>}

        <div>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !label.trim()}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {saving ? t('dbcopy.saving') : t('dbcopy.saveTarget')}
          </button>
        </div>
      </div>
      </Dialog>
      )}

      <div className="rounded-2xl border border-white/10 bg-neutral-950/40 p-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-neutral-300">{t('dbcopy.savedTargets')}</div>
            <HintButton open={openHint === 'targets'} label={t('dbcopy.hintOpen')} onClick={() => toggleHint('targets')} />
          </div>
          <button type="button" onClick={refresh} className="text-[11px] text-neutral-400 hover:text-white cursor-pointer">
            {loading ? t('dbcopy.refreshing') : t('dbcopy.refresh')}
          </button>
          <button
            type="button"
            onClick={() => handleDryRun()}
            disabled={dryRunning !== null}
            className="ml-3 text-[11px] text-cyan-300 hover:text-cyan-200 disabled:opacity-40 cursor-pointer"
          >
            {dryRunning === 'source' ? t('dbcopy.reading') : t('dbcopy.dryRun')}
          </button>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value === 'overwrite' ? 'overwrite' : 'skip')}
            className="ml-3 bg-neutral-900/70 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-neutral-300"
          >
            <option value="skip">{t('dbcopy.skip')}</option>
            <option value="overwrite">{t('dbcopy.overwrite')}</option>
          </select>
        </div>

        {openHint === 'targets' && <HintPanel>{t('dbcopy.hintTargets')}</HintPanel>}

        {targets.length === 0 && !loading && <div className="text-[11px] text-neutral-500">{t('dbcopy.noTargets')}</div>}

        {targets.map((target) => (
          <div key={target.id} className="rounded-xl border border-white/10 bg-black/30 p-3 flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{target.label}</div>
              <div className="text-[11px] text-neutral-500 font-mono truncate">
                {target.kind} · {target.identifier} · key {target.keyHint || '—'}
              </div>
              <div className="text-[11px] text-neutral-500">
                {target.lastTestedAt
                  ? `${target.lastTestOk ? t('db.connected') : t('db.failed')}${t('dbcopy.testedOn')}${new Date(target.lastTestedAt).toLocaleString()}${target.lastTestMessage ? ` · ${target.lastTestMessage}` : ''}`
                  : t('dbcopy.neverTested')}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleTest(target)}
                disabled={testingId === target.id}
                title={t('dbcopy.hintTest')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-sky-500/30 text-sky-300 hover:bg-sky-500/10 disabled:opacity-40 cursor-pointer"
              >
                {testingId === target.id ? t('dbcopy.btnTesting') : t('dbcopy.btnTest')}
              </button>
              <button
                type="button"
                onClick={() => handleDryRun(target)}
                disabled={dryRunning !== null}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-40 cursor-pointer"
              >
                {dryRunning === target.id ? t('dbcopy.btnReading') : t('dbcopy.btnDryRun')}
              </button>
              <button
                type="button"
                onClick={() => handleCopy(target, 'to_target')}
                disabled={copying !== null}
                title={t('dbcopy.hintCopyToTarget')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-40 cursor-pointer"
              >
                {copying === target.id ? t('dbcopy.btnCopying') : t('dbcopy.btnCopy')}
              </button>
              <button
                type="button"
                disabled
                title={t('dbcopy.hintCopyBlocked')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-white/10 text-neutral-500 opacity-50 cursor-not-allowed"
              >
                {t('dbcopy.copyBlocked')}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(target)}
                title={t('dbcopy.hintDeleteTarget')}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-rose-900/30 text-rose-300 hover:bg-rose-950/30 cursor-pointer"
              >
                {armed === `delete:${target.id}` ? t('dbcopy.confirmDelete') : t('dbcopy.btnDelete')}
              </button>
            </div>
          </div>
        ))}
      </div>

      {runState && (
        <div className="rounded-2xl border border-white/10 bg-neutral-950/40 p-4 flex flex-col gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
            تشغيل النسخ {runState.finished ? '· خلص' : '· شغال'} · تشغيل {runState.run?.id}
          </div>
          <div className="text-[11px] text-neutral-500">
            اتجاه {runState.run?.direction} · وضع {runState.run?.mode} · المؤشر محفوظ لكل جدول
            {runState.run?.snapshot ? ` · نسخة ${runState.run.snapshot.id} (${runState.run.snapshot.documents} ملف، بتتحفظ ${runState.run.snapshot.ttlDays} يوم)` : ''}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] text-left">
              <thead className="text-neutral-500 uppercase tracking-wider">
                <tr>
                  <th className="py-1 pr-3">{t('dbcopy.table')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.written')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.skipped')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.failed')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.cursor')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.done')}</th>
                </tr>
              </thead>
              <tbody>
                {(runState.run?.tables || []).map((t: any) => (
                  <tr key={t.table} className="border-t border-white/5 text-neutral-300">
                    <td className="py-1 pr-3 font-mono">{t.table}</td>
                    <td className="py-1 pr-3">{t.written}</td>
                    <td className="py-1 pr-3">{t.skipped}</td>
                    <td className="py-1 pr-3">{t.failed}</td>
                    <td className="py-1 pr-3 font-mono truncate max-w-[180px]">{t.cursor || '—'}</td>
                    <td className="py-1 pr-3">{t.done ? 'yes' : 'no'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] text-neutral-400 font-mono">
            الإجمالي · مكتوب {runState.totals?.written ?? 0} · متخطى {runState.totals?.skipped ?? 0} · فاشل{' '}
            {runState.totals?.failed ?? 0}
          </div>
          {(runState.run?.errors || []).slice(-5).map((e: string, i: number) => (
            <div key={`runerr-${i}`} className="text-[11px] text-rose-300 font-mono">
              {trErr(e)}
            </div>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-white/10 bg-neutral-950/40 p-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-neutral-300">{t('dbcopy.snapshotsAndRuns')}</div>
            <HintButton open={openHint === 'snapshot'} label={t('dbcopy.hintOpen')} onClick={() => toggleHint('snapshot')} />
          </div>
          <div className="flex items-center gap-3">
            <button type="button" onClick={refreshOps} className="text-[11px] text-neutral-400 hover:text-white cursor-pointer">
              {t('dbcopy.refresh')}
            </button>
            <button
              type="button"
              onClick={handleTakeSnapshot}
              disabled={takingSnapshot}
              className={`text-[11px] disabled:opacity-40 cursor-pointer ${confirmSnapshot ? 'text-amber-300 hover:text-amber-200 font-semibold' : 'text-emerald-300 hover:text-emerald-200'}`}
            >
              {takingSnapshot ? t('dbcopy.snapshotting') : confirmSnapshot ? t('dbcopy.confirmSnapshot') : t('dbcopy.takeSnapshot')}
            </button>
            <button
              type="button"
              onClick={handleCleanup}
              disabled={cleaning}
              title={t('dbcopy.hintCleanup')}
              className="text-[11px] text-rose-300 hover:text-rose-200 disabled:opacity-40 cursor-pointer"
            >
              {cleaning ? t('dbcopy.cleaning') : t('dbcopy.deleteExpired')}
            </button>
          </div>
        </div>

        {openHint === 'snapshot' && (
          <HintPanel>
            <p>{t('dbcopy.hintSnapshot')}</p>
            <p>{t('dbcopy.hintRestore')}</p>
            <p className="text-indigo-200/80">{t('dbcopy.hintSafeOrder')}</p>
          </HintPanel>
        )}

        {lastRestore && (
          <div className="text-[11px] text-neutral-400">
            {t('dbcopy.lastRestore').replace('{n}', String(lastRestore.total)).replace('{s}', lastRestore.snapshotId)}{' '}
            {lastRestore.extraIds.length === 0
              ? t('dbcopy.restoreComplete')
              : t('dbcopy.restoreLeftBehind').replace('{ids}', lastRestore.extraIds.join(', '))}
          </div>
        )}
        {(snapshots || []).length === 0 && <div className="text-[11px] text-neutral-500">{t('dbcopy.noSnapshots')}</div>}
        {(snapshots || []).map((s: any) => (
          <div key={s.snapshotId} className="rounded-xl border border-white/10 bg-black/30 p-3 flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              {/* A snapshot is named by when it was taken; the stored id is not a name a
                  person can use, so it sits on the tooltip instead of being the label. */}
              <div className="text-[11px] font-semibold text-white" title={s.snapshotId} data-testid={`snapshot-${s.snapshotId}`}>
                {t('dbcopy.snapshotTaken')} {rowTime(s.takenAt || s.createdAt || '', lang) || '—'}
              </div>
              <div className="text-[11px] text-neutral-500">
                {s.documents} {t('dbcopy.documents')} · {t('dbcopy.expires')} {s.expiresAt ? readableDate(s.expiresAt, lang) : '—'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleRestore(s.snapshotId)}
              disabled={restoring !== null}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-amber-500/30 text-amber-300 hover:bg-amber-500/10 disabled:opacity-40 cursor-pointer"
            >
              {restoring === s.snapshotId
                ? t('dbcopy.restoring')
                : armed === `restore:${s.snapshotId}`
                  ? t('dbcopy.confirmRestore')
                  : t('dbcopy.restoreSnapshot')}
            </button>
            <button
              type="button"
              onClick={() => handleDeleteSnapshot(s.snapshotId)}
              title={t('dbcopy.hintDeleteSnapshot')}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-rose-900/30 text-rose-300 hover:bg-rose-950/30 cursor-pointer"
            >
              {armed === `snapshot:${s.snapshotId}` ? t('dbcopy.confirmDeleteSnapshot') : t('dbcopy.deleteSnapshot')}
            </button>
          </div>
        ))}

        {(runs || []).length === 0 && <div className="text-[11px] text-neutral-500">{t('dbcopy.noRuns')}</div>}
        {(runs || []).map((r: any) => (
          <div key={r.id} className="rounded-xl border border-white/10 bg-black/30 p-3 flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-mono text-white">
                {r.id} · {r.direction} · {r.mode} · {r.status}
              </div>
              <div className="text-[11px] text-neutral-500">
                written {r.written} · failed {r.failed} · updated {r.updatedAt ? new Date(r.updatedAt).toLocaleString() : '—'}
                {r.snapshotId ? ` · snapshot ${r.snapshotId}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleDeleteRun(r.id)}
              title={t('dbcopy.hintDeleteRun')}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-rose-900/30 text-rose-300 hover:bg-rose-950/30 cursor-pointer"
            >
              {armed === `run:${r.id}` ? t('dbcopy.confirmDeleteRun') : t('dbcopy.deleteRun')}
            </button>
          </div>
        ))}
      </div>

      {dryRun && (
        <div className="rounded-2xl border border-white/10 bg-neutral-950/40 p-4 flex flex-col gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-neutral-300">{t('dbcopy.dryRunNothing')}</div>
          <div className="text-[11px] text-neutral-500">
            اتجاه {dryRun.direction} · وضع {dryRun.mode}
            {dryRun.targetIdentifier ? ` · target ${dryRun.targetIdentifier}` : ' · no target selected, source inventory only'}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] text-left">
              <thead className="text-neutral-500 uppercase tracking-wider">
                <tr>
                  <th className="py-1 pr-3">{t('dbcopy.table')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.source')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.target')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.wouldCreate')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.wouldOverwrite')}</th>
                  <th className="py-1 pr-3">{t('dbcopy.wouldSkip')}</th>
                </tr>
              </thead>
              <tbody>
                {(dryRun.tables || []).map((row: any) => (
                  <tr key={row.table} className="border-t border-white/5 text-neutral-300">
                    <td className="py-1 pr-3 font-mono">{row.table}</td>
                    <td className="py-1 pr-3">{row.sourceCount}</td>
                    <td className="py-1 pr-3">{row.targetCount === null ? '—' : row.targetCount}</td>
                    <td className="py-1 pr-3">{row.wouldCreate === null ? '—' : row.wouldCreate}</td>
                    <td className="py-1 pr-3">{row.wouldOverwrite === null ? '—' : row.wouldOverwrite}</td>
                    <td className="py-1 pr-3">{row.wouldSkip === null ? '—' : row.wouldSkip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] text-neutral-400 font-mono">
            الإجمالي · المصدر {dryRun.totals?.sourceCount} · هيتعمل {dryRun.totals?.wouldCreate} · هيتستبدل{' '}
            {dryRun.totals?.wouldOverwrite} · هيتخطى {dryRun.totals?.wouldSkip} · اتكتب {dryRun.wrote}
            {dryRun.totals?.incomplete ? ' · ناقص: جدول واحد على الأقل ما اتقراش من الهدف' : ''}
          </div>
          {(dryRun.tables || []).map((row: any) =>
            row.note ? (
              <div key={`${row.table}-note`} className="text-[11px] text-neutral-500">
                {row.table}: {row.note}
              </div>
            ) : null
          )}
          <details className="text-[11px] text-neutral-500">
            <summary className="cursor-pointer">{t('dbcopy.docIds')}</summary>
            {(dryRun.tables || []).map((row: any) => (
              <div key={`${row.table}-ids`} className="font-mono">
                {row.table}: {(row.sampleIds || []).join(', ') || '—'}
              </div>
            ))}
          </details>
        </div>
      )}
    </div>
  );
};

export default DbCopyPanel;
