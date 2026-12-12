import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlaskConical, Plus, Pencil, Trash2, Play, Loader2, CheckCircle2, XCircle,
  AlertTriangle, Clock, ChevronDown, ChevronUp, Search, Download,
} from 'lucide-react';
import { useLang } from '../lib/lang';
import { formatDateTime } from '../lib/i18n';
import {
  TestArea, TestCaseRow, TestPriority, TestStatus,
  CaseSuggestion, approveCaseSuggestion, deleteTestCase, fetchCaseSuggestions, fetchRunProgress, fetchTestCases, runTestCases, saveTestCase,
} from '../lib/testCasesClient';
import { runAutomatedWebsiteTests } from '../utils/autoTester';

const AREAS: TestArea[] = ['auth', 'member', 'progress', 'panel', 'api', 'security', 'data'];
const PRIORITIES: TestPriority[] = ['high', 'medium', 'low'];
const STATUSES: TestStatus[] = ['untested', 'pass', 'fail', 'blocked'];

const STATUS_STYLE: Record<TestStatus, string> = {
  untested: 'bg-neutral-700/40 text-neutral-300 border-neutral-600/60',
  pass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  fail: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  blocked: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
};

const STATUS_ICON: Record<TestStatus, React.ComponentType<{ className?: string }>> = {
  untested: Clock,
  pass: CheckCircle2,
  fail: XCircle,
  blocked: AlertTriangle,
};

const PRIORITY_STYLE: Record<TestPriority, string> = {
  high: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  medium: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  low: 'bg-neutral-700/30 text-neutral-400 border-neutral-600/40',
};

interface FormState {
  id: string;
  area: TestArea;
  title: string;
  steps: string;
  expected: string;
  titleAr: string;
  stepsAr: string;
  expectedAr: string;
  suggestion?: string;
  priority: TestPriority;
  status: TestStatus;
  note: string;
}

const emptyForm = (): FormState => ({
  id: '',
  area: 'auth',
  title: '',
  steps: '',
  expected: '',
  titleAr: '',
  stepsAr: '',
  expectedAr: '',
  priority: 'medium',
  status: 'untested',
  note: '',
});

const fromRow = (row: TestCaseRow): FormState => ({
  id: row.id,
  area: row.area,
  title: row.title,
  steps: row.steps || '',
  expected: row.expected || '',
  titleAr: row.titleAr || '',
  stepsAr: row.stepsAr || '',
  expectedAr: row.expectedAr || '',
  priority: row.priority,
  status: row.status,
  note: row.note || '',
});

