/**
 * How long a session may claim to have run.
 *
 * One number, in one place, because two surfaces show it and they must not disagree: the
 * hero's finish control and the session list. A session that is started and never finished
 * used to keep counting - one left open since 19 Dec read as 2,615 minutes - so the clock
 * stops claiming more than this.
 *
 * Six hours is longer than any real session in this app's history and shorter than a
 * forgotten timer. Past it a session is finished at the cap and the row carries
 * `cappedAtMinutes`, so the history says why its duration is what it is instead of holding
 * a two-day "session". Move this number to change the cap everywhere at once.
 */
export const SESSION_MAX_MINUTES = 6 * 60;

export interface SessionMinutes {
  /** The minutes to show: the real run inside the cap, the cap beyond it. */
  minutes: number;
  /** Whether the real run went past the cap, so the caller can say so. */
  capped: boolean;
}

/**
 * The minutes a session has run, bounded by the cap.
 *
 * `endedAt` is optional: an open session is measured against `now`, which is the caller's
 * clock so a screen can tick without asking for the time again.
 */
export function sessionMinutes(
  startedAt: string,
  endedAt: string | null | undefined,
  now: number = Date.now(),
): SessionMinutes {
  const start = new Date(startedAt).getTime();
  if (!Number.isFinite(start)) return { minutes: 0, capped: false };
  const end = endedAt ? new Date(endedAt).getTime() : now;
  if (!Number.isFinite(end)) return { minutes: 0, capped: false };
  const raw = Math.max(0, Math.round((end - start) / 60000));
  return raw > SESSION_MAX_MINUTES
    ? { minutes: SESSION_MAX_MINUTES, capped: true }
    : { minutes: raw, capped: false };
}
