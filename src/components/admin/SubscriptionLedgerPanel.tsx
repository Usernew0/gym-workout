/**
 * Admin panel: the subscription ledger.
 *
 * One row per member, the state their subscription is in right now, and the three
 * things an admin does about it: renew it, stop it, undo a stop.
 *
 * This is the screen that writes. It sits next to the read-only review panel on
 * purpose: the review panel is the one an admin can leave open, hand to someone, or
 * screenshot without any risk of changing a member's package, and it stays that way
 * because it has no control of any kind. The ledger is the working surface, so every
 * button, field and confirmation lives here.
 *
 * Props-driven, like the packages panel: it does no data access of its own, so the
 * server stays the only writer and the screenshot harness can render the real markup.
 * The rows are not computed here either — they come from `buildLedgerRows`, the same
 * function the server's answer is checked against, so the table cannot say "active"
 * about a subscription the resolver treats as stopped.
 */
import React, { useMemo, useState } from 'react';
import { CalendarPlus, ChevronDown, CircleSlash, Loader2, Play, RotateCcw, Users } from 'lucide-react';
import { EntitlementConfig } from '../../lib/entitlements';
import type { AuditEntry } from '../../lib/entitlementReview';
import {
  LedgerRow,
  RENEWAL_PERIODS,
  STOP_REASON_MAX,
  SubscriptionAction,
  SubscriptionState,
  buildLedgerRows,
} from '../../lib/subscriptionLedger';
import type { EntitlementsLang, PackageMember } from './EntitlementPackagesPanel';
import { toneFor } from './packageTones';
import { readableDate } from './formatDate';

export interface SubscriptionLedgerPanelProps {
  config: EntitlementConfig;
  members?: PackageMember[];
  log?: AuditEntry[];
  lang: EntitlementsLang;
  /** Fixed clock for the proof and the fixtures; the panel passes nothing. */
  now?: Date;
  /** The member whose action is in flight, so one row cannot be clicked twice. */
  busyUser?: string | null;
  status?: { kind: 'ok' | 'error'; text: string } | null;
  loading?: boolean;
  error?: string | null;
  onAction: (
    username: string,
    action: SubscriptionAction,
    options?: { months?: number; reason?: string }
  ) => void;
}

const t = (lang: EntitlementsLang, en: string, ar: string) => (lang === 'ar' ? ar : en);

