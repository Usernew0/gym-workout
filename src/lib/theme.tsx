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
 *   2. the theme saved on their account settings doc (survives a new device)
 *   3. the admin default (volt unless the gym changes it)
 *
 * The admin panel never mounts the hook, so it keeps its own look.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminSetting } from '../types';
import { saveAdminSettingDoc } from './syncService';

export type ThemeId = 'current' | 'volt' | 'calm' | 'scoreboard' | 'poster';

export const THEME_IDS: ThemeId[] = ['volt', 'calm', 'scoreboard', 'poster', 'current'];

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

/**
 * Per-account settings doc id, next to the one that already holds the member's
 * custom background (`userBg_<slug>_<hash>`), so a theme follows the account and
 * needs no schema change.
 */
export function getUserThemeSettingIdForUsername(username: string): string {
  const clean = (username || 'member').trim().toLowerCase();
  const slug = clean.replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'user';
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = ((hash * 31) + clean.charCodeAt(i)) >>> 0;
  }
  return `userTheme_${slug}_${hash.toString(36)}`.slice(0, 128);
}

export function getAdminDefaultTheme(adminSettings: AdminSetting[] = []): ThemeId {
  const doc = adminSettings.find((s) => s.id === 'appTheme');
  return isThemeId(doc?.defaultTheme) ? (doc!.defaultTheme as ThemeId) : DEFAULT_THEME;
}

function readRemoteTheme(username: string, adminSettings: AdminSetting[] = []): ThemeId | null {
  if (!username) return null;
  const id = getUserThemeSettingIdForUsername(username);
  const doc = adminSettings.find((s) => s.id === id);
  return isThemeId(doc?.theme) ? (doc!.theme as ThemeId) : null;
}

export interface MemberThemeApi {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  /** The admin default, for the "gym default" hint in the picker. */
  adminDefault: ThemeId;
}

export function useMemberTheme(username: string, adminSettings: AdminSetting[] = []): MemberThemeApi {
  const adminDefault = useMemo(() => getAdminDefaultTheme(adminSettings), [adminSettings]);

  const resolve = useCallback((): ThemeId => {
    const stored = readStoredTheme(username);
    if (stored) return stored;
    const remote = readRemoteTheme(username, adminSettings);
    if (remote) return remote;
    return adminDefault;
  }, [username, adminSettings, adminDefault]);

  const [theme, setThemeState] = useState<ThemeId>(resolve);

  // A member who switches account (or whose admin default loads late) gets the
  // theme that belongs to that account, not the previous one.
  const usernameRef = useRef(username);
  useEffect(() => {
    if (usernameRef.current !== username) {
      usernameRef.current = username;
      setThemeState(resolve());
    }
  }, [username, resolve]);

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

  const setTheme = useCallback(
    (next: ThemeId) => {
      setThemeState(next);
      storeTheme(username, next);
      // Best effort: the per-account settings doc, so the choice follows the
      // member to another device. A failed write must never block the switch.
      const settingId = getUserThemeSettingIdForUsername(username);
      saveAdminSettingDoc({ id: settingId, theme: next, updatedAt: new Date().toISOString() })
        .catch((err) => console.debug('Theme preference not saved to the account:', err?.message || err));
    },
    [username],
  );

  return { theme, setTheme, adminDefault };
}
