/**
 * Who is on which package: the table that used to be a stack of cards inside Packages.
 *
 * The package screen is now about packages; the people live with the accounts they belong
 * to. Everything that was on a member card moved here — the package picker, the dates,
 * «غيّر المدة», the exception editor (verbatim: same fields, same handlers), and the
 * subscription state with its renew and stop actions.
 *
 * The editing is unchanged on purpose. What is new is the reading: one row per member, a
 * sticky header, columns you can sort, a search box, two filters, a count line, and a
 * selected row. Under 640px the table becomes stacked rows rather than a sideways scroll.
 */
import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Ban,
  CalendarClock,
  ChevronDown,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { EntitlementConfig, EntitlementsLang, MemberOverride, CHART_IDS, GATED_BOT_COMMANDS } from '../../lib/entitlements';
import { overrideFieldKeys } from '../../lib/entitlements';
import { SubscriptionState, subscriptionState } from '../../lib/subscriptionLedger';
import { toneFor } from './packageTones';
import { readableDate } from './formatDate';
import { Dialog } from './Dialog';
import { StateBadge } from './StateBadge';
import { RowMenu, RowMenuAction } from './RowMenu';
import { useEnsureEntitlements } from './entitlementStore';
import { changeLines } from './EntitlementPackagesPanel';
import {
  CapInput,
  CHART_LABELS,
  COMMAND_LABELS,
  COMMAND_LIMIT_FIELDS,
  labelDir,
} from './EntitlementPackagesPanel';

const t = (lang: EntitlementsLang, en: string, ar: string) => (lang === 'ar' ? ar : en);

export interface RosterMember {
  id?: string;
  username: string;
  displayName?: string;
  gender?: string;
  telegramUsername?: string;
  telegramChatId?: string;
}

type SortKey = 'name' | 'package' | 'state' | 'dates';

interface MemberAssignmentTableProps {
  members: RosterMember[];
  lang: EntitlementsLang;
  /** The account half of the row (password, 2FA state), drawn by the panel that owns it. */
  renderAccountCell?: (member: RosterMember) => React.ReactNode;
  /**
   * The account half of the row as actions, not markup: a desktop draws them as compact
   * buttons, a phone folds them into the same ⋮ menu as the rest.
   */
  accountActions?: (member: RosterMember) => RowMenuAction[];
  /** The roster is not loaded: the count is unknown, not zero. */
  rosterLoaded?: boolean;
}

const STATE_LABEL: Record<SubscriptionState, { en: string; ar: string }> = {
  stopped: { en: 'Stopped', ar: 'متوقف' },
  ranOut: { en: 'Ran out', ar: 'خلص' },
  endsToday: { en: 'Ends today', ar: 'بيخلص النهاردة' },
  active: { en: 'Running', ar: 'شغال' },
  open: { en: 'Open ended', ar: 'من غير نهاية' },
};

