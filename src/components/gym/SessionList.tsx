import { useEffect, useMemo, useState } from 'react';
import { Timer } from 'lucide-react';
import { WorkoutPlan } from '../../types';
import { useLang } from '../../lib/lang';
import { formatDateParts } from '../../lib/i18n';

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

  const rows = useMemo(
    () =>
      sessions
        .filter((s) => !!s.startedAt && Number.isFinite(new Date(s.startedAt).getTime()))
        .slice()
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
        .map((s) => {
          const running = !s.endedAt;
          return {
            id: s.id,
            startedAt: s.startedAt,
            date: formatDateParts(lang, s.startedAt),
            running,
            minutes: running ? minutesBetween(s.startedAt, now) : minutesBetween(s.startedAt, s.endedAt as string),
            week: weekNoOf(s.weekKey),
            day: s.day === undefined ? null : s.day,
          };
        }),
    [sessions, now, lang],
  );

  const finishedMinutes = rows.reduce((sum, r) => sum + (r.running ? 0 : r.minutes), 0);
  const missingDay = rows.some((r) => r.day === null);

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
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex items-start justify-between gap-3 border-t border-white/10 py-2 first:border-t-0 first:pt-0"
            >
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
                      <span aria-hidden className="shrink-0 opacity-70">
                        ·
                      </span>
                      <span className="shrink-0">
                        {t('progress.week')} <bdi dir="ltr">{row.week}</bdi>
                      </span>
                    </>
                  )}
                </div>
              </div>
              <div className="shrink-0 text-end">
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
              </div>
            </li>
          ))}
        </ul>
      )}

      {missingDay && rows.length > 0 && (
        <p className="text-[11px] text-neutral-500 leading-relaxed">{t('sessions.oldNote')}</p>
      )}
    </div>
  );
}
