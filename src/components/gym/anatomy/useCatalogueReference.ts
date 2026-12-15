/**
 * Fetches one muscle's reference section from the server and keeps the answer per muscle.
 *
 * The server decides the rows and the limits; this hook only asks and caches. A failed
 * call leaves that muscle without an answer, which the screen reads as "use the local
 * bundle", so the reference keeps working offline and never widens past what the server
 * would have allowed.
 *
 * An answer is asked for once per muscle per version. The copy on the device means a return
 * visit, or a reload, shows the section immediately and asks for nothing; only an empty cache
 * or a cache written by an older version of this module costs a request.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authFetch } from '../../../lib/authClient';
import { parseServerReference } from '../../../lib/exerciseCatalog/referenceSource';
import type { ReferencePayload } from '../../../lib/exerciseCatalog/referenceSource';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';

/**
 * Bump when what a section means changes: the payload's shape, how it is parsed, or the rows the
 * server cuts. A stored answer under an older version is never read, and is deleted on the next
 * visit, so a code change invalidates the cache instead of serving yesterday's shape.
 */
export const REFERENCE_CACHE_VERSION = 1;

const CACHE_PREFIX = 'catalogue-reference';
const VERSION_PREFIX = `${CACHE_PREFIX}:v${REFERENCE_CACHE_VERSION}:`;

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
};

/** Everything this version stored, read once at mount so a warm cache costs no request. */
function readStoredAnswers(): Record<string, ReferenceResponse> {
  const store = storage();
  const out: Record<string, ReferenceResponse> = {};
  if (!store) return out;
  try {
    const stale: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (!key || !key.startsWith(`${CACHE_PREFIX}:v`)) continue;
      if (!key.startsWith(VERSION_PREFIX)) {
        stale.push(key);
        continue;
      }
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as ReferenceResponse;
      if (parsed && typeof parsed.status === 'number') out[key.slice(VERSION_PREFIX.length)] = parsed;
    }
    stale.forEach((key) => store.removeItem(key));
  } catch {
    // A cache that cannot be read is an empty cache, never a reason to break the screen.
    return {};
  }
  return out;
}

function writeStoredAnswer(muscle: MuscleId, answer: ReferenceResponse): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(`${VERSION_PREFIX}${muscle}`, JSON.stringify(answer));
  } catch {
    // Out of quota or storage disabled: the memory copy still answers this visit.
  }
}

export interface ReferenceResponse {
  status: number;
  payload?: ReferencePayload;
}

export function useCatalogueReference() {
  const [answers, setAnswers] = useState<Record<string, ReferenceResponse>>(readStoredAnswers);
  const inFlight = useRef<Set<string>>(new Set());
  // The answers as of this render, readable from `load` without making it depend on them: a
  // `load` that changed identity whenever an answer arrived would re-run every effect that
  // holds it, which is how this screen ended up asking again on every answer it received.
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const controllers = useRef<Set<AbortController>>(new Set());

  // A request still in flight when the screen goes away has nobody left to answer.
  useEffect(() => () => {
    controllers.current.forEach((controller) => controller.abort());
    controllers.current.clear();
    inFlight.current.clear();
  }, []);

  const load = useCallback((muscle: MuscleId) => {
    // One answer per muscle per version: a muscle already answered, here or in the copy on
    // the device, is a hit and costs no request.
    if (answersRef.current[muscle]) return;
    if (inFlight.current.has(muscle)) return;
    inFlight.current.add(muscle);
    const controller = new AbortController();
    controllers.current.add(controller);
    const url = `/api/catalogue/reference?muscle=${encodeURIComponent(muscle)}`;
    authFetch(url, { method: 'GET', signal: controller.signal })
      .then(async (res) => {
        if (controller.signal.aborted) return;
        if (res.status === 200) {
          const body = await res.json().catch(() => null);
          const payload = parseServerReference(body);
          const answer: ReferenceResponse = payload ? { status: 200, payload } : { status: 502 };
          // Only an answer worth keeping is written to the device: a failure is remembered for
          // this visit so it is not retried in a loop, but a reload is allowed to try again.
          if (answer.status === 200) writeStoredAnswer(muscle, answer);
          setAnswers((prev) => ({ ...prev, [muscle]: answer }));
          return;
        }
        setAnswers((prev) => ({ ...prev, [muscle]: { status: res.status } }));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setAnswers((prev) => ({ ...prev, [muscle]: { status: 0 } }));
      })
      .finally(() => {
        inFlight.current.delete(muscle);
        controllers.current.delete(controller);
      });
  }, []);

  const responseFor = useCallback(
    (muscle: MuscleId): ReferenceResponse | null => answers[muscle] || null,
    [answers],
  );

  // Stable identity: callers may put this in a dependency list without re-running on every
  // render and every answer.
  return useMemo(() => ({ responseFor, load }), [responseFor, load]);
}
