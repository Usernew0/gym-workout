/**
 * Member themes.
 *
 * The member shell mounts this hook, which puts `data-theme` on <html> while the
 * shell is alive and takes it off again on unmount. Everything visual lives in
 * src/styles/themes.css; this file only decides which theme is active and
 * remembers the member's choice.
 *
 * Order of resolution for a member:
 *   1. the theme saved on this device for that account (instant, works offline)
 *   2. the theme saved on their own account document (survives a new device)
 *   3. the gym default the admin picked
 *
 * A member may not read `adminSettings`: the published rules answer that read with
 * "Missing or insufficient permissions", and it holds the admin list, the bot token
 * and the 2FA material. The gym default therefore reaches the member through the
 * member-readable mirror `publicSettings/app`, which the server rewrites whenever the
 * admin saves the `appTheme` setting. That mirror is the settings array a member's
 * shell receives, so `defaultTheme` is read from the `app` document here as well as
 * from `appTheme` (the document an admin's own shell sees).
 *
 * The admin panel never mounts the hook, so it keeps its own look.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminSetting, UserAccount } from '../types.js';
import { saveUserAccountDoc } from './syncService.js';

export type ThemeId = 'current' | 'volt' | 'calm' | 'scoreboard' | 'poster' | 'cards';

export const THEME_IDS: ThemeId[] = ['volt', 'calm', 'scoreboard', 'poster', 'current', 'cards'];

/** Volt is the default for everyone until the gym picks something else. */
export const DEFAULT_THEME: ThemeId = 'volt';

export const THEME_STORAGE_PREFIX = 'gym_theme_v1:';

export const THEME_META: Record<ThemeId, {
  en: string;
  ar: string;
  /** Swatches used by the picker: page, card, accent, ink. */
  swatch: [string, string, string, string];
  radius: number;
  dark: boolean;
}> = {
  volt: { en: 'Volt', ar: 'فولت', swatch: ['#12100E', '#1C1917', '#D98A4B', '#F3EFE9'], radius: 14, dark: true },
  calm: { en: 'Calm', ar: 'هدوء', swatch: ['#eaf0fa', '#ffffff', '#5b4be8', '#1b2340'], radius: 22, dark: false },
  scoreboard: { en: 'Scoreboard', ar: 'سكوربورد', swatch: ['#ffffff', '#ffffff', '#ff3d00', '#111111'], radius: 0, dark: false },
  poster: { en: 'Poster', ar: 'بوستر', swatch: ['#ffce00', '#ff2e7e', '#1b2be0', '#111111'], radius: 0, dark: false },
  current: { en: 'Classic', ar: 'الحالي', swatch: ['#0a0a0a', '#171717', '#dc2626', '#ffffff'], radius: 16, dark: true },
  cards: { en: 'Cards', ar: 'الكروت', swatch: ['#e9ecf2', '#ffffff', '#4f46e5', '#15150f'], radius: 20, dark: false },
};

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as string[]).includes(value);
}

