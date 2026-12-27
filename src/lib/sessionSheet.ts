import type { WorkoutSession } from '../types.js';
import { SESSION_MAX_MINUTES, sessionMinutes } from './sessionMinutes.js';

/**
 * Workout duration in the Excel sheet, both ways.
 *
 * Export writes a "Sessions" tab: one row per recorded session, with the session date
 * and, right beside it, «وقت التمرين (Duration)» as a human-readable clock value
 * ("01:15"). Import recognises that column under its Arabic and English names
 * («وقت التمرين», «المدة», Duration, …) and puts the value back into the session it
 * belongs to, so export → edit → upload round-trips the duration instead of losing it.
 *
 * Safety rules (Ebrahim, 2026-12-27): an empty duration cell never erases a recorded
 * duration, and a value that cannot be read is ignored with a warning — it never
 * overwrites or corrupts what is stored.
 */

export const SESSION_DURATION_HEADER = 'وقت التمرين (Duration)';
export const SESSIONS_SHEET_NAME = 'Sessions';

/** One session row read back from a sheet. */
export interface ParsedSheetSession {
  /** Plan title from a "Workout"/"Plan" column (combined exports), when present. */
  planTitle?: string;
  /** Calendar date of the session, YYYY-MM-DD, when the row carries one. */
  date?: string;
  day?: string;
  weekKey?: string;
  /** Exact start/end when the sheet carries them (our own export does). */
  startedAt?: string;
  endedAt?: string;
  /** Minutes from the duration column; undefined when the cell was empty. */
  durationMinutes?: number;
  /** The raw duration cell, kept so warnings can quote it verbatim. */
  rawDuration?: string;
}

export interface SessionSheetParse {
  sessions: ParsedSheetSession[];
  warnings: string[];
}

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
function latinDigits(value: string): string {
  return value.replace(ARABIC_DIGITS, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

/**
 * Minutes a duration cell means, or null when it says nothing usable.
 * Accepts "01:15", "1:15:00", "75", "75 دقيقة", "75 min", "1h 15m", "ساعة وربع"
 * is NOT guessed, Arabic-Indic digits, and an Excel time fraction ("0.0520833"
 * of a day = 75 minutes) as XLSX readers surface a time-formatted cell.
 */
export function parseWorkoutDurationMinutes(value?: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  const raw = latinDigits(String(value)).trim().toLowerCase();
  if (!raw || raw === '—' || raw === '-') return null;

  const clock = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(raw);
  if (clock) {
    const minutes = parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10) + (clock[3] ? parseInt(clock[3], 10) / 60 : 0);
    return boundedMinutes(minutes);
  }

  const hoursMinutes =
    /^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours|ساعة|ساعات|س)\s*(?:(?:و|and|,)?\s*(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes|دقيقة|دقائق|دقايق|د)?)?$/.exec(raw);
  if (hoursMinutes) {
    return boundedMinutes(parseFloat(hoursMinutes[1]) * 60 + (hoursMinutes[2] ? parseFloat(hoursMinutes[2]) : 0));
  }

  const minutesOnly = /^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes|دقيقة|دقائق|دقايق|د)$/.exec(raw);
  if (minutesOnly) return boundedMinutes(parseFloat(minutesOnly[1]));

  const plain = /^(\d+(?:\.\d+)?)$/.exec(raw);
  if (plain) {
    const n = parseFloat(plain[1]);
    // A bare fraction under 1 is how a time-formatted Excel cell reads back
    // (fraction of a day); a bare whole number is minutes.
    if (n > 0 && n < 1) return boundedMinutes(n * 24 * 60);
    return boundedMinutes(n);
  }
  return null;
}

function boundedMinutes(minutes: number): number | null {
  const rounded = Math.round(minutes);
  if (!Number.isFinite(rounded) || rounded <= 0 || rounded > SESSION_MAX_MINUTES) return null;
  return rounded;
}

/** "01:15" for 75 — the value the export writes and a person can edit. */
export function formatWorkoutDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Minutes to show for a stored session, or null when it has no finished run. */
export function storedSessionDurationMinutes(session: WorkoutSession): number | null {
  if (!session.startedAt || !session.endedAt) return null;
  const { minutes } = sessionMinutes(session.startedAt, session.endedAt);
  return minutes > 0 ? minutes : null;
}

