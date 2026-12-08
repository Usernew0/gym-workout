import { useCallback, useEffect, useRef, useState } from 'react';

const ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll', 'wheel'] as const;

export interface IdleLogoutState {
  /** Seconds left before sign-out, or null when no warning is showing. */
  secondsLeft: number | null;
  /** Push the deadline back and hide the warning. */
  staySignedIn: () => void;
}

/**
 * Signs the session out after a stretch with no activity.
 *
 * The interval and the on/off switch come from the security settings the admin panel writes
 * (`autoLogoutEnabled`, `autoLogoutMinutes`), so changing the value there changes behaviour here.
 * When the switch is off nothing is scheduled at all. Real input counts as activity: mouse,
 * keyboard, touch, scroll and wheel all push the deadline back.
 */
export function useIdleLogout(options: { enabled: boolean; minutes: number; onExpire: () => void }): IdleLogoutState {
  const { enabled, minutes, onExpire } = options;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;

  const staySignedIn = useCallback(() => {
    lastActivityRef.current = Date.now();
    setSecondsLeft(null);
  }, []);

  useEffect(() => {
    if (!enabled || !(minutes > 0)) {
      setSecondsLeft(null);
      return;
    }

    const totalMs = minutes * 60_000;
    // Warn for a minute on a long timeout and for roughly a third of the window on a short one,
    // so a 1-minute setting still leaves time to react.
    const warnMs = Math.min(60_000, Math.max(10_000, Math.round(totalMs * 0.34)));
    const warnAtMs = Math.max(0, totalMs - warnMs);

    lastActivityRef.current = Date.now();
    setSecondsLeft(null);

    const markActive = () => {
      lastActivityRef.current = Date.now();
      setSecondsLeft(null);
    };
    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, markActive, { passive: true }));

    const tick = window.setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= totalMs) {
        window.clearInterval(tick);
        setSecondsLeft(null);
        expireRef.current();
        return;
      }
      if (idleMs >= warnAtMs) {
        setSecondsLeft(Math.max(1, Math.ceil((totalMs - idleMs) / 1000)));
      } else {
        setSecondsLeft(null);
      }
    }, 500);

    return () => {
      window.clearInterval(tick);
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, markActive));
    };
  }, [enabled, minutes]);

  return { secondsLeft, staySignedIn };
}

export default useIdleLogout;
