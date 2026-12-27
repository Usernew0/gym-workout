import { supersetCellText } from './exportContract.js';
import type {
  ExerciseLogEntry,
  SetLogEntry,
  WeightUnit,
  WorkoutExercise,
  WorkoutPlan,
} from '../types.js';
import { planHasRirColumn, planHasRpeColumn } from './planColumns.js';
import { parseSetsCount, splitSetsAndReps } from './sheetParser.js';
import { planFixedColumns, planWeekColumns, templateColumns, type ExportShape } from './exportContract.js';
import { serializeSetTimes } from './setTiming.js';
import { serializeSetTypes } from './setTypes.js';
import {
  SESSION_DURATION_HEADER,
  SESSIONS_SHEET_NAME,
  formatWorkoutDuration,
  storedSessionDurationMinutes,
} from './sessionSheet.js';

const weekKey = (weekIdx: number) => `w${weekIdx + 1}`;

export interface ExportWorkoutExcelOptions {
  ownerName?: string;
  waterGlasses?: number;
}

function getTargetText(ex: WorkoutExercise): { setsDisplay: string; repsDisplay: string } {
  const split = splitSetsAndReps(ex.sets);
  if (split) {
    return {
      setsDisplay: split.sets,
      repsDisplay: ex.reps?.trim() || split.reps,
    };
  }
  return {
    setsDisplay: (ex.sets || '').trim(),
    repsDisplay: (ex.reps || '').trim(),
  };
}

function entryHasData(entry?: ExerciseLogEntry): boolean {
  if (!entry) return false;
  if (
    entry.setEntries &&
    entry.setEntries.some(
      (s) =>
        (s.weight || '').trim() !== '' ||
        (s.reps || '').trim() !== '' ||
        (s.rpe || '').trim() !== '' ||
        (s.rir || '').trim() !== ''
    )
  ) {
    return true;
  }
  return Boolean(entry.weight?.trim() || entry.reps?.trim() || entry.sets?.trim() || entry.notes?.trim());
}

function resolveSetList(
  ex: WorkoutExercise,
  entry: ExerciseLogEntry,
  fallbackUnit: WeightUnit
): SetLogEntry[] {
  if (entry.setEntries && entry.setEntries.length > 0) {
    const populated = entry.setEntries.filter(
      (s) =>
        (s.weight || '').trim() !== '' ||
        (s.reps || '').trim() !== '' ||
        (s.rpe || '').trim() !== '' ||
        (s.rir || '').trim() !== ''
    );
    if (populated.length > 0) {
      return populated.map((s) => ({
        ...s,
        unit: s.unit || entry.unit || fallbackUnit,
      }));
    }
  }
  if (entry.weight?.trim() || entry.reps?.trim()) {
    return [
      {
        setNumber: 1,
        weight: entry.weight || '',
        unit: entry.unit || fallbackUnit,
        reps: entry.reps || '',
      },
    ];
  }
  const count = parseSetsCount(ex.sets);
  return Array.from({ length: count }, (_, idx) => ({
    setNumber: idx + 1,
    weight: '',
    unit: entry.unit || fallbackUnit,
    reps: '',
    rpe: '',
    rir: '',
  }));
}

function averageMetric(rawList: string[]): string {
  const clean = rawList.map((v) => v.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  const nums = clean.map((v) => parseFloat(v)).filter((n) => Number.isFinite(n));
  if (nums.length > 0) {
    if (nums.length === 1) return String(nums[0]);
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    return avg.toFixed(1).replace(/\.0$/, '');
  }
  return Array.from(new Set(clean)).join(', ');
}

function summarizeWeekMetrics(
  ex: WorkoutExercise,
  entry: ExerciseLogEntry | undefined,
  fallbackUnit: WeightUnit,
  showRpe: boolean,
  showRir: boolean
): {
  weightSummary: string;
  repsSummary: string;
  rpeSummary: string;
  rirSummary: string;
  setBreakdown: string;
  setTimes: string;
  setTypes: string;
} {
  if (!entry || !entryHasData(entry)) {
    return { weightSummary: '', repsSummary: '', rpeSummary: '', rirSummary: '', setBreakdown: '', setTimes: '', setTypes: '' };
  }
  const list = resolveSetList(ex, entry, fallbackUnit).filter(
    (s) =>
      (s.weight || '').trim() !== '' ||
      (s.reps || '').trim() !== '' ||
      (s.rpe || '').trim() !== '' ||
      (s.rir || '').trim() !== ''
  );
  if (list.length === 0) {
    return { weightSummary: '', repsSummary: '', rpeSummary: '', rirSummary: '', setBreakdown: '', setTimes: '', setTypes: '' };
  }

  const weights = list.map((s) => (s.weight || '').trim()).filter(Boolean);
  const repsList = list.map((s) => (s.reps || '').trim()).filter(Boolean);
  const rpes = list.map((s) => (s.rpe || '').trim()).filter(Boolean);
  const rirs = list.map((s) => (s.rir || '').trim()).filter(Boolean);

  const uniqueWeights = Array.from(new Set(weights));
  const uniqueReps = Array.from(new Set(repsList));

  const setBreakdown = list
    .map((s) => {
      const wt = (s.weight || '').trim();
      const rp = (s.reps || '').trim();
      const rpe = showRpe ? (s.rpe || '').trim() : '';
      const rir = showRir ? (s.rir || '').trim() : '';
      const unit = s.unit || entry.unit || fallbackUnit;
      const wtPart = wt ? (wt.toUpperCase() === 'BW' ? 'BW' : `${wt} ${unit}`) : '-';
      const rpPart = rp || '-';
      const extraTags: string[] = [];
      if (rpe) extraTags.push(`RPE ${rpe}`);
      if (rir) extraTags.push(`RIR ${rir}`);
      const extraStr = extraTags.length > 0 ? ` (${extraTags.join(' · ')})` : '';
      return `Set ${s.setNumber}: ${wtPart} x ${rpPart}${extraStr}`;
    })
    .join('\n');

  return {
    weightSummary: uniqueWeights.length === 1 ? uniqueWeights[0] : weights.join(' / '),
    repsSummary: uniqueReps.length === 1 ? uniqueReps[0] : repsList.join(' / '),
    rpeSummary: showRpe ? averageMetric(rpes) : '',
    rirSummary: showRir ? averageMetric(rirs) : '',
    setBreakdown,
    setTimes: serializeSetTimes(entry),
    setTypes: serializeSetTypes(entry),
  };
}

function formatWarmupSummaryTarget(wu: { minutes?: string; targetSets?: string; target?: string }): string {
  const parts: string[] = [];
  if (wu.minutes?.trim()) parts.push(`${wu.minutes.trim()} min`);
  if (wu.targetSets?.trim()) parts.push(`${wu.targetSets.trim()} sets`);
  if (wu.target?.trim()) parts.push(wu.target.trim());
  return parts.join(' | ');
}

function normalizeDayKey(day?: string): string {
  const d = (day || '').trim();
  return d ? d : 'General Workout';
}

function applySheetColumnWidths(
  ws: any,
  rows: Array<Array<string | number>>,
  minWidth = 11,
  maxWidth = 42,
  skipTopRows = 0
) {
  const sample = rows.slice(skipTopRows);
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  for (let c = 1; c <= colCount; c++) {
    let widest = minWidth;
    sample.forEach((r) => {
      const raw = r[c - 1];
      const str = raw !== undefined && raw !== null ? String(raw) : '';
      str.split('\n').forEach((line) => {
        if (line.length + 4 > widest) widest = line.length + 4;
      });
    });
    const col = ws.getColumn(c);
    col.width = Math.min(maxWidth, widest);
    col.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
}

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

function styleAllWorksheetCellsCentered(ws: any) {
  ws.eachRow({ includeEmpty: false }, (row: any) => {
    row.eachCell({ includeEmpty: true }, (cell: any) => {
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      };
    });
  });
}

function styleBannerRow(row: any, colCount: number, bgArgb = 'FF0F172A', accentFontArgb = 'FFFFFFFF') {
  row.height = 30;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    cell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: accentFontArgb } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
}

