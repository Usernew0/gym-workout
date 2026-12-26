/**
 * One copy of the package config, shared by the two screens that edit it.
 *
 * Packages and User accounts both write the same document: the packages, who is on which
 * one, their dates and their exceptions all live in one config, and the server replaces
 * the whole array on save. Two panels each holding their own copy of that document means
 * the second save silently undoes the first one's work — on a screen whose whole job is
 * saying who gets what. So there is one draft here, and both screens read and write it.
 *
 * The read is lazy: nothing is fetched until a section that needs the config mounts, which
 * keeps a visit to an unrelated section free of the request.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { EntitlementConfig, emptyEntitlementConfig } from '../../lib/entitlements';
import {
  deleteAdminAuditEntry,
  loadAdminEntitlementConfig,
  loadAdminEntitlementReview,
  postAdminSubscriptionAction,
  saveAdminEntitlementConfig,
} from '../../lib/entitlementsClient';
import type { AuditEntry } from '../../lib/entitlementReview';
import type { SubscriptionAction } from '../../lib/subscriptionLedger';
import { useLang } from '../../lib/lang';

export interface StoreStatus {
  kind: 'ok' | 'error';
  text: string;
}

interface EntitlementStoreValue {
  /** What the server last said. The draft starts from it and a save replaces it. */
  config: EntitlementConfig;
  /** What the admin is editing, on either screen. */
  draft: EntitlementConfig;
  setDraft: React.Dispatch<React.SetStateAction<EntitlementConfig>>;
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  /** The server answered but could not read the stored config: the editor is closed. */
  degraded: boolean;
  loadError: string | null;
  status: StoreStatus | null;
  savedAt: string | null;
  /** Reads the config if it has not been read yet. Cheap to call on every mount. */
  ensureLoaded: () => void;
  reload: () => void;
  discard: () => void;
  save: () => void;
  runSubscription: (
    username: string,
    action: SubscriptionAction,
    options?: { months?: number; reason?: string }
  ) => Promise<void>;
  busyUser: string | null;
  reviewLog: AuditEntry[];
  reviewLoading: boolean;
  reviewError: string | null;
  refreshReview: () => void;
  removeAuditLine: (id: string) => Promise<void>;
  deletingLogId: string | null;
}

const EntitlementStoreContext = createContext<EntitlementStoreValue | null>(null);

export const EntitlementStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { lang } = useLang();
  const [config, setConfig] = useState<EntitlementConfig>(emptyEntitlementConfig());
  const [draft, setDraft] = useState<EntitlementConfig>(emptyEntitlementConfig());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<StoreStatus | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [reviewLog, setReviewLog] = useState<AuditEntry[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);
  /** Set the first time a section asks for the config, so the read happens once. */
  const requested = useRef(false);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(config), [draft, config]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const result = await loadAdminEntitlementConfig();
    if (result.success && result.config) {
      setConfig(result.config);
      setDraft(result.config);
      setDegraded(Boolean(result.degraded));
      setStatus(null);
    } else {
      setLoadError(result.error || 'Could not load the package config');
      setDegraded(false);
    }
    setLoading(false);
  }, []);

  const ensureLoaded = useCallback(() => {
    if (requested.current) return;
    requested.current = true;
    void load();
  }, [load]);

  const reload = useCallback(() => {
    requested.current = true;
    void load();
  }, [load]);

  const refreshReview = useCallback(() => {
    setReviewLoading(true);
    setReviewError(null);
    void loadAdminEntitlementReview().then((result) => {
      if (result.success) {
        if (result.log) setReviewLog(result.log);
        if (result.config) {
          setConfig(result.config);
          setDraft(result.config);
        }
      } else {
        setReviewError(result.error || 'Could not read the review');
      }
      setReviewLoading(false);
    });
  }, []);

  const discard = useCallback(() => {
    setDraft(config);
  }, [config]);

  // An unsaved edit is lost by a refresh, and the two screens that edit the config are not
  // always the one with the save button on screen. The browser asks before throwing it away.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useCallback(() => {
    setSaving(true);
    setStatus(null);
    void saveAdminEntitlementConfig({ ...draft, version: (draft.version || 0) + 1 }).then((result) => {
      setSaving(false);
      if (result.success && result.config) {
        setConfig(result.config);
        setDraft(result.config);
        const time = new Date().toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
          hour: '2-digit',
          minute: '2-digit',
        });
        setSavedAt(time);
        setStatus({
          kind: 'ok',
          text:
            lang === 'ar'
              ? `اتحفظت الساعة ${time}. التطبيق والبوت بياخدوا التعديل من غير إعادة تشغيل.`
              : `Saved at ${time}. The app and the bot pick it up without a restart.`,
        });
        // The save writes an audit line, so the review list is one line out of date.
        refreshReview();
      } else {
        setStatus({
          kind: 'error',
          text: (lang === 'ar' ? 'ماتحفظتش: ' : 'Not saved: ') + (result.error || 'unknown error'),
        });
      }
    });
  }, [draft, lang, refreshReview]);

  const runSubscription = useCallback(
    async (username: string, action: SubscriptionAction, options?: { months?: number; reason?: string }) => {
      setBusyUser(username);
      setStatus(null);
      const result = await postAdminSubscriptionAction(username, action, options);
      setBusyUser(null);
      if (result.success && result.config) {
        setConfig(result.config);
        setDraft(result.config);
        setStatus({
          kind: 'ok',
          text:
            lang === 'ar'
              ? 'اتعمل. الاشتراك اتحدّث والسجل فيه سطر جديد.'
              : 'Done. The subscription is updated and the history has a new line.',
        });
        refreshReview();
      } else {
        setStatus({
          kind: 'error',
          text: (lang === 'ar' ? 'ماتعملش: ' : 'Not done: ') + (result.error || 'unknown error'),
        });
      }
    },
    [lang, refreshReview]
  );

  const removeAuditLine = useCallback(async (id: string) => {
    setDeletingLogId(id);
    setReviewError(null);
    const result = await deleteAdminAuditEntry(id);
    setDeletingLogId(null);
    if (result.success) {
      setReviewLoading(true);
      void loadAdminEntitlementReview().then((next) => {
        if (next.success && next.log) setReviewLog(next.log);
        setReviewLoading(false);
      });
    } else {
      setReviewError(result.error || 'Could not remove that line');
    }
  }, []);

  const value: EntitlementStoreValue = {
    config,
    draft,
    setDraft,
    dirty,
    loading,
    saving,
    degraded,
    loadError,
    status,
    savedAt,
    ensureLoaded,
    reload,
    discard,
    save,
    runSubscription,
    busyUser,
    reviewLog,
    reviewLoading,
    reviewError,
    refreshReview,
    removeAuditLine,
    deletingLogId,
  };

  return <EntitlementStoreContext.Provider value={value}>{children}</EntitlementStoreContext.Provider>;
};

export function useEntitlementStore(): EntitlementStoreValue {
  const store = useContext(EntitlementStoreContext);
  if (!store) throw new Error('useEntitlementStore must be used inside EntitlementStoreProvider');
  return store;
}

/** For a section that needs the config as soon as it is mounted. */
export function useEnsureEntitlements(): EntitlementStoreValue {
  const store = useEntitlementStore();
  const { ensureLoaded } = store;
  useEffect(() => {
    ensureLoaded();
  }, [ensureLoaded]);
  return store;
}
