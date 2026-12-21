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
 * Copy is bilingual like the member side: COPY holds English and Arabic for every string,
 * English first as the source of truth, and the screen picks by the app's language so it
 * sits next to the Arabic packages panel without switching language mid-app.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, Film, Search, ShieldCheck, ShieldX, XCircle } from 'lucide-react';
import type { CatalogExercise } from '../../../lib/exerciseCatalog/types';
import { MUSCLES } from '../../../lib/exerciseCatalog/taxonomy';
import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';
import type { AppendFailure, AppendResult, BulkResult, VideoDecision, VideoRow, VideoStatus } from '../../../lib/exerciseCatalog/library/types';
import { decisionRow, parseVideoUrl, videoKey } from '../../../lib/exerciseCatalog/library/repository';
import type { CatalogueRepository } from '../../../lib/exerciseCatalog/library/repository';
import { useLang } from '../../../lib/lang';

export interface CatalogueAdminProps {
  exercises: CatalogExercise[];
  repository: CatalogueRepository;
  /** The signed-in admin's username. Never defaulted: a decision must name someone. */
  admin: string;
  /** Injectable clock, so a preview can show a stable timestamp. */
  now?: () => string;
  className?: string;
}

type Copy = { en: string; ar: string };

const COPY = {
  title: { en: 'Exercise catalogue', ar: 'كتالوج التمارين' },
  sub: {
    en: 'Review exercises and the video assigned to each. Every change records your name and the time.',
    ar: 'راجع التمارين والفيديو بتاع كل واحد. كل تغيير بيتسجل باسمك والوقت.',
  },
  search: { en: 'Search exercises', ar: 'دوّر على تمرين' },
  allMuscles: { en: 'All muscles', ar: 'كل العضلات' },
  filters: {
    all: { en: 'All', ar: 'الكل' },
    needsVideo: { en: 'Needs a video', ar: 'من غير فيديو' },
    hasVideo: { en: 'Has a video', ar: 'فيه فيديو' },
    draft: { en: 'Draft only', ar: 'مسودات بس' },
  },
  empty: { en: 'Nothing matches these filters.', ar: 'مفيش حاجة مطابقة للفلاتر دي.' },
  counts: {
    en: (n: number, withVideo: number, approved: number, missing: number) =>
      `${n} exercises · ${withVideo} with a video · ${approved} approved · ${missing} without a video`,
    ar: (n: number, withVideo: number, approved: number, missing: number) =>
      `${n} تمرين · ${withVideo} بفيديو · ${approved} معتمد · ${missing} من غير فيديو`,
  },
  bulk: {
    en: (n: number) => `Approve ${n} selected video${n === 1 ? '' : 's'}`,
    ar: (n: number) => `اعتماد ${n} فيديو مختار`,
  },
  selectedCount: { en: (n: number) => `${n} selected`, ar: (n: number) => `${n} مختار` },
  bulkTitle: { en: 'This writes one row per video', ar: 'هيتكتب صف لكل فيديو' },
  bulkConfirm: { en: 'Commit these rows', ar: 'سجّل الصفوف دي' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  edit: { en: 'Edit', ar: 'تعديل' },
  reviewer: { en: 'reviewed by', ar: 'راجعه' },
  addVideo: { en: 'Add a video link', ar: 'ضيف رابط فيديو' },
  url: { en: 'Video URL', ar: 'رابط الفيديو' },
  videoTitle: { en: 'Title', ar: 'العنوان' },
  add: { en: 'Add as proposed', ar: 'ضيفه كمقترح' },
  verify: { en: 'Mark checked', ar: 'اتأكد منه' },
  approve: { en: 'Approve', ar: 'اعتماد' },
  reject: { en: 'Reject', ar: 'رفض' },
  reopen: { en: 'Reopen', ar: 'رجّعه' },
  notice: {
    saved: { en: 'Saved', ar: 'اتسجل' },
    bulk: { en: (n: number) => `${n} rows written`, ar: (n: number) => `اتكتب ${n} صف` },
    notWritten: { en: 'not written', ar: 'متسجلش' },
    stale: { en: 'superseded - reload and decide again', ar: 'اتغيّر بتسجيل أحدث — حدّث وقرر تاني' },
    failed: { en: 'the server refused it', ar: 'السيرفر رفضه' },
    loading: { en: 'Loading the catalogue…', ar: 'بيحمّل الكتالوج…' },
    loadFailed: { en: 'Could not load the catalogue', ar: 'مش قادر يحمّل الكتالوج' },
  },
  readOnly: {
    en: 'Muscle and region are set by catalogue review, not here.',
    ar: 'العضلة والمنطقة بتتحدد من مراجعة الكتالوج، مش من هنا.',
  },
  statusLabels: {
    proposed: { en: 'Proposed', ar: 'مقترح' },
    verified: { en: 'Checked', ar: 'متأكد' },
    approved: { en: 'Approved', ar: 'معتمد' },
    rejected: { en: 'Rejected', ar: 'مرفوض' },
    none: { en: 'No video', ar: 'مفيش فيديو' },
  } as Record<VideoStatus | 'none', Copy>,
  exerciseStatus: {
    draft: { en: 'Draft', ar: 'مسودة' },
    reviewed: { en: 'Reviewed', ar: 'مراجَع' },
    retired: { en: 'Retired', ar: 'مسحوب' },
  } as Record<'draft' | 'reviewed' | 'retired', Copy>,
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
  const { lang } = useLang();
  const copy = (entry: { en: string; ar: string }) => entry[lang] ?? entry.en;
  const [rows, setRows] = useState<VideoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleId | 'all'>('all');
  const [filter, setFilter] = useState<keyof typeof COPY.filters>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState<VideoDecision[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ url: '', title: '' });
  const [formError, setFormError] = useState('');

  const effective = rows;
  const videoFor = (exerciseId: string) => effective.find((row) => row.exerciseId === exerciseId);
  /**
   * The one answer to "does this exercise have a video", and every number on the screen comes
   * from it. The header used to count video rows instead, so it claimed 42 exercises had a
   * video while the list and the «فيه فيديو» filter — which ask this question — found none.
   */
  const hasVideo = (exerciseId: string) => {
    const video = videoFor(exerciseId);
    return Boolean(video) && video!.status !== 'rejected';
  };
  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return exercises.filter((exercise) => {
      if (muscle !== 'all' && exercise.primary.muscle !== muscle) return false;
      if (needle && !`${exercise.name.en} ${exercise.name.ar} ${exercise.id}`.toLowerCase().includes(needle)) return false;
      if (filter === 'needsVideo') return !hasVideo(exercise.id);
      if (filter === 'hasVideo') return hasVideo(exercise.id);
      if (filter === 'draft') return exercise.review.status === 'draft';
      return true;
    });
  }, [exercises, query, muscle, filter, effective]);

  const undecidedRows = useMemo(
    () => effective.filter((row) => row.status === 'verified' || row.status === 'proposed'),
    [effective],
  );
  const selectedRows = undecidedRows.filter((row) => selected.includes(row.exerciseId));
  /** The header's four numbers, all counted over exercises, never over rows. */
  const withVideoCount = exercises.filter((exercise) => hasVideo(exercise.id)).length;
  const approvedCount = exercises.filter((exercise) => videoFor(exercise.id)?.status === 'approved').length;
  const missingCount = exercises.length - withVideoCount;

  const refresh = useCallback(async () => {
    try {
      setRows(await repository.effective());
      setLoading(false);
    } catch (error) {
      setLoading(false);
      setNotice({ tone: 'error', text: `${copy(COPY.notice.loadFailed)}: ${(error as Error).message}` });
    }
  }, [repository, lang]);

  useEffect(() => { void refresh(); }, [refresh]);

  const report = (result: AppendResult) => {
    if ('row' in result) {
      setNotice({ tone: 'ok', text: `${copy(COPY.notice.saved)}: ${result.row.status}` });
      return;
    }
    const { reason, message } = result as { reason: AppendFailure; message: string };
    const why = reason === 'stale_decision' ? copy(COPY.notice.stale) : message || copy(COPY.notice.failed);
    setNotice({ tone: reason === 'stale_decision' ? 'warn' : 'error', text: `${copy(COPY.notice.notWritten)} - ${why}` });
  };

  const append = async (decision: VideoDecision, existing: VideoRow | undefined, provider: VideoRow['provider'], videoId: string) => {
    const result = await repository.appendVideo(decisionRow(decision, existing, admin, now(), provider, videoId));
    report(result);
    await refresh();
  };
  const decide = async (row: VideoRow, status: VideoStatus) => {
    await append({ key: row.key, exerciseId: row.exerciseId, title: row.title, url: row.url, status }, row, row.provider, row.videoId);
    setSelected((current) => current.filter((id) => id !== row.exerciseId));
  };

  const toggle = (exerciseId: string) =>
    setSelected((current) => (current.includes(exerciseId) ? current.filter((id) => id !== exerciseId) : [...current, exerciseId]));

  const commitBulk = async () => {
    if (!pending) return;
    const at = now();
    const rowsToWrite = pending.map((decision) => {
      const existing = effective.find((row) => row.key === decision.key);
      return decisionRow(decision, existing, admin, at, existing?.provider ?? 'youtube', existing?.videoId ?? '');
    });
    const result: BulkResult = await repository.appendMany(rowsToWrite);
    const missed = result.results.filter((item) => item.status !== 'written');
    const reasons = [...new Set(missed.map((item) => item.status === 'stale_decision' ? copy(COPY.notice.stale) : (item.message || copy(COPY.notice.failed))))];
    setNotice({
      tone: missed.length === 0 ? 'ok' : 'warn',
      text: missed.length === 0
        ? COPY.notice.bulk[lang](result.written)
        : `${COPY.notice.bulk[lang](result.written)} · ${missed.length} ${copy(COPY.notice.notWritten)}: ${reasons.join('; ')}`,
    });
    await refresh();
    setPending(null);
    setSelected([]);
  };

  const addVideo = async (exercise: CatalogExercise) => {
    const parsed = parseVideoUrl(form.url);
    if (!parsed) { setFormError('That does not look like a YouTube or Vimeo link.'); return; }
    if (!form.title.trim()) { setFormError('Give the video a title so the record reads on its own.'); return; }
    setFormError('');
    await append({ key: videoKey(exercise.id, parsed.videoId), exerciseId: exercise.id, title: form.title.trim(), url: form.url.trim(), status: 'proposed' },
      videoFor(exercise.id), parsed.provider, parsed.videoId);
    setForm({ url: '', title: '' });
  };

  return (
    <section
      className={`gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-3 ${className || ''}`}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      data-testid="catalogue-admin"
    >
      <header className="space-y-0.5">
        <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
          <Film className="w-4 h-4 text-sky-400" />
          {copy(COPY.title)}
        </h2>
        <p className="text-[11px] text-neutral-400">{copy(COPY.sub)}</p>
        <p className="text-[10px] text-neutral-500" data-testid="admin-counts">
          {COPY.counts[lang](exercises.length, withVideoCount, approvedCount, missingCount)}
        </p>
      </header>

      {notice && (
        <p
          data-testid="admin-notice"
          className={`rounded-lg border px-2 py-1 text-[10.5px] ${
            notice.tone === 'ok' ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-100'
              : notice.tone === 'warn' ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
              : 'border-rose-400/40 bg-rose-500/10 text-rose-100'
          }`}
        >
          {notice.text}
        </p>
      )}
      {loading && <p className="text-[11px] text-neutral-500">{copy(COPY.notice.loading)}</p>}

      <div className="flex flex-wrap items-center gap-1.5">
        <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-2 py-1">
          <Search className="w-3 h-3 text-neutral-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            /* A placeholder is not a name: the accessibility tree showed a bare textbox. */
            aria-label={copy(COPY.search)}
            placeholder={copy(COPY.search)}
            className="w-32 bg-transparent text-[11px] text-neutral-200 outline-none placeholder:text-neutral-600"
          />
        </label>
        <select
          value={muscle}
          onChange={(event) => setMuscle(event.target.value as MuscleId | 'all')}
          className="rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-neutral-300"
        >
          <option value="all">{copy(COPY.allMuscles)}</option>
          {MUSCLES.map((entry) => (
            <option key={entry.id} value={entry.id}>{entry.label[lang]}</option>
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
            {copy(COPY.filters[key])}
          </button>
        ))}
      </div>

      {selectedRows.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5">
          <p className="text-[11px] text-emerald-100">{COPY.selectedCount[lang](selectedRows.length)}</p>
          <button
            type="button"
            onClick={() => setPending(selectedRows.map((row) => ({
              key: row.key, exerciseId: row.exerciseId, title: row.title, url: row.url, status: 'approved' as VideoStatus,
            })))}
            className="rounded-lg bg-emerald-500/90 px-2 py-1 text-[11px] font-semibold text-emerald-950"
          >
            {COPY.bulk[lang](selectedRows.length)}
          </button>
        </div>
      )}

      {pending && (
        <div className="rounded-xl border border-emerald-400/40 bg-black/40 p-2.5 space-y-1.5" data-testid="admin-bulk-confirm">
          <p className="text-[11px] font-semibold text-emerald-200">{copy(COPY.bulkTitle)}</p>
          <ul className="space-y-1">
            {pending.map((decision) => {
              const exercise = exercises.find((entry) => entry.id === decision.exerciseId);
              return (
                <li key={decision.key} className="text-[10.5px] text-neutral-300" data-testid="admin-bulk-row">
                  {exercise?.name.en ?? decision.exerciseId} · {decision.title}
                  <span className="text-neutral-500"> · {copy(COPY.reviewer)} {admin}</span>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-1.5 pt-0.5">
            <button type="button" onClick={() => void commitBulk()} className="rounded-lg bg-emerald-500/90 px-2 py-1 text-[11px] font-semibold text-emerald-950">
              {copy(COPY.bulkConfirm)}
            </button>
            <button type="button" onClick={() => setPending(null)} className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-neutral-300">
              {copy(COPY.cancel)}
            </button>
          </div>
        </div>
      )}

      <ul className="divide-y divide-white/5 rounded-xl border border-white/5 bg-black/20">
        {list.map((exercise) => {
          const video = videoFor(exercise.id);
          const status = video ? video.status : 'none';
          const isEditing = editing === exercise.id;
          const muscleLabel = MUSCLES.find((entry) => entry.id === exercise.primary.muscle)?.label[lang];
          return (
            <li key={exercise.id} className="px-2 py-1.5" data-testid="admin-row">
              <div className="flex items-start gap-1.5">
                {video && (status === 'verified' || status === 'proposed') ? (
                  <input
                    type="checkbox"
                    checked={selected.includes(exercise.id)}
                    onChange={() => toggle(exercise.id)}
                    className="mt-0.5 h-3 w-3 accent-emerald-500"
                    aria-label={`${copy(COPY.edit)} ${exercise.name[lang]}`}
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
                    <Chip tone={statusTone[status]}>{copy(COPY.statusLabels[status])}</Chip>
                    <Chip tone="border-white/10 bg-black/30 text-neutral-400">{copy(COPY.exerciseStatus[exercise.review.status])}</Chip>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditing(isEditing ? null : exercise.id); setForm({ url: '', title: '' }); setFormError(''); }}
                  className="shrink-0 rounded-lg border border-white/10 px-1.5 py-0.5 text-[10px] text-neutral-300"
                >
                  {isEditing ? copy(COPY.cancel) : copy(COPY.edit)}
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
                      <button type="button" onClick={() => void decide(video, 'approved')} className="flex items-center gap-0.5 rounded-full border border-emerald-400/40 px-1.5 py-px text-[9.5px] text-emerald-200">
                        <CheckCircle2 className="w-3 h-3" />{copy(COPY.approve)}
                      </button>
                      {status === 'proposed' && (
                        <button type="button" onClick={() => void decide(video, 'verified')} className="flex items-center gap-0.5 rounded-full border border-sky-400/40 px-1.5 py-px text-[9.5px] text-sky-200">
                          <ShieldCheck className="w-3 h-3" />{copy(COPY.verify)}
                        </button>
                      )}
                    </>
                  )}
                  {status !== 'rejected' && (
                    <button type="button" onClick={() => void decide(video, 'rejected')} className="flex items-center gap-0.5 rounded-full border border-rose-400/40 px-1.5 py-px text-[9.5px] text-rose-200">
                      <ShieldX className="w-3 h-3" />{copy(COPY.reject)}
                    </button>
                  )}
                  {status === 'rejected' && (
                    <button type="button" onClick={() => void decide(video, 'verified')} className="flex items-center gap-0.5 rounded-full border border-white/15 px-1.5 py-px text-[9.5px] text-neutral-300">
                      <XCircle className="w-3 h-3" />{copy(COPY.reopen)}
                    </button>
                  )}
                </div>
              )}

              {isEditing && (
                <div className="mt-2 space-y-2 rounded-xl border border-white/10 bg-black/30 p-2" data-testid="admin-editor">
                  <p className="text-[10px] uppercase tracking-wide text-neutral-500">{copy(COPY.addVideo)}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      value={form.url}
                      onChange={(event) => setForm({ ...form, url: event.target.value })}
                      placeholder={copy(COPY.url)}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-neutral-200 outline-none placeholder:text-neutral-600"
                    />
                    <input
                      value={form.title}
                      onChange={(event) => setForm({ ...form, title: event.target.value })}
                      placeholder={copy(COPY.videoTitle)}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-neutral-200 outline-none placeholder:text-neutral-600"
                    />
                    <button type="button" onClick={() => void addVideo(exercise)} className="rounded-lg border border-sky-400/40 px-2 py-1 text-[10.5px] text-sky-200">
                      {copy(COPY.add)}
                    </button>
                  </div>
                  {formError && <p className="text-[10px] text-rose-300">{formError}</p>}
                  <p className="text-[10px] text-neutral-500">{copy(COPY.readOnly)}</p>
                </div>
              )}
            </li>
          );
        })}
        {list.length === 0 && <li className="px-2 py-3 text-center text-[11px] text-neutral-500">{copy(COPY.empty)}</li>}
      </ul>
    </section>
  );
}
