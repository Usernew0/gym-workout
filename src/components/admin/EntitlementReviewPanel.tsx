/**
 * Admin panel: the read-only review.
 *
 * Three questions, and nothing that writes:
 *   - who runs out when (soonest first), including the ones that already ran out
 *   - what an admin changed for a member, when, and what it was before
 *   - what one member's package actually resolves to right now, surface by surface
 *
 * The preview calls the same resolver the member's screens and the bot call, with the
 * same clock, and names the layer that answered (an exception, the package, the default
 * package, or the global veto). That is the whole point of it: a preview that could
 * disagree with the member's own answer would be worse than no preview.
 *
 * There is deliberately no save button, no toggle and no input that writes. Changing a
 * package stays in the Packages tab, where the server validates it.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  Eye,
  History,
  Lock,
  ShieldOff,
  Trash2,
  UserCog,
} from 'lucide-react';
import { EntitlementConfig, EntitlementSource } from '../../lib/entitlements';
import {
  AuditEntry,
  buildAuditRows,
  buildExpiringRows,
  buildOverrideRows,
  previewCandidates,
  previewMember,
} from '../../lib/entitlementReview';
import type { EntitlementsLang, PackageMember } from './EntitlementPackagesPanel';
import { readableDate } from './formatDate';
import { rowTime } from '../../lib/activityText';

export interface EntitlementReviewPanelProps {
  config: EntitlementConfig;
  log: AuditEntry[];
  members?: PackageMember[];
  lang: EntitlementsLang;
  /** Fixed clock for the proof and the fixtures; the panel passes nothing. */
  now?: Date;
  loading?: boolean;
  error?: string | null;
  /** Removes one line from the change history. The server decides who may do it. */
  onDeleteLogEntry?: (id: string) => void;
  /** The line whose delete is in flight, so its button cannot be pressed twice. */
  deletingId?: string | null;
}

const t = (lang: EntitlementsLang, en: string, ar: string) => (lang === 'ar' ? ar : en);

/** The feature a veto names, in words: the preview used to print the internal key. */
const FEATURE_WORDS: Record<string, { en: string; ar: string }> = {
  charts: { en: 'progress charts', ar: 'رسوم التقدم' },
  themes: { en: 'themes', ar: 'الثيمات' },
  bot: { en: 'the Telegram bot', ar: 'بوت تليجرام' },
  anatomy: { en: 'the body map', ar: 'خريطة الجسم' },
  reference: { en: 'the exercise reference', ar: 'مرجع التمارين' },
};

const SOURCE_LABELS: Record<EntitlementSource, { en: string; ar: string }> = {
  package: { en: 'from the package', ar: 'من الباقة' },
  override: { en: 'from an exception', ar: 'من استثناء' },
  default: { en: 'from the default package', ar: 'من الباقة الافتراضية' },
  global: { en: 'closed for everyone', ar: 'مقفول للكل' },
};

const dayText = (lang: EntitlementsLang, days: number): string => {
  if (days === 0) return t(lang, 'today', 'النهاردة');
  if (days === 1) return t(lang, 'tomorrow', 'بكرة');
  if (days < 0) {
    const n = Math.abs(days);
    return t(lang, `${n} day${n === 1 ? '' : 's'} ago`, `من ${n} يوم`);
  }
  return t(lang, `in ${days} days`, `بعد ${days} يوم`);
};

const dateText = (iso: string | null, lang: EntitlementsLang = 'ar'): string =>
  iso ? readableDate(iso, lang) : '—';

