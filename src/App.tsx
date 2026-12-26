import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';

// Initial unauthenticated login shell (eager)
import { Login } from './components/Login';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IdleWarning } from './components/IdleWarning';
import { useIdleLogout } from './hooks/useIdleLogout';
import { useMobileKeyboard } from './hooks/useMobileKeyboard';
import { useLang } from './lib/lang';

import { UserAccount, AdminSetting } from './types';
import {
  subscribeToUserAccounts,
  subscribeToAdminSettings,
  logActivity
} from './lib/syncService';
import { apiSession, authFetch, clearAuthToken, LoginResponse, setAuthToken } from './lib/authClient';
import { signInFirebase, signOutFirebase } from './lib/firebase';
import { subscribeToFirestoreOwnUserAccount, subscribeToFirestorePublicSettings } from './lib/firebaseService';

// Resilient dynamic import helper with automatic retry and stale-chunk recovery
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T } | { [key: string]: any }>,
  componentName?: string,
  retries = 3,
  interval = 800
): React.LazyExoticComponent<T> {
  return lazy(() => {
    return new Promise<{ default: T }>((resolve, reject) => {
      const attempt = (remaining: number) => {
        factory()
          .then((module: any) => {
            if (module && module.default) {
              resolve({ default: module.default });
            } else if (componentName && module && module[componentName]) {
              resolve({ default: module[componentName] });
            } else if (module) {
              const namedExport = Object.values(module).find((exp) => typeof exp === 'function') as T;
              if (namedExport) {
                resolve({ default: namedExport });
              } else {
                resolve({ default: module as unknown as T });
              }
            } else {
              reject(new Error(`Failed to resolve component export from module.`));
            }
          })
          .catch((error) => {
            console.warn(`[DynamicImport] Retry ${retries - remaining + 1}/${retries} for ${componentName || 'component'}:`, error);
            if (remaining > 0) {
              setTimeout(() => attempt(remaining - 1), interval);
            } else {
              const isChunkOrFetchError =
                error?.message?.includes('dynamically imported module') ||
                error?.message?.includes('Failed to fetch') ||
                error?.name === 'ChunkLoadError' ||
                error?.name === 'TypeError';

              const sessionKey = 'app_chunk_retry_key';
              const hasAutoReloaded = sessionStorage.getItem(sessionKey);
              if (isChunkOrFetchError && !hasAutoReloaded) {
                sessionStorage.setItem(sessionKey, Date.now().toString());
                window.location.reload();
                return;
              }
              sessionStorage.removeItem(sessionKey);
              reject(error);
            }
          });
      };
      attempt(retries);
    });
  });
}

const GymApp = lazyWithRetry(() => import('./components/gym/GymApp'), 'GymApp');
const AdminPanel = lazyWithRetry(() => import('./components/AdminPanel'), 'AdminPanel');

const ViewLoadingFallback = () => {
  const { t } = useLang();
  return (
  <div className="min-h-screen bg-black flex items-center justify-center text-white">
    <div className="flex flex-col items-center gap-3">
      <div className="w-8 h-8 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
      <span className="text-xs text-neutral-400 font-sans tracking-wide">{t('app.loading')}</span>
    </div>
  </div>
  );
};