export const MemberAssignmentTable: React.FC<MemberAssignmentTableProps> = ({
  members,
  lang,
  renderAccountCell,
  accountActions,
  rosterLoaded = true,
}) => {
  // This section needs the config as soon as it opens: it is the one that says who is on what.
  const store = useEnsureEntitlements();
  // The package and the dates are written into the same draft the Packages screen saves, so
  // this screen has to be able to save it too: a table that only edits the draft loses every
  // edit on the next refresh, with nothing on screen saying so.
  const { draft, setDraft, config, dirty, saving, save, discard, status, runSubscription, busyUser } = store;

  const [search, setSearch] = useState('');
  const [packageFilter, setPackageFilter] = useState<string>('all');
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'state', dir: 'asc' });
  const [selected, setSelected] = useState<string | null>(null);
  const [exceptionsFor, setExceptionsFor] = useState<string | null>(null);
  const [datesFor, setDatesFor] = useState<string | null>(null);
  const [renewFor, setRenewFor] = useState<string | null>(null);
  const [stopFor, setStopFor] = useState<string | null>(null);
  const [stopReason, setStopReason] = useState('');
  const [renewMonths, setRenewMonths] = useState(1);

  const now = useMemo(() => new Date(), []);

  const setAssignment = (username: string, packageId: string) => {
    setDraft((prev) => {
      const assignments = { ...prev.assignments };
      if (!packageId) {
        delete assignments[username];
      } else {
        assignments[username] = {
          ...(assignments[username] || {}),
          packageId,
          updatedAt: new Date().toISOString(),
        };
      }
      return { ...prev, assignments };
    });
  };

  const setAssignmentDate = (username: string, field: 'startsAt' | 'expiresAt', value: string) => {
    setDraft((prev) => {
      const current = prev.assignments[username];
      if (!current) return prev;
      return {
        ...prev,
        assignments: {
          ...prev.assignments,
          [username]: { ...current, [field]: value ? `${value}T00:00:00.000Z` : undefined },
        },
      };
    });
  };

  const setOverride = (username: string, patch: Partial<MemberOverride>) => {
    setDraft((prev) => {
      const current = prev.assignments[username];
      if (!current) return prev;
      const overrides: MemberOverride = { ...(current.overrides || {}), ...patch };
      (Object.keys(overrides) as (keyof MemberOverride)[]).forEach((field) => {
        if (overrides[field] === undefined) delete overrides[field];
      });
      const cleaned = Object.keys(overrides).length > 0 ? overrides : undefined;
      return {
        ...prev,
        assignments: { ...prev.assignments, [username]: { ...current, overrides: cleaned } },
      };
    });
  };

  const pendingLines = useMemo(
    () => (dirty ? changeLines(config, draft, lang) : []),
    [dirty, config, draft, lang]
  );

  const rows = useMemo(() => {
    const unique = new Map<string, RosterMember>();
    members.forEach((m) => {
      const key = String(m.username || '').toLowerCase().trim();
      if (!key || unique.has(key)) return;
      unique.set(key, m);
    });
    const list = Array.from(unique.entries()).map(([key, member]) => {
      const assignment = draft.assignments[key];
      const pkg = draft.packages.find((p) => p.id === assignment?.packageId);
      const pkgIndex = draft.packages.findIndex((p) => p.id === assignment?.packageId);
      return {
        key,
        member,
        assignment,
        packageId: assignment?.packageId || '',
        packageName: pkg ? (lang === 'ar' ? pkg.nameAr : pkg.nameEn) : '',
        tone: pkgIndex >= 0 ? toneFor(pkgIndex) : null,
        state: subscriptionState(assignment, now),
        overrideCount: overrideFieldKeys(assignment?.overrides).length,
        startsAt: assignment?.startsAt || '',
        expiresAt: assignment?.expiresAt || '',
      };
    });

    const needle = search.trim().toLowerCase();
    const filtered = list.filter((row) => {
      if (needle) {
        const haystack = `${row.member.displayName || ''} ${row.member.username} ${row.member.telegramUsername || ''}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      if (packageFilter !== 'all') {
        if (packageFilter === 'none' ? row.packageId !== '' : row.packageId !== packageFilter) return false;
      }
      if (stateFilter !== 'all' && row.state !== stateFilter) return false;
      return true;
    });

    const dir = sort.dir === 'asc' ? 1 : -1;
    const stateRank: Record<SubscriptionState, number> = { stopped: 0, ranOut: 1, endsToday: 2, active: 3, open: 4 };
    return filtered.sort((a, b) => {
      if (sort.key === 'name') {
        return dir * String(a.member.displayName || a.member.username).localeCompare(String(b.member.displayName || b.member.username), lang === 'ar' ? 'ar' : 'en');
      }
      if (sort.key === 'package') return dir * a.packageName.localeCompare(b.packageName);
      if (sort.key === 'dates') return dir * String(a.expiresAt).localeCompare(String(b.expiresAt));
      return dir * (stateRank[a.state] - stateRank[b.state]);
    });
  }, [members, draft.assignments, draft.packages, search, packageFilter, stateFilter, sort, lang, now]);

  const assignedCount = rows.filter((r) => r.packageId).length;
  const needsAttention = rows.filter((r) => r.state === 'stopped' || r.state === 'ranOut' || r.state === 'endsToday').length;

  const sortButton = (key: SortKey, label: string) => (
    <button
      type="button"
      onClick={() => setSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc' }))}
      className="inline-flex items-center gap-1 font-semibold hover:text-white cursor-pointer"
    >
      {label}
      <ArrowUpDown className={`w-3 h-3 ${sort.key === key ? 'text-amber-300' : 'text-neutral-600'}`} />
    </button>
  );

  /** The package picker, the dates and the two dialogs, shared by both layouts. */
  const packagePicker = (row: (typeof rows)[number]) => (
    <select
      value={row.packageId}
      onChange={(e) => setAssignment(row.key, e.target.value)}
      disabled={saving}
      aria-label={t(lang, 'Package', 'الباقة')}
      className="w-full max-w-[11rem] rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50 disabled:opacity-50"
    >
      <option value="">{t(lang, 'No package (uses fallback)', 'من غير باقة (بتاخد الاحتياطية)')}</option>
      {draft.packages.map((pkg) => (
        <option key={pkg.id} value={pkg.id}>
          {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
          {pkg.active === false ? t(lang, ' (off)', ' (موقوفة)') : ''}
        </option>
      ))}
    </select>
  );

  const datesCell = (row: (typeof rows)[number]) => (
    <div className="space-y-1">
      <span className="block text-[10px] text-neutral-400">
        {row.startsAt || row.expiresAt
          ? `${t(lang, 'From', 'من')} ${row.startsAt ? readableDate(row.startsAt, lang) : t(lang, 'any time', 'أي وقت')} ${t(lang, 'to', 'إلى')} ${
              row.expiresAt ? readableDate(row.expiresAt, lang) : t(lang, 'no end', 'من غير نهاية')
            }`
          : t(lang, 'No dates', 'من غير تواريخ')}
      </span>
      {row.assignment && (
        <button
          type="button"
          data-testid={`member-${row.key}-dates-toggle`}
          onClick={() => setDatesFor(datesFor === row.key ? null : row.key)}
          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-300 hover:text-white cursor-pointer"
        >
          {datesFor === row.key ? t(lang, 'Close', 'قفل') : t(lang, 'Change the dates', 'غيّر المدة')}
        </button>
      )}
      {datesFor === row.key && row.assignment && (
        <div className="flex items-center gap-2 pt-1">
          <label className="flex-1 text-[10px] text-neutral-400">
            <span className="block mb-0.5">{t(lang, 'Starts', 'بتبدأ')}</span>
            <input
              type="date"
              lang={lang}
              data-testid={`member-${row.key}-starts`}
              value={String(row.assignment.startsAt || '').slice(0, 10)}
              onChange={(e) => setAssignmentDate(row.key, 'startsAt', e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
            />
          </label>
          <label className="flex-1 text-[10px] text-neutral-400">
            <span className="block mb-0.5">{t(lang, 'Ends', 'بتنتهي')}</span>
            <input
              type="date"
              lang={lang}
              data-testid={`member-${row.key}-expires`}
              value={String(row.assignment.expiresAt || '').slice(0, 10)}
              onChange={(e) => setAssignmentDate(row.key, 'expiresAt', e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
            />
          </label>
        </div>
      )}
    </div>
  );

  const ledgerCell = (row: (typeof rows)[number]) => (
    <div className="flex flex-wrap items-center gap-1.5">
      {/* No assignment is not a state of a subscription: it is the absence of one, and
          saying "open ended" about it would describe something that does not exist. */}
      {row.assignment ? (
        <StateBadge state={row.state} lang={lang} />
      ) : (
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-400">
          {t(lang, 'No package', 'من غير باقة')}
        </span>
      )}
      {row.assignment && (
        <>
          <button
            type="button"
            data-testid={`member-${row.key}-renew`}
            disabled={busyUser === row.key}
            onClick={() => {
              setRenewMonths(1);
              setRenewFor(row.key);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            {t(lang, 'Renew', 'تجديد')}
          </button>
          <button
            type="button"
            data-testid={`member-${row.key}-stop`}
            disabled={busyUser === row.key}
            onClick={() => {
              setStopReason('');
              setStopFor(row.key);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
          >
            <Ban className="w-3 h-3" />
            {t(lang, 'Stop', 'إيقاف')}
          </button>
        </>
      )}
    </div>
  );

  const exceptionsCell = (row: (typeof rows)[number]) => (
    <button
      type="button"
      disabled={!row.assignment}
      data-testid={`member-${row.key}-exceptions`}
      onClick={() => setExceptionsFor(row.key)}
      className={`rounded-lg border px-2 py-1 text-[10px] font-semibold cursor-pointer disabled:opacity-40 ${
        row.overrideCount > 0
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
          : 'border-white/10 bg-white/5 text-neutral-300'
      }`}
    >
      {t(lang, 'Exceptions', 'استثناءات')}
      {row.overrideCount > 0 ? ` (${row.overrideCount})` : ''}
    </button>
  );

  const memberCell = (row: (typeof rows)[number]) => (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 min-w-0">
        {row.tone && <span className={`h-2 w-2 shrink-0 rounded-full ${row.tone.bar}`} aria-hidden="true" />}
        <span className="truncate text-[12px] font-semibold text-neutral-100">
          {row.member.displayName || row.member.username}
        </span>
      </div>
      <span className="block text-[10px] font-mono text-neutral-500">{row.member.username}</span>
      {renderAccountCell && <div className="mt-0.5">{renderAccountCell(row.member)}</div>}
    </div>
  );

  const emptyState = (
    <div className="rounded-2xl border border-dashed border-white/15 px-4 py-8 text-center space-y-1">
      <p className="text-[12px] font-semibold text-neutral-200">
        {rosterLoaded
          ? t(lang, 'No member matches these filters', 'مفيش عضو مطابق للفلاتر دي')
          : t(lang, 'The member list did not load', 'قايمة الأعضاء مش محمّلة')}
      </p>
      <p className="text-[10px] text-neutral-500">
        {rosterLoaded
          ? t(lang, 'Clear the search or set both filters to All.', 'امسح البحث أو رجّع الفلترين على «الكل».')
          : t(lang, 'Press Reload at the top of the section and try again.', 'اضغط «حدّث» فوق القسم وجرّب تاني.')}
      </p>
    </div>
  );

  const exceptionRow = exceptionsFor ? rows.find((r) => r.key === exceptionsFor) : null;

  return (
    <div className="space-y-3" data-testid="members-table-section">
      {/* The count line: what is here, in one line. */}
      <div className="rounded-2xl border border-white/10 bg-neutral-950/60 px-3 py-2" data-testid="members-summary">
        <p className="text-[11px] font-semibold text-neutral-100">
          {rosterLoaded ? rows.length : '—'} {t(lang, 'members', 'عضو')} · {assignedCount}{' '}
          {t(lang, 'on a package', 'على باقة')} · {Math.max(0, rows.length - assignedCount)}{' '}
          {t(lang, 'on the fallback', 'على الاحتياطية')} · {needsAttention}{' '}
          {t(lang, 'need a look', 'محتاجين متابعة')}
        </p>
      </div>

      {/* Search and the two filters. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[10rem]">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute start-2 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="members-search"
            placeholder={t(lang, 'Search by name, username or handle', 'ابحث بالاسم أو اليوزر أو الهاندل')}
            className="w-full rounded-lg border border-white/10 bg-neutral-950/70 ps-7 pe-2 py-1.5 text-[11px] text-white outline-none focus:border-amber-500/50"
          />
        </div>
        <select
          value={packageFilter}
          onChange={(e) => setPackageFilter(e.target.value)}
          data-testid="members-filter-package"
          className="rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-amber-500/50"
        >
          <option value="all">{t(lang, 'Every package', 'كل الباقات')}</option>
          <option value="none">{t(lang, 'No package', 'من غير باقة')}</option>
          {draft.packages.map((pkg) => (
            <option key={pkg.id} value={pkg.id}>
              {lang === 'ar' ? pkg.nameAr : pkg.nameEn}
            </option>
          ))}
        </select>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          data-testid="members-filter-state"
          className="rounded-lg border border-white/10 bg-neutral-950/70 px-2 py-1.5 text-[11px] text-neutral-200 outline-none focus:border-amber-500/50"
        >
          <option value="all">{t(lang, 'Every state', 'كل الحالات')}</option>
          {(Object.keys(STATE_LABEL) as SubscriptionState[]).map((state) => (
            <option key={state} value={state}>
              {t(lang, STATE_LABEL[state].en, STATE_LABEL[state].ar)}
            </option>
          ))}
        </select>
      </div>

      {/* What a refresh would throw away, and the one control that keeps it. */}
      {dirty && (
        <div
          data-testid="members-save-bar"
          className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 space-y-1.5"
        >
          <p className="text-[11px] font-semibold text-amber-100">
            {t(lang, 'Not saved yet', 'لسه متحفظش')}
            {pendingLines.length > 0 ? ` · ${pendingLines.join(' · ')}` : ''}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="save-members"
              disabled={saving}
              onClick={() => save()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-black hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
            >
              {saving
                ? t(lang, 'Saving…', 'بيتحفظ…')
                : t(lang, 'Save changes', 'احفظ التعديلات')}
            </button>
            <button
              type="button"
              data-testid="discard-member-changes"
              disabled={saving}
              onClick={() => discard()}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-neutral-200 disabled:opacity-40 cursor-pointer"
            >
              {t(lang, 'Discard', 'الغي التعديلات')}
            </button>
            <span className="text-[10px] text-amber-100/80">
              {t(
                lang,
                'A refresh throws these away until they are saved.',
                'الريفريش بيرمي التعديلات دي لحد ما تتحفظ.'
              )}
            </span>
          </div>
          {status && (
            <p
              className={`text-[10px] font-semibold ${
                status.kind === 'ok' ? 'text-emerald-300' : 'text-red-300'
              }`}
            >
              {status.text}
            </p>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        emptyState
      ) : (
        <>
          {/* Wide screens: the table. */}
          <div className="hidden sm:block rounded-2xl border border-white/10 overflow-hidden">
            <div className="max-h-[32rem] overflow-y-auto">
              <table className="w-full text-[11px]" data-testid="members-table">
                <thead className="sticky top-0 z-10 bg-neutral-900/95 backdrop-blur text-neutral-400">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start">{sortButton('name', t(lang, 'Member', 'العضو'))}</th>
                    <th scope="col" className="px-3 py-2 text-start">{sortButton('package', t(lang, 'Package', 'الباقة'))}</th>
                    <th scope="col" className="px-3 py-2 text-start">{sortButton('state', t(lang, 'State', 'الحالة'))}</th>
                    <th scope="col" className="px-3 py-2 text-start">{sortButton('dates', t(lang, 'From / to', 'من / إلى'))}</th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">{t(lang, 'Exceptions', 'استثناءات')}</th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">{t(lang, 'Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.key}
                      data-testid={`member-${row.key}`}
                      onClick={() => setSelected(selected === row.key ? null : row.key)}
                      className={`border-t border-white/10 transition-colors cursor-pointer ${
                        selected === row.key ? 'bg-amber-500/10' : 'hover:bg-white/5'
                      }`}
                    >
                      <td className="px-3 py-2 align-top">{memberCell(row)}</td>
                      <td className="px-3 py-2 align-top">{packagePicker(row)}</td>
                      <td className="px-3 py-2 align-top">{ledgerCell(row)}</td>
                      <td className="px-3 py-2 align-top">{datesCell(row)}</td>
                      <td className="px-3 py-2 align-top">{exceptionsCell(row)}</td>
                      <td className="px-3 py-2 align-top">
                        <div className="flex items-center gap-1">
                          {(accountActions?.(row.member) || []).map((action) => (
                            <button
                              key={action.key}
                              type="button"
                              title={action.label}
                              aria-label={action.label}
                              disabled={action.disabled}
                              onClick={(event) => {
                                event.stopPropagation();
                                action.onSelect();
                              }}
                              className={`p-1.5 rounded-lg border transition-all cursor-pointer disabled:opacity-40 ${
                                action.tone === 'danger'
                                  ? 'border-rose-900/20 text-neutral-500 hover:text-rose-300 hover:bg-rose-500/10'
                                  : action.tone === 'success'
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                    : 'border-white/10 text-neutral-400 hover:text-white hover:bg-white/5'
                              }`}
                            >
                              {action.icon}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Narrow screens: the same rows, stacked. */}
          <div className="sm:hidden space-y-2">
            {rows.map((row) => (
              <div
                key={row.key}
                data-testid={`member-${row.key}`}
                onClick={() => setSelected(selected === row.key ? null : row.key)}
                className={`rounded-2xl border p-3 space-y-2 ${
                  selected === row.key ? 'border-amber-500/40 bg-amber-500/10' : row.tone ? row.tone.card : 'border-white/10 bg-neutral-950/60'
                }`}
              >
                {memberCell(row)}
                <div className="space-y-1">
                  <span className="block text-[10px] text-neutral-500">{t(lang, 'Package', 'الباقة')}</span>
                  {packagePicker(row)}
                </div>
                {ledgerCell(row)}
                {datesCell(row)}
                <div className="flex items-center justify-between gap-2">
                  {exceptionsCell(row)}
                  <RowMenu
                    lang={lang}
                    testId={`member-${row.key}-menu`}
                    actions={[
                      ...(row.assignment
                        ? [
                            {
                              key: 'renew',
                              label: t(lang, 'Renew', 'تجديد'),
                              icon: <RefreshCw className="w-3.5 h-3.5" />,
                              onSelect: () => {
                                setRenewMonths(1);
                                setRenewFor(row.key);
                              },
                            },
                            {
                              key: 'stop',
                              label: t(lang, 'Stop', 'إيقاف'),
                              icon: <Ban className="w-3.5 h-3.5" />,
                              tone: 'danger' as const,
                              onSelect: () => {
                                setStopReason('');
                                setStopFor(row.key);
                              },
                            },
                          ]
                        : []),
                      {
                        key: 'exceptions',
                        label: t(lang, 'Exceptions', 'استثناءات'),
                        disabled: !row.assignment,
                        onSelect: () => setExceptionsFor(row.key),
                      },
                      ...(accountActions?.(row.member) || []),
                    ]}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* The exception editor: the same fields the card carried, in a dialog so the table
          stays a table and a phone gets the same editor as a desktop. */}
      {exceptionRow && exceptionRow.assignment && (
        <ExceptionEditor
          key={exceptionRow.key}
          lang={lang}
          username={exceptionRow.key}
          draft={draft}
          packageId={exceptionRow.assignment.packageId}
          overrides={exceptionRow.assignment.overrides || {}}
          onClose={() => setExceptionsFor(null)}
          setOverride={setOverride}
        />
      )}

      {/* Renew: a month count, because that is what a renewal is. */}
      {renewFor && (
        <Dialog
          title={t(lang, 'Renew subscription', 'تجديد الاشتراك')}
          subtitle={t(lang, 'The end date moves forward from today, or from the current end date if that is later.', 'تاريخ النهاية بيتحرك من النهاردة، أو من تاريخ النهاية الحالي لو أبعد.')}
          onClose={() => setRenewFor(null)}
          footer={
            <>
              <button type="button" onClick={() => setRenewFor(null)} className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer">
                {t(lang, 'Cancel', 'إلغاء')}
              </button>
              <button
                type="button"
                data-testid="renew-confirm"
                onClick={() => {
                  const username = renewFor;
                  setRenewFor(null);
                  void runSubscription(username, 'renew', { months: renewMonths });
                }}
                className="rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-black hover:bg-emerald-400 cursor-pointer"
              >
                {t(lang, `Renew ${renewMonths} month(s)`, `جدّد ${renewMonths} شهر`)}
              </button>
            </>
          }
        >
          <div className="flex flex-wrap gap-1.5">
            {[1, 3, 6, 12].map((months) => (
              <button
                key={months}
                type="button"
                data-testid={`renew-months-${months}`}
                aria-pressed={renewMonths === months}
                onClick={() => setRenewMonths(months)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                  renewMonths === months
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-neutral-950/70 text-neutral-300'
                }`}
              >
                {months} {t(lang, 'mo', 'شهر')}
              </button>
            ))}
          </div>
        </Dialog>
      )}

      {/* Stop: it cuts access now, so it asks why and records who. */}
      {stopFor && (
        <Dialog
          title={t(lang, 'Stop the subscription', 'إيقاف الاشتراك')}
          subtitle={t(lang, 'Stopping cuts access now. The history stays, and the reason is written with your name.', 'الإيقاف بيقطع الوصول فورًا. السجل بيفضل، والسبب بيتكتب باسمك.')}
          onClose={() => setStopFor(null)}
          footer={
            <>
              <button type="button" onClick={() => setStopFor(null)} className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer">
                {t(lang, 'Cancel', 'إلغاء')}
              </button>
              <button
                type="button"
                data-testid="stop-confirm"
                disabled={!stopReason.trim()}
                onClick={() => {
                  const username = stopFor;
                  const reason = stopReason.trim();
                  setStopFor(null);
                  void runSubscription(username, 'stop', { reason });
                }}
                className="rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500 disabled:opacity-40 cursor-pointer"
              >
                {t(lang, 'Stop it', 'أوقفها')}
              </button>
            </>
          }
        >
          <label className="space-y-1 block">
            <span className="text-[10px] font-bold text-neutral-400 block">{t(lang, 'Reason', 'السبب')}</span>
            <input
              value={stopReason}
              data-testid="stop-reason"
              onChange={(e) => setStopReason(e.target.value)}
              placeholder={t(lang, 'Why is it stopping?', 'ليه بيوقف؟')}
              className="w-full rounded-lg border border-white/10 bg-neutral-950/70 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-rose-500/50"
            />
          </label>
        </Dialog>
      )}
    </div>
  );
};