export function readStoredTheme(username: string): ThemeId | null {
  try {
    const raw = localStorage.getItem(`${THEME_STORAGE_PREFIX}${(username || '').trim().toLowerCase()}`);
    return isThemeId(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function storeTheme(username: string, theme: ThemeId) {
  try {
    localStorage.setItem(`${THEME_STORAGE_PREFIX}${(username || '').trim().toLowerCase()}`, theme);
  } catch {
    // A private-mode browser can refuse storage; the choice still applies for this session.
  }
}

/** The theme this member saved on their own account document, if any. */
export function getAccountTheme(account: UserAccount | null | undefined): ThemeId | null {
  return isThemeId(account?.theme) ? (account!.theme as ThemeId) : null;
}

/**
 * The gym default: the theme the admin picked in the panel.
 *
 * An admin's shell holds the `appTheme` document itself. A member's shell holds the
 * publicSettings mirror as `{ id: 'app', ...mirror }`, which carries the same value
 * as `defaultTheme`.
 */
export function getAdminDefaultTheme(adminSettings: AdminSetting[] = []): ThemeId {
  const doc =
    adminSettings.find((s) => s.id === 'appTheme') ||
    adminSettings.find((s) => s.id === 'app');
  const value = (doc as any)?.defaultTheme;
  return isThemeId(value) ? (value as ThemeId) : DEFAULT_THEME;
}

/** The theme to show: this device's pick, then the account's pick, then the gym default. */
export function resolveMemberTheme(
  username: string,
  account: UserAccount | null | undefined,
  adminSettings: AdminSetting[] = [],
): ThemeId {
  return readStoredTheme(username) || getAccountTheme(account) || getAdminDefaultTheme(adminSettings);
}

/** How the member's own pick reached (or did not reach) their account document. */
export type ThemeSaveState = 'idle' | 'saving' | 'saved' | 'device-only';

export interface MemberThemeApi {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  /** The admin default, for the "gym default" hint in the picker. */
  adminDefault: ThemeId;
  /** True when the member picked a theme instead of following the gym default. */
  hasOwnChoice: boolean;
  /** So the profile copy can say something true about where the pick went. */
  saveState: ThemeSaveState;
  /**
   * True when the package this member is on does not include the theme they saved, so
   * the gym default is what renders. Their saved pick is left on the account and comes
   * back if the package changes: a package change never rewrites the member's data.
   */
  clampedByPackage: boolean;
}

export function useMemberTheme(
  username: string,
  adminSettings: AdminSetting[] = [],
  account: UserAccount | null = null,
  options: { allowedThemes?: ThemeId[] | null } = {},
): MemberThemeApi {
  const adminDefault = useMemo(() => getAdminDefaultTheme(adminSettings), [adminSettings]);
  const accountTheme = getAccountTheme(account);

  const [themeState, setThemeState] = useState<ThemeId>(() =>
    resolveMemberTheme(username, account, adminSettings),
  );
  const [saveState, setSaveState] = useState<ThemeSaveState>('idle');

  // A package may open only some themes. The clamp is applied to what renders, not to
  // what is stored: the member's own pick stays on their account and on this device.
  const allowedThemes = options.allowedThemes ?? null;
  const clampToPackage = allowedThemes !== null && allowedThemes.length > 0 && !allowedThemes.includes(themeState);
  const theme: ThemeId = clampToPackage
    ? allowedThemes.includes(adminDefault)
      ? adminDefault
      : allowedThemes[0]
    : themeState;

  // The member's own account document and the settings mirror both arrive a moment
  // after the shell mounts. A member who has not picked a theme on this device must
  // follow whichever of them turns up: without this the first paint's fallback (volt)
  // stuck until a reload, which is why an admin-set default looked like it never applied.
  useEffect(() => {
    if (readStoredTheme(username)) return;
    setThemeState(accountTheme || adminDefault);
  }, [username, accountTheme, adminDefault]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = THEME_META[theme].dark ? 'dark' : 'light';
    return () => {
      // The admin panel and the login screen are not themed.
      if (root.getAttribute('data-theme') === theme) root.removeAttribute('data-theme');
      root.style.colorScheme = '';
    };
  }, [theme]);

  // A pick made before the account document arrived still has to reach the account.
  const accountRef = useRef<UserAccount | null>(account);
  accountRef.current = account;
  const pendingRemoteTheme = useRef<ThemeId | null>(null);

  const pushToAccount = useCallback((next: ThemeId): boolean => {
    const target = accountRef.current;
    if (!target?.id) return false;
    pendingRemoteTheme.current = null;
    setSaveState('saving');
    // The account document is the member's own, so the choice follows them to another
    // device. A failed write never blocks the switch, but it is reported rather than
    // claimed as saved.
    saveUserAccountDoc({ ...target, theme: next })
      .then(() => setSaveState('saved'))
      .catch((err) => {
        console.debug('Theme preference not saved to the account:', err?.message || err);
        setSaveState('device-only');
      });
    return true;
  }, []);

  useEffect(() => {
    const pending = pendingRemoteTheme.current;
    if (pending && account?.id) pushToAccount(pending);
  }, [account?.id, pushToAccount]);

  // A member who picked a theme on this device before the account path existed has it in
  // localStorage only. Write it to the account once, so it starts following them without
  // asking them to pick again. An account that already holds a theme is never overwritten.
  const backfilledRef = useRef('');
  useEffect(() => {
    const stored = readStoredTheme(username);
    if (!stored || !account?.id || accountTheme) return;
    const key = `${username}:${account.id}:${stored}`;
    if (backfilledRef.current === key) return;
    backfilledRef.current = key;
    pushToAccount(stored);
  }, [username, account?.id, accountTheme, pushToAccount]);

  const setTheme = useCallback(
    (next: ThemeId) => {
      // A theme the package does not open is refused here as well as hidden in the
      // picker, so a stale screen cannot write one either.
      if (allowedThemes && allowedThemes.length > 0 && !allowedThemes.includes(next)) return;
      setThemeState(next);
      storeTheme(username, next);
      if (!pushToAccount(next)) {
        // The account document has not arrived yet; the effect above finishes the write.
        pendingRemoteTheme.current = next;
        setSaveState('saving');
      }
    },
    [username, pushToAccount, allowedThemes],
  );

  const hasOwnChoice = Boolean(readStoredTheme(username) || accountTheme);

  return { theme, setTheme, adminDefault, hasOwnChoice, saveState, clampedByPackage: clampToPackage };
}