export function AdminTestCases({ showToast }: { showToast: (type: 'error' | 'success', text: string) => void }) {
  const { t, rtl, lang } = useLang();
  const [cases, setCases] = useState<TestCaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [areaFilter, setAreaFilter] = useState<'all' | TestArea>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TestStatus>('all');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletePending, setDeletePending] = useState<string | null>(null);
  const [report, setReport] = useState<Awaited<ReturnType<typeof runAutomatedWebsiteTests>> | null>(null);
  const [suggestions, setSuggestions] = useState<CaseSuggestion[] | null>(null);
  const [suggestionError, setSuggestionError] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const loadSuggestions = async () => {
    setLoadingSuggestions(true);
    setSuggestionError(false);
    try { setSuggestions(await fetchCaseSuggestions()); }
    catch { setSuggestionError(true); }
    finally { setLoadingSuggestions(false); }
  };
  const openForm = (value: FormState) => {
    setForm(value);
    requestAnimationFrame(() => document.getElementById('qa-edit-case')?.scrollIntoView({ block: 'start' }));
  };
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState(false);
  // Only a key the runner actually implements is runnable; anything else is a manual row.
  const [automationKeys, setAutomationKeys] = useState<string[]>([]);
  const [previousStart, setPreviousStart] = useState<string | null>(null);
  const [runError, setRunError] = useState('');
  const [progress, setProgress] = useState<Awaited<ReturnType<typeof fetchRunProgress>> | null>(null);
  const savedRun = progress?.run;
  const active = savedRun?.status === 'running';
  const waitingForStart = running && (!savedRun || savedRun.startedAt === previousStart);
  const counts = !waitingForStart ? savedRun?.rows : null;
  const hasSavedResults = cases.some((row) => Boolean(row.lastRun));

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchTestCases();
      setCases(data.cases);
      setAutomationKeys(data.automationKeys);
    } catch (err: any) {
      setError(err?.message || t('admin.tc.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const poll = async () => {
      let delay = running ? 4000 : 15000;
      try {
        const next = await fetchRunProgress(controller.signal);
        if (controller.signal.aborted) return;
        setProgress(next);
        if (next.run?.status === 'running') delay = 4000;
      } catch {
        if (!controller.signal.aborted) setProgress({ available: false });
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, delay);
    };
    void poll();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [running]);

  useEffect(() => {
    if (savedRun?.finishedAt) void load();
  }, [savedRun?.finishedAt, load]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return cases.filter((row) => {
      if (areaFilter !== 'all' && row.area !== areaFilter) return false;
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!needle) return true;
      return `${row.title} ${row.titleAr || ""} ${row.steps} ${row.stepsAr || ""} ${row.expected} ${row.expectedAr || ""} ${row.note}`.toLowerCase().includes(needle);
    });
  }, [cases, areaFilter, statusFilter, query]);

  const summary = useMemo(() => {
    const counts = { total: cases.length, pass: 0, fail: 0, blocked: 0, untested: 0, automated: 0, notRun: 0 };
    for (const row of cases) {
      counts[row.status]++;
      if (row.automationKey) {
        counts.automated++;
        if (!row.lastRun) counts.notRun++;
      }
    }
    return counts;
  }, [cases]);

  const counters: { key: string; value: number; style: string }[] = [
    { key: 'total', value: summary.total, style: 'bg-white/5 text-white border-white/15' },
    { key: 'pass', value: summary.pass, style: STATUS_STYLE.pass },
    { key: 'fail', value: summary.fail, style: STATUS_STYLE.fail },
    { key: 'blocked', value: summary.blocked, style: STATUS_STYLE.blocked },
    { key: 'untested', value: summary.untested, style: STATUS_STYLE.untested },
    { key: 'automated', value: summary.automated, style: 'bg-sky-500/10 text-sky-300 border-sky-500/30' },
    { key: 'notRun', value: summary.notRun, style: 'bg-white/5 text-neutral-300 border-white/10' },
  ];

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!form) return;
    if (Math.max(form.title.trim().length, form.titleAr.trim().length) < 3) {
      showToast('error', t('admin.tc.titleRequired'));
      return;
    }
    setSaving(true);
    try {
      if (form.suggestion) {
        if (!(form.steps.trim() || form.stepsAr.trim()) || !(form.expected.trim() || form.expectedAr.trim())) {
          showToast('error', t('admin.tc.suggestFields'));
          return;
        }
        const approved = form.suggestion;
        await approveCaseSuggestion(approved, form);
        setSuggestions(prev => prev?.filter(s => s.action !== approved) ?? null);
      } else await saveTestCase(form);
      showToast('success', form.id ? t('admin.tc.saved') : t('admin.tc.added'));
      setForm(null);
      await load();
    } catch (err: any) {
      showToast('error', err?.message || t('admin.tc.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const mark = async (row: TestCaseRow, status: TestStatus) => {
    setBusyId(row.id);
    try {
      const saved = await saveTestCase({ ...fromRow(row), status });
      setCases((prev) => prev.map((item) => (item.id === row.id ? saved : item)));
    } catch (err: any) {
      showToast('error', err?.message || t('admin.tc.saveFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (row: TestCaseRow) => {
    if (deletePending !== row.id || busyId) return;
    setBusyId(row.id);
    try {
      await deleteTestCase(row.id);
      setDeletePending(null);
      showToast('success', t('admin.tc.deleted'));
      if (expanded === row.id) setExpanded(null);
      if (form?.id === row.id) setForm(null);
      await load();
    } catch (err: any) {
      showToast('error', err?.message || t('admin.tc.deleteFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const quickCheck = async () => {
    setChecking(true);
    setReport(null);
    try { setReport(await runAutomatedWebsiteTests()); }
    catch { showToast('error', t('admin.tc.checkFailed')); }
    finally { setChecking(false); }
  };
  const runAll = async () => {
    setRunning(true);
    setPreviousStart(savedRun?.startedAt ?? null);
    setRunError('');
    try {
      await runTestCases();
      await load();
      showToast('success', t('admin.tc.runDone'));
    } catch (err: any) {
      setRunError(err?.message || t('admin.tc.runFailed'));
      showToast('error', err?.message || t('admin.tc.runFailed'));
    } finally {
      setRunning(false);
    }
  };
  const checkLabel = (name: string) => t(`admin.tc.chk.${name}`);
  const statusLabel = (status: string) => t(`admin.tc.result.${status}`);
  const download = () => {
    if (!report) return;
    const lines = [t('admin.tc.checkResults'), report.timestamp.toISOString(),
      `${statusLabel(report.overallStatus)} · ${report.durationMs} ms`,
      ...report.results.map(check => `[${statusLabel(check.status)}] ${checkLabel(check.name)} (${check.ms} ms)\n${check.message}`)];
    const url = URL.createObjectURL(new Blob([lines.join('\n\n')], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `GymWorkout_TestReport_${report.timestamp.toISOString().slice(0, 10)}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const field = 'w-full min-w-0 bg-neutral-950/70 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-emerald-500/50';
  const label = 'block text-[11px] font-mono uppercase tracking-wider text-neutral-400 mb-1';

  return (
    <div id="test_cases_section" className="w-full min-w-0 bg-neutral-900/60 border border-white/10 rounded-3xl p-4 sm:p-8 relative shadow-2xl backdrop-blur-xl transition-all hover:border-white/15 overflow-hidden scroll-mt-24">
      <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5 relative z-10 pb-5 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl text-emerald-400 shrink-0">
            <FlaskConical className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-serif font-bold text-white tracking-wide break-words">{t('admin.tc.title')}</h2>
            <p className="text-[11px] sm:text-xs text-neutral-400 mt-1 font-mono break-words">{t('admin.tc.sub')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            onClick={runAll}
            disabled={running || active}
            className="px-3 py-2 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 rounded-xl text-xs font-semibold text-emerald-100 transition-all flex items-center gap-1.5 disabled:opacity-50"
          >
            {(running || active) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-emerald-300" />}
            <span>{(running || active) ? t('admin.tc.running') : t('admin.tc.runAuto')}</span>
          </button>
          <button
            onClick={quickCheck}
            disabled={checking}
            className="px-3 py-2 bg-neutral-800 hover:bg-neutral-700 border border-white/10 rounded-xl text-xs font-semibold text-neutral-200 transition-all flex items-center gap-1.5 disabled:opacity-50"
          >
            {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
            <span>{checking ? t('admin.tc.checking') : t('admin.tc.quickCheck')}</span>
          </button>
          <button
            onClick={() => openForm(emptyForm())}
            className="px-3 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs rounded-xl shadow-lg transition-all flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('admin.tc.add')}</span>
          </button>
        </div>
      </div>

      <div aria-live="polite" className="mb-4 rounded-2xl border border-white/10 bg-neutral-950/50 px-3 py-2.5 relative z-10">
        <p className="text-sm font-semibold text-white">
          {waitingForStart ? t('admin.tc.runPanel.starting') : active ? t('admin.tc.running') : savedRun?.status === 'done' ? t('admin.tc.runPanel.completed') : savedRun?.status === 'failed' ? t('admin.tc.runPanel.failed') : savedRun?.status === 'stale' ? t('admin.tc.runPanel.stale') : loading || error ? t('admin.tc.runPanel.title') : hasSavedResults ? t('admin.tc.runPanel.saved') : t('admin.tc.runPanel.none')}
        </p>
        {waitingForStart && <p className="mt-1 text-xs text-neutral-300">{t('admin.tc.runPanel.wait')}</p>}
        {!running && runError && <p className="mt-1 text-xs text-rose-300 break-words">{t('admin.tc.runPanel.error')}: {runError}</p>}
        {counts && (
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-300">
            <span>{t('admin.tc.runPanel.planned')}: <bdi>{counts.planned}</bdi></span>
            <span>{t('admin.tc.runPanel.remaining')}: <bdi>{counts.remaining}</bdi></span>
            <span>{t('admin.tc.runPanel.outcomes')}: <bdi>{counts.pass} / {counts.fail} / {counts.blocked}</bdi></span>
          </p>
        )}
        {!waitingForStart && savedRun?.finishedAt && <p className="mt-1 text-xs text-neutral-400">{t('admin.tc.runPanel.finished')}: <bdi>{formatDateTime(lang, savedRun.finishedAt)}</bdi></p>}
        {!waitingForStart && savedRun && !counts && <p className="mt-1 text-xs text-neutral-400">{t('admin.tc.runPanel.legacy')}</p>}
        {progress?.available === false && <p className="mt-1 text-xs text-neutral-400">{t('admin.tc.runPanel.unavailable')}</p>}
      </div>

      <p className="mb-1 relative z-10 text-[11px] font-mono text-neutral-400">
        {t('admin.tc.runPanel.checklist')}
        {(running || active) && <span className="ms-2 text-amber-300">{t('admin.tc.runPanel.previous')}</span>}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4 relative z-10">
        {counters.map((c) => (
          <div key={c.key} className={`min-w-0 rounded-xl border px-3 py-2 ${c.style}`}>
            <div className="text-lg font-bold leading-tight">{loading || error ? '\u2014' : c.value}</div>
            <div className="text-[10px] font-mono uppercase tracking-wider opacity-80 truncate">
              {c.key === 'total' ? t('admin.tc.total') : t(`admin.tc.st.${c.key}`)}
            </div>
          </div>
        ))}
      </div>

      <div aria-live="polite" aria-busy={checking} className="relative z-10">
        {checking && <p className="mb-4 rounded-xl bg-white/5 p-3 text-sm text-neutral-300">{t('admin.tc.checking')}</p>}
        {report && (
          <section className="mb-4 rounded-2xl border border-white/10 bg-neutral-950/50 p-3">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-sm text-white">
                <p className="font-semibold">{t('admin.tc.checkResults')}</p>
                <p className="text-xs text-neutral-300">{statusLabel(report.overallStatus)} · <bdi>{report.durationMs} ms</bdi> · <bdi>{report.passedCount} {statusLabel('passed')}</bdi> / <bdi>{report.warningCount} {statusLabel('warning')}</bdi> / <bdi>{report.failedCount} {statusLabel('failed')}</bdi></p>
              </div>
              <button onClick={download} className="flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs text-white"><Download className="size-4" />{t('admin.tc.download')}</button>
            </div>
            <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 max-h-[32rem] overflow-y-auto">
              {report.results.map(check => (
                <li key={check.name} className="min-w-0 rounded-lg bg-white/5 p-2 text-xs">
                  <p className="break-words font-semibold text-white">{checkLabel(check.name)} <span className={check.status === 'passed' ? 'text-emerald-300' : check.status === 'warning' ? 'text-amber-300' : 'text-rose-300'}>· {statusLabel(check.status)}</span> · <bdi>{check.ms} ms</bdi></p>
                  <p lang="en" dir="ltr" className="mt-1 break-words text-neutral-300">{check.message}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section className="mb-4 rounded-2xl border border-white/10 bg-neutral-950/50 p-3 relative z-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">{t('admin.tc.suggestions')}</h3>
          <button type="button" disabled={loadingSuggestions} onClick={() => void loadSuggestions()} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white disabled:opacity-50">{t(loadingSuggestions ? 'admin.tc.loading' : 'admin.tc.loadSuggestions')}</button>
        </div>
        <p className="mt-1 text-xs text-neutral-400">{t('admin.tc.suggestionHelp')}</p>
        {suggestionError && <p role="alert" className="mt-2 text-xs text-rose-300">{t('admin.tc.loadFailed')}</p>}
        {suggestions?.length === 0 && <p className="mt-2 text-xs text-neutral-400">{t('admin.tc.noSuggestions')}</p>}
        {suggestions?.map(suggestion => <div key={suggestion.action} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-xs text-neutral-200">
          <p className="min-w-0 break-words"><bdi>{suggestion.action}</bdi> · <bdi>{formatDateTime(lang, suggestion.timestamp)}</bdi>{suggestion.actor && <> · <bdi>{suggestion.actor}</bdi></>}</p>
          <button type="button" onClick={() => openForm({ ...emptyForm(), area: suggestion.area, title: suggestion.action.replaceAll('_', ' '), suggestion: suggestion.action })} className="rounded-lg border border-emerald-400/40 px-3 py-2 text-emerald-200">{t('admin.tc.reviewSuggestion')}</button>
        </div>)}
      </section>

      {/* filters */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4 relative z-10">
        <div className="relative flex-1 min-w-0">
          <Search className={`w-3.5 h-3.5 text-neutral-500 absolute top-1/2 -translate-y-1/2 ${rtl ? 'right-3' : 'left-3'}`} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('admin.tc.search')}
            className={`${field} ${rtl ? 'pr-9' : 'pl-9'}`}
          />
        </div>
        <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value as any)} className={`${field} sm:w-44`}>
          <option value="all">{t('admin.tc.allAreas')}</option>
          {AREAS.map((area) => (
            <option key={area} value={area}>{t(`admin.tc.area.${area}`)}</option>
          ))}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className={`${field} sm:w-40`}>
          <option value="all">{t('admin.tc.allStatuses')}</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>{t(`admin.tc.st.${status}`)}</option>
          ))}
        </select>
      </div>

      {/* add / edit form */}
      {form && (
        <form id="qa-edit-case" onSubmit={submit} className="scroll-mt-28 mb-4 rounded-2xl border border-emerald-500/30 bg-neutral-950/60 p-3 sm:p-4 relative z-10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-white">{form.id ? t('admin.tc.editTitle') : t('admin.tc.addTitle')}</span>
            <button type="button" onClick={() => setForm(null)} className="text-xs text-neutral-400 hover:text-white">
              {t('admin.tc.cancel')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-3">
              <label className={label}>{t('admin.tc.fTitle')}</label>
              <input dir="auto" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} maxLength={160} />
            </div>
            <div>
              <label className={label}>{t('admin.tc.fArea')}</label>
              <select value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value as TestArea })} className={field}>
                {AREAS.map((area) => (
                  <option key={area} value={area}>{t(`admin.tc.area.${area}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>{t('admin.tc.fPriority')}</label>
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as TestPriority })} className={field}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>{t(`admin.tc.pri.${p}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>{t('admin.tc.fStatus')}</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TestStatus })} className={field}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>{t(`admin.tc.st.${s}`)}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className={label}>{t('admin.tc.fSteps')}</label>
              <textarea value={form.steps} onChange={(e) => setForm({ ...form, steps: e.target.value })} rows={2} className={field} maxLength={2000} />
            </div>
            <div className="sm:col-span-3">
              <label className={label}>{t('admin.tc.fExpected')}</label>
              <textarea value={form.expected} onChange={(e) => setForm({ ...form, expected: e.target.value })} rows={2} className={field} maxLength={2000} />
            </div>
            <div className="sm:col-span-3">
              <label className={label}>{t('admin.tc.fNote')}</label>
              <textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} rows={2} className={field} maxLength={1000} />
            </div>
          </div>
          <details open={rtl || !!form.titleAr} className="space-y-2">
            <summary className="cursor-pointer text-xs font-semibold text-neutral-200">{t('admin.tc.arCopy')}</summary>
            <label className={label}>{t('admin.tc.fTitle')}<input dir="rtl" lang="ar" value={form.titleAr} onChange={e => setForm({ ...form, titleAr: e.target.value })} className={field} maxLength={160} /></label>
            <label className={label}>{t('admin.tc.fSteps')}<textarea dir="rtl" lang="ar" value={form.stepsAr} onChange={e => setForm({ ...form, stepsAr: e.target.value })} className={field} maxLength={2000} /></label>
            <label className={label}>{t('admin.tc.fExpected')}<textarea dir="rtl" lang="ar" value={form.expectedAr} onChange={e => setForm({ ...form, expectedAr: e.target.value })} className={field} maxLength={2000} /></label>
          </details>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl disabled:opacity-50 flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>{saving ? t('admin.tc.saving') : t(form.suggestion ? 'admin.tc.approveSuggestion' : 'admin.tc.save')}</span>
            </button>
          </div>
        </form>
      )}

      {/* list */}
      <div className="relative z-10 space-y-2">
        {loading && (
          <div className="py-10 flex items-center justify-center gap-2 text-neutral-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{t('admin.tc.loading')}</span>
          </div>
        )}
        {!loading && error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 break-words">{error}</div>
        )}
        {!loading && !error && visible.length === 0 && (
          <div className="py-8 text-center text-sm text-neutral-500">{t('admin.tc.empty')}</div>
        )}
        {!loading && visible.map((row) => {
          const Icon = STATUS_ICON[row.status];
          const isRunnable = Boolean(row.automationKey) && automationKeys.includes(String(row.automationKey));
          const open = expanded === row.id;
          const title = lang === 'ar' ? row.titleAr || row.title : row.title || row.titleAr;
          const steps = lang === 'ar' ? row.stepsAr || row.steps : row.steps || row.stepsAr;
          const expected = lang === 'ar' ? row.expectedAr || row.expected : row.expected || row.expectedAr;
          return (
            <div key={row.id} className="min-w-0 rounded-2xl border border-white/10 bg-neutral-950/40 px-3 py-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 min-w-0">
                <button
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? null : row.id)}
                  className="flex items-start gap-2 min-w-0 flex-1 text-start"
                >
                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${row.status === 'pass' ? 'text-emerald-400' : row.status === 'fail' ? 'text-rose-400' : row.status === 'blocked' ? 'text-amber-400' : 'text-neutral-500'}`} />
                  <span className="min-w-0">
                    <span dir="auto" className="block text-sm text-white break-words">{title}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono border bg-white/5 text-neutral-300 border-white/10">{t(`admin.tc.area.${row.area}`)}</span>
                      <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono border ${PRIORITY_STYLE[row.priority]}`}>{t(`admin.tc.pri.${row.priority}`)}</span>
                      <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono border ${STATUS_STYLE[row.status]}`}>{t(`admin.tc.st.${row.status}`)}</span>
                      <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono border ${isRunnable ? 'bg-sky-500/10 text-sky-300 border-sky-500/30' : 'bg-white/5 text-neutral-400 border-white/10'}`}>
                        {isRunnable ? t('admin.tc.auto') : t('admin.tc.notImplemented')}
                      </span>
                      {row.coverage && row.coverage.tier !== 'implemented' && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono border bg-white/5 text-neutral-400 border-white/10">{t(`admin.tc.cov.${row.coverage.tier}`)}</span>
                      )}
                      {row.verified && (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono border bg-emerald-500/10 text-emerald-300 border-emerald-500/30">{t('admin.tc.verified')}</span>
                      )}
                    </span>
                  </span>
                </button>
                <div className="flex items-center gap-1 shrink-0 flex-wrap">
                  {isRunnable ? (
                    <span className="px-2 py-1 rounded-lg text-[10px] font-mono border bg-sky-500/10 text-sky-300 border-sky-500/30" title={t('admin.tc.autoLocked')}>
                      {t('admin.tc.autoLocked')}
                    </span>
                  ) : STATUSES.map((status) => (
                    <button
                      key={status}
                      onClick={() => mark(row, status)}
                      disabled={Boolean(busyId) || row.status === status}
                      title={t(`admin.tc.st.${status}`)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition-all disabled:opacity-40 ${row.status === status ? STATUS_STYLE[status] : 'bg-neutral-800/60 text-neutral-400 border-white/10 hover:text-white'}`}
                    >
                      {t(`admin.tc.st.${status}`)}
                    </button>
                  ))}
                  <button onClick={() => openForm(fromRow(row))} title={t('admin.tc.edit')} className="p-1.5 rounded-lg bg-neutral-800/60 border border-white/10 text-neutral-300 hover:text-white">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => { setDeletePending(row.id); setExpanded(row.id); }} disabled={Boolean(busyId) || deletePending === row.id} title={t('admin.tc.delete')} className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:text-rose-200 disabled:opacity-40">
                    {busyId === row.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  </button>
                  <button aria-label={open ? t('admin.tc.collapse') : t('admin.tc.expand')} onClick={() => setExpanded(open ? null : row.id)} className="p-1.5 rounded-lg bg-neutral-800/60 border border-white/10 text-neutral-300 hover:text-white">
                    {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {deletePending === row.id && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/30 p-2 text-xs text-rose-100">
                  <p role="status" className="break-words">{t('admin.tc.confirmDelete')} <bdi>{title}</bdi></p>
                  <button type="button" onClick={() => void remove(row)} disabled={Boolean(busyId)} className="rounded-lg bg-rose-700 px-3 py-2 text-white disabled:opacity-50">{t('admin.tc.confirmDeleteAction')}</button>
                  <button type="button" onClick={() => setDeletePending(null)} disabled={Boolean(busyId)} className="rounded-lg border border-white/20 px-3 py-2 text-white">{t('admin.tc.cancel')}</button>
                </div>
              )}
              {open && (
                <div className="mt-2.5 pt-2.5 border-t border-white/10 space-y-2 text-[11px] text-neutral-300 min-w-0">
                  <div className="min-w-0">
                    <span className="block font-mono uppercase tracking-wider text-[10px] text-neutral-500">{t('admin.tc.fSteps')}</span>
                    <p dir="auto" className="whitespace-pre-wrap break-words">{steps || '-'}</p>
                  </div>
                  <div className="min-w-0">
                    <span className="block font-mono uppercase tracking-wider text-[10px] text-neutral-500">{t('admin.tc.fExpected')}</span>
                    <p dir="auto" className="whitespace-pre-wrap break-words">{expected || '-'}</p>
                  </div>
                  {row.lastRun && (
                    <div className="min-w-0">
                      <span className="block font-mono uppercase tracking-wider text-[10px] text-neutral-500">{t('admin.tc.lastRun')}</span>
                      <p className="break-words">{row.lastRun.status} · <bdi>{formatDateTime(lang, row.lastRun.at)}</bdi> · {row.lastRun.note}</p>
                    </div>
                  )}
                  {row.note && (
                    <div className="min-w-0">
                      <span className="block font-mono uppercase tracking-wider text-[10px] text-neutral-500">{t('admin.tc.fNote')}</span>
                      <p className="whitespace-pre-wrap break-words">{row.note}</p>
                    </div>
                  )}
                  <p className="text-[10px] font-mono text-neutral-500 break-words">
                    {row.updatedBy
                      ? `${t('admin.tc.markedBy')} ${row.updatedBy} · ${formatDateTime(lang, row.updatedAt)}`
                      : t('admin.tc.neverMarked')}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