/**
 * The exception editor, unchanged from the member card it came from: the same fields, the
 * same handlers, the same defaults ("Follow package" when a key is absent).
 */
const ExceptionEditor: React.FC<{
  lang: EntitlementsLang;
  username: string;
  draft: EntitlementConfig;
  packageId: string;
  overrides: MemberOverride;
  onClose: () => void;
  setOverride: (username: string, patch: Partial<MemberOverride>) => void;
}> = ({ lang, username: key, draft, packageId, overrides, onClose, setOverride }) => {
  const assignment = { packageId };
  return (
    <Dialog
      title={t(lang, 'Exceptions', 'استثناءات')}
      subtitle={t(lang, 'Anything set here bends the package for this member only. Empty follows the package.', 'أي حاجة هنا بتغيّر الباقة للعضو ده بس. الفاضي معناه زي الباقة.')}
      onClose={onClose}
      size="lg"
      footer={
        <button type="button" onClick={onClose} className="rounded-xl border border-white/15 px-3 py-1.5 text-[11px] font-bold text-neutral-200 hover:bg-white/5 cursor-pointer">
          {t(lang, 'Done', 'تم')}
        </button>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {/* The exception's own end date: the package is not touched, and the
                        member keeps it after the exception stops. */}
                    <div className="sm:col-span-2 flex items-end gap-2">
                      <label className="flex-1 text-[10px] text-neutral-400">
                        <span className="block mb-0.5">
                          {t(lang, 'Exception ends (optional)', 'الاستثناء ينتهي (اختياري)')}
                          <span className="text-neutral-600"> · {t(lang, 'from the calendar', 'من التقويم')}</span>
                        </span>
                        <input
                          type="date"
                          lang={lang}
                          data-testid={`member-${key}-exception-expires`}
                          value={String(overrides.expiresAt || '').slice(0, 10)}
                          onChange={(e) =>
                            setOverride(key, {
                              expiresAt: e.target.value ? `${e.target.value}T23:59:59.999Z` : undefined,
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white outline-none focus:border-amber-500/50"
                        />
                      </label>
                      {overrides.expiresAt ? (
                        <button
                          type="button"
                          data-testid={`member-${key}-exception-expires-clear`}
                          onClick={() => setOverride(key, { expiresAt: undefined })}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-neutral-300 cursor-pointer hover:text-white"
                        >
                          {t(lang, 'Clear', 'مسح')}
                        </button>
                      ) : null}
                    </div>
                    <div className="text-[10px] text-neutral-400 space-y-1">
                      <span className="block">{t(lang, 'Charts', 'الرسوم')}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {CHART_IDS.map((chart) => {
                          const list = Array.isArray(overrides.charts)
                            ? overrides.charts
                            : draft.packages.find((x) => x.id === assignment.packageId)?.charts.allowed || [];
                          const on = list.includes(chart);
                          return (
                            <button
                              key={chart}
                              type="button"
                              onClick={() =>
                                setOverride(key, {
                                  charts: on ? list.filter((c) => c !== chart) : [...list, chart],
                                })
                              }
                              className={`rounded-lg border px-2 py-1 text-[10px] cursor-pointer ${
                                on
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                  : 'border-white/10 bg-neutral-900 text-neutral-500'
                              }`}
                            >
                              {CHART_LABELS[chart][lang]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Bot detail', 'تفاصيل البوت')}</span>
                      <select
                        value={overrides.botDataScope || 'inherit'}
                        onChange={(e) =>
                          setOverride(key, {
                            botDataScope:
                              e.target.value === 'inherit'
                                ? undefined
                                : (e.target.value as 'full' | 'summary'),
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="full">{t(lang, 'Full detail', 'تفاصيل كاملة')}</option>
                        <option value="summary">{t(lang, 'Counts only', 'أرقام بس')}</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Bot commands', 'أوامر البوت')}</span>
                      <select
                        value={Array.isArray(overrides.botCommands) ? 'custom' : 'inherit'}
                        onChange={(e) =>
                          setOverride(key, {
                            botCommands: e.target.value === 'inherit' ? undefined : [],
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="custom">{t(lang, 'Custom list', 'قائمة مخصصة')}</option>
                      </select>
                    </label>
                    {Array.isArray(overrides.botCommands) && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        {GATED_BOT_COMMANDS.map((cmd) => {
                          const on = (overrides.botCommands || []).includes(cmd);
                          return (
                            <button
                              key={cmd}
                              type="button"
                              onClick={() =>
                                setOverride(key, {
                                  botCommands: on
                                    ? (overrides.botCommands || []).filter((c) => c !== cmd)
                                    : [...(overrides.botCommands || []), cmd],
                                })
                              }
                              dir="ltr"
                              className={`rounded-lg border px-2 py-1 text-[10px] font-mono cursor-pointer ${
                                on
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                  : 'border-white/10 bg-neutral-900 text-neutral-500'
                              }`}
                            >
                              <bdi dir="ltr">{COMMAND_LABELS[cmd][lang]}</bdi>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Body map', 'خريطة الجسم')}</span>
                      <select
                        value={
                          typeof overrides.anatomyEnabled === 'boolean'
                            ? overrides.anatomyEnabled
                              ? 'on'
                              : 'off'
                            : 'inherit'
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            anatomyEnabled:
                              e.target.value === 'inherit' ? undefined : e.target.value === 'on',
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="on">{t(lang, 'On', 'مفتوح')}</option>
                        <option value="off">{t(lang, 'Off', 'مقفول')}</option>
                      </select>
                      <CapInput
                  lang={lang}
                        label={t(lang, 'Regions', 'المناطق')}
                        value={typeof overrides.anatomyMaxRegions === 'undefined' ? null : overrides.anatomyMaxRegions}
                        placeholder={t(lang, 'Follow package', 'زي الباقة')}
                        onChange={(next) => setOverride(key, { anatomyMaxRegions: next === null ? undefined : next })}
                      />
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'Exercise reference', 'مرجع التمارين')}</span>
                      <select
                        value={
                          typeof overrides.referenceEnabled === 'boolean'
                            ? overrides.referenceEnabled
                              ? 'on'
                              : 'off'
                            : 'inherit'
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            referenceEnabled:
                              e.target.value === 'inherit' ? undefined : e.target.value === 'on',
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="on">{t(lang, 'On', 'مفتوح')}</option>
                        <option value="off">{t(lang, 'Off', 'مقفول')}</option>
                      </select>
                      <span className="grid grid-cols-3 gap-1.5">
                        <CapInput
                  lang={lang}
                          label={t(lang, 'Regions', 'المناطق')}
                          value={typeof overrides.referenceMaxRegions === 'undefined' ? null : overrides.referenceMaxRegions}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          onChange={(next) => setOverride(key, { referenceMaxRegions: next === null ? undefined : next })}
                        />
                        <CapInput
                  lang={lang}
                          label={t(lang, 'Per muscle', 'لكل عضلة')}
                          value={typeof overrides.referenceMaxExercises === 'undefined' ? null : overrides.referenceMaxExercises}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          onChange={(next) => setOverride(key, { referenceMaxExercises: next === null ? undefined : next })}
                        />
                        <CapInput
                  lang={lang}
                          label={t(lang, 'Videos', 'فيديوهات')}
                          value={typeof overrides.referenceMaxVideos === 'undefined' ? null : overrides.referenceMaxVideos}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          onChange={(next) => setOverride(key, { referenceMaxVideos: next === null ? undefined : next })}
                        />
                      </span>
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block">{t(lang, 'App messages', 'رسائل التطبيق')}</span>
                      <select
                        value={
                          typeof overrides.botMemberSendEnabled === 'boolean'
                            ? overrides.botMemberSendEnabled
                              ? 'on'
                              : 'off'
                            : 'inherit'
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            botMemberSendEnabled:
                              e.target.value === 'inherit' ? undefined : e.target.value === 'on',
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="inherit">{t(lang, 'Follow package', 'زي الباقة')}</option>
                        <option value="on">{t(lang, 'On', 'مفتوح')}</option>
                        <option value="off">{t(lang, 'Off', 'مقفول')}</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block" {...labelDir(lang)}>
                        {t(lang, 'Default / day', 'الافتراضي / يوم')}
                      </span>
                      <input
                        type="number"
                        min={0}
                        placeholder={t(lang, 'Follow package', 'زي الباقة')}
                        value={
                          typeof overrides.botDailyMessages === 'number'
                            ? overrides.botDailyMessages
                            : ''
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            botDailyMessages:
                              e.target.value === ''
                                ? undefined
                                : Math.max(0, Number(e.target.value)),
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    <label className="text-[10px] text-neutral-400 space-y-1 block">
                      <span className="block" {...labelDir(lang)}>
                        {t(lang, 'Overall cap / day', 'سقف كلي / يوم')}
                      </span>
                      <input
                        type="number"
                        min={0}
                        data-testid={`member-ceiling-${key}`}
                        placeholder={t(lang, 'Follow package', 'زي الباقة')}
                        value={
                          typeof overrides.botTotalCeiling === 'number' ? overrides.botTotalCeiling : ''
                        }
                        onChange={(e) =>
                          setOverride(key, {
                            botTotalCeiling:
                              e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      />
                    </label>
                    {COMMAND_LIMIT_FIELDS.map((field) => (
                      <label key={field.command} className="text-[10px] text-neutral-400 space-y-1 block">
                        <span className="block" {...labelDir(lang)}>
                          {t(lang, field.en, field.ar)}
                        </span>
                        <input
                          type="number"
                          min={0}
                          data-testid={`member-cap-${field.command}-${key}`}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          value={
                            typeof overrides.botPerCommand?.[field.command] === 'number'
                              ? (overrides.botPerCommand[field.command] as number)
                              : ''
                          }
                          onChange={(e) =>
                            setOverride(key, {
                              botPerCommand: {
                                ...(overrides.botPerCommand || {}),
                                [field.command]:
                                  e.target.value === ''
                                    ? undefined
                                    : Math.max(0, Number(e.target.value)),
                              },
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                    ))}
                    {/* The chat's logging budget is its own number: it does not count
                        against the reply limits, so it sits on its own row. */}
                    <div className="w-full pt-1 mt-1 border-t border-white/10">
                      <label className="text-[10px] text-neutral-400 space-y-1 block max-w-[180px]">
                        <span className="block" {...labelDir(lang)}>
                          {t(lang, 'Chat logging / day', 'تسجيل الشات / يوم')}
                        </span>
                        <input
                          type="number"
                          min={0}
                          data-testid={`member-log-writes-${key}`}
                          placeholder={t(lang, 'Follow package', 'زي الباقة')}
                          value={
                            typeof overrides.botLogWritesPerDay === 'number'
                              ? overrides.botLogWritesPerDay
                              : ''
                          }
                          onChange={(e) =>
                            setOverride(key, {
                              botLogWritesPerDay:
                                e.target.value === ''
                                  ? undefined
                                  : Math.max(0, Number(e.target.value)),
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                    </div>
      </div>
    </Dialog>
  );
};

export default MemberAssignmentTable;
