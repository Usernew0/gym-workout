/**
 * The strip that tells a member where they are inside a superset and what is next.
 *
 * It appears inside a superset exercise's card, right above the sets: the round, the
 * partner to go to next, and how long the rest is before it. When the round is the last
 * one, it says the round is finished instead of pointing at a partner that does not exist.
 */
import React from 'react';
import { useLang } from '../../lib/lang';
import type { PartnerRest, SupersetPosition } from '../../lib/supersetFlow';

export interface SupersetStripProps {
  position: SupersetPosition;
  rest: PartnerRest;
}

/** Fill a localized template, keeping the numbers in their own direction. */
const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

const SupersetStrip: React.FC<SupersetStripProps> = ({ position, rest }) => {
  const { t } = useLang();

  return (
    <div
      className="rd-superset rounded-xl border border-fuchsia-400/35 bg-fuchsia-950/25 px-2.5 py-2 space-y-1"
      data-superset-group={position.group}
      data-superset-finished={position.finished ? 'true' : 'false'}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-300">
          {t('superset.label')} {position.group}
        </span>
        {!position.finished && (
          <span className="text-[11px] text-neutral-300">
            {fill(t('superset.roundOf'), { a: position.round, b: position.rounds })}
          </span>
        )}
        <span className="text-[11px] text-neutral-500">
          {fill(t('superset.partners'), { n: position.partners })}
        </span>
      </div>

      {position.next ? (
        <div className="space-y-0.5">
          <p className="text-[10px] uppercase tracking-wider text-neutral-500">{t('superset.next')}</p>
          <p className="text-[11px] leading-relaxed text-neutral-200">
            <bdi className="font-semibold text-white">{position.next.name}</bdi>
            <span className="text-neutral-400"> · {t('sheet.set')} <bdi>{position.next.setNumber}</bdi></span>
          </p>
        </div>
      ) : (
        <p className="text-[11px] leading-relaxed text-emerald-200">{t('superset.done')}</p>
      )}

      {position.next && (
        <p className="text-[10px] leading-relaxed text-neutral-500">
          {rest.basis === 'fallback' ? t('superset.restFallback') : t('superset.rest')}{' '}
          <bdi>{rest.seconds}s</bdi>
        </p>
      )}
    </div>
  );
};

export default SupersetStrip;
