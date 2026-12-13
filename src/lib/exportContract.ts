/**
 * One column contract for every export the app produces.
 *
 * The XLSX writer and the PDF writer both read this module, so a column can never exist in
 * one format and be missing from the other. The English headers are the same names the sheet
 * parser recognizes on re-import, which keeps the export -> edit -> re-import loop working.
 */

export type ExportSectionId = 'plan' | 'setsLog' | 'warmups' | 'notes' | 'analytics';

export interface ExportColumn {
  /** Stable key the writers use to pull a cell value. */
  key: string;
  /** English header: identical in XLSX and PDF, and recognized by the importer. */
  en: string;
  /** Arabic header, used when the export language is Arabic. */
  ar: string;
  width?: number;
  align?: 'left' | 'center' | 'right';
  /** Compact header for the PDF day table, where a narrow column cannot fit the full name.
   *  The full name still appears in the legend printed under the table. */
  pdfShort?: string;
}

export interface ExportShape {
  weeks: number;
  unit: string;
  hasRpe: boolean;
  hasRir: boolean;
  hasPrevious?: boolean;
}

const base = (key: string, en: string, ar: string, width = 14, align: ExportColumn['align'] = 'left'): ExportColumn =>
  ({ key, en, ar, width, align });

export function planFixedColumns(shape: ExportShape): ExportColumn[] {
  const cols: ExportColumn[] = [
    base('index', '#', '#', 5, 'center'),
    base('day', 'Day', 'اليوم', 18),
    base('type', 'Type', 'النوع', 12, 'center'),
    base('exercise', 'Exercise', 'التمرين', 30),
    base('sets', 'Sets', 'المجموعات', 8, 'center'),
    base('reps', 'Reps', 'التكرارات', 10, 'center'),
    // Rest after each set, in seconds. Empty means the exercise sets none, which the app
    // reads as "use the member's Profile default", so an empty cell is not zero.
    base('rest', 'Rest (s)', 'الراحة (ث)', 9, 'center'),
  ];
  if (shape.hasRpe) cols.push(base('targetRpe', 'Target RPE', 'RPE المستهدف', 11, 'center'));
  if (shape.hasRir) cols.push(base('targetRir', 'Target RIR', 'RIR المستهدف', 11, 'center'));
  cols.push(base('notes', 'Coach Notes', 'ملاحظات المدرب', 28));
  cols.push(base('video', 'Video', 'الفيديو', 22));
  if (shape.hasPrevious) cols.push(base('previous', 'Previous', 'السابق', 16));
  return cols;
}

export function planWeekColumns(week: number, shape: ExportShape): ExportColumn[] {
  const cols: ExportColumn[] = [
    base(`w${week}.done`, `Week ${week} Done`, `الأسبوع ${week} تم`, 11, 'center'),
    base(`w${week}.weight`, `Week ${week} Weight (${shape.unit})`, `الأسبوع ${week} الوزن (${shape.unit})`, 13, 'center'),
    base(`w${week}.reps`, `Week ${week} Reps`, `الأسبوع ${week} التكرارات`, 11, 'center'),
  ];
  if (shape.hasRpe) cols.push(base(`w${week}.rpe`, `Week ${week} RPE`, `الأسبوع ${week} RPE`, 10, 'center'));
  if (shape.hasRir) cols.push(base(`w${week}.rir`, `Week ${week} RIR`, `الأسبوع ${week} RIR`, 10, 'center'));
  cols.push(base(`w${week}.setBreakdown`, `Week ${week} Set Breakdown`, `الأسبوع ${week} تفصيل المجموعات`, 24));
  cols.push(base(`w${week}.notes`, `Week ${week} Notes`, `الأسبوع ${week} ملاحظات`, 24));
  // Per-set performance times, pipe-separated in set order. Exported so an edit and
  // re-import cannot lose when a set was actually performed.
  cols.push(base(`w${week}.setTimes`, `Week ${week} Set Times`, `الأسبوع ${week} أوقات المجموعات`, 22));
  // One token per set in set order: working, warmup, drop or failure. Exported so a
  // warm-up cannot come back from an edit as a working set.
  cols.push(base(`w${week}.setTypes`, `Week ${week} Set Types`, `الأسبوع ${week} أنواع المجموعات`, 20));
  return cols;
}

export function planColumns(shape: ExportShape): ExportColumn[] {
  const cols = planFixedColumns(shape);
  for (let w = 1; w <= Math.max(1, shape.weeks); w++) cols.push(...planWeekColumns(w, shape));
  return cols;
}