export default function App() {
  const { t } = useLang();
  // Auth states
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  // A saved session is verified on the server, which takes a moment. Until it answers,
  // a returning member must not be shown the login form (it used to flash for ~1.2s
  // before the dashboard appeared). Signed-out visitors skip the wait entirely.
  const [sessionChecked, setSessionChecked] = useState(
    () => localStorage.getItem('love_app_is_logged_in') !== 'true'
  );
  const [currentUser, setCurrentUser] = useState('');
  const [logoutMessage, setLogoutMessage] = useState<string | null>(null);

  // Data — hydrated from Firestore + Supabase via the realtime subscriptions below.
  const [userAccounts, setUserAccounts] = useState<UserAccount[]>([]);
  const [adminSettings, setAdminSettings] = useState<AdminSetting[]>([]);

  // Dynamic favicon & document title
  useEffect(() => {
    const faviconDoc = adminSettings.find(s => s.id === 'websiteFavicon');
    const faviconUrl = faviconDoc?.favicon || "data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🏋️</text></svg>";
    document.querySelectorAll("link[rel='icon'], link[rel='shortcut icon']").forEach(el => el.remove());
    const linkIcon = document.createElement('link');
    linkIcon.rel = 'icon';
    linkIcon.href = faviconUrl;
    document.head.appendChild(linkIcon);
    const linkShortcut = document.createElement('link');
    linkShortcut.rel = 'shortcut icon';
    linkShortcut.href = faviconUrl;
    document.head.appendChild(linkShortcut);
  }, [adminSettings]);

  useEffect(() => {
    // The server writes the admin's SEO title into the page head, so the tab keeps
    // the same title search engines and chat previews see.
    const seoTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
    document.title = seoTitle || 'Gym Workout';
  }, []);

  const [authEpoch, setAuthEpoch] = useState(0);

  // The role decides which settings document the app may read: admins get
  // adminSettings, members get publicSettings. Kept here so the subscription effect
  // can branch on it. Nothing reads it yet.
  const [userRole, setUserRole] = useState<'admin' | 'user' | ''>(() => {
    const saved = localStorage.getItem('love_app_role');
    return saved === 'admin' ? 'admin' : saved === 'user' ? 'user' : '';
  });
  // Members read only their own account document, and it cannot be derived from the
  // username, so the server tells us its id.
  const [userDocId, setUserDocId] = useState<string>(() => localStorage.getItem('love_app_account_doc_id') || '');

  // Session restore: the server validates the signed token (nothing is trusted from localStorage alone).
  useEffect(() => {
    const checkSession = async () => {
      const savedLogin = localStorage.getItem('love_app_is_logged_in');
      if (savedLogin !== 'true') {
        setSessionChecked(true);
        return;
      }

      const res = await apiSession();
      if (res.success && res.username && res.token) {
        setAuthToken(res.token);
        localStorage.setItem('love_app_username', res.username);
        const restoredRole = res.role === 'admin' ? 'admin' : 'user';
        localStorage.setItem('love_app_role', restoredRole);
        setUserRole(restoredRole);
        if (res.accountDocId) {
          localStorage.setItem('love_app_account_doc_id', res.accountDocId);
          setUserDocId(res.accountDocId);
        }
        await signInFirebase(res.firebaseToken);
        setIsLoggedIn(true);
        setCurrentUser(res.username);
        setAuthEpoch((n) => n + 1);
        setSessionChecked(true);
        return;
      }

      // Server unreachable: keep the saved session instead of logging people out on a network blip.
      if (res.error === 'Could not reach the server.') {
        const saved = localStorage.getItem('love_app_username');
        if (saved) {
          setIsLoggedIn(true);
          setCurrentUser(saved);
        }
        setSessionChecked(true);
        return;
      }

      setIsLoggedIn(false);
      setCurrentUser('');
      clearAuthToken();
      localStorage.removeItem('love_app_is_logged_in');
      localStorage.removeItem('love_app_username');
      localStorage.removeItem('love_app_role');
      setUserRole('');
      setLogoutMessage(t('app.sessionExpired'));
      setSessionChecked(true);
    };
    checkSession();

    const onExpired = () => {
      setIsLoggedIn(false);
      setCurrentUser('');
      clearAuthToken();
      localStorage.removeItem('love_app_is_logged_in');
      localStorage.removeItem('love_app_username');
      void signOutFirebase();
      setLogoutMessage(t('app.sessionExpired'));
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  /**
   * The admin roster comes from the server, not from a subscription, so a write the panel makes
   * has to ask for it again: creating or deleting an account used to leave the old list on
   * screen until a full page reload.
   */
  const refreshUserAccounts = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/account-list');
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.accounts)) {
        setUserAccounts(data.accounts as UserAccount[]);
      }
    } catch {
      // keep whatever is already loaded
    }
  }, []);

  // Live data subscriptions. They restart after login so they run with the signed-in Firebase session.
  useEffect(() => {
    let unsubUserAccounts = () => {};
    let unsubAdminSettings = () => {};

    // Nothing to subscribe to before sign-in: the rules answer a signed-out visitor with
    // "Missing or insufficient permissions", so these two reads only produced console
    // errors and two failed round trips on every visit to the login screen.
    if (!isLoggedIn) {
      setUserAccounts([]);
      return;
    }

    const timer = setTimeout(() => {
      if (userRole === 'admin') {
        // The published rules let a session read only its own account document, so the
        // panel cannot build the member list from a collection subscription. The server
        // returns the full list after checking the admin claim.
        unsubAdminSettings = subscribeToAdminSettings((data) => setAdminSettings(data));
        void refreshUserAccounts();
        return;
      }
      // Members: their own account document, and the public settings mirror. Neither
      // carries a password hash, a 2FA secret or the bot token.
      unsubUserAccounts = subscribeToFirestoreOwnUserAccount(userDocId, (account) => {
        setUserAccounts(account ? [account] : []);
      });
      // The public mirror is the only settings document a member may read. The old
      // fallback to the full adminSettings document is gone: under the published rules
      // that read is denied, so it only produced a permission error on every load.
      unsubAdminSettings = subscribeToFirestorePublicSettings((publicSettings) => {
        setAdminSettings(
          publicSettings ? [{ id: 'app', ...(publicSettings as any) } as AdminSetting] : []
        );
      });
    }, 50);

    return () => {
      clearTimeout(timer);
      unsubUserAccounts();
      unsubAdminSettings();
    };
  }, [authEpoch, isLoggedIn, userRole, userDocId, refreshUserAccounts]);

  const handleLoginSuccess = async (username: string, session?: LoginResponse) => {
    setLogoutMessage(null);
    if (session?.token) setAuthToken(session.token);
    localStorage.setItem('love_app_is_logged_in', 'true');
    localStorage.setItem('love_app_username', username);
    const signedInRole = session?.role === 'admin' ? 'admin' : 'user';
    localStorage.setItem('love_app_role', signedInRole);
    setUserRole(signedInRole);
    if (session?.accountDocId) {
      localStorage.setItem('love_app_account_doc_id', session.accountDocId);
      setUserDocId(session.accountDocId);
    }
    await signInFirebase(session?.firebaseToken);
    setIsLoggedIn(true);
    setCurrentUser(username);
    setAuthEpoch((n) => n + 1);
    // The sign-in entry is written by the server (server/authService.ts) so it carries the
    // address the sign-in came from. Writing one here too would double every login row.
  };

  const handleLogout = () => {
    const userBeforeLogout = currentUser;
    setIsLoggedIn(false);
    setCurrentUser('');
    clearAuthToken();
    localStorage.removeItem('love_app_is_logged_in');
    localStorage.removeItem('love_app_username');
    localStorage.removeItem('love_app_role');
    localStorage.removeItem('love_app_account_doc_id');
    setUserRole('');
    setUserDocId('');
    if (userBeforeLogout) {
      logActivity(userBeforeLogout, 'logout', 'Logged out of the gym website.').finally(() => {
        void signOutFirebase();
      });
    } else {
      void signOutFirebase();
    }
  };

  const handleUsernameChanged = async (newUsername: string) => {
    const cleanNew = (newUsername || '').trim();
    if (!cleanNew) return;
    const prevUser = currentUser;
    setCurrentUser(cleanNew);
    // The token is tied to the account id; the server re-issues it for the new username.
    const res = await apiSession(cleanNew);
    if (res.success && res.token) setAuthToken(res.token);
    localStorage.setItem('love_app_is_logged_in', 'true');
    localStorage.setItem('love_app_username', cleanNew);
    if (prevUser && prevUser.toLowerCase() !== cleanNew.toLowerCase()) {
      logActivity(cleanNew, 'username_updated', `Changed login username from "${prevUser}" to "${cleanNew}".`).catch(() => {});
    }
  };

  // Auto-logout reads the same security settings the panel writes: admins from adminSettings,
  // members from the publicSettings mirror. Change the value in the panel and this follows it.
  const securityDoc =
    adminSettings.find((s) => s.id === 'securityConfig') || adminSettings.find((s) => s.id === 'app');
  const autoLogoutEnabled = Boolean((securityDoc as any)?.autoLogoutEnabled);
  const autoLogoutMinutes = Number((securityDoc as any)?.autoLogoutMinutes) || 0;

  const handleIdleExpire = () => {
    const userBeforeIdleLogout = currentUser;
    const minutesLabel = `${autoLogoutMinutes} minute${autoLogoutMinutes === 1 ? '' : 's'}`;
    // Same path LOCK PANEL uses: clear the token, the stored session and the Firebase session.
    handleLogout();
    setLogoutMessage(`You were signed out automatically after ${minutesLabel} with no activity.`);
    if (userBeforeIdleLogout) {
      logActivity(
        userBeforeIdleLogout,
        'auto_logout',
        `Signed out automatically after ${minutesLabel} of inactivity.`
      ).catch(() => {});
    }
  };

  const { secondsLeft: idleSecondsLeft, staySignedIn } = useIdleLogout({
    enabled: isLoggedIn && autoLogoutEnabled && autoLogoutMinutes > 0,
    minutes: autoLogoutMinutes,
    onExpire: handleIdleExpire,
  });

  // Keeps the field being typed in visible above the phone keyboard, on every screen.
  useMobileKeyboard();

  // Which screen a signed-in person gets is decided by matching their username against the
  // admin list, and that list is a settings document that arrives after sign-in. The server
  // already made the same call when it issued the session (it reads the same two lists), so
  // an admin's first frame must not be answered with "not an admin": it used to render the
  // member app for as long as the settings took to load, then swap to the panel.
  const adminIdentityLoaded = adminSettings.some(
    (s) => s.id === 'adminAccounts' || s.id === 'credentials'
  );
  const [adminIdentityWaitOver, setAdminIdentityWaitOver] = useState(false);
  useEffect(() => {
    if (!isLoggedIn || userRole !== 'admin' || adminIdentityLoaded) {
      setAdminIdentityWaitOver(false);
      return;
    }
    // A settings read that never lands must not strand the panel behind a spinner: after
    // this the previous answer stands and the member app renders as it did before.
    const timer = setTimeout(() => setAdminIdentityWaitOver(true), 6000);
    return () => clearTimeout(timer);
  }, [isLoggedIn, userRole, adminIdentityLoaded]);

  if (!isLoggedIn) {
    if (!sessionChecked) return <ViewLoadingFallback />;
    return <Login onLoginSuccess={handleLoginSuccess} userAccounts={userAccounts} adminSettings={adminSettings} logoutMessage={logoutMessage} />;
  }

  // An admin's session says admin before the settings that name the admins have loaded.
  // Nothing renders in that window: the member app would be a screen we are about to leave.
  if (userRole === 'admin' && !adminIdentityLoaded && !adminIdentityWaitOver) {
    return <ViewLoadingFallback />;
  }

  // Intercept and render AdminPanel if the user matches any admin username from the database
  const adminAccountsDoc = adminSettings.find(s => s.id === 'adminAccounts');
  const adminAccounts = adminAccountsDoc?.adminAccounts || [];
  const adminCreds = adminSettings.find(s => s.id === 'credentials');
  const currentCleanUser = (currentUser || '').toLowerCase().trim();

  const isAdmin =
    adminAccounts.some(a => a.username.toLowerCase().trim() === currentCleanUser) ||
    (adminCreds?.username && adminCreds.username.toLowerCase().trim() === currentCleanUser);

  if (isAdmin) {
    return (
      <>
        <ErrorBoundary fallbackTitle="Admin Panel Error">
          <Suspense fallback={<ViewLoadingFallback />}>
            <AdminPanel
              userAccounts={userAccounts}
              adminSettings={adminSettings}
              onLogout={handleLogout}
              onUsernameChanged={handleUsernameChanged}
              onRosterChanged={refreshUserAccounts}
            />
          </Suspense>
        </ErrorBoundary>
        {idleSecondsLeft !== null && (
          <IdleWarning secondsLeft={idleSecondsLeft} minutes={autoLogoutMinutes} onStay={staySignedIn} />
        )}
      </>
    );
  }

  return (
    <>
      <ErrorBoundary fallbackTitle="Training App Error">
        <Suspense fallback={<ViewLoadingFallback />}>
          <GymApp
            currentUser={currentUser}
            userAccounts={userAccounts}
            adminSettings={adminSettings}
            onLogout={handleLogout}
            onUsernameChanged={handleUsernameChanged}
          />
        </Suspense>
      </ErrorBoundary>
      {idleSecondsLeft !== null && (
        <IdleWarning secondsLeft={idleSecondsLeft} minutes={autoLogoutMinutes} onStay={staySignedIn} />
      )}
    </>
  );
}
