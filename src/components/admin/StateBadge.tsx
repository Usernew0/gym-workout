/**
 * One word for one subscription state, in both languages and in the same colours
 * wherever it appears: the members table, the ledger it replaced, and the review.
 */
import React from 'react';
import type { SubscriptionState } from '../../lib/subscriptionLedger';
import type { EntitlementsLang } from './EntitlementPackagesPanel';

const t = (lang: EntitlementsLang, en: string, ar: string) => (lang === 'ar' ? ar : en);

const STATE_TEXT: Record<SubscriptionState, { en: string; ar: string; className: string }> = {
  stopped: { en: 'stopped', ar: 'متوقف', className: 'border-rose-500/40 bg-rose-500/10 text-rose-200' },
  ranOut: { en: 'ran out', ar: 'خلص', className: 'border-neutral-500/40 bg-neutral-500/10 text-neutral-300' },
  endsToday: { en: 'ends today', ar: 'بيخلص النهاردة', className: 'border-amber-500/40 bg-amber-500/10 text-amber-200' },
  active: { en: 'active', ar: 'شغال', className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' },
  open: { en: 'no end date', ar: 'بلا تاريخ نهاية', className: 'border-sky-500/30 bg-sky-500/5 text-sky-200' },
};

export const StateBadge: React.FC<{ state: SubscriptionState; lang: EntitlementsLang }> = ({ state, lang }) => {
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