const STATE_TEXT: Record<SubscriptionState, { en: string; ar: string; className: string }> = {
  stopped: { en: 'stopped', ar: 'متوقف', className: 'border-rose-500/40 bg-rose-500/10 text-rose-200' },
  ranOut: { en: 'ran out', ar: 'خلص', className: 'border-neutral-500/40 bg-neutral-500/10 text-neutral-300' },
  endsToday: { en: 'ends today', ar: 'بيخلص النهاردة', className: 'border-amber-500/40 bg-amber-500/10 text-amber-200' },
  active: { en: 'active', ar: 'شغال', className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' },
  open: { en: 'no end date', ar: 'بلا تاريخ نهاية', className: 'border-sky-500/30 bg-sky-500/5 text-sky-200' },
};

const dateText = (iso: string | null, lang: EntitlementsLang = 'ar'): string =>
  iso ? readableDate(iso, lang) : '—';

const dayText = (lang: EntitlementsLang, days: number | null): string => {
  if (days === null) return t(lang, 'no end date', 'بلا تاريخ نهاية');
  if (days === 0) return t(lang, 'today', 'النهاردة');
  if (days === 1) return t(lang, 'tomorrow', 'بكرة');
  if (days < 0) {
    const n = Math.abs(days);
    return t(lang, `${n} day${n === 1 ? '' : 's'} ago`, `من ${n} يوم`);
  }
  return t(lang, `in ${days} days`, `بعد ${days} يوم`);
};

const StateBadge: React.FC<{ state: SubscriptionState; lang: EntitlementsLang }> = ({ state, lang }) => {
  const entry = STATE_TEXT[state] || STATE_TEXT.open;
  return (
    <span
      data-testid={`ledger-state-${state}`}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${entry.className}`}
    >
      {t(lang, entry.en, entry.ar)}
    </span>
  );
};

export const SubscriptionLedgerPanel: React.FC<SubscriptionLedgerPanelProps> = ({
  config,
  members = [],
  log = [],
  lang,
  now,
  busyUser = null,
  status = null,
  loading = false,
  error = null,
  onAction,
}) => {
  const clock = useMemo(() => now || new Date(), [now]);
  const rows = useMemo(() => buildLedgerRows(config, members, log, clock), [config, members, log, clock]);
  const [open, setOpen] = useState<string | null>(null);
  const [months, setMonths] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<Record<string, string>>({});

  const counts = useMemo(() => {
    const out: Record<SubscriptionState, number> = { stopped: 0, ranOut: 0, endsToday: 0, active: 0, open: 0 };
    for (const row of rows) out[row.state] += 1;
    return out;
  }, [rows]);

  const periodFor = (username: string) => months[username] || 1;

  const renderActions = (row: LedgerRow) => {
    const busy = busyUser === row.username;
    if (row.state === 'stopped') {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid={`ledger-resume-${row.username}`}
            disabled={busy}
            onClick={() => onAction(row.username, 'resume')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
          >
            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
            {t(lang, 'Resume', 'أرجّعه')}
          </button>
          <span className="text-[10px] text-neutral-500">
            {t(lang, 'Renewing a stopped subscription is refused: resume it first.', 'التجديد بيترفض والاشتراك متوقف: أرجّعه الأول.')}
          </span>
        </div>
      );
    }

    if (!row.assignedPackageId) {
      return (
        <span className="text-[10px] text-neutral-500">
          {t(lang, 'No subscription of their own. Assign a package in the Packages tab.', 'مفيش اشتراك خاص بيه. عيّن باقة من تاب الباقات.')}
        </span>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1 text-[10px] text-neutral-400">
          <select
            data-testid={`ledger-months-${row.username}`}
            value={periodFor(row.username)}
            onChange={(e) => setMonths((prev) => ({ ...prev, [row.username]: Number(e.target.value) }))}
            className="rounded-lg border border-white/10 bg-neutral-900 px-1.5 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
          >
            {RENEWAL_PERIODS.map((m) => (
              <option key={m} value={m}>
                {t(lang, `${m} month${m === 1 ? '' : 's'}`, `${m} شهر`)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          data-testid={`ledger-renew-${row.username}`}
          disabled={busy}
          onClick={() => onAction(row.username, 'renew', { months: periodFor(row.username) })}
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
        >
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CalendarPlus className="w-3 h-3" />}
          {row.expiresAt ? t(lang, 'Renew', 'جدّد') : t(lang, 'Set a term', 'حدّد مدة')}
        </button>
        <input
          type="text"
          data-testid={`ledger-reason-${row.username}`}
          value={reason[row.username] || ''}
          maxLength={STOP_REASON_MAX}
          onChange={(e) => setReason((prev) => ({ ...prev, [row.username]: e.target.value }))}
          placeholder={t(lang, 'Why stop it?', 'ليه بموقفه؟')}
          className="w-32 rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-rose-500/50"
        />
        <button
          type="button"
          data-testid={`ledger-stop-${row.username}`}
          disabled={busy || !(reason[row.username] || '').trim()}
          onClick={() => onAction(row.username, 'stop', { reason: (reason[row.username] || '').trim() })}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
        >
          <CircleSlash className="w-3 h-3" />
          {t(lang, 'Stop', 'وقّف')}
        </button>
      </div>
    );
  };

  return (
    <div data-testid="subscription-ledger">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 text-amber-400">
            <Users className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-[13px] font-bold text-white">
              {t(lang, 'Subscription ledger', 'سجل الاشتراكات')}
            </h3>
            <p className="text-[11px] leading-relaxed text-neutral-400">
              {t(
                lang,
                'One row per member and the state of their package right now — active, ending today, ran out, or stopped — and the two things you do about it: renew, or stop. It is not an invoice and nothing is charged; every change is written to the history with who did it and why.',
                'سطر لكل عضو وحالة باقته دلوقتي — شغال، بيخلص النهاردة، خلص، أو متوقف — والحاجتين اللي بتعملهم: تجديد أو إيقاف. دي مش فاتورة ومفيش تحصيل؛ كل تغيير بيتكتب في السجل بمين عمله وليه.'
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-neutral-400">
          <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5">
            {t(lang, `${rows.length} members`, `${rows.length} عميل`)}
          </span>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/5 px-2 py-0.5 text-emerald-200">
            {t(lang, `${counts.active} active`, `${counts.active} شغال`)}
          </span>
          {counts.endsToday + counts.ranOut > 0 ? (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/5 px-2 py-0.5 text-amber-200">
              {t(
                lang,
                `${counts.endsToday} ending today, ${counts.ranOut} ran out`,
                `${counts.endsToday} بيخلص النهاردة، ${counts.ranOut} خلص`
              )}
            </span>
          ) : null}
          {counts.stopped > 0 ? (
            <span className="rounded-full border border-rose-500/30 bg-rose-500/5 px-2 py-0.5 text-rose-200">
              {t(lang, `${counts.stopped} stopped`, `${counts.stopped} متوقف`)}
            </span>
          ) : null}
        </div>
      </div>

      {status ? (
        <div
          data-testid="ledger-status"
          className={`mt-3 rounded-xl border px-3 py-2 text-[11px] ${
            status.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {status.text}
        </div>
      ) : null}

      {loading ? (
        <div className="mt-3 flex items-center gap-2 text-[12px] text-neutral-400 py-4 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          {t(lang, 'Loading the ledger…', 'بيحمّل السجل…')}
        </div>
      ) : error ? (
        <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
          {t(lang, 'Could not read the ledger: ', 'مقدرتش أقرأ السجل: ')}
          {error}
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-white/10 bg-neutral-950/40 px-3 py-3 text-[11px] text-neutral-500">
          {t(lang, 'No members yet.', 'لسه مفيش عملاء.')}
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {rows.map((row) => {
            const expanded = open === row.username;
            // The same colour the package has on its card, so a row and a card are one thing.
            const packageIndex = config.packages.findIndex((pkg) => pkg.id === row.packageId);
            const tone = packageIndex >= 0 ? toneFor(packageIndex) : null;
            return (
              <div
                key={row.username}
                data-testid={`ledger-row-${row.username}`}
                className="rounded-2xl border border-white/10 bg-neutral-950/40 px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid={`ledger-open-${row.username}`}
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : row.username)}
                    className="flex flex-1 min-w-[8rem] items-center gap-2 text-start cursor-pointer"
                  >
                    <span className="flex-1">
                      <span className="block text-[12px] font-semibold text-white">
                        {row.displayName || row.username}
                      </span>
                      <span className="block text-[10px] text-neutral-500 font-mono">{row.username}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-neutral-300">
                      {t(lang, 'Manage', 'إدارة')}
                      <ChevronDown className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </span>
                  </button>
                  <StateBadge state={row.state} lang={lang} />
                  <div className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                    {tone ? <span className={`h-2 w-2 shrink-0 rounded-full ${tone.bar}`} aria-hidden="true" /> : null}
                    <span className="font-semibold text-neutral-200">{t(lang, row.packageNameEn, row.packageNameAr)}</span>
                    {row.assignedPackageId && row.assignedPackageId !== row.packageId ? (
                      <span className="ms-1 text-neutral-500">
                        {t(lang, '(default package answering)', '(الباقة الافتراضية هي اللي شغالة)')}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[10px] text-neutral-400 font-mono">
                    {dateText(row.startsAt, lang)} → {dateText(row.expiresAt, lang)}
                    <span className="ms-1 text-neutral-500">{dayText(lang, row.daysLeft)}</span>
                  </div>
                  {row.renewals.length > 0 ? (
                    <span
                      data-testid={`ledger-renewals-${row.username}`}
                      className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-neutral-300"
                    >
                      {t(
                        lang,
                        `renewed ${row.renewals.length}× — last ${dateText(row.renewals[0].at, lang)}`,
                        `اتجدد ${row.renewals.length} مرة — آخر مرة ${dateText(row.renewals[0].at, lang)}`
                      )}
                    </span>
                  ) : null}
                </div>

                {row.state === 'stopped' ? (
                  <div className="mt-1.5 rounded-xl border border-rose-500/20 bg-rose-500/5 px-2.5 py-1.5 text-[10px] text-rose-100">
                    <span className="font-semibold">
                      {t(lang, 'Stopped', 'اتوقف')} {dateText(row.stoppedAt, lang)}
                    </span>
                    {row.stoppedBy ? <span className="ms-1 text-rose-200/80">— {row.stoppedBy}</span> : null}
                    {row.stopReason ? <span className="ms-1">· {row.stopReason}</span> : null}
                  </div>
                ) : null}

                {expanded ? <div className="mt-2">{renderActions(row)}</div> : null}
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-relaxed text-neutral-500">
        <RotateCcw className="w-3 h-3 mt-0.5 shrink-0" />
        {t(
          lang,
          'A stop ends access now and keeps the reason and the name. An expiry is just a date going by. Neither deletes anything, so the history still answers what this member had in March.',
          'الإيقاف بيقطع الوصول فورًا وبيحفظ السبب والاسم. الانتهاء مجرد تاريخ بيعدّي. ولا واحد فيهم بيمسح حاجة، فالسجل لسه بيقول العضو ده كان على إيه في مارس.'
        )}
      </p>
    </div>
  );
};

export default SubscriptionLedgerPanel;
