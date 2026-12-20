/**
 * Admin panel section wrapper: loads the package config from the server, hands it
 * to the presentational panel, and saves it back through the same API.
 *
 * All reads and writes go through the server (`/api/admin/entitlements`), never
 * through a client Firestore write, so the config cannot be edited by anything
 * holding only a member session.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Crown, Loader2, RefreshCw } from 'lucide-react';
import { useLang } from '../../lib/lang';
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
import { EntitlementPackagesPanel, PackageMember } from './EntitlementPackagesPanel';
import { EntitlementReviewPanel } from './EntitlementReviewPanel';
import { SubscriptionLedgerPanel } from './SubscriptionLedgerPanel';

export interface AdminPackagesSectionProps {
  members: PackageMember[];
}

export const AdminPackagesSection: React.FC<AdminPackagesSectionProps> = ({ members }) => {
  const { lang } = useLang();
  const [config, setConfig] = useState<EntitlementConfig>(emptyEntitlementConfig());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  /**
   * The server answered, but it could not read the stored config. The config it sent is
   * an empty stand-in, not the truth: rendering it as "no packages yet" would invite a
   * save that writes that emptiness over the real thing. So this state blocks the editor
   * instead of pretending.
   */
  const [degraded, setDegraded] = useState(false);
  const [reviewLog, setReviewLog] = useState<AuditEntry[]>([]);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewLoading, setReviewLoading] = useState(true);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  /** When the last save landed, so the panel can say it instead of "saved" forever. */
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [subStatus, setSubStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  /** The history line whose delete is in flight. */
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const result = await loadAdminEntitlementConfig();
    if (result.success && result.config) {
      setConfig(result.config);
      setDegraded(Boolean(result.degraded));
      setStatus(null);
    } else {
      setLoadError(result.error || 'Could not load the package config');
      setDegraded(false);
    }
    setLoading(false);
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * The review is a second, read-only read: the change log lives in the activity trail,
   * not in the config. It is fetched separately so a log that cannot be read never
   * blocks the panel from showing the packages.
   */
  const loadReview = useCallback(async () => {
    setReviewLoading(true);
    setReviewError(null);
    const result = await loadAdminEntitlementReview();
    if (result.success) {
      if (result.log) setReviewLog(result.log);
      if (result.config) setConfig(result.config);
    } else {
      setReviewError(result.error || 'Could not read the review');
    }
    setReviewLoading(false);
  }, []);

  useEffect(() => {
    void loadReview();
  }, [loadReview]);

  const handleSave = async (next: EntitlementConfig) => {
    setSaving(true);
    setStatus(null);
    const result = await saveAdminEntitlementConfig(next);
    setSaving(false);
    if (result.success && result.config) {
      setConfig(result.config);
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
    } else {
      setStatus({
        kind: 'error',
        text:
          (lang === 'ar' ? 'ماتحفظتش: ' : 'Not saved: ') + (result.error || 'unknown error'),
      });
    }
  };

  /**
   * One subscription action. The server answers with the whole saved config, and that
   * is what the panel renders next: the screen never assumes its own write landed. The
   * history is re-read afterwards because the action just added a line to it.
   */
  const handleSubscription = async (
    username: string,
    action: SubscriptionAction,
    options?: { months?: number; reason?: string }
  ) => {
    setBusyUser(username);
    setSubStatus(null);
    const result = await postAdminSubscriptionAction(username, action, options);
    setBusyUser(null);
    if (result.success && result.config) {
      setConfig(result.config);
      setSubStatus({
        kind: 'ok',
        text:
          lang === 'ar'
            ? 'اتعمل. الاشتراك اتحدّث والسجل فيه سطر جديد.'
            : 'Done. The subscription is updated and the history has a new line.',
      });
      void loadReview();
    } else {
      setSubStatus({
        kind: 'error',
        text:
          (lang === 'ar' ? 'ماتعملش: ' : 'Not done: ') + (result.error || 'unknown error'),
      });
    }
  };

  /**
   * Remove one line from the change history. The server is the one that decides who may
   * do it, and the list is re-read afterwards rather than removed locally, so the screen
   * never claims a deletion that did not land.
   */
  const handleDeleteLogEntry = async (id: string) => {
    setDeletingLogId(id);
    setReviewError(null);
    const result = await deleteAdminAuditEntry(id);
    setDeletingLogId(null);
    if (result.success) {
      void loadReview();
    } else {
      setReviewError(result.error || 'Could not remove that line');
    }
  };

  return (
    <div
      id="packages_section"
      className="bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-gradient-to-br from-amber-500/20 to-orange-500/20 border border-amber-500/30 rounded-2xl text-amber-300 shadow-inner">
            <Crown className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-serif font-bold text-white tracking-wide">
              {lang === 'ar' ? 'الباقات والصلاحيات' : 'Packages & entitlements'}
            </h2>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              {lang === 'ar'
                ? 'الباقة بتحدد العضو يقدر يستخدم إيه، ومين على كل باقة'
                : 'A package decides what a member can use, and who is on it'}
            </p>
          </div>
        </div>
        <span className="hidden sm:inline text-[10px] text-neutral-500 me-1">
          {savedAt
            ? lang === 'ar'
              ? `آخر حفظ ${savedAt}`
              : `Last saved ${savedAt}`
            : lang === 'ar'
              ? 'لسه متحفظش من هنا'
              : 'Not saved from here yet'}
        </span>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || saving}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-neutral-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          {lang === 'ar' ? 'حدّث' : 'Reload'}
        </button>
      </div>

      {loading ? (
        <div data-testid="packages-loading" className="space-y-2" aria-busy="true">
          <div className="flex items-center gap-2 text-[11px] text-neutral-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {lang === 'ar' ? 'بيقرا الباقات من السيرفر…' : 'Reading the packages from the server…'}
          </div>
          {[0, 1, 2].map((row) => (
            <div key={row} className="h-16 rounded-2xl border border-white/10 bg-white/[0.03] animate-pulse" />
          ))}
        </div>
      ) : loadError ? (
        <div
          data-testid="packages-load-error"
          className="flex flex-wrap items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200"
        >
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {lang === 'ar' ? 'مقدرتش أقرأ الإعدادات: ' : 'Could not read the config: '}
            {loadError}
            <span className="block text-[10px] text-red-300/80 mt-0.5">
              {lang === 'ar'
                ? 'الأعضاء على آخر إعداد متحفظ. مفيش حاجة اتغيرت بسبب المحاولة دي.'
                : 'Members stay on the last saved config. Nothing changed because of this attempt.'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="shrink-0 rounded-lg border border-red-400/40 px-2 py-1 text-[10px] font-bold text-red-100 hover:bg-red-500/20 cursor-pointer"
          >
            {lang === 'ar' ? 'جرّب تاني' : 'Try again'}
          </button>
        </div>
      ) : degraded ? (
        <div
          data-testid="packages-degraded"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-3 space-y-1.5"
        >
          <p className="text-[12px] font-bold text-amber-100">
            {lang === 'ar' ? 'مقدرتش أقرأ الباقات دلوقتي' : 'The packages could not be read just now'}
          </p>
          <p className="text-[11px] text-amber-100/80 leading-relaxed">
            {lang === 'ar'
              ? 'التخزين مارضاش يرد، فالشاشة مقفولة عشان ما نكتبش فوق الباقات الحقيقية بإعداد فاضي. الأعضاء على الوصول الكامل لحد ما القراءة ترجع، ومفيش حاجة اتغيرت.'
              : 'Storage did not answer, so the editor is closed rather than writing an empty config over the real one. Members stay on full access until the read works again, and nothing has changed.'}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-amber-400/40 px-2.5 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-500/20 cursor-pointer"
          >
            {lang === 'ar' ? 'جرّب تاني' : 'Try again'}
          </button>
        </div>
      ) : (
        <EntitlementPackagesPanel
          config={config}
          members={members}
          lang={lang}
          saving={saving}
          status={status}
          onSave={handleSave}
        />
      )}

      {!degraded && !loadError && (
      <>
      <div className="mt-6 border-t border-white/10 pt-5">
        <SubscriptionLedgerPanel
          config={config}
          members={members}
          log={reviewLog}
          lang={lang}
          busyUser={busyUser}
          status={subStatus}
          onAction={(username, action, options) => void handleSubscription(username, action, options)}
        />
      </div>

      <div className="mt-6 border-t border-white/10 pt-5">
        <EntitlementReviewPanel
          config={config}
          log={reviewLog}
          members={members}
          lang={lang}
          loading={reviewLoading}
          error={reviewError}
          onDeleteLogEntry={(id) => void handleDeleteLogEntry(id)}
          deletingId={deletingLogId}
        />
      </div>
      </>
      )}
    </div>
  );
};

export default AdminPackagesSection;