const DURATION_HEADER =
  /^(?:وقت\s*التمرين|مدة\s*التمرين|المدة|مدة|زمن\s*التمرين|workout\s*(?:duration|time)|session\s*(?:duration|time|length)|duration|training\s*time|time\s*(?:trained|spent)|elapsed(?:\s*time)?)(?:\s*\(.*\))?$/i;
const DATE_HEADER = /^(?:session\s*date|date|التاريخ|تاريخ\s*(?:التمرين|الجلسة)?|يوم\s*التمرين)(?:\s*\(.*\))?$/i;
const DAY_HEADER = /^(?:training\s*day|day(?:\s*\/\s*split)?|split|اليوم|يوم)(?:\s*\(.*\))?$/i;
const WEEK_HEADER = /^(?:week|الأسبوع|الاسبوع|أسبوع)(?:\s*\(.*\))?$/i;
const PLAN_HEADER = /^(?:workout|plan|workout\s*title|الخطة|التمرينة)(?:\s*\(.*\))?$/i;
const STARTED_HEADER = /^(?:started\s*at|start|بدأ|وقت\s*البداية)(?:\s*\(.*\))?$/i;
const ENDED_HEADER = /^(?:ended\s*at|end|finished\s*at|انتهى|وقت\s*النهاية)(?:\s*\(.*\))?$/i;

export function isSessionDurationHeader(cell?: string): boolean {
  return DURATION_HEADER.test((cell || '').trim());
}