export function setsLogColumns(shape: ExportShape): ExportColumn[] {
  const cols: ExportColumn[] = [
    base('week', 'Week', 'الأسبوع', 8, 'center'),
    base('category', 'Category', 'الفئة', 12),
    base('day', 'Day', 'اليوم', 18),
    base('exercise', 'Exercise', 'التمرين', 28),
    base('superset', 'Superset', 'سوبر سيت', 10, 'center'),
    base('setNumber', 'Set #', 'رقم المجموعة', 8, 'center'),
    base('target', 'Target', 'المستهدف', 14, 'center'),
  ];
  if (shape.hasRpe) cols.push(base('targetRpe', 'Target RPE', 'RPE المستهدف', 11, 'center'));
  if (shape.hasRir) cols.push(base('targetRir', 'Target RIR', 'RIR المستهدف', 11, 'center'));
  cols.push(
    base('weight', 'Weight', 'الوزن', 10, 'center'),
    base('unit', 'Unit', 'الوحدة', 8, 'center'),
    base('reps', 'Reps', 'التكرارات', 10, 'center'),
  );
  if (shape.hasRpe) cols.push(base('actualRpe', 'Actual RPE', 'RPE الفعلي', 11, 'center'));
  if (shape.hasRir) cols.push(base('actualRir', 'Actual RIR', 'RIR الفعلي', 11, 'center'));
  cols.push(
    base('done', 'Done', 'تم', 8, 'center'),
    base('exerciseNote', 'Exercise Note', 'ملاحظة التمرين', 26),
    base('updatedAt', 'Updated At', 'آخر تحديث', 18),
  );
  return cols;
}

export function warmupColumns(): ExportColumn[] {
  return [
    base('index', 'Warm-up #', 'رقم الإحماء', 9, 'center'),
    base('name', 'Warm-up Exercise', 'تمرين الإحماء', 26),
    base('minutes', 'Duration (Min)', 'المدة (دقيقة)', 12, 'center'),
    base('targetSets', 'Target Sets', 'المجموعات المستهدفة', 12, 'center'),
    base('target', 'Target Reps / Cue', 'التكرارات / التوجيه', 22),
    base('week', 'Week', 'الأسبوع', 8, 'center'),
    base('completed', 'Completed', 'مكتمل', 10, 'center'),
    base('setSummary', 'Warm-up Sets Summary', 'ملخص مجموعات الإحماء', 26),
    base('updatedAt', 'Updated At', 'آخر تحديث', 18),
  ];
}

export function notesColumns(): ExportColumn[] {
  return [
    base('noteType', 'Note Type', 'نوع الملاحظة', 14),
    base('week', 'Week', 'الأسبوع', 8, 'center'),
    base('scope', 'Day / Scope', 'اليوم / النطاق', 18),
    base('exercise', 'Exercise', 'التمرين', 26),
    base('text', 'Notes / Feedback', 'الملاحظات / التقييم', 40),
    base('updatedAt', 'Updated At', 'آخر تحديث', 18),
  ];
}

export function analyticsColumns(shape: ExportShape): ExportColumn[] {
  const cols: ExportColumn[] = [
    base('day', 'Training Day', 'يوم التدريب', 20),
    base('week', 'Week', 'الأسبوع', 8, 'center'),
    base('done', 'Exercises Done', 'تمارين مكتملة', 14, 'center'),
    base('dayExercises', 'Day Exercises', 'تمارين اليوم', 13, 'center'),
    base('completion', 'Completion %', 'نسبة الإنجاز', 13, 'center'),
    base('setsLogged', 'Sets Logged', 'مجموعات مسجلة', 13, 'center'),
  ];
  if (shape.hasRpe) cols.push(base('avgRpe', 'Avg RPE', 'متوسط RPE', 11, 'center'));
  if (shape.hasRir) cols.push(base('avgRir', 'Avg RIR', 'متوسط RIR', 11, 'center'));
  cols.push(base('feedback', 'Day Session Feedback', 'تقييم الجلسة', 30));
  return cols;
}

export function sectionColumns(id: ExportSectionId, shape: ExportShape): ExportColumn[] {
  switch (id) {
    case 'plan': return planColumns(shape);
    case 'setsLog': return setsLogColumns(shape);
    case 'warmups': return warmupColumns();
    case 'notes': return notesColumns();
    case 'analytics': return analyticsColumns(shape);
  }
}

export function sectionHeaders(id: ExportSectionId, shape: ExportShape, lang: 'en' | 'ar' = 'en'): string[] {
  return sectionColumns(id, shape).map(c => (lang === 'ar' ? c.ar : c.en));
}

export const SECTION_TITLES: Record<ExportSectionId, { en: string; ar: string }> = {
  plan: { en: 'Workout Plan', ar: 'خطة التمرين' },
  setsLog: { en: 'Set-by-Set Log', ar: 'سجل المجموعات' },
  warmups: { en: 'Warm-up & Hydration', ar: 'الإحماء والترطيب' },
  notes: { en: 'Notes & Instructions', ar: 'الملاحظات والتعليمات' },
  analytics: { en: 'Daily Analytics', ar: 'التحليلات اليومية' },
};

