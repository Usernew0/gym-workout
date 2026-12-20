/**
 * Admin panel section wrapper for packages: the section header, the package editor, and
 * the read-only change history.
 *
 * The config itself is not owned here any more. Packages and User accounts edit the same
 * document, so the draft lives in `entitlementStore` and both screens read and write that
 * one copy. What is left here is the chrome and the two panels that belong to packages.
 */
import React, { useEffect } from 'react';
import { AlertCircle, Crown, Loader2, RefreshCw } from 'lucide-react';
import { useLang } from '../../lib/lang';
import { EntitlementPackagesPanel, PackageMember } from './EntitlementPackagesPanel';
import { EntitlementReviewPanel } from './EntitlementReviewPanel';
import { useEnsureEntitlements } from './entitlementStore';

export interface AdminPackagesSectionProps {
  members: PackageMember[];
}

export const AdminPackagesSection: React.FC<AdminPackagesSectionProps> = ({ members }) => {
  const { lang } = useLang();
  const store = useEnsureEntitlements();
  const { config, loading, saving, degraded, loadError, status, savedAt, reload, save, reviewLog, reviewLoading, reviewError, removeAuditLine, deletingLogId, ensureLoaded } =
    store;

  // The review log is a second, read-only read: it lives in the activity trail, not in the
  // config, so a log that cannot be read never blocks the panel from showing the packages.
  useEffect(() => {
    ensureLoaded();
  }, [ensureLoaded]);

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
                ? 'الباقة بتحدد العضو يقدر يستخدم إيه. مين على إيه بقى في «حسابات الأعضاء».'
                : 'A package decides what a member can use. Who is on which one lives in User accounts.'}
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
          onClick={() => reload()}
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
            onClick={() => reload()}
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
            onClick={() => reload()}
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
          onSave={() => save()}
        />
      )}

      {!degraded && !loadError && (
        <div className="mt-6 border-t border-white/10 pt-5">
          <EntitlementReviewPanel
            config={config}
            log={reviewLog}
            members={members}
            lang={lang}
            loading={reviewLoading}
            error={reviewError}
            onDeleteLogEntry={(id) => void removeAuditLine(id)}
            deletingId={deletingLogId}
          />
        </div>
      )}
    </div>
  );
};

export default AdminPackagesSection;
