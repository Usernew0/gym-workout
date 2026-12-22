/**
 * The note that says the numbers beside it are the saved copy.
 *
 * Firestore answers from its local cache first and from the server a moment later, so the
 * dashboard's first paint can be one write behind - the audit caught 6 done where the answer
 * was 5. A number that changes by itself reads as a bug; hiding the cached paint offline is
 * worse. So the count says where it came from, and the note disappears the moment the server
 * answer lands.
 *
 * It lives in its own component so the branch can be rendered on its own with the cache state
 * as an input, instead of being provable only by writing to a member's plan.
 */
import React from 'react';
import { useLang } from '../../lib/lang';

export interface CachedCountsNoteProps {
  /** True while the counts on screen are the copy saved on this device. */
  fromCache: boolean;
  className?: string;
}

const CachedCountsNote: React.FC<CachedCountsNoteProps> = ({ fromCache, className }) => {
  const { t } = useLang();
  if (!fromCache) return null;
  return (
    <span data-testid="dash-counts-cached" title={t('dash.cachedHint')} className={className}>
      <span aria-hidden> · </span>
      {t('dash.cached')}
    </span>
  );
};

export default CachedCountsNote;