function parseSheetDate(value: string): string | undefined {
  const raw = latinDigits(value).trim();
  if (!raw) return undefined;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(raw);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const parsed = new Date(raw);
  if (Number.isFinite(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return undefined;
}

function parseSheetTimestamp(value: string): string | undefined {
  const raw = latinDigits(value).trim();
  if (!raw) return undefined;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined;
}

function parseWeekKey(value: string): string | undefined {
  const m = /(?:week|wk|w|الأسبوع|الاسبوع|أسبوع)?\s*#?\s*(\d{1,2})/i.exec(latinDigits(value).trim());
  if (!m) return undefined;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= 52 ? `w${n}` : undefined;
}

/**
 * Read session rows from one sheet's raw rows. A sheet qualifies only when a header
 * row (within the first 15 rows, under any banner) carries a duration column plus a
 * date or day/week column — so an exercise sheet that merely mentions time in a
 * notes column is never mistaken for sessions.
 */
export function parseSessionRows(rows: string[][]): SessionSheetParse {
  const warnings: string[] = [];
  let headerIdx = -1;
  let cols: Record<string, number> = {};

  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const row = rows[r] || [];
    const found: Record<string, number> = {};
    row.forEach((cell, c) => {
      const text = (cell || '').trim();
      if (!text) return;
      if (found.duration === undefined && DURATION_HEADER.test(text)) found.duration = c;
      else if (found.date === undefined && DATE_HEADER.test(text)) found.date = c;
      else if (found.started === undefined && STARTED_HEADER.test(text)) found.started = c;
      else if (found.ended === undefined && ENDED_HEADER.test(text)) found.ended = c;
      else if (found.week === undefined && WEEK_HEADER.test(text)) found.week = c;
      else if (found.day === undefined && DAY_HEADER.test(text)) found.day = c;
      else if (found.plan === undefined && PLAN_HEADER.test(text)) found.plan = c;
    });
    if (found.duration !== undefined && (found.date !== undefined || found.day !== undefined || found.week !== undefined)) {
      headerIdx = r;
      cols = found;
      break;
    }
  }
  if (headerIdx < 0) return { sessions: [], warnings };

  const sessions: ParsedSheetSession[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const cell = (key: string) => (cols[key] !== undefined ? (row[cols[key]] || '').trim() : '');
    const rawDuration = cell('duration');
    const date = parseSheetDate(cell('date'));
    const day = cell('day') || undefined;
    const weekKey = parseWeekKey(cell('week'));
    const startedAt = parseSheetTimestamp(cell('started'));
    const endedAt = parseSheetTimestamp(cell('ended'));
    if (!rawDuration && !date && !day && !startedAt) continue;
    if (day === '—' && !date && !rawDuration) continue;

    const durationMinutes = rawDuration ? parseWorkoutDurationMinutes(rawDuration) : null;
    if (rawDuration && durationMinutes === null) {
      warnings.push(
        `Workout duration "${rawDuration}"${date ? ` on ${date}` : ''} could not be read, so it was ignored and the recorded duration was kept.`
      );
    }
    sessions.push({
      ...(cell('plan') ? { planTitle: cell('plan') } : {}),
      ...(date ? { date } : {}),
      ...(day && day !== '—' ? { day } : {}),
      ...(weekKey ? { weekKey } : {}),
      ...(startedAt ? { startedAt } : {}),
      ...(endedAt ? { endedAt } : {}),
      ...(durationMinutes !== null ? { durationMinutes } : {}),
      ...(rawDuration ? { rawDuration } : {}),
    });
  }
  return { sessions, warnings };
}

function sessionDateKey(session: WorkoutSession): string | undefined {
  const t = new Date(session.startedAt).getTime();
  if (!Number.isFinite(t)) return undefined;
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function sameDayLabel(a?: string, b?: string): boolean {
  const norm = (v?: string) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return norm(a) !== '' && norm(a) === norm(b);
}

/**
 * Merge sheet session rows into the stored sessions.
 *
 * A row matches a stored session by exact start time first, then by date (+ day
 * label when both carry one). A matched row with a readable duration sets that
 * session's end to start + duration — the duration the sheet says, in its place.
 * An empty or unreadable duration leaves the stored session untouched. A row with
 * a date and duration but no match becomes a new finished session on that date, so
 * a sheet that is the only copy still restores the time. Rows that cannot be placed
 * (no date, no match) are reported, never guessed into the data.
 */
export function mergeSheetSessions(
  existing: WorkoutSession[] | undefined,
  incoming: ParsedSheetSession[]
): { sessions: WorkoutSession[]; warnings: string[]; applied: number } {
  const warnings: string[] = [];
  const next: WorkoutSession[] = (existing || []).map((s) => ({ ...s }));
  const claimed = new Set<number>();
  let applied = 0;

  for (const row of incoming) {
    let idx = -1;
    if (row.startedAt) {
      idx = next.findIndex((s, i) => !claimed.has(i) && s.startedAt === row.startedAt);
    }
    if (idx < 0 && row.date) {
      const candidates = next
        .map((s, i) => ({ s, i }))
        .filter(({ s, i }) => !claimed.has(i) && sessionDateKey(s) === row.date);
      const byDay = candidates.find(({ s }) => sameDayLabel(s.day, row.day));
      idx = (byDay || (candidates.length === 1 ? candidates[0] : undefined))?.i ?? -1;
      if (idx < 0 && candidates.length > 1 && row.durationMinutes !== undefined) {
        warnings.push(
          `More than one session is recorded on ${row.date}, so its sheet duration was not applied to any of them.`
        );
        continue;
      }
    }

    if (idx >= 0) {
      claimed.add(idx);
      if (row.durationMinutes !== undefined) {
        const start = new Date(next[idx].startedAt).getTime();
        if (Number.isFinite(start)) {
          next[idx] = {
            ...next[idx],
            endedAt: new Date(start + row.durationMinutes * 60000).toISOString(),
            ...(row.weekKey ? { weekKey: row.weekKey } : {}),
            ...(row.day && !next[idx].day ? { day: row.day } : {}),
          };
          delete next[idx].cappedAtMinutes;
          applied++;
        }
      }
      continue;
    }

    if (row.date && row.durationMinutes !== undefined) {
      // Midday local time keeps the restored session on the sheet's calendar date
      // in every timezone the member might open it from.
      const start = new Date(`${row.date}T12:00:00`);
      if (!Number.isFinite(start.getTime())) continue;
      const id = `sheet-${row.date}-${(row.day || 'session').toLowerCase().replace(/[^a-z0-9]+/gi, '-')}`;
      if (next.some((s) => s.id === id)) continue;
      next.push({
        id,
        weekKey: row.weekKey || 'w1',
        startedAt: start.toISOString(),
        endedAt: new Date(start.getTime() + row.durationMinutes * 60000).toISOString(),
        ...(row.day ? { day: row.day } : {}),
      });
      claimed.add(next.length - 1);
      applied++;
      continue;
    }

    if (row.durationMinutes !== undefined) {
      warnings.push('A sheet duration row had no session date, so it could not be placed and was ignored.');
    }
  }

  next.sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
  return { sessions: next, warnings, applied };
}