export function shapeFromPlan(plan: {
  weeks?: number;
  defaultWeightUnit?: string;
  hasRpeColumn?: boolean;
  hasRirColumn?: boolean;
}, hasPrevious = false): ExportShape {
  return {
    weeks: Math.max(1, Number(plan.weeks) || 1),
    unit: (plan.defaultWeightUnit || 'kg').toUpperCase(),
    hasRpe: Boolean(plan.hasRpeColumn),
    hasRir: Boolean(plan.hasRirColumn),
    hasPrevious,
  };
}

/**
 * The standard upload layout: the columns a coach fills in and the importer reads.
 * The downloadable template is exactly this header row and nothing else.
 */
export function templateColumns(unit: string): ExportColumn[] {
  return [
    base('day', 'Day', 'اليوم', 18),
    base('exercise', 'Exercises', 'التمارين', 30),
    base('sets', 'Sets', 'المجموعات', 8, 'center'),
    base('reps', 'Reps', 'التكرارات', 10, 'center'),
    base('rpe', 'RPE', 'RPE', 8, 'center'),
    base('rir', 'RIR', 'RIR', 8, 'center'),
    base('weight', `Weight (${unit})`, `الوزن (${unit})`, 12, 'center'),
    base('actualReps', 'Actual Reps', 'التكرارات الفعلية', 12, 'center'),
    base('notes', 'Notes', 'ملاحظات', 28),
    base('video', 'Video URL', 'رابط الفيديو', 24),
  ];
}

/**
 * The per-week row the printable formats use: one row per week of one exercise.
 * The PDF renders this today; keeping the labels here means the printed table and the
 * spreadsheet's per-week column group always read the same way.
 */
export function weekRowColumns(shape: ExportShape): ExportColumn[] {
  const metricSuffix = [shape.hasRpe ? 'RPE' : '', shape.hasRir ? 'RIR' : ''].filter(Boolean).join('/');
  const cols: ExportColumn[] = [
    base('week', 'Week', 'الأسبوع', 13, 'center'),
    base('done', 'Done', 'تم', 13, 'center'),
    base(
      'sets',
      metricSuffix ? `Logged Sets & Notes (Wt x Reps - ${metricSuffix})` : 'Logged Sets & Notes (Weight x Reps)',
      metricSuffix ? `المجموعات والملاحظات (وزن × تكرار - ${metricSuffix})` : 'المجموعات والملاحظات (وزن × تكرار)',
      60
    ),
  ];
  if (shape.hasRpe) cols.push(base('rpeAvg', 'RPE Avg', 'متوسط RPE', 16, 'center'));
  if (shape.hasRir) cols.push(base('rirAvg', 'RIR Avg', 'متوسط RIR', 16, 'center'));
  return cols;
}

/**
 * The printable day table: one row per exercise, in the sheet's order, with the same column
 * names as the plan sheet. Weeks are collapsed into a single cell per exercise so the table
 * still fits a page.
 */
/**
 * What the Type cell says for one exercise, in every export that has a Type column.
 *
 * The workbook and the printed plan must agree on this, because the sheet is also what the
 * importer reads back: "Superset (A)" is written here and unwrapped by the parser to "A".
 */
export function supersetCellText(exercise: { isSuperset?: boolean; supersetGroup?: string }): string {
  if (!exercise.isSuperset) return 'Standard';
  const group = (exercise.supersetGroup || '').trim();
  return group ? `Superset (${group})` : 'Superset';
}

export function dayTableColumns(shape: ExportShape): ExportColumn[] {
  const cols: ExportColumn[] = [
    base('index', '#', '#', 8, 'center'),
    // The plan sheet's Type column, so a printed plan says which exercises are paired
    // instead of leaving the pairing to the member's memory.
    base('type', 'Type', 'النوع', 34, 'center'),
    base('exercise', 'Exercise', 'التمرين', 30),
    base('sets', 'Sets', 'المجموعات', 10, 'center'),
    base('reps', 'Reps', 'التكرارات', 12, 'center'),
  ];
  if (shape.hasRpe) cols.push({ ...base('targetRpe', 'Target RPE', 'RPE المستهدف', 14, 'center'), pdfShort: 'RPE' });
  if (shape.hasRir) cols.push({ ...base('targetRir', 'Target RIR', 'RIR المستهدف', 14, 'center'), pdfShort: 'RIR' });
  cols.push(
    base('notes', 'Coach Notes', 'ملاحظات المدرب', 32),
    base('weeks', 'Weekly Logs', 'سجل الأسابيع', 88),
  );
  return cols;
}

/** One-line legend printed under a day table, built from the same column list. */
export function dayTableLegend(shape: ExportShape, lang: 'en' | 'ar' = 'en'): string {
  const cols = dayTableColumns(shape).map((c) => (lang === 'ar' ? c.ar : c.en));
  return lang === 'ar'
    ? `الأعمدة: ${cols.join(' · ')} — كل سطر في سجل الأسابيع هو أسبوع: الوزن × التكرار (RPE/RIR).`
    : `Columns: ${cols.join(' · ')} — each line in Weekly Logs is one week: weight x reps (RPE/RIR).`;
}
