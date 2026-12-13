/**
 * Admin surface for the exercise catalogue and its videos.
 *
 * What it edits: an exercise's names, angle, pattern, equipment and review status, and
 * the video rows attached to it. Muscle and region are shown but not editable here:
 * moving an exercise to another region changes what the body map credits, so that is a
 * catalogue review, not an admin tweak.
 *
 * Every decision is append-only. The screen never rewrites a row: it appends a new one
 * with the signed-in admin's username and the current time, so history keeps who checked
 * what and when. Bulk approve names every video it will touch before it writes, and
 * writes one row per video.
 *
 * Copy here is English-only on purpose: it is an operations surface, not member copy.
 * All strings sit in COPY so they can be routed through t() without touching the logic.
 */
import { useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, Film, Search, ShieldCheck, ShieldX, XCircle } from 'lucide-react';
import type { CatalogExercise } from '../../../lib/exerciseCatalog/types';
import { MUSCLES } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { VideoDecision, VideoRow, VideoStatus } from '../../../lib/exerciseCatalog/library/types';
import { decisionRow, effectiveFor, parseVideoUrl, videoKey } from '../../../lib/exerciseCatalog/library/repository';
import type { CatalogueRepository } from '../../../lib/exerciseCatalog/library/repository';

export interface CatalogueAdminProps {
  exercises: CatalogExercise[];
  repository: CatalogueRepository;
  /** The signed-in admin's username. Never defaulted: a decision must name someone. */
  admin: string;
  /** Injectable clock, so a preview can show a stable timestamp. */
  now?: () => string;
  className?: string;
}

const COPY = {
  title: 'Exercise catalogue',
  sub: 'Review exercises and the video assigned to each. Every change records your name and the time.',
  search: 'Search exercises',
  allMuscles: 'All muscles',
  filters: { all: 'All', needsVideo: 'Needs a video', hasVideo: 'Has a video', draft: 'Draft only' } as const,
  empty: 'Nothing matches these filters.',
  bulk: (n: number) => `Approve ${n} selected video${n === 1 ? '' : 's'}`,
  bulkTitle: 'This writes one row per video',
  bulkConfirm: 'Commit these rows',
  cancel: 'Cancel',
  reviewer: 'reviewed by',
  addVideo: 'Add a video link',
  url: 'Video URL',
  videoTitle: 'Title',
  add: 'Add as proposed',
  verify: 'Mark checked',
  approve: 'Approve',
  reject: 'Reject',
  reopen: 'Reopen',
  readOnly: 'Muscle and region are set by catalogue review, not here.',
  statusLabels: {
    proposed: 'Proposed', verified: 'Checked', approved: 'Approved', rejected: 'Rejected', none: 'No video',
  } as Record<VideoStatus | 'none', string>,
  exerciseStatus: { draft: 'Draft', reviewed: 'Reviewed', retired: 'Retired' } as const,
};

const statusTone: Record<VideoStatus | 'none', string> = {
  proposed: 'border-white/15 bg-white/5 text-neutral-300',
  verified: 'border-sky-400/40 bg-sky-500/10 text-sky-200',
  approved: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200',
  rejected: 'border-rose-400/40 bg-rose-500/10 text-rose-200',
  none: 'border-white/10 bg-black/30 text-neutral-500',
};

function Chip({ children, tone }: { children: React.ReactNode; tone: string }) {
  return <span className={`shrink-0 rounded-full border px-1.5 py-px text-[9.5px] font-semibold ${tone}`}>{children}</span>;
}