function styleMetaRow(row: any, colCount: number) {
  row.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    const isLabel = c % 2 === 1;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isLabel ? 'FFF1F5F9' : 'FFFFFFFF' } };
    cell.font = {
      name: 'Calibri',
      size: 10,
      bold: isLabel,
      color: { argb: isLabel ? 'FF475569' : 'FF0F172A' },
    };
    cell.border = THIN_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
}

function styleHeaderRow(row: any, colCount: number, bgArgb = 'FF1E293B') {
  row.height = 25;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334155' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'medium', color: { argb: 'FFDC2626' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
}

function styleDataRow(row: any, colCount: number, stripe: boolean, bgOverride?: string) {
  const fillArgb = bgOverride || (stripe ? 'FFF8FAFC' : 'FFFFFFFF');
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
    cell.border = THIN_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
}

function sanitizeExcelTabName(raw: string, usedNames: Set<string>, fallbackPrefix = 'Workout'): string {
  const cleaned = (raw || fallbackPrefix)
    .replace(/[\[\]:*?\/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || fallbackPrefix;
  let candidate = cleaned;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function summarizePreviousMetric(
  ex: WorkoutExercise,
  prevEntry: ExerciseLogEntry | undefined,
  fallbackUnit: WeightUnit,
  showRpe: boolean,
  showRir: boolean
): string {
  if (!prevEntry || !entryHasData(prevEntry)) return '';
  const list = resolveSetList(ex, prevEntry, fallbackUnit).filter(
    (s) =>
      (s.weight || '').trim() !== '' ||
      (s.reps || '').trim() !== '' ||
      (s.rpe || '').trim() !== '' ||
      (s.rir || '').trim() !== ''
  );
  if (list.length === 0) return '';
  return list
    .map((s) => {
      const wt = (s.weight || '').trim();
      const rp = (s.reps || '').trim();
      const unit = s.unit || prevEntry.unit || fallbackUnit;
      const wtPart = wt ? (wt.toUpperCase() === 'BW' || /^BW\+/i.test(wt) ? wt : `${wt} ${unit}`) : '-';
      const rpPart = rp || '-';
      const tags: string[] = [];
      if (showRpe && s.rpe?.trim()) tags.push(`RPE ${s.rpe.trim()}`);
      if (showRir && s.rir?.trim()) tags.push(`RIR ${s.rir.trim()}`);
      const extraStr = tags.length > 0 ? ` (${tags.join(' ')})` : '';
      return list.length > 1 ? `S${s.setNumber}: ${wtPart} x ${rpPart}${extraStr}` : `${wtPart} x ${rpPart}${extraStr}`;
    })
    .join(' | ');
}

function populatePlanWorkoutSheet(
  ws1: any,
  plan: WorkoutPlan,
  options: ExportWorkoutExcelOptions = {}
) {
  const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
  const weeks = Math.max(1, Number(plan.weeks) || 1);
  const exercises = plan.exercises || [];
  const loggedWeeks = plan.exerciseLogs || {};

  const showRpe = planHasRpeColumn(plan);
  const showRir = planHasRirColumn(plan);
  const hasPrevious = exercises.some((ex) => entryHasData(plan.previousLogs?.[ex.id]));

  let totalWeekColumns = weeks;
  Object.keys(loggedWeeks).forEach((k) => {
    const m = k.match(/^w(\d+)$/i);
    if (m) totalWeekColumns = Math.max(totalWeekColumns, parseInt(m[1], 10));
  });
  Object.keys(plan.warmupLogs || {}).forEach((k) => {
    const m = k.match(/^w(\d+)$/i);
    if (m) totalWeekColumns = Math.max(totalWeekColumns, parseInt(m[1], 10));
  });

  const dayOrder: string[] = [];
  const dayExercisesMap = new Map<string, Array<{ ex: WorkoutExercise; globalIdx: number }>>();
  exercises.forEach((ex, idx) => {
    const dKey = normalizeDayKey(ex.day);
    if (!dayExercisesMap.has(dKey)) {
      dayOrder.push(dKey);
      dayExercisesMap.set(dKey, []);
    }
    dayExercisesMap.get(dKey)!.push({ ex, globalIdx: idx });
  });

  let totalDone = 0;
  const totalPossible = exercises.length * weeks;
  for (let w = 0; w < weeks; w++) {
    totalDone += (plan.progress?.[weekKey(w)] || []).length;
  }
  const overallPct = totalPossible > 0 ? Math.round((totalDone / totalPossible) * 100) : 0;

  // Headers come from the shared export contract (src/lib/exportContract.ts) so the XLSX and
  // the PDF can never drift apart, and so the importer keeps recognizing what we write.
  const exportShape: ExportShape = {
    weeks,
    unit: planUnit.toUpperCase(),
    hasRpe: showRpe,
    hasRir: showRir,
    hasPrevious,
  };
  const fixedHeaders: string[] = planFixedColumns(exportShape).map((c) => c.en);
  const fixedColCount = fixedHeaders.length;

  const weekGroupHeaders = (w: number): string[] => planWeekColumns(w, exportShape).map((c) => c.en);
  const weekGroupCols = weekGroupHeaders(1).length;
  const totalSheet1Cols = fixedColCount + totalWeekColumns * weekGroupCols;

  const sheet1AllRows: Array<Array<string | number>> = [];

  const titleRowData: Array<string | number> = [`GYM WORKOUT  —  ${plan.title || 'Training Plan'}`];
  while (titleRowData.length < totalSheet1Cols) titleRowData.push('');
  const rTitle1 = ws1.addRow(titleRowData);
  ws1.mergeCells(1, 1, 1, totalSheet1Cols);
  styleBannerRow(rTitle1, totalSheet1Cols, 'FF111827', 'FFFFFFFF');
  sheet1AllRows.push(titleRowData);

  const metaRowData: Array<string | number> = [
    'Athlete',
    options.ownerName || plan.ownerUsername || 'Athlete',
    'Unit',
    planUnit.toUpperCase(),
    'Program',
    `${dayOrder.length} Days / ${weeks} Weeks`,
    'Completion',
    `${overallPct}% (${totalDone}/${totalPossible})`,
    'Water Today',
    typeof options.waterGlasses === 'number' ? `${options.waterGlasses} / 8 glasses` : '—',
  ];
  while (metaRowData.length < totalSheet1Cols) metaRowData.push('');
  const rMeta1 = ws1.addRow(metaRowData);
  styleMetaRow(rMeta1, totalSheet1Cols);
  sheet1AllRows.push(metaRowData);

  const spacerData: Array<string | number> = [''];
  const rSpacer1 = ws1.addRow(spacerData);
  rSpacer1.height = 8;
  sheet1AllRows.push(spacerData);

  const superHeaderData: Array<string | number> = ['Program Specification'];
  for (let c = 1; c < fixedColCount; c++) superHeaderData.push('');
  for (let w = 1; w <= totalWeekColumns; w++) {
    superHeaderData.push(`Week ${w} Performance`);
    for (let k = 1; k < weekGroupCols; k++) superHeaderData.push('');
  }
  const rSuper1 = ws1.addRow(superHeaderData);
  rSuper1.height = 22;
  ws1.mergeCells(4, 1, 4, fixedColCount);
  for (let c = 1; c <= fixedColCount; c++) {
    const cell = rSuper1.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFCA5A5' } };
    cell.border = THIN_BORDER;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
  for (let w = 1; w <= totalWeekColumns; w++) {
    const startCol = fixedColCount + (w - 1) * weekGroupCols + 1;
    const endCol = startCol + weekGroupCols - 1;
    ws1.mergeCells(4, startCol, 4, endCol);
    const wkBg = w % 2 === 1 ? 'FF1E293B' : 'FF334155';
    for (let c = startCol; c <= endCol; c++) {
      const cell = rSuper1.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: wkBg } };
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.border = THIN_BORDER;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    }
  }
  sheet1AllRows.push(superHeaderData);

  const planHeaders: string[] = [...fixedHeaders];
  for (let w = 1; w <= totalWeekColumns; w++) {
    planHeaders.push(...weekGroupHeaders(w));
  }
  const rHead1 = ws1.addRow(planHeaders);
  styleHeaderRow(rHead1, totalSheet1Cols, 'FF1E293B');
  sheet1AllRows.push(planHeaders);

  let dataRowCounter = 0;
  dayOrder.forEach((dayName) => {
    const dayItems = dayExercisesMap.get(dayName) || [];
    const bannerRowData: Array<string | number> = [dayName];
    const rDayBanner = ws1.addRow(bannerRowData);
    rDayBanner.height = 24;
    const bannerRowNum = rDayBanner.number;
    ws1.mergeCells(bannerRowNum, 1, bannerRowNum, totalSheet1Cols);
    for (let c = 1; c <= totalSheet1Cols; c++) {
      const cell = rDayBanner.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF991B1B' } };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FFEF4444' } },
        bottom: { style: 'thin', color: { argb: 'FFFCA5A5' } },
        left: THIN_BORDER.left,
        right: THIN_BORDER.right,
      };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    }
    sheet1AllRows.push(bannerRowData);

    dayItems.forEach(({ ex, globalIdx }) => {
      const { setsDisplay, repsDisplay } = getTargetText(ex);
      const typeCell = supersetCellText(ex);

      const rowData: Array<string | number> = [
        globalIdx + 1,
        ex.day || dayName,
        typeCell,
        ex.name || '',
        setsDisplay || '',
        repsDisplay || '',
        ex.restSeconds ? String(ex.restSeconds) : '',
      ];
      if (showRpe) rowData.push(ex.targetRpe || '');
      if (showRir) rowData.push(ex.targetRir || '');
      rowData.push(ex.notes || '', ex.videoUrl || '');
      if (hasPrevious) {
        rowData.push(summarizePreviousMetric(ex, plan.previousLogs?.[ex.id], planUnit, showRpe, showRir));
      }

      let maxLinesInRow = 1;
      for (let w = 1; w <= totalWeekColumns; w++) {
        const wKey = weekKey(w - 1);
        const entry = loggedWeeks[wKey]?.[ex.id];
        const metrics = summarizeWeekMetrics(ex, entry, planUnit, showRpe, showRir);
        const isDone = (plan.progress?.[wKey] || []).includes(ex.id) ? 'Yes' : 'No';
        const exWeekNote = entry?.notes?.trim() || '';
        const lineCount = metrics.setBreakdown ? metrics.setBreakdown.split('\n').length : 1;
        if (lineCount > maxLinesInRow) maxLinesInRow = lineCount;

        rowData.push(isDone, metrics.weightSummary, metrics.repsSummary);
        if (showRpe) rowData.push(metrics.rpeSummary);
        if (showRir) rowData.push(metrics.rirSummary);
        rowData.push(metrics.setBreakdown, exWeekNote, metrics.setTimes, metrics.setTypes);
      }

      const addedRow = ws1.addRow(rowData);
      const isStripe = dataRowCounter % 2 === 1;
      dataRowCounter++;
      styleDataRow(addedRow, totalSheet1Cols, isStripe, ex.isSuperset ? 'FFFDF4FF' : undefined);
      addedRow.height = Math.max(22, maxLinesInRow * 15 + 6);
      addedRow.getCell(4).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };

      for (let w = 1; w <= totalWeekColumns; w++) {
        const doneColIdx = fixedColCount + (w - 1) * weekGroupCols + 1;
        const doneCell = addedRow.getCell(doneColIdx);
        const isYes = doneCell.value === 'Yes';
        doneCell.font = {
          name: 'Calibri',
          size: 10,
          bold: true,
          color: { argb: isYes ? 'FF15803D' : 'FF94A3B8' },
        };
      }

      sheet1AllRows.push(rowData);
    });
  });

  if (ws1.rowCount >= 5) {
    ws1.autoFilter = {
      from: { row: 5, column: 1 },
      to: { row: ws1.rowCount, column: totalSheet1Cols },
    };
  }
  applySheetColumnWidths(ws1, sheet1AllRows, 11, 40, 3);
  ws1.getColumn(1).width = 7;
  ws1.getColumn(4).width = 28;
  styleAllWorksheetCellsCentered(ws1);

  return { dayOrder, dayExercisesMap, totalDone, totalPossible, overallPct, totalWeekColumns, showRpe, showRir };
}


