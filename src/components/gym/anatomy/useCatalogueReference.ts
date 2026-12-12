/**
 * Fetches one muscle's reference section from the server and keeps the last answer per
 * muscle.
 *
 * The server decides the rows and the limits; this hook only asks and caches. A failed
 * call leaves that muscle without an answer, which the screen reads as "use the local
 * bundle", so the reference keeps working offline and never widens past what the server
 * would have allowed.
 */
import { useCallback, useRef, useState } from 'react';
import { authFetch } from '../../../lib/authClient';
import { parseServerReference } from '../../../lib/exerciseCatalog/referenceSource';
import type { ReferencePayload } from '../../../lib/exerciseCatalog/referenceSource';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';

export interface ReferenceResponse {
  status: number;
  payload?: ReferencePayload;
}

export function useCatalogueReference() {
  const [answers, setAnswers] = useState<Record<string, ReferenceResponse>>({});
  const inFlight = useRef<Set<string>>(new Set());

  const load = useCallback((muscle: MuscleId) => {
    if (inFlight.current.has(muscle)) return;
    inFlight.current.add(muscle);
    const url = `/api/catalogue/reference?muscle=${encodeURIComponent(muscle)}`;
    authFetch(url, { method: 'GET' })
      .then(async (res) => {
        if (res.status === 200) {
          const body = await res.json().catch(() => null);
          const payload = parseServerReference(body);
          setAnswers((prev) => ({
            ...prev,
            [muscle]: payload ? { status: 200, payload } : { status: 502 },
          }));
          return;
        }
        setAnswers((prev) => ({ ...prev, [muscle]: { status: res.status } }));
      })
      .catch(() => {
        setAnswers((prev) => ({ ...prev, [muscle]: { status: 0 } }));
      })
      .finally(() => {
        inFlight.current.delete(muscle);
      });
  }, []);

  const responseFor = useCallback(
    (muscle: MuscleId): ReferenceResponse | null => answers[muscle] || null,
    [answers],
  );

  return { responseFor, load };
}