export default function CatalogueAdmin({
  exercises, repository, admin, now = () => new Date().toISOString(), className,
}: CatalogueAdminProps) {
  const [rows, setRows] = useState<VideoRow[]>(() => repository.allVideos());
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleId | 'all'>('all');
  const [filter, setFilter] = useState<keyof typeof COPY.filters>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState<VideoDecision[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ url: '', title: '' });
  const [formError, setFormError] = useState('');

  const effective = useMemo(() => effectiveFor(repository), [repository, rows]);
  const videoFor = (exerciseId: string) => effective.find((row) => row.exerciseId === exerciseId);
  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return exercises.filter((exercise) => {
      const video = videoFor(exercise.id);
      if (muscle !== 'all' && exercise.primary.muscle !== muscle) return false;
      if (needle && !`${exercise.name.en} ${exercise.name.ar} ${exercise.id}`.toLowerCase().includes(needle)) return false;
      if (filter === 'needsVideo') return !video || video.status === 'rejected';
      if (filter === 'hasVideo') return Boolean(video) && video!.status !== 'rejected';
      if (filter === 'draft') return exercise.review.status === 'draft';
      return true;
    });
  }, [exercises, query, muscle, filter, effective]);

  const undecidedRows = useMemo(
    () => effective.filter((row) => row.status === 'verified' || row.status === 'proposed'),
    [effective],
  );
  const selectedRows = undecidedRows.filter((row) => selected.includes(row.exerciseId));
  const approvedCount = effective.filter((row) => row.status === 'approved').length;
  const missingCount = exercises.filter((exercise) => !videoFor(exercise.id)).length;

  const refresh = () => setRows(repository.allVideos());
  const append = (decision: VideoDecision, existing: VideoRow | undefined, provider: VideoRow['provider'], videoId: string) => {
    repository.appendVideo(decisionRow(decision, existing, admin, now(), provider, videoId));
    refresh();
  };
  const decide = (row: VideoRow, status: VideoStatus) => {
    append({ key: row.key, exerciseId: row.exerciseId, title: row.title, url: row.url, status }, row, row.provider, row.videoId);
    setSelected((current) => current.filter((id) => id !== row.exerciseId));
  };

  const toggle = (exerciseId: string) =>
    setSelected((current) => (current.includes(exerciseId) ? current.filter((id) => id !== exerciseId) : [...current, exerciseId]));

  const commitBulk = () => {
    if (!pending) return;
    const at = now();
    for (const decision of pending) {
      const existing = effective.find((row) => row.key === decision.key);
      repository.appendVideo(decisionRow(decision, existing, admin, at, existing?.provider ?? 'youtube', existing?.videoId ?? ''));
    }
    refresh();
    setPending(null);
    setSelected([]);
  };

  const addVideo = (exercise: CatalogExercise) => {
    const parsed = parseVideoUrl(form.url);
    if (!parsed) { setFormError('That does not look like a YouTube or Vimeo link.'); return; }
    if (!form.title.trim()) { setFormError('Give the video a title so the record reads on its own.'); return; }
    setFormError('');
    append({ key: videoKey(exercise.id, parsed.videoId), exerciseId: exercise.id, title: form.title.trim(), url: form.url.trim(), status: 'proposed' },
      videoFor(exercise.id), parsed.provider, parsed.videoId);
    setForm({ url: '', title: '' });
  };

  return (
    <section className={`gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-3 ${className || ''}`} data-testid="catalogue-admin">
      <header className="space-y-0.5">
        <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
          <Film className="w-4 h-4 text-sky-400" />
          {COPY.title}
        </h2>
        <p className="text-[11px] text-neutral-400">{COPY.sub}</p>
        <p className="text-[10px] text-neutral-500" data-testid="admin-counts">
          {exercises.length} exercises · {effective.length} with a video · {approvedCount} approved · {missingCount} without a video
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-1.5">
        <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-2 py-1">
          <Search className="w-3 h-3 text-neutral-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={COPY.search}
            className="w-32 bg-transparent text-[11px] text-neutral-200 outline-none placeholder:text-neutral-600"
          />
        </label>
        <select
          value={muscle}
          onChange={(event) => setMuscle(event.target.value as MuscleId | 'all')}
          className="rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-neutral-300"
        >
          <option value="all">{COPY.allMuscles}</option>
          {MUSCLES.map((entry) => (
            <option key={entry.id} value={entry.id}>{entry.label.en}</option>
          ))}
        </select>
        {(['all', 'needsVideo', 'hasVideo', 'draft'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              filter === key ? 'border-sky-400/50 bg-sky-500/15 text-sky-200' : 'border-white/10 bg-black/30 text-neutral-400'
            }`}
          >
            {COPY.filters[key]}
          </button>
        ))}
      </div>

      {selectedRows.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5">
          <p className="text-[11px] text-emerald-100">{selectedRows.length} video{selectedRows.length === 1 ? '' : 's'} selected</p>
          <button
            type="button"
            onClick={() => setPending(selectedRows.map((row) => ({
              key: row.key, exerciseId: row.exerciseId, title: row.title, url: row.url, status: 'approved' as VideoStatus,
            })))}
            className="rounded-lg bg-emerald-500/90 px-2 py-1 text-[11px] font-semibold text-emerald-950"
          >
            {COPY.bulk(selectedRows.length)}
          </button>
        </div>
      )}

      {pending && (
        <div className="rounded-xl border border-emerald-400/40 bg-black/40 p-2.5 space-y-1.5" data-testid="admin-bulk-confirm">
          <p className="text-[11px] font-semibold text-emerald-200">{COPY.bulkTitle}</p>
          <ul className="space-y-1">
            {pending.map((decision) => {
              const exercise = exercises.find((entry) => entry.id === decision.exerciseId);
              return (
                <li key={decision.key} className="text-[10.5px] text-neutral-300" data-testid="admin-bulk-row">
                  {exercise?.name.en ?? decision.exerciseId} · {decision.title}
                  <span className="text-neutral-500"> · {COPY.reviewer} {admin}</span>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-1.5 pt-0.5">
            <button type="button" onClick={commitBulk} className="rounded-lg bg-emerald-500/90 px-2 py-1 text-[11px] font-semibold text-emerald-950">
              {COPY.bulkConfirm}
            </button>
            <button type="button" onClick={() => setPending(null)} className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-neutral-300">
              {COPY.cancel}
            </button>
          </div>
        </div>
      )}

      <ul className="divide-y divide-white/5 rounded-xl border border-white/5 bg-black/20">
        {list.map((exercise) => {
          const video = videoFor(exercise.id);
          const status = video ? video.status : 'none';
          const isEditing = editing === exercise.id;
          const muscleLabel = MUSCLES.find((entry) => entry.id === exercise.primary.muscle)?.label.en;
          return (
            <li key={exercise.id} className="px-2 py-1.5" data-testid="admin-row">
              <div className="flex items-start gap-1.5">
                {video && (status === 'verified' || status === 'proposed') ? (
                  <input
                    type="checkbox"
                    checked={selected.includes(exercise.id)}
                    onChange={() => toggle(exercise.id)}
                    className="mt-0.5 h-3 w-3 accent-emerald-500"
                    aria-label={`Select ${exercise.name.en}`}
                  />
                ) : (
                  <span className="mt-0.5 h-3 w-3 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] text-neutral-200">
                    {exercise.name.en}
                    <span className="text-neutral-500"> · {muscleLabel}</span>
                  </p>
                  <p className="truncate text-[10px] text-neutral-500">
                    {exercise.angle} · {exercise.pattern} · {exercise.equipment}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    <Chip tone={statusTone[status]}>{COPY.statusLabels[status]}</Chip>
                    <Chip tone="border-white/10 bg-black/30 text-neutral-400">{COPY.exerciseStatus[exercise.review.status]}</Chip>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditing(isEditing ? null : exercise.id); setForm({ url: '', title: '' }); setFormError(''); }}
                  className="shrink-0 rounded-lg border border-white/10 px-1.5 py-0.5 text-[10px] text-neutral-300"
                >
                  {isEditing ? COPY.cancel : 'Edit'}
                </button>
              </div>

              {video && (
                <div className="mt-1 flex flex-wrap items-center gap-1.5 ps-4.5">
                  <a href={video.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 text-[10px] text-sky-300">
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span className="truncate">{video.title}</span>
                  </a>
                  <span className="text-[9.5px] text-neutral-500">{video.reviewedBy} · {video.checkedAt.slice(0, 10)}</span>
                  {status !== 'approved' && status !== 'rejected' && (
                    <>
                      <button type="button" onClick={() => decide(video, 'approved')} className="flex items-center gap-0.5 rounded-full border border-emerald-400/40 px-1.5 py-px text-[9.5px] text-emerald-200">
                        <CheckCircle2 className="w-3 h-3" />{COPY.approve}
                      </button>
                      {status === 'proposed' && (
                        <button type="button" onClick={() => decide(video, 'verified')} className="flex items-center gap-0.5 rounded-full border border-sky-400/40 px-1.5 py-px text-[9.5px] text-sky-200">
                          <ShieldCheck className="w-3 h-3" />{COPY.verify}
                        </button>
                      )}
                    </>
                  )}
                  {status !== 'rejected' && (
                    <button type="button" onClick={() => decide(video, 'rejected')} className="flex items-center gap-0.5 rounded-full border border-rose-400/40 px-1.5 py-px text-[9.5px] text-rose-200">
                      <ShieldX className="w-3 h-3" />{COPY.reject}
                    </button>
                  )}
                  {status === 'rejected' && (
                    <button type="button" onClick={() => decide(video, 'verified')} className="flex items-center gap-0.5 rounded-full border border-white/15 px-1.5 py-px text-[9.5px] text-neutral-300">
                      <XCircle className="w-3 h-3" />{COPY.reopen}
                    </button>
                  )}
                </div>
              )}

              {isEditing && (
                <div className="mt-2 space-y-2 rounded-xl border border-white/10 bg-black/30 p-2" data-testid="admin-editor">
                  <p className="text-[10px] uppercase tracking-wide text-neutral-500">{COPY.addVideo}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      value={form.url}
                      onChange={(event) => setForm({ ...form, url: event.target.value })}
                      placeholder={COPY.url}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-neutral-200 outline-none placeholder:text-neutral-600"
                    />
                    <input
                      value={form.title}
                      onChange={(event) => setForm({ ...form, title: event.target.value })}
                      placeholder={COPY.videoTitle}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-neutral-200 outline-none placeholder:text-neutral-600"
                    />
                    <button type="button" onClick={() => addVideo(exercise)} className="rounded-lg border border-sky-400/40 px-2 py-1 text-[10.5px] text-sky-200">
                      {COPY.add}
                    </button>
                  </div>
                  {formError && <p className="text-[10px] text-rose-300">{formError}</p>}
                  <p className="text-[10px] text-neutral-500">{COPY.readOnly}</p>
                </div>
              )}
            </li>
          );
        })}
        {list.length === 0 && <li className="px-2 py-3 text-center text-[11px] text-neutral-500">{COPY.empty}</li>}
      </ul>
    </section>
  );
}