/**
 * Sessions tab: one row per recorded session, date beside «وقت التمرين (Duration)»
 * as an editable clock value ("01:15"). On re-upload the parser recognises that
 * column and puts the value back into the session (see sessionSheet.ts), so the
 * duration round-trips instead of being lost. An open session exports an empty
 * duration cell, which import treats as "leave it alone".
 */
function addSessionsSheet(wb: any, plans: WorkoutPlan[], combined: boolean): void {
  const ws = wb.addWorksheet(combined ? 'Combined Sessions' : SESSIONS_SHEET_NAME, {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  const headers: string[] = [
    ...(combined ? ['Workout'] : []),
    'Session Date',
    SESSION_DURATION_HEADER,
    'Day',
    'Week',
    'Started At',
    'Ended At',
  ];
  const cols = headers.length;
  const allRows: Array<Array<string | number>> = [];

  const banner: Array<string | number> = [
    'Workout Sessions  —  edit «وقت التمرين (Duration)» (e.g. 01:15 or 75) and re-upload; the site reads it back into the session',
  ];
  while (banner.length < cols) banner.push('');
  const rBanner = ws.addRow(banner);
  ws.mergeCells(1, 1, 1, cols);
  styleBannerRow(rBanner, cols);
  allRows.push(banner);

  const meta: Array<string | number> = ['Sessions recorded', plans.reduce((n, p) => n + (p.sessions?.length || 0), 0)];
  while (meta.length < cols) meta.push('');
  styleMetaRow(ws.addRow(meta), cols);
  allRows.push(meta);

  const spacer = ws.addRow(['']);
  spacer.height = 8;
  allRows.push(['']);

  styleHeaderRow(ws.addRow(headers), cols);
  allRows.push(headers);

  let rowIdx = 0;
  plans.forEach((plan) => {
    const sessions = [...(plan.sessions || [])].sort(
      (a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime()
    );
    sessions.forEach((session) => {
      const minutes = storedSessionDurationMinutes(session);
      const start = new Date(session.startedAt);
      const date = Number.isFinite(start.getTime())
        ? `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`
        : '';
      const weekNum = /^w(\d+)$/i.exec(session.weekKey || '')?.[1];
      const row: Array<string | number> = [
        ...(combined ? [plan.title || 'Workout Plan'] : []),
        date,
        minutes !== null ? formatWorkoutDuration(minutes) : '',
        session.day || '',
        weekNum ? `Week ${weekNum}` : session.weekKey || '',
        session.startedAt || '',
        session.endedAt || '',
      ];
      const added = ws.addRow(row);
      styleDataRow(added, cols, rowIdx % 2 === 1);
      added.height = 22;
      rowIdx++;
      allRows.push(row);
    });
  });

  if (rowIdx === 0) {
    const empty: Array<string | number> = ['—', '', 'No sessions recorded yet — finish a workout and its duration will appear here.'];
    while (empty.length < cols) empty.push('');
    const added = ws.addRow(empty);
    styleDataRow(added, cols, false);
    allRows.push(empty);
  }

  if (ws.rowCount >= 4) {
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: ws.rowCount, column: cols } };
  }
  applySheetColumnWidths(ws, allRows, 14, 44, 3);
  styleAllWorksheetCellsCentered(ws);
}

/**
 * Builds a styled ExcelJS workbook with ALL cells centered horizontally & vertically,
 * NO volume columns/totals, and conditional RPE / RIR & Previous columns matching the uploaded sheet.
 *  1. Workout Sheet       (Banner + KPIs + Super-Headers + Day/Split-grouped rows + Re-import compatible)
 *  2. Daily Analytics     (Day x Week completion, sets logged, conditional Avg RPE/RIR & feedback)
 *  3. Set-by-Set Log      (Flat filterable ledger across Warm-up, Previous & Main Workout)
 *  4. Warm-up & Hydration (Dedicated warm-up duration/sets/logs + daily water intake summary)
 *  5. Notes & Instructions(Instructions, Description, Exercise Week Notes & Session Feedback)
 *  6. Sessions            (Session date + «وقت التمرين (Duration)», read back on re-upload)
 */
export async function buildWorkoutPlanExcelWorkbook(
  plan: WorkoutPlan,
  options: ExportWorkoutExcelOptions = {}
): Promise<{ wb: any; filename: string }> {
  const ExcelJSMod: any = await import('exceljs');
  const ExcelJS = ExcelJSMod.default || ExcelJSMod;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Gym Workout Tracker';
  wb.created = new Date();

  const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
  const weeks = Math.max(1, Number(plan.weeks) || 1);
  const exercises = plan.exercises || [];
  const warmupExercises = plan.warmupExercises || [];
  const loggedWeeks = plan.exerciseLogs || {};

  const showRpe = planHasRpeColumn(plan);
  const showRir = planHasRirColumn(plan);

  let totalWeekColumns = weeks;
  Object.keys(loggedWeeks).forEach((k) => {
    const m = k.match(/^w(\d+)$/i);
    if (m) totalWeekColumns = Math.max(totalWeekColumns, parseInt(m[1], 10));
  });
  Object.keys(plan.warmupLogs || {}).forEach((k) => {
    const m = k.match(/^w(\d+)$/i);
    if (m) totalWeekColumns = Math.max(totalWeekColumns, parseInt(m[1], 10));
  });

  // Group exercises into ordered Days
  const dayOrder: string[] = [];
  const dayExercisesMap = new Map<string, Array<{ ex: WorkoutExercise; globalIdx: number }>>();
  exercises.forEach((ex, idx) => {
    const dKey = normalizeDayKey(ex.day);
    if (!dayExercisesMap.has(dKey)) {
      dayOrder.push(dKey);
      dayExercisesMap.set(dKey, []);
    }
    dayExercisesMap.get(dKey)!.push({ ex, globalIdx: idx });
  });

  let totalDone = 0;
  const totalPossible = exercises.length * weeks;
  for (let w = 0; w < weeks; w++) {
    totalDone += (plan.progress?.[weekKey(w)] || []).length;
  }
  const overallPct = totalPossible > 0 ? Math.round((totalDone / totalPossible) * 100) : 0;

  // =========================================================================
  // SHEET 1: WORKOUT SHEET (Row 5 = Main Headers <= Row 15 for sheetParser)
  // =========================================================================
  const ws1 = wb.addWorksheet('Workout Sheet', {
    views: [{ state: 'frozen', ySplit: 5 }],
  });
  populatePlanWorkoutSheet(ws1, plan, options);

  // =========================================================================
  // SHEET 2: DAILY ANALYTICS (No Volume! Conditional Avg RPE & Avg RIR)
  // =========================================================================
  const ws2 = wb.addWorksheet('Daily Analytics', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  const analyticsHeaders: string[] = [
    'Training Day',
    'Week',
    'Exercises Done',
    'Day Exercises',
    'Completion %',
    'Sets Logged',
  ];
  if (showRpe) analyticsHeaders.push('Avg RPE');
  if (showRir) analyticsHeaders.push('Avg RIR');
  analyticsHeaders.push(SESSION_DURATION_HEADER, 'Day Session Feedback');

  const ws2Cols = analyticsHeaders.length;
  const analyticsAllRows: Array<Array<string | number>> = [];

  const aBannerData: Array<string | number> = [`Daily & Weekly Training Analytics  —  ${plan.title || 'Workout Plan'}`];
  while (aBannerData.length < ws2Cols) aBannerData.push('');
  const rABanner = ws2.addRow(aBannerData);
  ws2.mergeCells(1, 1, 1, ws2Cols);
  styleBannerRow(rABanner, ws2Cols);
  analyticsAllRows.push(aBannerData);

  const aMetaData: Array<string | number> = [
    'Member',
    options.ownerName || plan.ownerUsername || 'Athlete',
    'Overall Progress',
    `${overallPct}% (${totalDone}/${totalPossible})`,
    'Water Today',
    typeof options.waterGlasses === 'number' ? `${options.waterGlasses} glasses` : '—',
  ];
  while (aMetaData.length < ws2Cols) aMetaData.push('');
  const rAMeta = ws2.addRow(aMetaData);
  styleMetaRow(rAMeta, ws2Cols);
  analyticsAllRows.push(aMetaData);

  const aSpacer = ws2.addRow(['']);
  aSpacer.height = 8;
  analyticsAllRows.push(['']);

  const rAHead = ws2.addRow(analyticsHeaders);
  styleHeaderRow(rAHead, ws2Cols);
  analyticsAllRows.push(analyticsHeaders);

  let aRowIdx = 0;
  dayOrder.forEach((dayName) => {
    const dayItems = dayExercisesMap.get(dayName) || [];
    for (let w = 1; w <= totalWeekColumns; w++) {
      const wKey = weekKey(w - 1);
      const doneSet = new Set(plan.progress?.[wKey] || []);
      let doneInDay = 0;
      let setsLogged = 0;
      const rpeNums: number[] = [];
      const rirNums: number[] = [];

      dayItems.forEach(({ ex }) => {
        if (doneSet.has(ex.id)) doneInDay++;
        const entry = loggedWeeks[wKey]?.[ex.id];
        if (entryHasData(entry)) {
          const list = resolveSetList(ex, entry!, planUnit).filter(
            (s) =>
              (s.weight || '').trim() !== '' ||
              (s.reps || '').trim() !== '' ||
              (s.rpe || '').trim() !== '' ||
              (s.rir || '').trim() !== ''
          );
          setsLogged += list.length;
          list.forEach((s) => {
            const rVal = parseFloat((s.rpe || '').trim());
            if (Number.isFinite(rVal)) rpeNums.push(rVal);
            const rirVal = parseFloat((s.rir || '').trim());
            if (Number.isFinite(rirVal)) rirNums.push(rirVal);
          });
        }
      });

      let sessionFeedback = '';
      Object.entries(loggedWeeks[wKey] || {}).forEach(([k, val]) => {
        if (!k.startsWith('__session_note__') || !val?.notes?.trim()) return;
        const scope =
          val.day?.trim() ||
          (k === '__session_note__ALL' ? 'All Days' : k.replace(/^__session_note__/, '').replace(/_/g, ' '));
        if (scope.toLowerCase() === dayName.toLowerCase()) {
          sessionFeedback = val.notes.trim();
        }
      });

      const pct = dayItems.length > 0 ? Math.round((doneInDay / dayItems.length) * 100) : 0;
      const avgRpeStr =
        rpeNums.length > 0
          ? (rpeNums.reduce((a, b) => a + b, 0) / rpeNums.length).toFixed(1).replace(/\.0$/, '')
          : '—';
      const avgRirStr =
        rirNums.length > 0
          ? (rirNums.reduce((a, b) => a + b, 0) / rirNums.length).toFixed(1).replace(/\.0$/, '')
          : '—';

      const rowData: Array<string | number> = [
        dayName,
        `Week ${w}`,
        doneInDay,
        dayItems.length,
        `${pct}%`,
        setsLogged,
      ];
      if (showRpe) rowData.push(avgRpeStr);
      if (showRir) rowData.push(avgRirStr);
      const dayMinutes = (plan.sessions || [])
        .filter((session) => session.weekKey === wKey && (!session.day || session.day === dayName))
        .reduce((sum, session) => sum + (storedSessionDurationMinutes(session) || 0), 0);
      rowData.push(dayMinutes > 0 ? formatWorkoutDuration(dayMinutes) : '');
      rowData.push(sessionFeedback);

      const added = ws2.addRow(rowData);
      styleDataRow(added, ws2Cols, aRowIdx % 2 === 1);
      added.height = 22;
      aRowIdx++;
      analyticsAllRows.push(rowData);
    }
  });

  if (ws2.rowCount >= 4) {
    ws2.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: ws2.rowCount, column: ws2Cols },
    };
  }
  applySheetColumnWidths(ws2, analyticsAllRows, 13, 46, 3);
  styleAllWorksheetCellsCentered(ws2);

  // =========================================================================
  // SHEET 3: SET-BY-SET LOG (No Volume! Conditional Target/Actual RPE & RIR)
  // =========================================================================
  const ws3 = wb.addWorksheet('Set-by-Set Log', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const setHeaders: string[] = [
    'Week',
    'Category',
    'Day',
    'Exercise',
    'Superset',
    'Set #',
    'Target',
  ];
  if (showRpe) setHeaders.push('Target RPE');
  if (showRir) setHeaders.push('Target RIR');
  setHeaders.push('Weight', 'Unit', 'Reps');
  if (showRpe) setHeaders.push('Actual RPE');
  if (showRir) setHeaders.push('Actual RIR');
  setHeaders.push('Done', 'Exercise Note', 'Updated At');

  const ws3Cols = setHeaders.length;
  const setHistoryAllRows: Array<Array<string | number>> = [setHeaders];
  const rSHead = ws3.addRow(setHeaders);
  styleHeaderRow(rSHead, ws3Cols);

  let sRowIdx = 0;
  for (let w = 1; w <= totalWeekColumns; w++) {
    const wKey = weekKey(w - 1);
    const doneSet = new Set(plan.progress?.[wKey] || []);

    warmupExercises.forEach((wu) => {
      const wLog = plan.warmupLogs?.[wKey]?.[wu.id];
      if (!wLog) return;
      const validSets = (wLog.setEntries || []).filter(
        (s) =>
          (s.weight || '').trim() !== '' ||
          (s.reps || '').trim() !== '' ||
          (s.rpe || '').trim() !== '' ||
          (s.rir || '').trim() !== ''
      );
      validSets.forEach((s) => {
        const rowData: Array<string | number> = [
          `Week ${w}`,
          'Warm-up',
          'Warm-up',
          wu.name || '',
          'No',
          s.setNumber,
          formatWarmupSummaryTarget(wu),
        ];
        if (showRpe) rowData.push('');
        if (showRir) rowData.push('');
        rowData.push(s.weight || '', s.unit || planUnit, s.reps || '');
        if (showRpe) rowData.push(s.rpe || '');
        if (showRir) rowData.push(s.rir || '');
        rowData.push(
          wLog.completed ? 'Yes' : 'No',
          wLog.notes || '',
          wLog.updatedAt ? new Date(wLog.updatedAt).toLocaleString() : ''
        );
        const added = ws3.addRow(rowData);
        styleDataRow(added, ws3Cols, sRowIdx % 2 === 1, 'FFFFFBEB');
        added.height = 20;
        sRowIdx++;
        setHistoryAllRows.push(rowData);
      });
    });

    exercises.forEach((ex) => {
      const entry = loggedWeeks[wKey]?.[ex.id];
      if (!entryHasData(entry)) return;
      const { setsDisplay, repsDisplay } = getTargetText(ex);
      const targetStr = [setsDisplay && `${setsDisplay} sets`, repsDisplay && `${repsDisplay} reps`]
        .filter(Boolean)
        .join(' x ');
      const setsList = resolveSetList(ex, entry!, planUnit).filter(
        (s) =>
          (s.weight || '').trim() !== '' ||
          (s.reps || '').trim() !== '' ||
          (s.rpe || '').trim() !== '' ||
          (s.rir || '').trim() !== ''
      );
      setsList.forEach((s) => {
        const rowData: Array<string | number> = [
          `Week ${w}`,
          'Main Workout',
          ex.day || 'General Workout',
          ex.name || '',
          ex.isSuperset ? (ex.supersetGroup || 'Yes') : 'No',
          s.setNumber,
          targetStr,
        ];
        if (showRpe) rowData.push(ex.targetRpe || '');
        if (showRir) rowData.push(ex.targetRir || '');
        rowData.push(s.weight || '', s.unit || entry?.unit || planUnit, s.reps || '');
        if (showRpe) rowData.push(s.rpe || '');
        if (showRir) rowData.push(s.rir || '');
        rowData.push(
          doneSet.has(ex.id) ? 'Yes' : 'No',
          entry?.notes?.trim() || '',
          entry?.updatedAt ? new Date(entry.updatedAt).toLocaleString() : ''
        );
        const added = ws3.addRow(rowData);
        styleDataRow(added, ws3Cols, sRowIdx % 2 === 1);
        added.height = 20;
        sRowIdx++;
        setHistoryAllRows.push(rowData);
      });
    });
  }

  if (setHistoryAllRows.length === 1) {
    const emptyRowData: Array<string | number> = ['—', '—', '—', 'No logged sets recorded yet.'];
    while (emptyRowData.length < ws3Cols) emptyRowData.push('');
    const added = ws3.addRow(emptyRowData);
    styleDataRow(added, ws3Cols, false);
    added.height = 22;
    setHistoryAllRows.push(emptyRowData);
  }

  ws3.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: ws3.rowCount, column: ws3Cols },
  };
  applySheetColumnWidths(ws3, setHistoryAllRows, 10, 40, 0);
  styleAllWorksheetCellsCentered(ws3);

  // =========================================================================
  // SHEET 4: WARM-UP & HYDRATION
  // =========================================================================
  const ws4 = wb.addWorksheet('Warm-up & Hydration', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  const ws4Cols = 9;
  const warmupAllRows: Array<Array<string | number>> = [];

  const wBannerData = [`Warm-up Protocol & Hydration Tracker  —  ${plan.title || 'Workout Plan'}`, '', '', '', '', '', '', '', ''];
  const rWBanner = ws4.addRow(wBannerData);
  ws4.mergeCells(1, 1, 1, ws4Cols);
  styleBannerRow(rWBanner, ws4Cols, 'FF78350F', 'FFFFFFFF');
  warmupAllRows.push(wBannerData);

  const wMetaData: Array<string | number> = [
    'Daily Water Intake',
    typeof options.waterGlasses === 'number' ? `${options.waterGlasses} / 8 glasses` : 'Not logged',
    'Warm-up Movements',
    warmupExercises.length,
    'Exported Date',
    new Date().toLocaleDateString(),
    '',
    '',
    '',
  ];
  const rWMeta = ws4.addRow(wMetaData);
  styleMetaRow(rWMeta, ws4Cols);
  warmupAllRows.push(wMetaData);

  const wSpacer = ws4.addRow(['']);
  wSpacer.height = 8;
  warmupAllRows.push(['']);

  const wuHeaders = [
    'Warm-up #',
    'Warm-up Exercise',
    'Duration (Min)',
    'Target Sets',
    'Target Reps / Cue',
    'Week',
    'Completed',
    'Warm-up Sets Summary',
    'Updated At',
  ];
  const rWHead = ws4.addRow(wuHeaders);
  styleHeaderRow(rWHead, ws4Cols, 'FF92400E');
  warmupAllRows.push(wuHeaders);

  let wRowIdx = 0;
  if (warmupExercises.length > 0) {
    warmupExercises.forEach((wu, idx) => {
      const durMin = wu.minutes?.trim() || '';
      const tSets = wu.targetSets?.trim() || '';
      const tCue = wu.target?.trim() || '';
      let hasAnyWeek = false;
      for (let w = 1; w <= totalWeekColumns; w++) {
        const wKey = weekKey(w - 1);
        const wLog = plan.warmupLogs?.[wKey]?.[wu.id];
        const validSets = (wLog?.setEntries || []).filter(
          (s) =>
            (s.weight || '').trim() !== '' ||
            (s.reps || '').trim() !== '' ||
            (s.rpe || '').trim() !== '' ||
            (s.rir || '').trim() !== ''
        );
        if (!wLog?.completed && validSets.length === 0) continue;
        hasAnyWeek = true;
        const setSummary = validSets
          .map((s) => {
            const wt = (s.weight || '').trim();
            const rp = (s.reps || '').trim();
            const rpe = showRpe ? (s.rpe || '').trim() : '';
            const rir = showRir ? (s.rir || '').trim() : '';
            const unit = s.unit || planUnit;
            const tags: string[] = [];
            if (rpe) tags.push(`RPE ${rpe}`);
            if (rir) tags.push(`RIR ${rir}`);
            return `S${s.setNumber}: ${wt ? `${wt} ${unit}` : '-'} x ${rp || '-'}${tags.length ? ` (${tags.join(' ')})` : ''}`;
          })
          .join(' | ');
        const rowData: Array<string | number> = [
          idx + 1,
          wu.name || '',
          durMin ? `${durMin} min` : '',
          tSets || '',
          tCue,
          `Week ${w}`,
          wLog?.completed ? 'Yes' : 'No',
          setSummary || 'Completed',
          wLog?.updatedAt ? new Date(wLog.updatedAt).toLocaleString() : '',
        ];
        const added = ws4.addRow(rowData);
        styleDataRow(added, ws4Cols, wRowIdx % 2 === 1);
        added.height = 22;
        wRowIdx++;
        warmupAllRows.push(rowData);
      }
      if (!hasAnyWeek) {
        const rowData: Array<string | number> = [
          idx + 1,
          wu.name || '',
          durMin ? `${durMin} min` : '',
          tSets || '',
          tCue,
          'All Weeks',
          'No',
          'Not logged yet',
          '',
        ];
        const added = ws4.addRow(rowData);
        styleDataRow(added, ws4Cols, wRowIdx % 2 === 1);
        added.height = 22;
        wRowIdx++;
        warmupAllRows.push(rowData);
      }
    });
  } else {
    const emptyW = ['—', 'No warm-up exercises configured for this workout plan.', '', '', '', '', '', '', ''];
    const added = ws4.addRow(emptyW);
    styleDataRow(added, ws4Cols, false);
    added.height = 22;
    warmupAllRows.push(emptyW);
  }

  applySheetColumnWidths(ws4, warmupAllRows, 12, 46, 3);
  styleAllWorksheetCellsCentered(ws4);

  // =========================================================================
  // SHEET 5: NOTES & INSTRUCTIONS
  // =========================================================================
  const ws5 = wb.addWorksheet('Notes & Instructions');
  const ws5Cols = 6;
  const notesAllRows: Array<Array<string | number>> = [];

  const nBannerData = [`Instructions, Coach Overview & Session Notes  —  ${plan.title || 'Workout Plan'}`, '', '', '', '', ''];
  const rNBanner = ws5.addRow(nBannerData);
  ws5.mergeCells(1, 1, 1, ws5Cols);
  styleBannerRow(rNBanner, ws5Cols);
  notesAllRows.push(nBannerData);

  if (plan.description) {
    const dRow = ['Plan Description', plan.description, '', '', '', ''];
    const added = ws5.addRow(dRow);
    ws5.mergeCells(added.number, 2, added.number, ws5Cols);
    styleMetaRow(added, ws5Cols);
    notesAllRows.push(dRow);
  }
  if (plan.instructions) {
    const iRow = ['Coach Instructions', plan.instructions, '', '', '', ''];
    const added = ws5.addRow(iRow);
    ws5.mergeCells(added.number, 2, added.number, ws5Cols);
    styleMetaRow(added, ws5Cols);
    added.height = Math.max(26, Math.ceil(plan.instructions.length / 70) * 16 + 8);
    notesAllRows.push(iRow);
  }

  const nSpacer = ws5.addRow(['']);
  nSpacer.height = 8;
  notesAllRows.push(['']);

  const notesHeaders = ['Note Type', 'Week', 'Day / Scope', 'Exercise', 'Notes / Feedback', 'Updated At'];
  const rNHead = ws5.addRow(notesHeaders);
  styleHeaderRow(rNHead, ws5Cols);
  notesAllRows.push(notesHeaders);

  const collectedNotes: Array<{
    type: string;
    weekNum: number;
    scope: string;
    exerciseName: string;
    notes: string;
    updatedAt: string;
  }> = [];

  Object.entries(loggedWeeks).forEach(([wKeyStr, logsMap]) => {
    const m = wKeyStr.match(/^w(\d+)$/i);
    const weekNum = m ? parseInt(m[1], 10) : 1;
    Object.entries(logsMap || {}).forEach(([entryKey, entryVal]) => {
      const notesText = (entryVal?.notes || '').trim();
      if (!notesText) return;

      if (entryKey.startsWith('__session_note__')) {
        const scope =
          entryVal?.day?.trim() ||
          (entryKey === '__session_note__ALL'
            ? 'All Days'
            : entryKey.replace(/^__session_note__/, '').replace(/_/g, ' '));
        collectedNotes.push({
          type: 'Session Feedback',
          weekNum,
          scope,
          exerciseName: '— (Entire Session)',
          notes: notesText,
          updatedAt: entryVal?.updatedAt ? new Date(entryVal.updatedAt).toLocaleString() : '',
        });
      } else {
        const exObj = exercises.find((e) => e.id === entryKey);
        collectedNotes.push({
          type: 'Exercise Week Note',
          weekNum,
          scope: exObj?.day || 'General',
          exerciseName: exObj?.name || entryKey,
          notes: notesText,
          updatedAt: entryVal?.updatedAt ? new Date(entryVal.updatedAt).toLocaleString() : '',
        });
      }
    });
  });

  let nIdx = 0;
  collectedNotes
    .sort((a, b) => a.weekNum - b.weekNum || a.type.localeCompare(b.type) || a.scope.localeCompare(b.scope))
    .forEach((item) => {
      const rowData = [
        item.type,
        `Week ${item.weekNum}`,
        item.scope,
        item.exerciseName,
        item.notes,
        item.updatedAt,
      ];
      const added = ws5.addRow(rowData);
      styleDataRow(added, ws5Cols, nIdx % 2 === 1);
      added.height = Math.max(22, Math.ceil(item.notes.length / 45) * 15 + 6);
      nIdx++;
      notesAllRows.push(rowData);
    });

  if (collectedNotes.length === 0) {
    const emptyN = ['—', '—', '—', '—', 'No exercise notes or session notes recorded yet.', ''];
    const added = ws5.addRow(emptyN);
    styleDataRow(added, ws5Cols, false);
    added.height = 22;
    notesAllRows.push(emptyN);
  }

  applySheetColumnWidths(ws5, notesAllRows, 14, 58, 3);
  styleAllWorksheetCellsCentered(ws5);

  addSessionsSheet(wb, [plan], false);

  const safeSlug =
    (plan.title || 'workout-plan')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'workout-plan';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `${safeSlug}-${dateStamp}.xlsx`;

  return { wb, filename };
}