const StateBadge: React.FC<{ state: string; lang: EntitlementsLang }> = ({ state, lang }) => {
  const map: Record<string, { en: string; ar: string; className: string }> = {
    expired: { en: 'ran out', ar: 'خلصت', className: 'border-rose-500/40 bg-rose-500/10 text-rose-200' },
    today: { en: 'ends today', ar: 'بتخلص النهاردة', className: 'border-amber-500/40 bg-amber-500/10 text-amber-200' },
    soon: { en: 'running out', ar: 'قربت تخلص', className: 'border-amber-500/30 bg-amber-500/5 text-amber-200/90' },
    later: { en: 'active', ar: 'شغالة', className: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200/90' },
  };
  const entry = map[state] || map.later;
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${entry.className}`}>
      {t(lang, entry.en, entry.ar)}
    </span>
  );
};

const SectionHeader: React.FC<{ icon: React.ReactNode; title: string; hint: string }> = ({ icon, title, hint }) => (
  <div className="flex items-start gap-2.5">
    <span className="mt-0.5 text-amber-400">{icon}</span>
    <div>
      <h3 className="text-[13px] font-bold text-white">{title}</h3>
      <p className="text-[11px] leading-relaxed text-neutral-400">{hint}</p>
    </div>
  </div>
);

const EmptyLine: React.FC<{ text: string; testId?: string }> = ({ text, testId }) => (
  <div
    data-testid={testId}
    className="rounded-xl border border-dashed border-white/10 bg-neutral-950/40 px-3 py-3 text-[11px] text-neutral-500"
  >
    {text}
  </div>
);

export const EntitlementReviewPanel: React.FC<EntitlementReviewPanelProps> = ({
  config,
  log,
  members = [],
  lang,
  now,
  loading = false,
  error = null,
  onDeleteLogEntry,
  deletingId = null,
}) => {
  const clock = useMemo(() => now || new Date(), [now]);
  const expiring = useMemo(() => buildExpiringRows(config, clock), [config, clock]);
  const overrides = useMemo(() => buildOverrideRows(config, clock), [config, clock]);
  // An exception stops for two reasons, and both put the row in the second list: the
  // subscription ended, or the exception's own date passed while the subscription runs.
  // Neither is worth hiding, because it is what an admin would re-grant.
  const liveOverrides = overrides.filter((row) => !row.expired && !row.overrideExpired);
  const stoppedOverrides = overrides.filter((row) => row.expired || row.overrideExpired);
  const audit = useMemo(() => buildAuditRows(log || []), [log]);
  const candidates = useMemo(
    () => previewCandidates(config, members.map((member) => member.username)),
    [config, members]
  );
  const [previewUser, setPreviewUser] = useState<string>('');
  /** The log starts folded: it is the part an admin opens to look, not the working surface. */
  const [openLog, setOpenLog] = useState(false);
  /** The line one click away from being removed, so a mis-tap cannot delete history. */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const selected = previewUser || candidates[0] || '';
  const preview = useMemo(
    () => (selected ? previewMember(config, selected, clock) : null),
    [config, selected, clock]
  );

  const displayName = (username: string) =>
    members.find((member) => member.username.toLowerCase() === username)?.displayName || username;

  return (
    <div className="space-y-4" data-testid="entitlement-review" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 px-3.5 py-3">
        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-amber-100/90">
          <Lock size={13} className="mt-0.5 shrink-0" />
          {t(
            lang,
            'Read-only. Nothing on this screen saves anything: no switch, no field, no button. Packages and exceptions are changed in the Packages tab, where the server validates them.',
            'شاشة قراءة بس. مفيش حاجة هنا بتتحفظ: مفيش مفتاح ولا خانة ولا زرار. الباقات والاستثناءات بتتغير من تبويب الباقات، والسيرفر هو اللي بيتحقق منها.'
          )}
        </p>
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-[11px] text-rose-200" data-testid="review-error">
          {error}
        </div>
      ) : null}

      {/* 1. Who runs out when */}
      <section className="rounded-2xl border border-white/10 bg-neutral-900/40 p-3.5 space-y-3" data-testid="review-expiring">
        <SectionHeader
          icon={<CalendarClock size={15} />}
          title={t(lang, 'Subscriptions running out', 'مين اشتراكه بيخلص')}
          hint={t(
            lang,
            'A reminder list, nothing else: every member with an end date, soonest first. No money moves here and nothing is charged. The date is the end of the package, and when it passes the member falls back to the fallback package. Their data stays.',
            'قايمة تنبيه وخلاص: كل عضو عنده تاريخ نهاية، الأقرب الأول. مفيش فلوس بتتحرك هنا ومفيش تحصيل. التاريخ ده آخر مدة الباقة، ولما يعدّي العضو بيرجع للباقة الاحتياطية. بياناته بتفضل زي ما هي.'
          )}
        />
        {loading ? (
          <EmptyLine text={t(lang, 'Reading…', 'بيقرأ…')} />
        ) : expiring.length === 0 ? (
          <EmptyLine
            testId="expiring-empty"
            text={t(
              lang,
              'No end dates are set, so no subscription is running out. A member with no end date stays on their package.',
              'مفيش تواريخ انتهاء متسجلة، فمفيش اشتراك بيخلص. العضو اللي من غير تاريخ انتهاء بيفضل على باقته.'
            )}
          />
        ) : (
          <div className="space-y-1.5">
            {expiring.map((row) => (
              <div
                key={row.username}
                data-testid={`expiring-${row.username}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-semibold text-white">
                    {displayName(row.username)}
                    <span className="ms-1.5 text-[10px] font-normal text-neutral-500">{row.username}</span>
                  </p>
                  <p className="text-[10px] text-neutral-400">
                    {t(lang, 'on', 'على')} {lang === 'ar' ? row.packageNameAr : row.packageNameEn}
                    {row.hasOverride
                      ? row.expired
                        ? ` · ${t(lang, 'its exception stopped with it', 'والاستثناء اتوقف معاها')}`
                        : ` · ${t(lang, 'with an exception', 'ومعاه استثناء')}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-end">
                    <p className="text-[11px] font-mono text-neutral-200">{dateText(row.expiresAt, lang)}</p>
                    <p className="text-[10px] text-neutral-500">{dayText(lang, row.daysLeft)}</p>
                  </div>
                  <StateBadge state={row.state} lang={lang} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. The override log. Collapsed by default: it is the part an admin reads on
          purpose, not the part he keeps open while working. */}
      <section className="rounded-2xl border border-white/10 bg-neutral-900/40 p-3.5 space-y-3" data-testid="review-overrides">
        <button
          type="button"
          data-testid="override-log-toggle"
          aria-expanded={openLog}
          onClick={() => setOpenLog((prev) => !prev)}
          className="w-full flex items-start justify-between gap-2 text-start cursor-pointer"
        >
          <span className="flex items-start gap-2.5">
            <span className="mt-0.5 text-amber-400"><UserCog size={15} /></span>
            <span>
              <span className="block text-[13px] font-bold text-white">
                {t(lang, 'Override log', 'سجل الاستثناءات')}
                <span className="ms-1.5 text-[10px] font-normal text-neutral-400">
                  {t(
                    lang,
                    `${liveOverrides.length} in force · ${audit.length} changes recorded`,
                    `${liveOverrides.length} ساري · ${audit.length} تغيير متسجل`
                  )}
                </span>
              </span>
              <span className="block text-[11px] leading-relaxed text-neutral-400">
                {t(
                  lang,
                  'Who has an exception today, and what an admin changed with the value before it.',
                  'مين عنده استثناء دلوقتي، وإيه اللي الأدمن غيّره والقيمة اللي كانت قبله.'
                )}
              </span>
            </span>
          </span>
          <span className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-neutral-300">
            {openLog ? t(lang, 'Collapse', 'اطوي') : t(lang, 'Open', 'افتح')}
            <ChevronDown className={`w-3 h-3 transition-transform ${openLog ? 'rotate-180' : ''}`} />
          </span>
        </button>

        {openLog && (
        <>
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
            {t(lang, 'Exceptions in force', 'الاستثناءات السارية')}
          </p>
          {liveOverrides.length === 0 ? (
            <EmptyLine
              testId="overrides-empty"
              text={t(
                lang,
                'Nobody has an exception in force: every member gets exactly what their package says.',
                'مفيش حد عنده استثناء ساري: كل عضو بياخد اللي باقته بتقوله بالحرف.'
              )}
            />
          ) : (
            liveOverrides.map((row) => (
              <div
                key={row.username}
                data-testid={`override-${row.username}`}
                className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-white">
                    {displayName(row.username)}
                    <span className="ms-1.5 text-[10px] font-normal text-neutral-500">{row.username}</span>
                    <span className="ms-2 text-[10px] font-normal text-neutral-400">
                      {t(lang, 'on', 'على')} {lang === 'ar' ? row.packageNameAr : row.packageNameEn}
                    </span>
                  </p>
                  <p className="text-[10px] text-neutral-500">
                    {row.updatedBy
                      ? t(lang, `set by ${row.updatedBy}`, `ظبطها ${row.updatedBy}`)
                      : t(lang, 'no author recorded', 'مفيش اسم مسجل')}
                    {row.updatedAt ? ` · ${dateText(row.updatedAt, lang)}` : ''}
                    {row.expiresAt ? ` · ${t(lang, 'ends', 'بتنتهي')} ${dateText(row.expiresAt, lang)}` : ''}
                    {row.overrideExpiresAt
                      ? ` · ${t(lang, 'exception ends', 'الاستثناء ينتهي')} ${dateText(row.overrideExpiresAt, lang)}`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {row.fields.map((field) => (
                    <span
                      key={field.key}
                      className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-neutral-200"
                    >
                      {t(lang, field.labelEn, field.labelAr)}: <span className="font-mono">{field.value}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {stoppedOverrides.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
              {t(lang, 'No longer in force', 'مبقاش ساري')}
            </p>
            {stoppedOverrides.map((row) => (
              <div
                key={row.username}
                data-testid={`override-stopped-${row.username}`}
                className="rounded-xl border border-white/10 bg-neutral-950/30 px-3 py-2 space-y-1 opacity-80"
              >
                <p className="text-[11px] text-neutral-300">
                  <bdi className="font-semibold text-white">{row.username}</bdi>
                  {' · '}
                  {row.overrideExpired && !row.expired
                    ? t(
                        lang,
                        'the exception reached its own end date, so the package applies as written',
                        'الاستثناء وصل لتاريخ انتهائه، فالباقة بتتطبق زي ما هي'
                      )
                    : t(
                        lang,
                        'the subscription ended, so this exception stopped applying',
                        'الاشتراك خلص، فالاستثناء ده مبقاش بيتطبق'
                      )}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {row.fields.map((field) => (
                    <span
                      key={field.key}
                      className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-neutral-400 line-through"
                    >
                      {t(lang, field.labelEn, field.labelAr)}: <span className="font-mono">{field.value}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
            <History size={11} /> {t(lang, 'What changed', 'اللي اتغير')}
          </p>
          {audit.length === 0 ? (
            <EmptyLine
              testId="audit-empty"
              text={t(
                lang,
                'No package change has been recorded yet. Every save from now on leaves one line per changed member.',
                'مفيش تغيير في الباقات اتسجل لسه. أي حفظ من دلوقتي بيسيب سطر لكل عضو اتغير.'
              )}
            />
          ) : (
            audit.map((row) => (
              <div
                key={row.id}
                data-testid={`audit-${row.id}`}
                className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2 space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                <p className="text-[10px] text-neutral-400">
                  <bdi className="font-semibold text-neutral-200">{row.actor}</bdi>
                  <span className="mx-1">→</span>
                  {row.member ? (
                    <bdi className="font-semibold text-neutral-200">{row.member}</bdi>
                  ) : (
                    <span>{t(lang, 'package list', 'قائمة الباقات')}</span>
                  )}
                  <span className="mx-1">·</span>
                  <bdi>{rowTime(row.at, lang)}</bdi>
                </p>
                {onDeleteLogEntry ? (
                  confirmDelete === row.id ? (
                    <span className="shrink-0 flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`audit-delete-confirm-${row.id}`}
                        disabled={deletingId === row.id}
                        onClick={() => { onDeleteLogEntry(row.id); setConfirmDelete(null); }}
                        className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer disabled:opacity-40"
                      >
                        {deletingId === row.id ? t(lang, 'Removing…', 'بيتمسح…') : t(lang, 'Remove', 'امسح')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-neutral-300 cursor-pointer"
                      >
                        {t(lang, 'Cancel', 'إلغاء')}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      data-testid={`audit-delete-${row.id}`}
                      disabled={deletingId === row.id}
                      onClick={() => setConfirmDelete(row.id)}
                      aria-label={t(lang, 'Remove this line', 'امسح السطر ده')}
                      className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 p-1 text-rose-200 hover:bg-rose-500/20 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )
                ) : null}
                </div>
                {row.changes.length === 0 ? (
                  <p className="text-[10px] text-neutral-500">{row.raw}</p>
                ) : (
                  <ul className="space-y-0.5">
                    {row.changes.map((change) => (
                      <li key={change.field} className="text-[10px] text-neutral-300">
                        <span className="text-neutral-400">{t(lang, change.labelEn, change.labelAr)}</span>
                        {': '}
                        <span className="font-mono text-rose-200/80 line-through">{change.before}</span>
                        {' → '}
                        <span className="font-mono text-emerald-200/90">{change.after}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>
        </>
        )}
      </section>

      {/* 3. Preview as member */}
      <section className="rounded-2xl border border-white/10 bg-neutral-900/40 p-3.5 space-y-3" data-testid="review-preview">
        <SectionHeader
          icon={<Eye size={15} />}
          title={t(lang, 'Preview as member', 'شوف زي العضو')}
          hint={t(
            lang,
            'The answer this member gets, from the same resolver their screens and the bot use. Choosing a member reads only.',
            'نفس الإجابة اللي العضو ده بياخدها، من نفس الحاسبة اللي شاشته والبوت بيستخدموها. اختيار العضو قراءة بس.'
          )}
        />

        {candidates.length === 0 ? (
          <EmptyLine text={t(lang, 'No members to preview yet.', 'مفيش أعضاء تشوفهم لسه.')} />
        ) : (
          <>
            <div className="flex items-center gap-2">
              <label className="text-[10px] text-neutral-400" htmlFor="preview-member">
                {t(lang, 'Member', 'العضو')}
              </label>
              <select
                id="preview-member"
                data-testid="preview-member-select"
                value={selected}
                onChange={(event) => setPreviewUser(event.target.value)}
                className="rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[11px] text-white outline-none focus:border-amber-500/50"
              >
                {candidates.map((name) => (
                  <option key={name} value={name}>
                    {displayName(name)} ({name})
                  </option>
                ))}
              </select>
            </div>

            {preview ? (
              <div className="rounded-xl border border-white/10 bg-neutral-950/60 p-3 space-y-2.5" data-testid="preview-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] font-bold text-white" data-testid="preview-package">
                    {lang === 'ar' ? preview.packageNameAr : preview.packageNameEn}
                  </p>
                  <span
                    data-testid="preview-source"
                    className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-200"
                  >
                    {t(lang, SOURCE_LABELS[preview.source].en, SOURCE_LABELS[preview.source].ar)}
                  </span>
                </div>

                <p className="text-[10px] text-neutral-400">
                  {preview.isLegacyDefault
                    ? t(lang, 'No package assigned: the built-in full package answers.', 'مفيش باقة متعينة: الباقة الكاملة المدمجة هي اللي بترد.')
                    : preview.expiresAt
                      ? `${t(lang, 'ends', 'بتنتهي')} ${dateText(preview.expiresAt, lang)} · ${dayText(lang, preview.daysLeft ?? 0)}`
                      : t(lang, 'no end date', 'من غير تاريخ انتهاء')}
                </p>

                {preview.expired ? (
                  <p
                    data-testid="preview-expired"
                    className="flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-[10px] text-rose-200"
                  >
                    <AlertTriangle size={11} className="mt-0.5 shrink-0" />
                    {t(
                      lang,
                      'This subscription has ended, so the default package is answering and the exception no longer applies.',
                      'الاشتراك ده خلص، فالباقة الافتراضية هي اللي بترد والاستثناء مبقاش بيتطبق.'
                    )}
                  </p>
                ) : null}

                {preview.vetoes.length > 0 ? (
                  <p
                    data-testid="preview-veto"
                    className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-100"
                  >
                    <ShieldOff size={11} className="mt-0.5 shrink-0" />
                    {t(
                      lang,
                      `Closed for everyone: ${preview.vetoes.map((v) => FEATURE_WORDS[v]?.en || v).join(', ')}. No package or exception opens these.`,
                      `مقفول للكل: ${preview.vetoes.map((v) => FEATURE_WORDS[v]?.ar || v).join('، ')}. مفيش باقة ولا استثناء بيفتحهم.`
                    )}
                  </p>
                ) : null}

                <div className="space-y-1">
                  {preview.surfaces.map((surface) => (
                    <div
                      key={surface.key}
                      data-testid={`surface-${surface.key}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-2 py-1.5"
                    >
                      <p className="text-[11px] text-neutral-200">
                        {t(lang, surface.labelEn, surface.labelAr)}
                        <span className="ms-1.5 text-[10px] text-neutral-500">
                          ({t(lang, SOURCE_LABELS[surface.source].en, SOURCE_LABELS[surface.source].ar)})
                        </span>
                      </p>
                      <p
                        className={`text-[10px] ${surface.open ? 'text-neutral-300' : 'font-semibold text-rose-300'}`}
                      >
                        {surface.open
                          ? t(lang, surface.detailEn, surface.detailAr)
                          : t(lang, 'closed', 'مقفول')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
};
