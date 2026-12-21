import { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Timer, Trash2, X } from 'lucide-react';
import { WorkoutPlan, WorkoutSession } from '../../types';
import { useLang } from '../../lib/lang';
import { formatDateParts, fill } from '../../lib/i18n';
import { patchWorkoutPlanFields } from '../../lib/gymService';
import { SESSION_MAX_MINUTES, sessionMinutes } from '../../lib/sessionMinutes';

/** How many sessions the list shows before the member asks for the rest. */
const SESSIONS_SHOWN = 5;

const weekNoOf = (key?: string): number => {
  const n = parseInt(String(key || '').replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Whole minutes between two instants, floored at 1 so a real session never reads 0. */
const minutesBetween = (from: string, to: string | number): number => {
  const start = new Date(from).getTime();
  const end = typeof to === 'number' ? to : new Date(to).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.max(1, Math.round((end - start) / 60000));
};
const pad2 = (n: number) => String(n).padStart(2, '0');

/** The local calendar day of an instant, as the value a date input expects. */
const toDateInput = (iso: string): string => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/**
 * Move a session to another calendar day, keeping the clock time it was started at.
 * Returns null for a date the calendar does not have (31 February and the like).
 */
const withDate = (iso: string, dateStr: string): string | null => {
  const [y, m, d] = dateStr.split('-').map((part) => parseInt(part, 10));
  if (!y || !m || !d) return null;
  const base = new Date(iso);
  if (!Number.isFinite(base.getTime())) return null;
  const next = new Date(base);
  next.setFullYear(y, m - 1, d);
  if (next.getFullYear() !== y || next.getMonth() !== m - 1 || next.getDate() !== d) return null;
  return next.toISOString();
};

const MAX_SESSION_MINUTES = 24 * 60;

/**
 * The member's timed sessions for one plan, newest first.
 *
 * A session is written by Start (startedAt, weekKey and the day it was started on)
 * and closed by Finish (endedAt); the duration is only ever the difference between
 * those two timestamps. A session still open shows how long it has been running and
 * says so, rather than inventing an end.
 *
 * `day` is the day label the plan uses ("Day 1 - Torso A"). An empty string means the
 * member started it with All Days selected, which is a real answer; a session with no
 * `day` at all was written before the app recorded days, so it shows the week and the
 * date it does have and says the day was not recorded.
 *
 * A wrong record can be corrected here: the date and the duration are the member's to
 * fix, and both are written straight back to the plan document this list reads. The day
 * is never touched by an edit, so a session that never had one keeps saying so. Deleting
 * asks first, in the row, and writes the plan without that session.
 */
export default function SessionList({ plan }: { plan: WorkoutPlan }) {
  const { t, lang } = useLang();
  const sessions = useMemo(() => plan.sessions || [], [plan.sessions]);
  const openSession = sessions.find((s) => s.startedAt && !s.endedAt);

  /* The open session's row keeps counting while the member is on this screen. */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!openSession) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [openSession?.id]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftDate, setDraftDate] = useState('');
  const [draftMinutes, setDraftMinutes] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  /** The list opens at the newest few and only grows when the member asks for it. */
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(
    () =>
      sessions
        .filter((s) => !!s.startedAt && Number.isFinite(new Date(s.startedAt).getTime()))
        .slice()
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
        .map((s) => {
          const running = !s.endedAt;
          /* The same cap the hero uses: a session left open since 19 Dec must not read as
             2,615 minutes here either. `capped` also covers a session that was finished past
             the cap, which carries the marker so the row explains its own duration. */
          const meter = sessionMinutes(s.startedAt, s.endedAt, now);
          return {
            id: s.id,
            startedAt: s.startedAt,
            date: formatDateParts(lang, s.startedAt),
            running,
            minutes: running || meter.capped ? meter.minutes : minutesBetween(s.startedAt, s.endedAt as string),
            capped: meter.capped || Boolean(s.cappedAtMinutes),            week: weekNoOf(s.weekKey),
            day: s.day === undefined ? null : s.day,
          };
        }),
    [sessions, now, lang],
  );

  const finishedMinutes = rows.reduce((sum, r) => sum + (r.running ? 0 : r.minutes), 0);
  const missingDay = rows.some((r) => r.day === null);

  const startEdit = (row: { id: string; startedAt: string; running: boolean; minutes: number }) => {
    setConfirmingId(null);
    setNotice('');
    setEditingId(row.id);
    setDraftDate(toDateInput(row.startedAt));
    setDraftMinutes(row.running ? '' : String(row.minutes));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setNotice('');
  };

  const writeSessions = async (id: string, next: WorkoutSession[]) => {
    setBusyId(id);
    setNotice('');
    try {
      await patchWorkoutPlanFields(plan.id, { sessions: next });
      return true;
    } catch {
      setNotice(t('sessions.saveFailed'));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = async (row: { id: string; running: boolean }) => {
    const current = sessions.find((s) => s.id === row.id);
    if (!current) return;
    const startedAt = withDate(current.startedAt, draftDate);
    if (!startedAt) {
      setNotice(t('sessions.invalidDate'));
      return;
    }
    let endedAt = current.endedAt;
    if (!row.running) {
      const minutes = Math.round(Number(draftMinutes));
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_SESSION_MINUTES) {
        setNotice(t('sessions.invalidDuration'));
        return;
      }
      endedAt = new Date(new Date(startedAt).getTime() + minutes * 60000).toISOString();
    }
    const next = sessions.map((s) =>
      s.id === row.id ? { ...s, startedAt, ...(endedAt ? { endedAt } : {}) } : s,
    );
    if (await writeSessions(row.id, next)) setEditingId(null);
  };

  const deleteSession = async (id: string) => {
    const next = sessions.filter((s) => s.id !== id);
    if (await writeSessions(id, next)) setConfirmingId(null);
  };

  return (
    <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-neutral-200 uppercase tracking-wider flex items-center gap-2">
          <Timer className="chart-icon w-3.5 h-3.5 text-neutral-500" />
          {t('sessions.title')}
          {rows.length > 0 && (
            <span className="gym-num text-[11px] font-bold text-neutral-400 tabular-nums">{rows.length}</span>
          )}
        </h4>
        {finishedMinutes > 0 && (
          <span className="text-[11px] font-semibold text-neutral-400 flex items-center gap-1">
            <span>{t('sessions.total')}</span>
            <span className="gym-num tabular-nums text-white">{finishedMinutes}</span>
            <span>{t('session.min')}</span>
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 bg-neutral-950/50 px-3 py-4 text-center">
          <p className="text-xs font-semibold text-neutral-300">{t('sessions.empty')}</p>
          <p className="text-[11px] text-neutral-500 mt-1">{t('sessions.emptyHint')}</p>
        </div>
      ) : (
        <ul className="m-0 list-none p-0">
          {(showAll ? rows : rows.slice(0, SESSIONS_SHOWN)).map((row) => {
            const busy = busyId === row.id;
            return (
              <li
                key={row.id}
                className="border-t border-white/10 py-2 first:border-t-0 first:pt-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-baseline gap-1 text-xs font-semibold text-white">
                      <span>{row.date.lead}</span>
                      {row.date.year && <span className="gym-num tabular-nums">{row.date.year}</span>}
                    </p>
                    <div className="mt-0.5 flex items-baseline gap-1 text-[11px] text-neutral-400">
                      <span className="min-w-0 truncate">
                        {row.day === null ? t('sessions.dayUnknown') : row.day || t('sheet.allDays')}
                      </span>
                      {row.week > 0 && (
                        <>
                          {/* The separator carries the muted text colour as it is. Fading
                              it below that drops a 11px glyph under 4.5:1 on the dark
                              themes, which no token can fix from underneath. */}
                          <span aria-hidden className="shrink-0">
                            ·
                          </span>
                          <span className="shrink-0">
                            {t('progress.week')} <bdi dir="ltr">{row.week}</bdi>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-start gap-1.5">
                    <div className="text-end">
                      <p className="text-xs font-bold text-white">
                        <span className="gym-num tabular-nums">{row.minutes}</span>{' '}
                        <span className="font-normal text-neutral-400">{t('session.min')}</span>
                      </p>
                      <p
                        className={`text-[10px] font-semibold uppercase tracking-wider ${
                          row.running ? 'text-red-300' : 'text-neutral-500'
                        }`}
                      >
                        {row.running ? t('sessions.inProgress') : t('sessions.finished')}
                      </p>
                      {row.capped && (
                        <p className="text-[10px] font-semibold text-amber-300" data-testid="session-capped">
                          {fill(t('session.capped'), { cap: SESSION_MAX_MINUTES / 60 })}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => (editingId === row.id ? cancelEdit() : startEdit(row))}
                        aria-label={t('sessions.edit')}
                        aria-expanded={editingId === row.id}
                        title={t('sessions.edit')}
                        disabled={busy}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 text-neutral-400 hover:text-white hover:border-white/25 disabled:opacity-40 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setNotice('');
                          setConfirmingId(confirmingId === row.id ? null : row.id);
                        }}
                        aria-label={t('sessions.delete')}
                        aria-expanded={confirmingId === row.id}
                        title={t('sessions.delete')}
                        disabled={busy}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 text-neutral-400 hover:text-red-300 hover:border-red-400/40 disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {confirmingId === row.id && (
                  <div className="mt-2 rounded-xl border border-red-500/40 px-2.5 py-2">
                    <p className="text-[11px] font-semibold text-red-500">{t('sessions.deleteTitle')}</p>
                    <p className="mt-0.5 text-[11px] text-neutral-400">{t('sessions.deleteBody')}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void deleteSession(row.id)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-60 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        {t('sessions.deleteConfirm')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-neutral-300 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        {t('sessions.cancel')}
                      </button>
                    </div>
                  </div>
                )}

                {editingId === row.id && (
                  <div className="mt-2 rounded-xl border border-white/10 px-2.5 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                      {t('sessions.editTitle')}
                    </p>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                          {t('sessions.date')}
                        </span>
                        <input
                          type="date"
                          value={draftDate}
                          onChange={(e) => setDraftDate(e.target.value)}
                          className="h-9 rounded-lg border border-white/15 bg-neutral-950 px-2 text-xs text-white font-mono outline-none focus:border-red-500/60"
                        />
                      </label>
                      {!row.running && (
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                            {t('sessions.duration')} ({t('session.min')})
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={MAX_SESSION_MINUTES}
                            inputMode="numeric"
                            value={draftMinutes}
                            onChange={(e) => setDraftMinutes(e.target.value)}
                            className="h-9 w-20 rounded-lg border border-white/15 bg-neutral-950 px-2 text-center text-xs text-white font-mono tabular-nums outline-none focus:border-red-500/60"
                          />
                        </label>
                      )}
                    </div>
                    {row.running && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-neutral-500">
                        {t('sessions.runningNote')}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void saveEdit(row)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-60 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        {t('sessions.save')}
                      </button>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-neutral-300 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        {t('sessions.cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rows.length > SESSIONS_SHOWN && (
        <button
          type="button"
          onClick={() => setShowAll((open) => !open)}
          aria-expanded={showAll}
          className="w-full rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-bold text-neutral-300 hover:border-white/25 hover:text-white cursor-pointer"
        >
          {showAll
            ? t('sessions.showLess')
            : t('sessions.showAll').replace('{n}', String(rows.length - SESSIONS_SHOWN))}
        </button>
      )}

      {notice && (
        <p role="alert" className="text-[11px] font-semibold text-red-500 leading-relaxed">
          {notice}
        </p>
      )}

      {missingDay && rows.length > 0 && (
        <p className="text-[11px] text-neutral-500 leading-relaxed">{t('sessions.oldNote')}</p>
      )}
    </div>
  );
}