export async function buildAllWorkoutPlansExcelWorkbook(
  plans: WorkoutPlan[],
  options: ExportWorkoutExcelOptions = {}
): Promise<{ wb: any; filename: string }> {
  if (plans.length <= 1 && plans[0]) {
    return buildWorkoutPlanExcelWorkbook(plans[0], options);
  }

  const ExcelJSMod: any = await import('exceljs');
  const ExcelJS = ExcelJSMod.default || ExcelJSMod;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Gym Workout Tracker';
  wb.created = new Date();

  const usedTabNames = new Set<string>(['all workouts summary', 'combined analytics', 'combined set-by-set log', 'combined sessions']);

  // Sheet 1: All Workouts Summary
  const wsSummary = wb.addWorksheet('All Workouts Summary', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  const sumCols = 8;
  const sumAllRows: Array<Array<string | number>> = [];

  const sBanner: Array<string | number> = [`GYM WORKOUT  —  COMPLETE SPLIT & MULTI-WORKOUT EXPORT (${plans.length} WORKOUTS)`];
  while (sBanner.length < sumCols) sBanner.push('');
  const rSBan = wsSummary.addRow(sBanner);
  wsSummary.mergeCells(1, 1, 1, sumCols);
  styleBannerRow(rSBan, sumCols, 'FF111827', 'FFFFFFFF');
  sumAllRows.push(sBanner);

  const sMeta: Array<string | number> = [
    'Athlete',
    options.ownerName || plans[0]?.ownerUsername || 'Athlete',
    'Workouts',
    plans.length,
    'Water Today',
    typeof options.waterGlasses === 'number' ? `${options.waterGlasses} / 8 glasses` : '—',
    'Exported Date',
    new Date().toLocaleDateString(),
  ];
  const rSMeta = wsSummary.addRow(sMeta);
  styleMetaRow(rSMeta, sumCols);
  sumAllRows.push(sMeta);

  const sSpacer = wsSummary.addRow(['']);
  sSpacer.height = 8;
  sumAllRows.push(['']);

  const sumHeaders = ['#', 'Workout Title', 'Split / Days', 'Exercises', 'Weeks', 'Target Sets', 'Sets Logged', 'Completion %'];
  const rSHead = wsSummary.addRow(sumHeaders);
  styleHeaderRow(rSHead, sumCols);
  sumAllRows.push(sumHeaders);

  const showAnyRpe = plans.some(p => planHasRpeColumn(p));
  const showAnyRir = plans.some(p => planHasRirColumn(p));

  const combinedAnalyticsRows: Array<Array<string | number>> = [];
  const combinedSetRows: Array<Array<string | number>> = [];

  plans.forEach((plan, pIdx) => {
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    const weeks = Math.max(1, Number(plan.weeks) || 1);
    const exercises = plan.exercises || [];
    const loggedWeeks = plan.exerciseLogs || {};

    let totalDone = 0;
    const totalPossible = exercises.length * weeks;
    for (let w = 0; w < weeks; w++) {
      totalDone += (plan.progress?.[weekKey(w)] || []).length;
    }
    const pct = totalPossible > 0 ? Math.round((totalDone / totalPossible) * 100) : 0;

    let planSetsLogged = 0;
    const distinctDays = Array.from(new Set(exercises.map(e => normalizeDayKey(e.day))));
    const targetSetsTotal = exercises.reduce((acc, e) => acc + parseSetsCount(e.sets), 0);

    for (let w = 1; w <= weeks; w++) {
      const wKey = weekKey(w - 1);
      exercises.forEach(ex => {
        const entry = loggedWeeks[wKey]?.[ex.id];
        if (!entryHasData(entry)) return;
        const pop = resolveSetList(ex, entry!, planUnit).filter(
          s => (s.weight || '').trim() !== '' || (s.reps || '').trim() !== '' || (s.rpe || '').trim() !== '' || (s.rir || '').trim() !== ''
        );
        planSetsLogged += pop.length;
      });
    }

    const sRow: Array<string | number> = [
      pIdx + 1,
      plan.title || `Workout ${pIdx + 1}`,
      distinctDays.join(' · ') || 'General Workout',
      exercises.length,
      weeks,
      targetSetsTotal,
      planSetsLogged,
      `${pct}% (${totalDone}/${totalPossible})`,
    ];
    const addedS = wsSummary.addRow(sRow);
    styleDataRow(addedS, sumCols, pIdx % 2 === 1);
    addedS.height = 24;
    sumAllRows.push(sRow);

    // Individual re-importable tab per workout
    const tabName = sanitizeExcelTabName(plan.title || `Workout ${pIdx + 1}`, usedTabNames, `Workout ${pIdx + 1}`);
    const wsPlan = wb.addWorksheet(tabName, {
      views: [{ state: 'frozen', ySplit: 5 }],
    });
    const { dayOrder, dayExercisesMap, totalWeekColumns } = populatePlanWorkoutSheet(wsPlan, plan, options);

    dayOrder.forEach(dayName => {
      const dayItems = dayExercisesMap.get(dayName) || [];
      for (let w = 1; w <= totalWeekColumns; w++) {
        const wKey = weekKey(w - 1);
        const doneSet = new Set(plan.progress?.[wKey] || []);
        let doneInDay = 0;
        let setsLogged = 0;
        dayItems.forEach(({ ex }) => {
          if (doneSet.has(ex.id)) doneInDay++;
          const entry = loggedWeeks[wKey]?.[ex.id];
          if (entryHasData(entry)) {
            setsLogged += resolveSetList(ex, entry!, planUnit).filter(
              s => (s.weight || '').trim() !== '' || (s.reps || '').trim() !== '' || (s.rpe || '').trim() !== '' || (s.rir || '').trim() !== ''
            ).length;
          }
        });
        const dPct = dayItems.length > 0 ? Math.round((doneInDay / dayItems.length) * 100) : 0;
        combinedAnalyticsRows.push([
          plan.title || `Workout ${pIdx + 1}`,
          dayName,
          `Week ${w}`,
          doneInDay,
          dayItems.length,
          `${dPct}%`,
          setsLogged,
        ]);
      }
    });

    for (let w = 1; w <= totalWeekColumns; w++) {
      const wKey = weekKey(w - 1);
      const doneSet = new Set(plan.progress?.[wKey] || []);
      exercises.forEach(ex => {
        const entry = loggedWeeks[wKey]?.[ex.id];
        if (!entryHasData(entry)) return;
        const setsList = resolveSetList(ex, entry!, planUnit).filter(
          s => (s.weight || '').trim() !== '' || (s.reps || '').trim() !== '' || (s.rpe || '').trim() !== '' || (s.rir || '').trim() !== ''
        );
        setsList.forEach(s => {
          const row: Array<string | number> = [
            plan.title || `Workout ${pIdx + 1}`,
            `Week ${w}`,
            ex.day || 'General Workout',
            ex.name || '',
            ex.isSuperset ? (ex.supersetGroup || 'Yes') : 'No',
            s.setNumber,
            s.weight || '',
            s.unit || entry?.unit || planUnit,
            s.reps || '',
          ];
          if (showAnyRpe) row.push(s.rpe || '');
          if (showAnyRir) row.push(s.rir || '');
          row.push(doneSet.has(ex.id) ? 'Yes' : 'No', entry?.notes?.trim() || '');
          combinedSetRows.push(row);
        });
      });
    }
  });

  applySheetColumnWidths(wsSummary, sumAllRows, 13, 46, 3);
  styleAllWorksheetCellsCentered(wsSummary);

  // Combined Analytics tab
  const wsCA = wb.addWorksheet('Combined Analytics', { views: [{ state: 'frozen', ySplit: 1 }] });
  const caHeaders = ['Workout', 'Training Day / Split', 'Week', 'Exercises Done', 'Day Exercises', 'Completion %', 'Sets Logged'];
  const rCAHead = wsCA.addRow(caHeaders);
  styleHeaderRow(rCAHead, caHeaders.length);
  combinedAnalyticsRows.forEach((r, idx) => {
    const added = wsCA.addRow(r);
    styleDataRow(added, caHeaders.length, idx % 2 === 1);
    added.height = 20;
  });
  applySheetColumnWidths(wsCA, [caHeaders, ...combinedAnalyticsRows], 12, 42, 0);
  styleAllWorksheetCellsCentered(wsCA);

  // Combined Set-by-Set Log tab
  const wsCS = wb.addWorksheet('Combined Set-by-Set Log', { views: [{ state: 'frozen', ySplit: 1 }] });
  const csHeaders = ['Workout', 'Week', 'Day / Split', 'Exercise', 'Superset', 'Set #', 'Weight', 'Unit', 'Reps'];
  if (showAnyRpe) csHeaders.push('Actual RPE');
  if (showAnyRir) csHeaders.push('Actual RIR');
  csHeaders.push('Done', 'Exercise Note');
  const rCSHead = wsCS.addRow(csHeaders);
  styleHeaderRow(rCSHead, csHeaders.length);
  if (combinedSetRows.length > 0) {
    combinedSetRows.forEach((r, idx) => {
      const added = wsCS.addRow(r);
      styleDataRow(added, csHeaders.length, idx % 2 === 1);
      added.height = 20;
    });
  } else {
    const emptyR: Array<string | number> = ['—', '—', '—', 'No logged sets recorded yet.'];
    while (emptyR.length < csHeaders.length) emptyR.push('');
    const added = wsCS.addRow(emptyR);
    styleDataRow(added, csHeaders.length, false);
  }
  applySheetColumnWidths(wsCS, [csHeaders, ...combinedSetRows], 11, 40, 0);
  styleAllWorksheetCellsCentered(wsCS);

  addSessionsSheet(wb, plans, true);

  const dateStamp = new Date().toISOString().slice(0, 10);
  const athleteSlug =
    (options.ownerName || plans[0]?.ownerUsername || 'athlete')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'athlete';
  return { wb, filename: `gym-all-workouts-${athleteSlug}-${dateStamp}.xlsx` };
}

export async function exportAllWorkoutPlansToExcelBuffer(
  plans: WorkoutPlan[],
  options: ExportWorkoutExcelOptions = {}
): Promise<{ filename: string; buffer: Uint8Array }> {
  const { wb, filename } = await buildAllWorkoutPlansExcelWorkbook(plans, options);
  const rawBuffer = await wb.xlsx.writeBuffer();
  return { filename, buffer: new Uint8Array(rawBuffer) };
}

export async function exportAllWorkoutPlansToExcel(
  plans: WorkoutPlan[],
  options: ExportWorkoutExcelOptions = {}
): Promise<string> {
  const { filename, buffer } = await exportAllWorkoutPlansToExcelBuffer(plans, options);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export async function exportWorkoutPlanToExcelBuffer(
  plan: WorkoutPlan,
  options: ExportWorkoutExcelOptions = {}
): Promise<{ filename: string; buffer: Uint8Array }> {
  const { wb, filename } = await buildWorkoutPlanExcelWorkbook(plan, options);
  const rawBuffer = await wb.xlsx.writeBuffer();
  return {
    filename,
    buffer: new Uint8Array(rawBuffer),
  };
}

export async function exportWorkoutPlanToExcel(
  plan: WorkoutPlan,
  options: ExportWorkoutExcelOptions = {}
): Promise<string> {
  const { filename, buffer } = await exportWorkoutPlanToExcelBuffer(plan, options);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

/**
 * Generates and downloads the Standard Upload Sheet template with universal standard columns:
 * Col 1: Day | Col 2: Exercises | Col 3: Sets | Col 4: Reps | Col 5: RPE | Col 6: RIR | Col 7: Weight (kg/lbs) | Col 8: Actual Reps | Col 9: Notes | Col 10: Video URL
 * Includes a Column Guide tab explaining required and optional sheet fields without split-specific labels.
 */
export async function buildStandardWorkoutTemplateWorkbook(
  unit: WeightUnit = 'kg'
): Promise<{ wb: any; filename: string }> {
  const ExcelJSMod: any = await import('exceljs');
  const ExcelJS = ExcelJSMod.default || ExcelJSMod;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Gym Workout Tracker';
  wb.created = new Date();

  const ws = wb.addWorksheet('Workout Plan', {
    views: [{ state: 'frozen', ySplit: 2 }],
  });

  // Headers only: the template carries no rows and no sample plan, so nothing is prefilled.
  const headers = templateColumns(unit).map((c) => c.en);
  const colCount = headers.length;

  const titleRow = ws.addRow([
    'STANDARD WORKOUT SHEET TEMPLATE — Fill Day, Exercises, Sets, Reps, RPE, RIR, Weight, Actual Reps, Notes & Video URL',
  ]);
  ws.mergeCells(1, 1, 1, colCount);
  styleBannerRow(titleRow, colCount, 'FF111827', 'FFFFFFFF');

  const headerRow = ws.addRow(headers);
  styleHeaderRow(headerRow, colCount, 'FF1E293B');

  const allRows: Array<Array<string | number>> = [headers];


  applySheetColumnWidths(ws, allRows, 11, 44, 0);
  styleAllWorksheetCellsCentered(ws);

  // Second Guide Tab: Standard Column Reference (read as 'instructions' on upload)
  const wsGuide = wb.addWorksheet('Template Guide');
  const guideHeaders = ['Column Name', 'Requirement', 'Description', 'Example'];
  const gBanner = wsGuide.addRow(['STANDARD SHEET COLUMN GUIDE — Required & Optional Data Fields', '', '', '']);
  wsGuide.mergeCells(1, 1, 1, 4);
  styleBannerRow(gBanner, 4, 'FF0F172A', 'FFFFFFFF');
  const gHead = wsGuide.addRow(guideHeaders);
  styleHeaderRow(gHead, 4, 'FF1E293B');

  const guideRows: Array<[string, string, string, string]> = [
    ['Day', 'Recommended', 'Session or day label assigned to each exercise row', 'Day 1 / Day 2 / Day 3'],
    ['Exercises', 'Required', 'Exercise name (one exercise per row)', 'Barbell Bench Press'],
    ['Sets', 'Required', 'Target number of working sets (or combined "4 x 8-10")', '4'],
    ['Reps', 'Required', 'Target rep count or rep range', '8-10'],
    ['RPE', 'Optional', 'Target or logged Rate of Perceived Exertion (1-10)', '8'],
    ['RIR', 'Optional', 'Target or logged Reps in Reserve (RIR / RIP)', '2'],
    [`Weight (${unit})`, 'Optional', 'Pre-filled or logged weight per set ("80" or "80 / 85")', unit === 'lbs' ? '175 / 185' : '80 / 85'],
    ['Actual Reps', 'Optional', 'Completed reps per set ("8" or "8 / 8")', '8 / 8'],
    ['Notes', 'Optional', 'Coaching cues, tempo, rest time, or instructions', 'Control eccentric, pause on chest'],
    ['Video URL', 'Optional', 'Demo video link (URL or Excel hyperlink)', 'https://www.youtube.com/watch?v=...'],
    ['Sessions tab / وقت التمرين (Duration)', 'Optional', 'One row per finished session: Session Date beside its duration as 01:15 or 75; on upload the site reads it back into that session. Empty or unreadable cells never erase a recorded duration', '2026-12-26 | 01:15'],
    ['Week 2..N Columns', 'Optional', `Add "Week 2 Weight (${unit})", "Week 2 Reps", "Week 2 RIR", "Week 2 Notes" (or separate "Week 2" tabs) for multi-week logs`, `Week 2 Weight (${unit}) | Week 2 Reps`],
  ];
  guideRows.forEach((gr, idx) => {
    const added = wsGuide.addRow(gr);
    styleDataRow(added, 4, idx % 2 === 1);
    added.height = 24;
  });
  applySheetColumnWidths(wsGuide, [guideHeaders, ...guideRows], 16, 54, 0);
  styleAllWorksheetCellsCentered(wsGuide);

  return { wb, filename: 'gym-standard-workout-template.xlsx' };
}

export async function downloadStandardWorkoutTemplateExcel(unit: WeightUnit = 'kg'): Promise<string> {
  const { wb, filename } = await buildStandardWorkoutTemplateWorkbook(unit);
  const rawBuffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([new Uint8Array(rawBuffer)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

