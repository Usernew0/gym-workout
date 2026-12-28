import { apiChangePassword, apiTwoFactorSetup, authFetch } from '../../lib/authClient';
import ProgressTrends, { planLoggedTotals } from './ProgressTrends';
import AnatomyScreen from './anatomy/AnatomyScreen';
import TrainingSetupCard from './TrainingSetupCard';
import CachedCountsNote from './CachedCountsNote';
import { isTrainingProfileAnswered } from '../../lib/trainingProfile';
import type { TrainingProfile } from '../../lib/trainingProfile';
import ExerciseRecordsCard from './ExerciseRecords';
import SetTypeButton, { nextSetType } from './SetTypeButton';
import SetEntryRow from './SetEntryRow';
import SupersetStrip from './SupersetStrip';
import PlateCalculator from './PlateCalculator';
import FreeSessionCard from './FreeSessionCard';
import { newSession, type FreeSession } from '../../lib/freeSession';
import { clearDraft, readDraft, writeDraft } from '../../lib/freeSessionDraft';
import { freeSessionCardProps } from '../../lib/freeSessionMount';
import type { FreeSessionWriter } from '../../lib/freeSessionWriter';
import { deleteFreeSessionDoc, freeSessionWriterFor, loadFreeSessions } from '../../lib/freeSessionStore';
import { refreshAfterSave, useFreeSessions } from '../../lib/freeSessionLoader';
import FreeSessionList from './FreeSessionList';
import { localOffsetMinutes } from '../../lib/streak';
import { finishedASet } from '../../lib/restTimerStart';
import { DEFAULT_LB_PLATE_SET, DEFAULT_PLATE_SET, pickPlateWeight, showsPlateCalculator } from '../../lib/plateMath';
import { restAfterRound, restBetweenPartners, supersetPosition } from '../../lib/supersetFlow';
import { useMemberCatalogIndex } from '../../lib/exerciseCatalog/memberIndex';
import { matchExercise } from '../../lib/exerciseCatalog/catalog';
import { buildRecords, detectSavedRecord, type RecordEvent } from '../../lib/exerciseCatalog/records';
import SessionList from './SessionList';
import SessionFinishControl from './SessionFinishControl';
import { SESSION_MAX_MINUTES, sessionMinutes } from '../../lib/sessionMinutes';
import { useLang } from '../../lib/lang';
import { fill } from '../../lib/i18n';
import { THEME_IDS, THEME_META, useMemberTheme } from '../../lib/theme';
import { useMemberEntitlements } from '../../lib/entitlementsClient';
import { StatGrid, ThemePicker, ThemedNav, TodayBar, WaterCounter, WaterTicks } from './themed';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import confetti from 'canvas-confetti';
import {
  Dumbbell, LayoutDashboard, ListChecks, Upload, TrendingUp, LogOut,
  Play, Pause, CheckCircle2, Circle, Video, Flame, CalendarDays,
  Trash2, Trophy, FileText, History, Check, X, ExternalLink,
  ChevronDown, ChevronUp, Plus, Minus, Zap, Pencil,
  FileSpreadsheet, Maximize2, ShieldCheck, Loader2, Download,
  User, KeyRound, Eye, EyeOff, Send, ShieldAlert, AlertCircle, Bell, Palette,
  Droplets, RotateCcw, Clock, Timer, Volume2, Scale, Image as ImageIcon, Layers, Search, CloudOff, Globe,
  Lock, Crown, Info
} from 'lucide-react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip
} from 'recharts';
import {
  WorkoutPlan, WorkoutExercise, ExerciseLogEntry, SetLogEntry, SetType, WeightUnit,
  UserAccount, AdminSetting, WarmupExercise, WarmupLogEntry, BodyWeightEntry
} from '../../types';
import {
  subscribeToWorkoutPlans,
  onWorkoutPlansSyncState,
  saveWorkoutPlanDoc,
  saveExerciseSetLog,
  patchExerciseLogEntry,
  patchWorkoutPlanFields,
  setExerciseCompletion,
  deleteWorkoutPlanDoc,
  mergeUpdatedWorksheetIntoPlan,
  planHasRpeColumn,
  planHasRirColumn,
} from '../../lib/gymService';
import { saveUserAccountDoc, saveAdminSettingDoc, logActivity, getFirestoreUserAccounts, cascadeUsernameRename } from '../../lib/syncService';
import { getUserBgSettingIdForUsername, validateUsernameAvailability } from '../../lib/usernameUtils';
import {
  getTelegramConfig,
  saveTelegramConfig as persistTelegramConfig,
  fetchTelegramChatIdsDetailed,
  sendDirectTelegramMessage,
  sendTelegramAlert,
  sendTelegramDocumentFile,
  formatSecurityAlertTelegramMessage,
  formatWaterIntakeTelegramMessage,
} from '../../lib/telegramService';
import {
  getVideoThumbnailInfo,
  parseSetsCount,
  splitSetsAndReps,
  parseSheetFileAllSheets,
  consolidateMultiTabWorkoutSheets,
  normalizeExerciseMatchKey,
  parseRestSeconds,
  ParsedWeekData,
  ParsedSheetSession,
} from '../../lib/sheetParser';
import { exportWorkoutPlanToPdf, exportWorkoutPlanToPdfBuffer, exportAllWorkoutPlansToPdf } from '../../lib/workoutPdfExport';
import { exportWorkoutPlanToExcel, exportWorkoutPlanToExcelBuffer, exportAllWorkoutPlansToExcel } from '../../lib/workoutExcelExport';
import { SetSaveQueue, SaveState } from '../../lib/setSaveQueue';
import { heldSetCount, isExerciseComplete } from '../../lib/exerciseCompletion';
import { withWeekDone } from '../../lib/localProgress';
import { TwoFactorSetupModal } from '../TwoFactorSetupModal';
import { SheetUploader } from './SheetUploader';

interface GymAppProps {
  currentUser: string;
  userAccounts?: UserAccount[];
  adminSettings?: AdminSetting[];
  onLogout: () => void;
  onUsernameChanged?: (newUsername: string) => Promise<void> | void;
}

type GymTab = 'dashboard' | 'workouts' | 'weight' | 'upload' | 'progress' | 'profile';

const GYM_TABS: { id: GymTab; label: string;  short: string; icon: React.ComponentType<{ className?: string }>; }[] = [
  { id: 'dashboard', label: 'Dashboard',    short: 'Home',     icon: LayoutDashboard },
  { id: 'workouts',  label: 'My Workouts',  short: 'Workouts', icon: ListChecks },
  { id: 'weight',    label: 'Body Weight',  short: 'Weight',   icon: Scale },
  { id: 'upload',    label: 'Upload Sheet', short: 'Upload',   icon: Upload },
  { id: 'progress',  label: 'Progress',     short: 'Progress', icon: TrendingUp },
  { id: 'profile',   label: 'Profile',      short: 'Profile',  icon: User },
];

const weekKey = (weekIdx: number) => `w${weekIdx + 1}`;

/** Minutes of the most recent completed session, from real timestamps only.
 *  A plan with no finished session returns null, so callers render nothing. */
const lastSessionMinutes = (plan?: WorkoutPlan | null): number | null => {
  const finished = (plan?.sessions || []).filter((s) => s.startedAt && s.endedAt);
  if (finished.length === 0) return null;
  const latest = finished.reduce((a, b) =>
    new Date(b.endedAt as string).getTime() > new Date(a.endedAt as string).getTime() ? b : a
  );
  const ms = new Date(latest.endedAt as string).getTime() - new Date(latest.startedAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.max(1, Math.round(ms / 60000));
};
const SESSION_NOTE_KEY_PREFIX = '__session_note__';
const WATER_DAILY_GOAL = 8;
const WATER_REMINDER_PRESETS = [5, 10, 15, 30, 45, 60, 90] as const;
const EXERCISE_MOTIVATIONS = ['motiv.a', 'motiv.b', 'motiv.c', 'motiv.d'];

type RestSoundType = 'chime' | 'bell' | 'beep' | 'gong' | 'fanfare' | 'silent';

const REST_SOUND_OPTIONS: { id: RestSoundType; labelKey: string }[] = [
  { id: 'chime', labelKey: 'sound.chime' },
  { id: 'bell', labelKey: 'sound.bell' },
  { id: 'beep', labelKey: 'sound.beep' },
  { id: 'gong', labelKey: 'sound.gong' },
  { id: 'fanfare', labelKey: 'sound.fanfare' },
  { id: 'silent', labelKey: 'sound.silent' },
];

interface ActiveRestTimerState {
  timerKey: string;
  exerciseId: string;
  exerciseName: string;
  setNumber: number;
  remainingSec: number;
  totalSec: number;
  endAtMs?: number;
  running: boolean;
  finished?: boolean;
}

function getSessionNoteKey(dayFilter: string): string {
  if (!dayFilter || dayFilter === 'ALL') return `${SESSION_NOTE_KEY_PREFIX}ALL`;
  return `${SESSION_NOTE_KEY_PREFIX}${dayFilter.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_')}`;
}

function getTodayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getWaterStorageKey(username: string): string {
  return `gymworkout_water_${(username || 'member').toLowerCase().trim()}_${getTodayDateKey()}`;
}

function getWaterReminderStorageKey(username: string): string {
  return `gymworkout_water_reminder_${(username || 'member').toLowerCase().trim()}`;
}

function readStoredWaterReminder(username: string): { enabled: boolean; intervalMinutes: number; updatedAt: number } {
  try {
    const raw = localStorage.getItem(getWaterReminderStorageKey(username));
    if (!raw) return { enabled: false, intervalMinutes: 30, updatedAt: 0 };
    const parsed = JSON.parse(raw);
    const interval = Math.round(Number(parsed?.intervalMinutes));
    const updatedAt = Number(parsed?.updatedAt) || 0;
    return {
      enabled: Boolean(parsed?.enabled),
      intervalMinutes: Number.isFinite(interval) && interval >= 1 && interval <= 1440 ? interval : 30,
      updatedAt,
    };
  } catch {
    return { enabled: false, intervalMinutes: 30, updatedAt: 0 };
  }
}

function saveStoredWaterReminder(username: string, enabled: boolean, intervalMinutes: number) {
  try {
    const clamped = Math.min(1440, Math.max(1, Math.round(intervalMinutes || 30)));
    localStorage.setItem(
      getWaterReminderStorageKey(username),
      JSON.stringify({ enabled, intervalMinutes: clamped, updatedAt: Date.now() })
    );
  } catch {
    // ignore storage errors
  }
}

function getBodyWeightStorageKey(username: string): string {
  return `gymworkout_body_weight_${(username || 'member').toLowerCase().trim()}`;
}

function readStoredBodyWeight(username: string): { updatedAt: number; entries: BodyWeightEntry[] } {
  try {
    const raw = localStorage.getItem(getBodyWeightStorageKey(username));
    if (!raw) return { updatedAt: 0, entries: [] };
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.entries) ? parsed.entries : [];
    const normalized = list
      .filter((item: any) => item && item.date && Number.isFinite(Number(item.weight)) && Number(item.weight) > 0)
      .map((item: any) => ({
        id: String(item.id || `bw_${item.date}`),
        date: String(item.date),
        weight: Number(item.weight),
        unit: (item.unit === 'lbs' ? 'lbs' : 'kg') as WeightUnit,
        ...(item.note ? { note: String(item.note) } : {}),
        ...(item.updatedAt ? { updatedAt: String(item.updatedAt) } : {}),
      }))
      .sort((a: BodyWeightEntry, b: BodyWeightEntry) => a.date.localeCompare(b.date));
    return {
      updatedAt: Number(parsed?.updatedAt) || 0,
      entries: normalized,
    };
  } catch {
    return { updatedAt: 0, entries: [] };
  }
}

function saveStoredBodyWeight(username: string, entries: BodyWeightEntry[]) {
  try {
    localStorage.setItem(
      getBodyWeightStorageKey(username),
      JSON.stringify({ updatedAt: Date.now(), entries })
    );
  } catch {
    // ignore storage errors
  }
}

const MAX_BG_DATA_URL_CHARS = 420_000;

export function getUserBgSettingId(username: string): string {
  return getUserBgSettingIdForUsername(username);
}

function computeWaterGoalFromBodyWeightEntries(entries: BodyWeightEntry[]): {
  hasWeight: boolean;
  weightDisplay: string;
  weightKg: number | null;
  targetLiters: number;
  targetGlasses: number;
} {
  const GLASS_LITERS = 0.25;
  if (entries && entries.length > 0) {
    const sorted = [...entries].sort((a, b) => {
      const dCmp = a.date.localeCompare(b.date);
      if (dCmp !== 0) return dCmp;
      return (a.updatedAt || '').localeCompare(b.updatedAt || '');
    });
    const latest = sorted[sorted.length - 1];
    const weightKgRaw = latest.unit === 'lbs' ? latest.weight * 0.45359237 : latest.weight;
    const weightKg = Math.round(weightKgRaw * 10) / 10;
    if (Number.isFinite(weightKg) && weightKg > 0) {
      const rawLiters = Math.min(6.0, Math.max(1.2, weightKg * 0.035));
      const targetGlasses = Math.max(4, Math.round(rawLiters / GLASS_LITERS));
      const targetLiters = Number((targetGlasses * GLASS_LITERS).toFixed(2));
      return {
        hasWeight: true,
        weightDisplay: `${latest.weight} ${latest.unit}`,
        weightKg,
        targetLiters,
        targetGlasses,
      };
    }
  }
  const defaultLiters = Number((WATER_DAILY_GOAL * GLASS_LITERS).toFixed(1));
  return {
    hasWeight: false,
    weightDisplay: '',
    weightKg: null,
    targetLiters: defaultLiters,
    targetGlasses: WATER_DAILY_GOAL,
  };
}

function getUserBgStorageKey(username: string): string {
  return `gymworkout_bg_${(username || 'member').toLowerCase().trim()}`;
}

function readStoredUserBg(username: string): { imageUrl: string; dimPercent: number } {
  try {
    const raw = localStorage.getItem(getUserBgStorageKey(username));
    if (!raw) return { imageUrl: '', dimPercent: 72 };
    const parsed = JSON.parse(raw);
    const dim = Number(parsed?.dimPercent);
    return {
      imageUrl: typeof parsed?.imageUrl === 'string' ? parsed.imageUrl : '',
      dimPercent: Number.isFinite(dim) && dim >= 20 && dim <= 95 ? Math.round(dim) : 72,
    };
  } catch {
    return { imageUrl: '', dimPercent: 72 };
  }
}

function saveStoredUserBg(username: string, imageUrl: string, dimPercent: number) {
  try {
    if (!imageUrl) {
      localStorage.removeItem(getUserBgStorageKey(username));
      return;
    }
    localStorage.setItem(
      getUserBgStorageKey(username),
      JSON.stringify({ imageUrl, dimPercent })
    );
  } catch {
    // ignore storage errors
  }
}

async function compressBackgroundImageToDataUrl(file: File): Promise<string> {
  const rawDataUrl: string = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  // Preserve animated GIFs only when safely within Firestore 1 MiB doc limit
  if (file.type === 'image/gif' && rawDataUrl.length <= MAX_BG_DATA_URL_CHARS) {
    return rawDataUrl;
  }

  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const steps: Array<{ maxDim: number; quality: number }> = [
        { maxDim: 1600, quality: 0.82 },
        { maxDim: 1280, quality: 0.72 },
        { maxDim: 1024, quality: 0.62 },
        { maxDim: 800, quality: 0.52 },
        { maxDim: 640, quality: 0.44 },
      ];
      const preferredMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
      let bestEncoded = '';

      for (const step of steps) {
        let width = img.width || 1280;
        let height = img.height || 720;
        if (width > step.maxDim || height > step.maxDim) {
          const scale = Math.min(step.maxDim / width, step.maxDim / height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(img, 0, 0, width, height);

        let encoded = canvas.toDataURL(preferredMime, step.quality);
        if (!encoded.startsWith('data:image/')) {
          encoded = canvas.toDataURL('image/jpeg', step.quality);
        }
        bestEncoded = encoded;
        if (encoded.length <= MAX_BG_DATA_URL_CHARS) {
          resolve(encoded);
          return;
        }
      }

      if (bestEncoded && bestEncoded.length <= 750_000) {
        resolve(bestEncoded);
        return;
      }
      if (rawDataUrl.length <= MAX_BG_DATA_URL_CHARS) {
        resolve(rawDataUrl);
        return;
      }
      reject(new Error('Image is too large after optimization. Please choose a smaller image.'));
    };
    img.onerror = () => {
      if (rawDataUrl.length <= MAX_BG_DATA_URL_CHARS) {
        resolve(rawDataUrl);
      } else {
        reject(new Error('Unable to process this image format in your browser.'));
      }
    };
    img.src = rawDataUrl;
  });
}

function formatTimerClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const REST_TIMER_PRESETS = [45, 60, 90, 120, 180] as const;

function getRestTimerStorageKey(username: string): string {
  return `gymworkout_rest_sec_${(username || 'member').toLowerCase().trim()}`;
}

function getRestSoundStorageKey(username: string): string {
  return `gymworkout_rest_sound_${(username || 'member').toLowerCase().trim()}`;
}

function getActiveRestTimerStorageKey(username: string): string {
  return `gymworkout_active_rest_${(username || 'member').toLowerCase().trim()}`;
}

function readStoredRestSeconds(username: string): number {
  try {
    const raw = localStorage.getItem(getRestTimerStorageKey(username));
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 600) {
      return Math.round(parsed);
    }
    return 90;
  } catch {
    return 90;
  }
}

function saveStoredRestSeconds(username: string, seconds: number) {
  try {
    const clamped = Math.min(600, Math.max(10, Math.round(seconds)));
    localStorage.setItem(getRestTimerStorageKey(username), String(clamped));
  } catch {
    // ignore storage errors
  }
}

function readStoredRestSound(username: string): RestSoundType {
  try {
    const raw = localStorage.getItem(getRestSoundStorageKey(username)) as RestSoundType | null;
    if (raw && REST_SOUND_OPTIONS.some(o => o.id === raw)) return raw;
    return 'chime';
  } catch {
    return 'chime';
  }
}

function saveStoredRestSound(username: string, sound: RestSoundType) {
  try {
    localStorage.setItem(getRestSoundStorageKey(username), sound);
  } catch {
    // ignore storage errors
  }
}

function readStoredActiveRestTimer(username: string): ActiveRestTimerState | null {
  try {
    const raw = localStorage.getItem(getActiveRestTimerStorageKey(username));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveRestTimerState;
    if (!parsed || !parsed.timerKey) return null;
    if (parsed.running && parsed.endAtMs) {
      const rem = Math.ceil((parsed.endAtMs - Date.now()) / 1000);
      if (rem <= 0) {
        return { ...parsed, remainingSec: 0, running: false, finished: true };
      }
      return { ...parsed, remainingSec: rem, running: true, finished: false };
    }
    return parsed;
  } catch {
    return null;
  }
}

function persistActiveRestTimer(username: string, timer: ActiveRestTimerState | null) {
  try {
    const key = getActiveRestTimerStorageKey(username);
    if (!timer) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(timer));
    }
  } catch {
    // ignore storage errors
  }
}

async function triggerBrowserRestNotification(title: string, body: string, tag: string) {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.active) {
        reg.active.postMessage({ type: 'SHOW_NOTIFICATION', title, body, tag });
        return;
      }
    }
    new Notification(title, { body, tag, icon: '/favicon.ico' });
  } catch {
    // ignore browser notification failures
  }
}

function scheduleServiceWorkerRestAlert(endAtMs: number, title: string, body: string, tag: string) {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistration().then((reg) => {
      const target = reg?.active || reg?.waiting || reg?.installing;
      target?.postMessage({ type: 'SCHEDULE_REST_ALERT', at: endAtMs, title, body, tag });
    }).catch(() => {});
  } catch {
    // notifications are best effort
  }
}

function cancelServiceWorkerRestAlert() {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistration().then((reg) => {
      const target = reg?.active || reg?.waiting || reg?.installing;
      target?.postMessage({ type: 'CANCEL_REST_ALERT' });
    }).catch(() => {});
  } catch {
    // notifications are best effort
  }
}

function playRestFinishedChime(sound: RestSoundType = 'chime') {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(sound === 'bell' || sound === 'fanfare' ? [180, 80, 180, 80, 220] : [120, 60, 120]);
    }
  } catch {
    // ignore vibration unsupported
  }
  if (sound === 'silent') return;

  try {
    const win = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtx = win.AudioContext || win.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    // Master chain: every tone runs through one compressor so the alert is loud
    // on a phone speaker without clipping.
    const master = ctx.createGain();
    master.gain.value = 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 6;
    comp.ratio.value = 14;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    master.connect(comp);
    comp.connect(ctx.destination);

    const scheduleTone = (
      freq: number,
      offsetSec: number,
      durSec: number,
      wave: OscillatorType,
      peakGain: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      const startAt = now + offsetSec;
      const endAt = startAt + durSec;
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
      osc.connect(gain);
      gain.connect(master);
      osc.start(startAt);
      osc.stop(endAt + 0.02);
    };

    if (sound === 'bell') {
      // Boxing bell: two hard metallic strikes, bright partials, long ring
      [0, 0.32].forEach((offset) => {
        scheduleTone(1046.5, offset, 0.7, 'triangle', 0.5);
        scheduleTone(1568, offset, 0.5, 'sine', 0.34);
        scheduleTone(2637, offset, 0.3, 'sine', 0.2);
      });
    } else if (sound === 'beep') {
      // Digital timer: four flat high beeps, unmistakable against a gym track
      scheduleTone(1000, 0, 0.1, 'square', 0.3);
      scheduleTone(1000, 0.18, 0.1, 'square', 0.3);
      scheduleTone(1000, 0.36, 0.1, 'square', 0.3);
      scheduleTone(1400, 0.54, 0.26, 'square', 0.32);
    } else if (sound === 'gong') {
      // Deep gong: low fundamental plus a slow fifth, very different from the rest
      scheduleTone(146.83, 0, 1.6, 'sine', 0.62);
      scheduleTone(220, 0.03, 1.3, 'triangle', 0.3);
      scheduleTone(293.66, 0.06, 0.9, 'sine', 0.18);
    } else if (sound === 'fanfare') {
      // Rising four-note run, brass-like, ends on a held note
      scheduleTone(523.25, 0, 0.16, 'sawtooth', 0.24);
      scheduleTone(659.25, 0.14, 0.16, 'sawtooth', 0.26);
      scheduleTone(783.99, 0.28, 0.16, 'sawtooth', 0.28);
      scheduleTone(1046.5, 0.42, 0.6, 'sawtooth', 0.32);
    } else {
      // Harmonic chime: four clean bell-like notes
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        scheduleTone(freq, idx * 0.12, 0.45, 'sine', 0.42);
      });
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2400);
  } catch {
    // ignore Web Audio restriction errors
  }
}

function readStoredWaterCount(username: string): { count: number; updatedAt: number } {
  try {
    const raw = localStorage.getItem(getWaterStorageKey(username));
    if (!raw) return { count: 0, updatedAt: 0 };
    const parsed = JSON.parse(raw);
    const val = typeof parsed === 'number' ? parsed : Number(parsed?.count ?? 0);
    const ts = parsed?.updatedAt ? (Date.parse(parsed.updatedAt) || 0) : 0;
    return {
      count: Number.isFinite(val) && val >= 0 ? Math.min(40, Math.floor(val)) : 0,
      updatedAt: ts,
    };
  } catch {
    return { count: 0, updatedAt: 0 };
  }
}

const NEGATIVE_VALUE = /^\s*[-\u2212]\s*\d/;
function sanitizeNonNegative(value?: string): string {
  const v = (value || '').trim();
  if (!v || NEGATIVE_VALUE.test(v)) return '';
  // Preserve legitimate non-numeric entries: BW, BW+15, rep ranges (8-10), AMRAP.
  return v;
}

function planCompletion(plan: WorkoutPlan): { done: number; total: number; pct: number } {
  const total = (plan.exercises?.length || 0) * Math.max(1, plan.weeks || 1);
  let done = 0;
  const progress = plan.progress || {};
  for (let w = 0; w < Math.max(1, plan.weeks || 1); w++) {
    done += (progress[weekKey(w)] || []).length;
  }
  const pct = total > 0 ? Math.round((done / total) * 1000) / 10 : 0;
  return { done, total, pct };
}

/* The week the member last trained in: the highest week that carries any work,
   whether that is a completed exercise, a logged set or a started session. 0
   means the plan has not been touched, so the dashboard keeps saying week 1. */
function lastUsedWeekOf(plan?: WorkoutPlan | null): number {
  if (!plan) return 0;
  const weeks = Math.max(1, plan.weeks || 1);
  let last = 0;
  for (let w = 1; w <= weeks; w++) {
    const key = weekKey(w - 1);
    const done = (plan.progress?.[key] || []).length > 0;
    const logs = plan.exerciseLogs?.[key] || {};
    const logged = Object.keys(logs).some((id) => entryHasLoggedData(logs[id]));
    const session = (plan.sessions || []).some((s) => s.weekKey === key);
    if (done || logged || session) last = w;
  }
  return last;
}

/* The day to train next, taken from the plan's own day order rather than a fixed
   slot: the day after the last one that has work in it. A day that is only half
   done comes back as itself, and a finished week moves on to the next week's
   first day (a finished last week starts the plan over). */
function nextDayOf(
  plan: WorkoutPlan | null | undefined,
  week: number
): { day: string; index: number; week: number } | null {
  if (!plan) return null;
  const days: string[] = [];
  (plan.exercises || []).forEach((ex) => {
    const day = ex.day?.trim();
    if (day && !days.includes(day)) days.push(day);
  });
  if (days.length === 0) return null;
  const weeks = Math.max(1, plan.weeks || 1);
  const current = Math.min(Math.max(1, week), weeks);
  const doneIds = plan.progress?.[weekKey(current - 1)] || [];
  const exercises = plan.exercises || [];
  let lastTouched = -1;
  days.forEach((day, i) => {
    if (exercises.some((ex) => ex.day?.trim() === day && doneIds.includes(ex.id))) lastTouched = i;
  });
  if (lastTouched < 0) return { day: days[0], index: 0, week: current };
  const lastDay = days[lastTouched];
  const lastDayFinished = exercises
    .filter((ex) => ex.day?.trim() === lastDay)
    .every((ex) => doneIds.includes(ex.id));
  if (!lastDayFinished) return { day: lastDay, index: lastTouched, week: current };
  if (lastTouched + 1 < days.length) return { day: days[lastTouched + 1], index: lastTouched + 1, week: current };
  return { day: days[0], index: 0, week: current < weeks ? current + 1 : 1 };
}

/* "Day 2 - Limbs A" is a sheet label; the hero prints the movement day on its own. */
function dayNameOnly(day: string): string {
  return day.replace(/^\s*day\s*\d+\s*[-–—:·]\s*/i, '').trim() || day;
}

function getExerciseTargetDisplay(ex: WorkoutExercise): { setsDisplay: string; repsDisplay: string } {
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

function normalizeSetEntries(
  ex: WorkoutExercise,
  logged: ExerciseLogEntry | undefined,
  defaultUnit: WeightUnit
): SetLogEntry[] {
  const targetCount = parseSetsCount(ex.sets);

  // Respect user-customized setEntries length AND expand if target sets increased from an updated sheet
  if (logged?.setEntries && logged.setEntries.length > 0) {
    const count = Math.max(targetCount, logged.setEntries.length);
    return Array.from({ length: count }, (_, idx) => {
      const existing = logged.setEntries![idx];
      return {
        setNumber: idx + 1,
        weight: existing?.weight ?? '',
        unit: existing?.unit || logged.unit || defaultUnit,
        reps: existing?.reps ?? '',
        rpe: existing?.rpe ?? '',
        rir: existing?.rir ?? '',
        ...(existing?.setType ? { setType: existing.setType } : {}),
      };
    });
  }

  // Backward-compatible hydration for legacy single sets/reps entries
  if (logged && (logged.sets?.trim() || logged.reps?.trim() || logged.weight?.trim())) {
    const count = Math.max(targetCount, parseSetsCount(logged.sets));
    return Array.from({ length: count }, (_, idx) => ({
      setNumber: idx + 1,
      weight: logged.weight ?? '',
      unit: logged.unit || defaultUnit,
      reps: logged.reps ?? '',
      rpe: '',
      rir: '',
    }));
  }

  return Array.from({ length: targetCount }, (_, idx) => ({
    setNumber: idx + 1,
    weight: '',
    unit: defaultUnit,
    reps: '',
    rpe: '',
    rir: '',
  }));
}

function entryHasLoggedData(entry?: ExerciseLogEntry): boolean {
  if (!entry) return false;
  if (
    entry.setEntries &&
    entry.setEntries.some(
      s =>
        s.weight.trim() !== '' ||
        s.reps.trim() !== '' ||
        (s.rpe || '').trim() !== '' ||
        (s.rir || '').trim() !== ''
    )
  ) {
    return true;
  }
  return Boolean(entry.weight?.trim() || entry.reps?.trim() || entry.sets?.trim());
}

interface RpeIntensityMeta {
  level: 'Light' | 'Moderate' | 'High' | 'Max';
  dotClass: string;
  chipClass: string;
  textClass: string;
}

function getRpeIntensityMeta(rpeRaw?: string): RpeIntensityMeta | null {
  const clean = (rpeRaw || '').trim();
  if (!clean) return null;
  const nums = (clean.match(/\d+(?:\.\d+)?/g) || [])
    .map(Number)
    .filter(n => Number.isFinite(n) && n > 0 && n <= 10);
  if (nums.length === 0) return null;
  const peak = Math.max(...nums);

  if (peak >= 9) {
    return {
      level: 'Max',
      dotClass: 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.85)]',
      chipClass: 'border-red-500/40 bg-red-950/35 text-neutral-100',
      textClass: 'text-red-300',
    };
  }
  if (peak >= 8) {
    return {
      level: 'High',
      dotClass: 'bg-orange-400',
      chipClass: 'border-orange-500/35 bg-orange-950/25 text-neutral-100',
      textClass: 'text-orange-300',
    };
  }
  if (peak >= 6.5) {
    return {
      level: 'Moderate',
      dotClass: 'bg-amber-400',
      chipClass: 'border-amber-500/30 bg-amber-950/20 text-neutral-100',
      textClass: 'text-amber-300',
    };
  }
  return {
    level: 'Light',
    dotClass: 'bg-emerald-400',
    chipClass: 'border-emerald-500/30 bg-emerald-950/20 text-neutral-100',
    textClass: 'text-emerald-300',
  };
}

interface WeekHistoryRecord {
  weekLabel: string;
  weekNum: number;
  planTitle?: string;
  updatedAt?: string;
  note?: string;
  setEntries: SetLogEntry[];
}

function buildWeeklyHistory(
  plan: WorkoutPlan,
  ex: WorkoutExercise,
  allUserPlans: WorkoutPlan[]
): WeekHistoryRecord[] {
  const records: WeekHistoryRecord[] = [];
  const weekLogs = plan.exerciseLogs || {};
  const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';

  const weekNums = new Set<number>();
  for (let w = 1; w <= Math.max(1, plan.weeks || 1); w++) weekNums.add(w);
  Object.keys(weekLogs).forEach((k) => {
    const m = k.match(/^w(\d+)$/i);
    if (m) weekNums.add(parseInt(m[1], 10));
  });

  Array.from(weekNums)
    .sort((a, b) => a - b)
    .forEach((w) => {
      const entry = weekLogs[weekKey(w - 1)]?.[ex.id];
      const weekNote = entry?.notes?.trim() || '';
      const hasSets = entryHasLoggedData(entry);
      if (!hasSets && !weekNote) return;
      const setsList = hasSets
        ? entry?.setEntries && entry.setEntries.length > 0
          ? entry.setEntries
              .filter(
                s =>
                  s.weight.trim() !== '' ||
                  s.reps.trim() !== '' ||
                  (s.rpe || '').trim() !== '' ||
                  (s.rir || '').trim() !== ''
              )
              .map(s => ({ ...s, unit: s.unit || entry.unit || planUnit }))
          : [{ setNumber: 1, weight: entry?.weight || '', unit: entry?.unit || planUnit, reps: entry?.reps || '', rpe: '', rir: '' }]
        : [];
      if (setsList.length === 0 && !weekNote) return;
      records.push({
        weekLabel: `Week ${w}`,
        weekNum: w,
        updatedAt: entry?.updatedAt,
        note: weekNote || undefined,
        setEntries: setsList,
      });
    });

  const normName = (ex.name || '').trim().toLowerCase();
  if (normName) {
    for (const other of allUserPlans) {
      if (other.id === plan.id) continue;
      const otherUnit: WeightUnit = other.defaultWeightUnit || 'kg';
      const matchingEx = other.exercises.find(e => (e.name || '').trim().toLowerCase() === normName);
      if (!matchingEx) continue;
      const otherLogs = other.exerciseLogs || {};
      const otherWeeks = Object.keys(otherLogs)
        .map(k => {
          const m = k.match(/^w(\d+)$/i);
          return m ? { key: k, num: parseInt(m[1], 10) } : null;
        })
        .filter((x): x is { key: string; num: number } => x !== null)
        .sort((a, b) => a.num - b.num);

      for (const wk of otherWeeks) {
        const entry = otherLogs[wk.key]?.[matchingEx.id];
        const weekNote = entry?.notes?.trim() || '';
        const hasSets = entryHasLoggedData(entry);
        if (!hasSets && !weekNote) continue;
        const setsList = hasSets
          ? entry?.setEntries && entry.setEntries.length > 0
            ? entry.setEntries
                .filter(
                  s =>
                    s.weight.trim() !== '' ||
                    s.reps.trim() !== '' ||
                    (s.rpe || '').trim() !== '' ||
                    (s.rir || '').trim() !== ''
                )
                .map(s => ({ ...s, unit: s.unit || entry.unit || otherUnit }))
            : [{ setNumber: 1, weight: entry?.weight || '', unit: entry?.unit || otherUnit, reps: entry?.reps || '', rpe: '', rir: '' }]
          : [];
        if (setsList.length === 0 && !weekNote) continue;
        records.push({
          weekLabel: `${other.title} · W${wk.num}`,
          weekNum: wk.num,
          planTitle: other.title,
          updatedAt: entry?.updatedAt,
          note: weekNote || undefined,
          setEntries: setsList,
        });
      }
    }
  }

  return records;
}

function findPreviousWeekSets(
  plan: WorkoutPlan,
  selectedWeek: number,
  ex: WorkoutExercise,
  allUserPlans: WorkoutPlan[]
): { sourceLabel: string; setEntries: SetLogEntry[] } | null {
  const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';

  for (let w = selectedWeek - 1; w >= 1; w--) {
    const entry = plan.exerciseLogs?.[weekKey(w - 1)]?.[ex.id];
    if (entryHasLoggedData(entry)) {
      return { sourceLabel: `Week ${w}`, setEntries: normalizeSetEntries(ex, entry, planUnit) };
    }
  }

  const snap = plan.previousLogs?.[ex.id];
  if (entryHasLoggedData(snap)) {
    return {
      sourceLabel: snap?.updatedAt ? new Date(snap.updatedAt).toLocaleDateString() : 'Prior Session',
      setEntries: normalizeSetEntries(ex, snap, planUnit),
    };
  }

  const normName = (ex.name || '').trim().toLowerCase();
  if (normName) {
    for (const other of allUserPlans) {
      if (other.id === plan.id) continue;
      const otherUnit: WeightUnit = other.defaultWeightUnit || 'kg';
      const matchingEx = other.exercises.find(e => (e.name || '').trim().toLowerCase() === normName);
      if (!matchingEx) continue;
      for (let w = Math.max(1, other.weeks || 1); w >= 1; w--) {
        const entry = other.exerciseLogs?.[weekKey(w - 1)]?.[matchingEx.id];
        if (entryHasLoggedData(entry)) {
          return {
            sourceLabel: `${other.title} (W${w})`,
            setEntries: normalizeSetEntries(ex, entry, otherUnit),
          };
        }
      }
    }
  }

  return null;
}

export const GymApp: React.FC<GymAppProps> = ({
  currentUser,
  userAccounts = [],
  adminSettings = [],
  onLogout,
  onUsernameChanged,
}) => {
  const [activeTab, setActiveTab] = useState<GymTab>(() => {
    try {
      const fromHash = window.location.hash.replace('#', '') as GymTab;
      return GYM_TABS.some((tab) => tab.id === fromHash) ? fromHash : 'dashboard';
    } catch { return 'dashboard'; }
  });
  useEffect(() => {
    const onHash = () => {
      const fromHash = window.location.hash.replace('#', '') as GymTab;
      if (GYM_TABS.some((tab) => tab.id === fromHash)) setActiveTab(fromHash);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    try {
      if (window.location.hash.replace('#', '') !== activeTab) {
        window.history.pushState(null, '', `#${activeTab}`);
      }
    } catch { /* non-browser */ }
  }, [activeTab]);
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const { t, lang, toggleLang } = useLang();
  const rtl = lang === 'ar';
  const [selectedWeek, setSelectedWeek] = useState(1);
  const [selectedDayFilter, setSelectedDayFilter] = useState<string>('ALL');
  /* Which day the dashboard hero is showing; the sheet's own day filter is the same value. */
  const [dashboardDayPicker, setDashboardDayPicker] = useState(false);
  const [exerciseSearchQuery, setExerciseSearchQuery] = useState('');
  const [highlightedExerciseKey, setHighlightedExerciseKey] = useState<string | null>(null);
  const highlightClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingJumpPlanRef = useRef<string | null>(null);
  // Collapsed by default: a long instruction block pushed the first exercise off the
  // screen on a phone.
  const [showInstructions, setShowInstructions] = useState(false);

  // Custom Delete Plan Confirmation Modal state
  const [planToDelete, setPlanToDelete] = useState<WorkoutPlan | null>(null);
  const [isDeletingPlan, setIsDeletingPlan] = useState(false);

  // User Profile State (Display Name, Username, Password Change, Telegram Bot, 2FA)
  const [localAccountOverride, setLocalAccountOverride] = useState<UserAccount | null>(null);
  const matchedAccount = useMemo(() => {
    const clean = (currentUser || '').toLowerCase().trim();
    const fromDb = userAccounts.find(
      u =>
        u.username?.toLowerCase().trim() === clean ||
        u.id?.toLowerCase().trim() === clean ||
        u.id?.toLowerCase().trim() === `user_${clean}`
    );
    if (localAccountOverride && (!fromDb || fromDb.id === localAccountOverride.id)) {
      return { ...(fromDb || {}), ...localAccountOverride } as UserAccount;
    }
    return fromDb || null;
  }, [userAccounts, currentUser, localAccountOverride]);

  const resolvedDisplayName = matchedAccount?.displayName?.trim() || currentUser;
  // The theme resolves from this device, then the member's own account document, then the
  // gym default the admin picked (which reaches a member through the settings mirror).
  // What this member's package opens. The browser only uses this to decide what to
  // show: the server and the bot enforce the same answer, so hiding a control here
  // is convenience, never the lock.
  const { entitlements, loading: entitlementsLoading } = useMemberEntitlements(currentUser);
  const { theme, setTheme, adminDefault, hasOwnChoice, saveState, clampedByPackage } = useMemberTheme(
    currentUser,
    adminSettings,
    matchedAccount,
    { allowedThemes: entitlements.themes.choiceOpen ? entitlements.themes.allowed : null },
  );

  const matchedAccountRef = useRef<UserAccount | null>(matchedAccount);
  matchedAccountRef.current = matchedAccount;
  const resolvedDisplayNameRef = useRef<string>(resolvedDisplayName);
  resolvedDisplayNameRef.current = resolvedDisplayName;

  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileUsername, setProfileUsername] = useState('');
  const [profileGender, setProfileGender] = useState('male');
  const [profileWeightUnit, setProfileWeightUnit] = useState<WeightUnit>('kg');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [profileToast, setProfileToast] = useState<{ id: number; type: 'success' | 'error'; text: string } | null>(null);
  const profileToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showProfileToast = (type: 'success' | 'error', text: string) => {
    if (profileToastTimerRef.current) clearTimeout(profileToastTimerRef.current);
    const id = Date.now();
    setProfileToast({ id, type, text });
    profileToastTimerRef.current = setTimeout(() => {
      setProfileToast(prev => (prev?.id === id ? null : prev));
    }, 5000);
  };

  // Password Change (Old -> New -> Confirm New)
  const [oldPasswordInput, setOldPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Member Telegram Bot settings
  const [tgUsernameInput, setTgUsernameInput] = useState('');
  const [tgChatIdInput, setTgChatIdInput] = useState('');
  const [tgNotificationsEnabled, setTgNotificationsEnabled] = useState(true);
  const [isSavingTelegram, setIsSavingTelegram] = useState(false);
  const [isDetectingTelegram, setIsDetectingTelegram] = useState(false);
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);
  const [telegramFeedback, setTelegramFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Member 2FA modal state
  const [is2FAModalOpen, setIs2FAModalOpen] = useState(false);

  useEffect(() => {
    setProfileDisplayName(matchedAccount?.displayName?.trim() || currentUser);
    setProfileUsername(matchedAccount?.username?.trim() || currentUser);
    setProfileGender(matchedAccount?.gender || 'male');
    setProfileWeightUnit(matchedAccount?.weightUnitPreference || 'kg');
    setTgUsernameInput(matchedAccount?.telegramUsername || '');
    setTgChatIdInput(matchedAccount?.telegramChatId || '');
    setTgNotificationsEnabled(matchedAccount?.telegramNotificationsEnabled ?? true);
  }, [matchedAccount, currentUser]);

  // Per-set draft inputs keyed by `${planId}__w${wk}__${exId}`
  const [draftSets, setDraftSets] = useState<Record<string, SetLogEntry[]>>({});
  // Per-exercise week note checkbox + drafts keyed by `${planId}__w${wk}__${exId}`
  const [exerciseNoteEnabledOverrides, setExerciseNoteEnabledOverrides] = useState<Record<string, boolean>>({});
  const [exerciseNoteDrafts, setExerciseNoteDrafts] = useState<Record<string, string>>({});
  // Warm-up UI, drafts, editing, countdown timer & set entries keyed by `${planId}__wu_w${wk}__${wuId}`
  const [showWarmupSection, setShowWarmupSection] = useState(true);
  const [showAddWarmupForm, setShowAddWarmupForm] = useState(false);
  const [newWarmupDraft, setNewWarmupDraft] = useState({
    name: '',
    minutes: '5',
    targetSets: '2',
    target: '',
    notes: '',
  });
  const [editingWarmupId, setEditingWarmupId] = useState<string | null>(null);
  const [editWarmupDraft, setEditWarmupDraft] = useState<{
    name: string;
    minutes: string;
    targetSets: string;
    target: string;
    notes: string;
  } | null>(null);
  const [warmupDraftSets, setWarmupDraftSets] = useState<Record<string, SetLogEntry[]>>({});
  const [warmupTimer, setWarmupTimer] = useState<{
    wuId: string;
    remainingSec: number;
    totalSec: number;
    running: boolean;
    finished?: boolean;
  } | null>(null);

  // Weekly & daily session notes toggle + drafts keyed by `${planId}__w${wk}__${noteKey}`
  const [sessionNoteEnabledOverrides, setSessionNoteEnabledOverrides] = useState<Record<string, boolean>>({});
  const [sessionNoteDrafts, setSessionNoteDrafts] = useState<Record<string, string>>({});
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);
  // A write can land in the local cache while the phone has no signal. That is a queued
  // save, not a saved one, so it gets its own badge and a banner instead of a green tick.
  const [queuedNoticeId, setQueuedNoticeId] = useState<string | null>(null);
  const [saveFailure, setSaveFailure] = useState<{ message: string; retry: () => void } | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [planSyncState, setPlanSyncState] = useState<{ fromCache: boolean; pendingWrites: boolean }>({
    fromCache: false,
    pendingWrites: false,
  });

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    const unsubscribeSyncState = onWorkoutPlansSyncState(setPlanSyncState);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      unsubscribeSyncState();
    };
  }, []);

  // Auto-complete exercise celebration animation state & manual check/uncheck override tracking
  const manuallyUncheckedRef = useRef<Set<string>>(new Set());
  const manuallyCheckedRef = useRef<Set<string>>(new Set());
  // Set-log autosave. One debounced, serialized write per exercise, so weight and
  // reps of the same set always leave together and nothing typed is dropped.
  const draftSetsRef = useRef<Record<string, SetLogEntry[]>>({});
  const setQueueRef = useRef<SetSaveQueue | null>(null);
  const commitSetsRef = useRef<(key: string) => Promise<void>>(async () => {});
  const exerciseContextRef = useRef<Record<string, { planId: string; wk: number; ex: WorkoutExercise }>>({});
  const planByIdRef = useRef<Record<string, WorkoutPlan>>({});
  const [setSaveStates, setSetSaveStates] = useState<Record<string, SaveState>>({});
  const celebrationClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [justCompletedExKey, setJustCompletedExKey] = useState<string | null>(null);
  const [justCompletedMotivation, setJustCompletedMotivation] = useState<string | null>(null);

  // Water intake counter + Telegram hydration reminder state
  const [waterGlasses, setWaterGlasses] = useState<number>(() => readStoredWaterCount(currentUser).count);
  const [waterReminderEnabled, setWaterReminderEnabled] = useState<boolean>(
    () => readStoredWaterReminder(currentUser).enabled
  );
  const [waterReminderIntervalMinutes, setWaterReminderIntervalMinutes] = useState<number>(
    () => readStoredWaterReminder(currentUser).intervalMinutes
  );
  const [customWaterIntervalInput, setCustomWaterIntervalInput] = useState<string>(
    () => String(readStoredWaterReminder(currentUser).intervalMinutes)
  );
  const waterGlassesRef = useRef<number>(waterGlasses);
  waterGlassesRef.current = waterGlasses;
  const waterReminderEnabledRef = useRef<boolean>(waterReminderEnabled);
  waterReminderEnabledRef.current = waterReminderEnabled;
  const waterReminderIntervalRef = useRef<number>(waterReminderIntervalMinutes);
  waterReminderIntervalRef.current = waterReminderIntervalMinutes;
  const activeTelegramConfigRef = useRef<ReturnType<typeof getTelegramConfig> | null>(null);
  const memberWhitelistStatusRef = useRef<'active' | 'paused' | 'not_whitelisted'>('not_whitelisted');
  const resolvedMemberChatIdRef = useRef<string>('');
  const hasTelegramUsernameRef = useRef<boolean>(false);
  const [isSendingWaterAlert, setIsSendingWaterAlert] = useState(false);
  const [waterAlertNotice, setWaterAlertNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Body Weight Tracker state
  const [bodyWeightEntries, setBodyWeightEntries] = useState<BodyWeightEntry[]>(
    () => readStoredBodyWeight(currentUser).entries
  );
  const [bodyWeightDateInput, setBodyWeightDateInput] = useState<string>(() => getTodayDateKey());
  const [bodyWeightValueInput, setBodyWeightValueInput] = useState<string>('');
  const [bodyWeightUnitInput, setBodyWeightUnitInput] = useState<WeightUnit>(() => matchedAccount?.weightUnitPreference || 'kg');
  const [editingBodyWeightId, setEditingBodyWeightId] = useState<string | null>(null);
  const [armedDeleteBodyWeightId, setArmedDeleteBodyWeightId] = useState<string | null>(null);
  const [bodyWeightChartUnit, setBodyWeightChartUnit] = useState<WeightUnit>(() => matchedAccount?.weightUnitPreference || 'kg');
  const [bodyWeightNoteInput, setBodyWeightNoteInput] = useState<string>('');
  const [bodyWeightNotice, setBodyWeightNotice] = useState<string | null>(null);
  // The setup card's three answers, read from the member's own account document. The card
  // is dismissed for this visit only; an unanswered profile brings it back next time.
  const [trainingSetupDismissed, setTrainingSetupDismissed] = useState(false);
  // Re-opened on purpose from the progress tab: the answers are editable, so the card is
  // not a one-shot dialog that vanishes for good after the first save.
  const [trainingSetupEditing, setTrainingSetupEditing] = useState(false);
  const trainingProfile = matchedAccount?.trainingProfile ?? null;
  const [quickWaterWeightInput, setQuickWaterWeightInput] = useState<string>('');
  const [quickWaterWeightUnit, setQuickWaterWeightUnit] = useState<WeightUnit>(() => matchedAccount?.weightUnitPreference || 'kg');

  // Per-User Custom Website Background Image state
  const [userBgImageUrl, setUserBgImageUrl] = useState<string>(() => readStoredUserBg(currentUser).imageUrl);
  const [userBgDimPercent, setUserBgDimPercent] = useState<number>(() => readStoredUserBg(currentUser).dimPercent);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [bgFeedback, setBgFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const bgDimSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The last background version that came back from the account document, so a live
  // account update does not overwrite a newer local edit with the same value.
  const appliedCloudBgRef = useRef<string>('');
  const bgFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Rest timer dock: a floating icon opens the timer instead of a bar taking room in the sheet
  const [restTimerDockOpen, setRestTimerDockOpen] = useState(false);
  const [restTimerMode, setRestTimerMode] = useState<'countdown' | 'stopwatch'>('countdown');
  const [stopwatch, setStopwatch] = useState<{ running: boolean; startedAt: number | null; elapsedMs: number }>({
    running: false,
    startedAt: null,
    elapsedMs: 0,
  });
  const [, setStopwatchTick] = useState(0);
  useEffect(() => {
    if (!stopwatch.running) return;
    const id = window.setInterval(() => setStopwatchTick(t => t + 1), 500);
    return () => window.clearInterval(id);
  }, [stopwatch.running]);
  const stopwatchElapsedMs =
    stopwatch.running && stopwatch.startedAt !== null
      ? Date.now() - stopwatch.startedAt + stopwatch.elapsedMs
      : stopwatch.elapsedMs;
  const formatStopwatch = (ms: number) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = total % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  // Per-set Rest Timer state (user-controlled countdown + sound variety + background persistence)
  const [defaultRestSeconds, setDefaultRestSeconds] = useState<number>(() => readStoredRestSeconds(currentUser));
  const [customRestInput, setCustomRestInput] = useState<string>(() => String(readStoredRestSeconds(currentUser)));
  const [restSound, setRestSound] = useState<RestSoundType>(() => readStoredRestSound(currentUser));
  const restSoundRef = useRef<RestSoundType>(restSound);
  useEffect(() => {
    restSoundRef.current = restSound;
  }, [restSound]);
  const [setRestTimer, setSetRestTimer] = useState<ActiveRestTimerState | null>(
    () => readStoredActiveRestTimer(currentUser)
  );
  const [restAlertBanner, setRestAlertBanner] = useState<{
    id: string;
    timerKey: string;
    exerciseId: string;
    exerciseName: string;
    setNumber: number;
    totalSec: number;
  } | null>(null);

  // Register lightweight Service Worker for reliable rest-timer notifications
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  // Re-initialize per-user local caches on username switch
  useEffect(() => {
    setLocalAccountOverride(null);
    const storedWater = readStoredWaterCount(currentUser);
    waterGlassesRef.current = storedWater.count;
    setWaterGlasses(storedWater.count);
    const rem = readStoredWaterReminder(currentUser);
    waterReminderEnabledRef.current = rem.enabled;
    waterReminderIntervalRef.current = rem.intervalMinutes;
    setWaterReminderEnabled(rem.enabled);
    setWaterReminderIntervalMinutes(rem.intervalMinutes);
    setCustomWaterIntervalInput(String(rem.intervalMinutes));
    const storedRest = readStoredRestSeconds(currentUser);
    setDefaultRestSeconds(storedRest);
    setCustomRestInput(String(storedRest));
    setRestSound(readStoredRestSound(currentUser));
    setSetRestTimer(readStoredActiveRestTimer(currentUser));
    setBodyWeightEntries(readStoredBodyWeight(currentUser).entries);

    const localBg = readStoredUserBg(currentUser);
    setUserBgImageUrl(localBg.imageUrl);
    setUserBgDimPercent(localBg.dimPercent);
    setBgFeedback(null);

    // Water intake and the profile background are stored on the member's own account
    // document (and in localStorage), which is the path that works on Vercel. The old
    // Express-only /api/water-intake/sync and /api/profile/background mirrors returned
    // 404 in production, so they were removed.
  }, [currentUser]);

  // Hydrate persistent per-user Website Background from Firestore adminSettings across production & multi-device
  useEffect(() => {
    if (!currentUser) return;
    const bgSettingId = getUserBgSettingId(currentUser);
    const cloudBgDoc = adminSettings.find(s => s.id === bgSettingId);
    if (!cloudBgDoc) return;

    const cloudUrl = typeof cloudBgDoc.imageUrl === 'string' ? cloudBgDoc.imageUrl : '';
    const rawDim = Number(cloudBgDoc.dimPercent);
    const cloudDim = Number.isFinite(rawDim) && rawDim >= 20 && rawDim <= 95 ? Math.round(rawDim) : 72;
    setUserBgImageUrl(cloudUrl);
    setUserBgDimPercent(cloudDim);
    saveStoredUserBg(currentUser, cloudUrl, cloudDim);
  }, [adminSettings, currentUser]);

  // A member's background comes back from their own account document, which is the only
  // place they may read and write. Admin sessions still use the settings document above.
  useEffect(() => {
    const cloud = matchedAccount?.websiteBackground;
    if (!cloud || typeof cloud.updatedAt !== 'string' || !cloud.updatedAt) return;
    if (appliedCloudBgRef.current === cloud.updatedAt) return;
    appliedCloudBgRef.current = cloud.updatedAt;

    const cloudUrl = typeof cloud.imageUrl === 'string' ? cloud.imageUrl : '';
    const rawDim = Number(cloud.dimPercent);
    const cloudDim = Number.isFinite(rawDim) && rawDim >= 20 && rawDim <= 95 ? Math.round(rawDim) : 72;
    setUserBgImageUrl(cloudUrl);
    setUserBgDimPercent(cloudDim);
    saveStoredUserBg(currentUser, cloudUrl, cloudDim);
  }, [matchedAccount, currentUser]);

  // Hydrate persistent Water Reminder, Body Weight & Rest Timer prefs from Firestore UserAccount
  useEffect(() => {
    if (!matchedAccount) return;
    const effectiveGoal = computeWaterGoalFromBodyWeightEntries(
      Array.isArray(matchedAccount.bodyWeightHistory) && matchedAccount.bodyWeightHistory.length > 0
        ? matchedAccount.bodyWeightHistory
        : readStoredBodyWeight(currentUser).entries
    );

    if (matchedAccount.waterIntake) {
      const dbUpdated = matchedAccount.waterIntake.updatedAt ? (Date.parse(matchedAccount.waterIntake.updatedAt) || 0) : 0;
      const localRem = readStoredWaterReminder(currentUser);
      if (dbUpdated >= localRem.updatedAt || localRem.updatedAt === 0) {
        if (typeof matchedAccount.waterIntake.reminderEnabled === 'boolean') {
          waterReminderEnabledRef.current = matchedAccount.waterIntake.reminderEnabled;
          setWaterReminderEnabled(matchedAccount.waterIntake.reminderEnabled);
          const dbInterval = Number(matchedAccount.waterIntake.reminderIntervalMinutes);
          const nextInt = Number.isFinite(dbInterval) && dbInterval >= 1 && dbInterval <= 1440
            ? Math.round(dbInterval)
            : localRem.intervalMinutes;
          waterReminderIntervalRef.current = nextInt;
          setWaterReminderIntervalMinutes(nextInt);
          setCustomWaterIntervalInput(String(nextInt));
          saveStoredWaterReminder(currentUser, matchedAccount.waterIntake.reminderEnabled, nextInt);
        }
      }
      const localWater = readStoredWaterCount(currentUser);
      if (matchedAccount.waterIntake.date === getTodayDateKey() && (dbUpdated >= localWater.updatedAt || localWater.updatedAt === 0)) {
        const dbGlasses = Math.max(0, Math.min(40, Math.floor(Number(matchedAccount.waterIntake.glasses) || 0)));
        waterGlassesRef.current = dbGlasses;
        setWaterGlasses(dbGlasses);
        try {
          localStorage.setItem(
            getWaterStorageKey(currentUser),
            JSON.stringify({ count: dbGlasses, updatedAt: matchedAccount.waterIntake.updatedAt || new Date().toISOString() })
          );
        } catch {
          // ignore
        }
        // Keep backend live bot cache synchronized with Firestore value
      } else if (localWater.updatedAt > dbUpdated && matchedAccount.username?.toLowerCase().trim() !== 'admin') {
        // Local water intake is newer than DB (e.g. saved just before refresh); push local state up cleanly
        const syncPayload: UserAccount = {
          ...matchedAccount,
          waterIntake: {
            date: getTodayDateKey(),
            glasses: localWater.count,
            goalGlasses: effectiveGoal.targetGlasses,
            targetLiters: effectiveGoal.targetLiters,
            updatedAt: new Date(localWater.updatedAt).toISOString(),
            timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
            reminderEnabled: readStoredWaterReminder(currentUser).enabled,
            reminderIntervalMinutes: readStoredWaterReminder(currentUser).intervalMinutes,
          },
        };
        setLocalAccountOverride(syncPayload);
        saveUserAccountDoc(syncPayload).catch(() => {});
      }
    } else if (currentUser && matchedAccount.username?.toLowerCase().trim() !== 'admin') {
      const localWater = readStoredWaterCount(currentUser);
      if (localWater.updatedAt > 0 || effectiveGoal.hasWeight) {
        const remState = readStoredWaterReminder(currentUser);
        const syncPayload: UserAccount = {
          ...matchedAccount,
          waterIntake: {
            date: getTodayDateKey(),
            glasses: localWater.count,
            goalGlasses: effectiveGoal.targetGlasses,
            targetLiters: effectiveGoal.targetLiters,
            updatedAt: localWater.updatedAt > 0 ? new Date(localWater.updatedAt).toISOString() : new Date().toISOString(),
            timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
            reminderEnabled: remState.enabled,
            reminderIntervalMinutes: remState.intervalMinutes,
          },
        };
        setLocalAccountOverride(syncPayload);
        saveUserAccountDoc(syncPayload).catch(() => {});
      }
    }

    if (Array.isArray(matchedAccount.bodyWeightHistory) && matchedAccount.bodyWeightHistory.length > 0) {
      const localBw = readStoredBodyWeight(currentUser);
      if (matchedAccount.bodyWeightHistory.length >= localBw.entries.length || localBw.entries.length === 0) {
        const sorted = [...matchedAccount.bodyWeightHistory].sort((a, b) => a.date.localeCompare(b.date));
        setBodyWeightEntries(sorted);
        saveStoredBodyWeight(currentUser, sorted);
      }
    }

    if (matchedAccount.restTimerPrefs) {
      const dbSec = Number(matchedAccount.restTimerPrefs.seconds);
      if (Number.isFinite(dbSec) && dbSec >= 10 && dbSec <= 600) {
        setDefaultRestSeconds(Math.round(dbSec));
        setCustomRestInput(String(Math.round(dbSec)));
        saveStoredRestSeconds(currentUser, dbSec);
      }
      const dbSound = matchedAccount.restTimerPrefs.sound as RestSoundType | undefined;
      if (dbSound && REST_SOUND_OPTIONS.some(o => o.id === dbSound)) {
        setRestSound(dbSound);
        saveStoredRestSound(currentUser, dbSound);
      }
    }
  }, [matchedAccount?.id, matchedAccount?.waterIntake?.updatedAt, matchedAccount?.bodyWeightHistory?.length, currentUser]);

  // Inline exercise metadata editor (to freely modify sets/reps/targetRpe/targetRir/superset/notes/video later)
  const [editingExerciseId, setEditingExerciseId] = useState<string | null>(null);
  /* Which set row the member is filling in, so the plate panel can describe the weight about
     to be loaded rather than last week's. Cleared when the card is not the one in use. */
  const [editingSetRow, setEditingSetRow] = useState<{ exKey: string; sIdx: number } | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    day: string;
    sets: string;
    reps: string;
    targetRpe: string;
    targetRir: string;
    notes: string;
    videoUrl: string;
    isSuperset: boolean;
    supersetGroup: string;
  } | null>(null);

  // Inline WebView video player state (plays directly inside exercise card)
  const [inlineVideoExId, setInlineVideoExId] = useState<string | null>(null);
  /* Which exercise's details dialog is open. The dialog renders the live panels (plates and
     warm-up ramp, records and the last five sessions) from the card's own values, so it holds
     an id rather than a copy of them. Everything the member reads while standing at the rack
     stays on the card face; everything else waits behind this one tap. */
  const [exerciseInfoId, setExerciseInfoId] = useState<string | null>(null);
  useEffect(() => {
    if (!exerciseInfoId) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExerciseInfoId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exerciseInfoId]);


  // Exercise cards start collapsed; which ones are open is remembered per member for the session.
  const openExStorageKey = () => `gymworkout_open_ex_${String(currentUser || 'member').toLowerCase().trim()}`;
  const [openExerciseIds, setOpenExerciseIds] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem(`gymworkout_open_ex_${String((typeof localStorage !== 'undefined' && localStorage.getItem('love_app_username')) || 'member').toLowerCase().trim()}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });
  const [openHistoryIds, setOpenHistoryIds] = useState<string[]>([]);
  const toggleHistoryOpen = (id: string) =>
    setOpenHistoryIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const isExerciseOpen = (id: string) => openExerciseIds.includes(id);
  const toggleExerciseOpen = (id: string) => {
    setOpenExerciseIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      try { sessionStorage.setItem(openExStorageKey(), JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  };

  // Full Worksheet Modifier state (edits plan & rows or re-imports file without losing saved logs/history)
  const worksheetFileInputRef = useRef<HTMLInputElement>(null);
  const [worksheetEditPlanId, setWorksheetEditPlanId] = useState<string | null>(null);
  const [worksheetDraft, setWorksheetDraft] = useState<{
    title: string;
    description: string;
    instructions: string;
    weeks: number;
    defaultWeightUnit: WeightUnit;
    sourceFileName?: string;
    hasRpeColumn?: boolean;
    hasRirColumn?: boolean;
    replaceExistingWeekLogs?: boolean;
    sessions?: ParsedSheetSession[];
    sessionWarnings?: string[];
    exercises: Array<{
      id?: string;
      day: string;
      name: string;
      sets: string;
      reps: string;
      targetRpe?: string;
      targetRir?: string;
      notes: string;
      videoUrl: string;
      isSuperset: boolean;
      supersetGroup: string;
      loggedWeight?: string;
      loggedUnit?: WeightUnit;
      loggedReps?: string;
      weeklyLogs?: Record<number, ParsedWeekData>;
      completed?: boolean;
    }>;
  } | null>(null);
  const [worksheetImportNotice, setWorksheetImportNotice] = useState<string | null>(null);
  const [isSavingWorksheet, setIsSavingWorksheet] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [openExportMenu, setOpenExportMenu] = useState<'toolbar' | 'dashboard' | 'profile' | null>(null);
  const exportButtonRefs = useRef<Record<'toolbar' | 'dashboard' | 'profile', HTMLButtonElement | null>>({
    toolbar: null,
    dashboard: null,
    profile: null,
  });
  const [exportMenuCoords, setExportMenuCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
  } | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isSendingSheetToBot, setIsSendingSheetToBot] = useState<'pdf' | 'excel' | null>(null);

  // Active video preview modal state (expanded WebView)
  const [activeVideoModal, setActiveVideoModal] = useState<{
    exerciseName: string;
    url: string;
    embedUrl?: string;
    provider: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeToWorkoutPlans(setPlans, { ownerUsername: currentUser });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!openExportMenu) {
      setExportMenuCoords(null);
      return;
    }

    const updateMenuPosition = () => {
      const btn = exportButtonRefs.current[openExportMenu];
      if (!btn || typeof window === 'undefined') return;
      const rect = btn.getBoundingClientRect();
      const menuWidth = 264;
      const estMenuHeight = hasTelegramUsernameRef.current ? 236 : 124;
      const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
      const spaceBelow = window.innerHeight - rect.bottom;
      const placeAbove = spaceBelow < estMenuHeight && rect.top > estMenuHeight;
      if (placeAbove) {
        setExportMenuCoords({ bottom: Math.max(12, window.innerHeight - rect.top + 8), left });
      } else {
        setExportMenuCoords({ top: Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - estMenuHeight - 12)), left });
      }
    };

    updateMenuPosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-export-menu-root="true"]') || target?.closest('[data-export-menu-portal="true"]')) return;
      setOpenExportMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenExportMenu(null);
    };
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openExportMenu]);

  const isOwnPlan = (plan: WorkoutPlan | null | undefined) =>
    Boolean(plan && (plan.ownerUsername || '').toLowerCase().trim() === currentUser.toLowerCase().trim());

  const myPlans = useMemo(() => {
    const clean = currentUser.toLowerCase().trim();
    return plans
      .filter((p) => (p.ownerUsername || '').toLowerCase().trim() === clean)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [plans, currentUser]);

  const activePlan = useMemo(() => {
    if (myPlans.length === 0) return null;
    return myPlans.find((p) => p.id === selectedPlanId) || myPlans[0];
  }, [myPlans, selectedPlanId]);

  /**
   * Records are read from the member's own logged sets, matched to the catalogue by its
   * alias map. The index is built once; the book is rebuilt when a plan changes, which is
   * the same moment a set lands.
   */
  const catalogIndex = useMemberCatalogIndex();
  const recordBook = useMemo(() => buildRecords(myPlans, catalogIndex), [myPlans, catalogIndex]);
  const unmatchedRecordKeys = useMemo(
    () => new Set(recordBook.unmatched.map((row) => row.name.trim().toLowerCase())),
    [recordBook],
  );
  /** The badge shown after a save that beat the member's own history, per exercise card. */
  const [recordFlash, setRecordFlash] = useState<Record<string, RecordEvent>>({});

  const activePlanDays = useMemo(() => {
    if (!activePlan) return [];
    const seen = new Set<string>();
    for (const ex of activePlan.exercises) {
      const d = ex.day?.trim();
      if (d) seen.add(d);
    }
    return Array.from(seen);
  }, [activePlan]);

  /* Opening a plan lands on the week the member last trained in, on the day the
     plan's own order puts next. Week 1 and All Days are the fallback for a plan
     nobody has logged anything in yet. */
  useEffect(() => {
    if (!activePlan) return;
    if (pendingJumpPlanRef.current === activePlan.id) { pendingJumpPlanRef.current = null; return; }
    const week = lastUsedWeekOf(activePlan) || 1;
    const next = nextDayOf(activePlan, week);
    setSelectedWeek(next?.week || week);
    setSelectedDayFilter(next?.day || 'ALL');
  }, [activePlan?.id]);

  const stats = useMemo(() => {
    const totalExercises = myPlans.reduce((sum, p) => sum + (p.exercises?.length || 0), 0);
    const totalWeeks = myPlans.reduce((sum, p) => sum + Math.max(1, p.weeks || 1), 0);
    let done = 0;
    let total = 0;
    myPlans.forEach((p) => {
      const c = planCompletion(p);
      done += c.done;
      total += c.total;
    });
    return {
      plans: myPlans.length,
      totalExercises,
      totalWeeks,
      done,
      total,
      pct: total > 0 ? Math.round((done / total) * 1000) / 10 : 0,
    };
  }, [myPlans]);

  /* Sessions: a real start and a real end, written from the clock at the moment
     the member begins and finishes. Duration is the difference, never an estimate. */
  const openSession = activePlan ? (activePlan.sessions || []).find((s) => !s.endedAt) : undefined;
  const lastMinutes = lastSessionMinutes(activePlan);
  const [sessionClock, setSessionClock] = useState(() => Date.now());
  /** The first press on "finish session" asks; the second one writes. */
  const [finishArmed, setFinishArmed] = useState(false);
  useEffect(() => {
    if (!openSession) return;
    const timer = window.setInterval(() => setSessionClock(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [openSession?.id]);
  // A different session (or none) is a different question: an armed confirm never carries over.
  useEffect(() => {
    setFinishArmed(false);
  }, [openSession?.id]);
  /*
   * The longest a session may claim to have run, and the minutes to show for it, live in
   * src/lib/sessionMinutes.ts: the session list shows the same number, so it cannot be
   * two numbers. Past the cap the clock stops claiming more, and finishing records the cap
   * with a marker on the row (see finishSession).
   */
  const openSessionMeter = openSession
    ? sessionMinutes(openSession.startedAt, undefined, sessionClock)
    : { minutes: 0, capped: false };
  const openSessionRawMinutes = openSessionMeter.minutes;
  const openSessionCapped = openSessionMeter.capped;
  const openSessionShownMinutes = openSessionMeter.minutes;
  /* weekOverride/dayOverride let the dashboard start the session for the day and week
     it is showing, which can be a day or a week ahead of the tab's own selection.
     The day goes onto the session so the Progress list can say which day was trained:
     a picked day as-is, an empty string when the member started it on All Days, and
     nothing at all on sessions written before days were recorded. */
  const startSession = async (weekOverride?: number, dayOverride?: string) => {
    if (!activePlan || openSession || (activePlan.exercises?.length || 0) === 0) return;
    const sessionWeek = Math.max(1, Math.round(weekOverride ?? selectedWeek));
    const sessionDay = (dayOverride !== undefined
      ? dayOverride
      : selectedDayFilter === 'ALL'
        ? ''
        : selectedDayFilter
    ).trim();
    const next = [
      ...(activePlan.sessions || []),
      {
        id: `sess-${Date.now()}`,
        weekKey: weekKey(sessionWeek - 1),
        day: sessionDay,
        startedAt: new Date().toISOString(),
      },
    ];
    try {
      await patchWorkoutPlanFields(activePlan.id, { sessions: next });
    } catch {
      /* the save banner already surfaces write failures */
    }
  };
  const finishSession = async () => {
    if (!activePlan || !openSession) return;
    /*
     * Two steps, because ending a session is not undoable: the first press says what will be
     * recorded and the second one writes it. A session that ran past the cap records the cap
     * and carries a marker saying so, so the history explains itself instead of holding a
     * two-day "session" nobody believes.
     */
    if (!finishArmed) {
      setFinishArmed(true);
      return;
    }
    setFinishArmed(false);
    const startedAt = new Date(openSession.startedAt).getTime();
    const now = Date.now();
    const meter = sessionMinutes(openSession.startedAt, undefined, now);
    const capped = meter.capped;
    const endedAt = new Date(capped ? startedAt + SESSION_MAX_MINUTES * 60000 : now).toISOString();
    const next = (activePlan.sessions || []).map((s) =>
      s.id === openSession.id
        ? { ...s, endedAt, ...(capped ? { cappedAtMinutes: SESSION_MAX_MINUTES } : {}) }
        : s
    );
    try {
      await patchWorkoutPlanFields(activePlan.id, { sessions: next });
    } catch {
      /* as above */
    }
  };

  const globalExerciseSearchResults = useMemo(() => {
    const q = exerciseSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{
      planId: string;
      planTitle: string;
      isCurrentPlan: boolean;
      ex: WorkoutExercise;
      matchScore: number;
    }> = [];
    for (const p of myPlans) {
      const isCurrentPlan = activePlan ? p.id === activePlan.id : false;
      for (const ex of p.exercises || []) {
        const nameLower = (ex.name || '').toLowerCase();
        const dayLower = (ex.day || '').toLowerCase();
        const notesLower = (ex.notes || '').toLowerCase();
        if (nameLower.includes(q) || dayLower.includes(q) || notesLower.includes(q)) {
          let matchScore = 3;
          if (nameLower.startsWith(q)) matchScore = 0;
          else if (nameLower.includes(q)) matchScore = 1;
          else if (dayLower.includes(q)) matchScore = 2;
          results.push({
            planId: p.id,
            planTitle: p.title,
            isCurrentPlan,
            ex,
            matchScore,
          });
        }
      }
    }
    results.sort((a, b) => {
      if (a.matchScore !== b.matchScore) return a.matchScore - b.matchScore;
      if (a.isCurrentPlan !== b.isCurrentPlan) return a.isCurrentPlan ? -1 : 1;
      return (a.ex.name || '').localeCompare(b.ex.name || '');
    });
    return results;
  }, [exerciseSearchQuery, myPlans, activePlan]);

  const draftKey = (planId: string, wk: number, exId: string) => `${planId}__w${wk}__${exId}`;

  const getCurrentSetEntries = (plan: WorkoutPlan, wk: number, ex: WorkoutExercise): SetLogEntry[] => {
    const dKey = draftKey(plan.id, wk, ex.id);
    if (draftSets[dKey]) return draftSets[dKey];
    const logged = plan.exerciseLogs?.[weekKey(wk - 1)]?.[ex.id];
    return normalizeSetEntries(ex, logged, plan.defaultWeightUnit || 'kg');
  };

  const triggerExerciseCompleteCelebration = (dKey: string) => {
    if (celebrationClearTimerRef.current) {
      clearTimeout(celebrationClearTimerRef.current);
    }
    const phrase = t(EXERCISE_MOTIVATIONS[Math.floor(Math.random() * EXERCISE_MOTIVATIONS.length)]);
    setJustCompletedExKey(dKey);
    setJustCompletedMotivation(phrase);
    try {
      confetti({
        particleCount: 28,
        spread: 54,
        origin: { y: 0.72 },
        disableForReducedMotion: true,
      });
    } catch {
      // ignore if canvas/confetti is unavailable
    }
    celebrationClearTimerRef.current = setTimeout(() => {
      setJustCompletedExKey(prev => (prev === dKey ? null : prev));
      setJustCompletedMotivation(null);
    }, 3400);
  };

  const planVersionMapRef = useRef<Record<string, string>>({});

  const clearPlanDraftCaches = (planId: string) => {
    const prefix = `${planId}__`;
    setDraftSets(prev => {
      let changed = false;
      const next = { ...prev };
      Object.keys(next).forEach(k => {
        if (k.startsWith(prefix) && !setQueueRef.current?.isPending(k)) {
          delete next[k];
          delete draftSetsRef.current[k];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    setWarmupDraftSets(prev => {
      let changed = false;
      const next = { ...prev };
      Object.keys(next).forEach(k => {
        if (k.startsWith(prefix)) {
          delete next[k];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    setExerciseNoteDrafts(prev => {
      let changed = false;
      const next = { ...prev };
      Object.keys(next).forEach(k => {
        if (k.startsWith(prefix)) {
          delete next[k];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    setExerciseNoteEnabledOverrides(prev => {
      let changed = false;
      const next = { ...prev };
      Object.keys(next).forEach(k => {
        if (k.startsWith(prefix)) {
          delete next[k];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    for (const k of Array.from(manuallyUncheckedRef.current)) {
      if (k.startsWith(prefix)) manuallyUncheckedRef.current.delete(k);
    }
    for (const k of Array.from(manuallyCheckedRef.current)) {
      if (k.startsWith(prefix)) manuallyCheckedRef.current.delete(k);
    }
  };

  useEffect(() => {
    const prevVersions = planVersionMapRef.current;
    const nextVersions: Record<string, string> = {};
    plans.forEach(p => {
      const sig = `${p.updatedAt || p.createdAt || ''}|${p.weeks}|${p.exercises?.length || 0}`;
      nextVersions[p.id] = sig;
      if (prevVersions[p.id] && prevVersions[p.id] !== sig) {
        clearPlanDraftCaches(p.id);
      }
    });
    planVersionMapRef.current = nextVersions;
  }, [plans]);

  useEffect(() => {
    return () => {
      if (celebrationClearTimerRef.current) clearTimeout(celebrationClearTimerRef.current);
    };
  }, []);

  // Keep the queue's source of truth aligned with the rendered drafts.
  useEffect(() => {
    draftSetsRef.current = draftSets;
  }, [draftSets]);

  // The queue commits through a ref, so it always sees the current plan and drafts
  // instead of the ones captured when it was created.
  useEffect(() => {
    commitSetsRef.current = commitExerciseSetsByKey;
  });

  useEffect(() => {
    const queue = new SetSaveQueue({
      delayMs: 800,
      commit: (key) => commitSetsRef.current(key),
      onStateChange: (key, state) => {
        setSetSaveStates(prev => (prev[key] === state ? prev : { ...prev, [key]: state }));
      },
    });
    setQueueRef.current = queue;
    return () => {
      queue.dispose();
      if (setQueueRef.current === queue) setQueueRef.current = null;
    };
  }, []);

  /** The rule lives in lib/exerciseCompletion so the proof can exercise it directly. */
  const areExerciseInputsComplete = (entries: SetLogEntry[]) => isExerciseComplete(entries);

  /** Latest draft for an exercise, read from the ref so a rapid keystroke never sees a stale copy. */
  const readDraftEntries = (plan: WorkoutPlan, wk: number, ex: WorkoutExercise): SetLogEntry[] => {
    const dKey = draftKey(plan.id, wk, ex.id);
    return draftSetsRef.current[dKey] ?? getCurrentSetEntries(plan, wk, ex);
  };

  const writeDraftEntries = (dKey: string, entries: SetLogEntry[]) => {
    draftSetsRef.current = { ...draftSetsRef.current, [dKey]: entries };
    setDraftSets(prev => ({ ...prev, [dKey]: entries }));
  };

  /** Remembers which plan/week/exercise a draft key belongs to, so the queue can commit it later. */
  const rememberExerciseContext = (dKey: string, plan: WorkoutPlan, wk: number, ex: WorkoutExercise) => {
    exerciseContextRef.current[dKey] = { planId: plan.id, wk, ex };
    planByIdRef.current[plan.id] = plan;
  };

  const updateSetField = (
    plan: WorkoutPlan,
    wk: number,
    ex: WorkoutExercise,
    setIdx: number,
    field: 'weight' | 'reps' | 'rpe' | 'rir' | 'unit',
    value: string
  ) => {
    if ((field === 'weight' || field === 'reps' || field === 'rpe' || field === 'rir') && NEGATIVE_VALUE.test(value)) return;
    const dKey = draftKey(plan.id, wk, ex.id);
    if (field === 'weight' || field === 'reps') {
      manuallyUncheckedRef.current.delete(dKey);
      manuallyCheckedRef.current.delete(dKey);
    }
    const current = readDraftEntries(plan, wk, ex);
    const updated = current.map((s, idx) =>
      idx === setIdx ? { ...s, setNumber: idx + 1, [field]: value } : s
    );
    writeDraftEntries(dKey, updated);
    rememberExerciseContext(dKey, plan, wk, ex);
    // Every field of the set is written together, so a unit tap writes straight away
    // and typing waits for the pause (see SetSaveQueue).
    if (field === 'unit') {
      void setQueueRef.current?.flush(dKey);
      return;
    }
    setQueueRef.current?.markDirty(dKey);
  };

  const adjustSetCount = (plan: WorkoutPlan, wk: number, ex: WorkoutExercise, delta: 1 | -1) => {
    if (!isOwnPlan(plan)) return;
    const dKey = draftKey(plan.id, wk, ex.id);
    manuallyUncheckedRef.current.delete(dKey);
    manuallyCheckedRef.current.delete(dKey);
    const current = getCurrentSetEntries(plan, wk, ex);
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    let next = current;
    if (delta === 1 && current.length < 20) {
      const lastUnit = current[current.length - 1]?.unit || planUnit;
      next = [...current, { setNumber: current.length + 1, weight: '', unit: lastUnit, reps: '', rpe: '', rir: '' }];
    } else if (delta === -1 && current.length > 1) {
      next = current.slice(0, current.length - 1);
    } else {
      return;
    }
    writeDraftEntries(dKey, next);
    rememberExerciseContext(dKey, plan, wk, ex);
    void setQueueRef.current?.flush(dKey);
  };

  const changePlanWeightUnit = async (plan: WorkoutPlan, unit: WeightUnit) => {
    if (!isOwnPlan(plan)) return;
    if ((plan.defaultWeightUnit || 'kg') === unit) return;
    const nextPlan: WorkoutPlan = {
      ...plan,
      defaultWeightUnit: unit,
    };
    // Update current active draft units where weight hasn't been customized differently
    setDraftSets(prev => {
      const updated = { ...prev };
      Object.keys(updated).forEach(k => {
        if (k.startsWith(`${plan.id}__`)) {
          updated[k] = updated[k].map(s => ({ ...s, unit }));
          draftSetsRef.current[k] = updated[k];
        }
      });
      return updated;
    });
    try {
      // Only the unit field: a tab that logged sets meanwhile keeps its log.
      await patchWorkoutPlanFields(plan.id, { defaultWeightUnit: unit });
    } catch (err) {
      console.warn('Failed to update plan defaultWeightUnit:', err);
    }
  };

  /**
   * The single writer for one exercise's sets. Called by the autosave queue with the
   * draft key; reads the newest draft and the newest plan from refs, so a write that
   * lands late still carries what was actually typed.
   */
  const commitExerciseSetsByKey = async (dKey: string): Promise<void> => {
    const context = exerciseContextRef.current[dKey];
    if (!context) return;
    const { planId, wk, ex } = context;
    const plan = planByIdRef.current[planId];
    if (!plan || !isOwnPlan(plan)) return;

    const wKey = weekKey(wk - 1);
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    const rawEntries = draftSetsRef.current[dKey] ?? getCurrentSetEntries(plan, wk, ex);
    const cleanedEntries: SetLogEntry[] = rawEntries.map((s, idx) => ({
      setNumber: idx + 1,
      ...(s.setType && s.setType !== 'working' ? { setType: s.setType } : {}),
      weight: sanitizeNonNegative(s.weight),
      unit: s.unit || planUnit,
      reps: sanitizeNonNegative(s.reps),
      rpe: sanitizeNonNegative(s.rpe),
      rir: sanitizeNonNegative(s.rir),
    }));

    const prevLogged = plan.exerciseLogs?.[wKey]?.[ex.id];
    const prevNormalized = JSON.stringify(
      (prevLogged?.setEntries || []).map(s => ({
        ty: s.setType || 'working',
        w: (s.weight || '').trim(),
        u: s.unit || prevLogged?.unit || planUnit,
        r: (s.reps || '').trim(),
        e: (s.rpe || '').trim(),
        i: (s.rir || '').trim(),
      }))
    );
    const nextNormalized = JSON.stringify(
      cleanedEntries.map(s => ({ ty: s.setType || 'working', w: s.weight, u: s.unit || planUnit, r: s.reps, e: s.rpe, i: s.rir }))
    );

    const existingDoneList = plan.progress?.[wKey] || [];
    const wasCompleted = existingDoneList.includes(ex.id);
    const allInputsComplete = areExerciseInputsComplete(cleanedEntries);
    const shouldAutoCheck = allInputsComplete && !wasCompleted && !manuallyUncheckedRef.current.has(dKey);
    const shouldAutoUncheck = !allInputsComplete && wasCompleted && !manuallyCheckedRef.current.has(dKey);

    if (prevNormalized === nextNormalized && prevLogged?.setEntries && !shouldAutoCheck && !shouldAutoUncheck) {
      return;
    }

    const firstPopulated = cleanedEntries.find(s => s.weight || s.reps || s.rpe || s.rir);
    const updatedWeekLogs: Record<string, ExerciseLogEntry> = {
      ...(plan.exerciseLogs?.[wKey] || {}),
      [ex.id]: {
        ...(prevLogged || {}),
        sets: String(cleanedEntries.length),
        weight: firstPopulated?.weight || '',
        unit: firstPopulated?.unit || planUnit,
        reps: firstPopulated?.reps || '',
        setEntries: cleanedEntries,
        updatedAt: new Date().toISOString(),
      },
    };

    const updatedPreviousLogs = { ...(plan.previousLogs || {}) };
    if (prevLogged && entryHasLoggedData(prevLogged) && prevNormalized !== nextNormalized) {
      updatedPreviousLogs[ex.id] = { ...prevLogged };
    }

    const updatedProgress = shouldAutoCheck
      ? {
          ...(plan.progress || {}),
          [wKey]: [...existingDoneList, ex.id],
        }
      : shouldAutoUncheck
      ? {
          ...(plan.progress || {}),
          [wKey]: existingDoneList.filter(id => id !== ex.id),
        }
      : plan.progress;

    try {
      // Field-path write inside a transaction: this exercise's log, plus the
      // week's completed list read fresh, so another tab's tick is not lost.
      const nextDone = await saveExerciseSetLog({
        planId: plan.id,
        weekKeyValue: wKey,
        exerciseId: ex.id,
        entry: updatedWeekLogs[ex.id],
        previousEntry:
          prevLogged && entryHasLoggedData(prevLogged) && prevNormalized !== nextNormalized
            ? prevLogged
            : null,
        markDone: shouldAutoCheck ? true : shouldAutoUncheck ? false : undefined,
      });
      /* The transaction already read the week's done list and handed it back. Applying it now
         makes the tick land with the write instead of with the snapshot that follows it. */
      setPlans(prev => prev.map(p => (p.id === plan.id ? withWeekDone(p, wKey, nextDone) : p)));
      setSaveFailure(null);
      // A record is claimed only against this member's own history, and the entry that
      // was just written is left out of the history it is compared with, so saving the
      // same set twice cannot claim a record against itself.
      const recordPlans = Object.values(planByIdRef.current || {});
      const recordEvent = detectSavedRecord(
        recordPlans.length > 0 ? recordPlans : myPlans,
        catalogIndex,
        {
          planId: plan.id, weekKey: wKey, exerciseId: ex.id, name: ex.name,
          previous: prevLogged?.setEntries || [],
        },
      );
      if (recordEvent) {
        setRecordFlash(prev => ({ ...prev, [dKey]: recordEvent }));
        setTimeout(() => {
          setRecordFlash(prev => {
            if (prev[dKey] !== recordEvent) return prev;
            const next = { ...prev };
            delete next[dKey];
            return next;
          });
        }, 8000);
      }
      // A2: the rest timer starts itself when a set is saved. The exercise's own rest
      // wins; with none set, the member's Profile default is used; with neither, no timer
      // starts and nothing is invented.
      // Inside a superset the rest between partners is the shorter of the two, and after
      // the last set of a round the exercise's own rest applies. See lib/supersetFlow.
      const supersetNow = ex.isSuperset
        ? supersetPosition(plan, ex.id, supersetSetCounts(plan, wk))
        : null;
      const partnerNow = supersetNow?.next
        ? plan.exercises.find(e => e.id === supersetNow.next!.exerciseId)
        : undefined;
      const restSec = supersetNow?.next
        ? restBetweenPartners(ex.restSeconds, partnerNow?.restSeconds, defaultRestSeconds).seconds
        : (ex.restSeconds ?? defaultRestSeconds);
      const lastLogged = [...cleanedEntries].reverse().findIndex((row) => (row.weight || '').trim() && (row.reps || '').trim());
      /* The timer follows a set the member just finished, not any save of an exercise that has
         sets in it: an edit to a set logged days ago, a deleted row or a re-save of the same
         numbers used to start it too, and named the last set in the row rather than the one that
         changed. See lib/restTimerStart. */
      const finishedASetNow = finishedASet(prevLogged?.setEntries, cleanedEntries);
      if (restSec && finishedASetNow && lastLogged >= 0) {
        const setIdx = cleanedEntries.length - 1 - lastLogged;
        const autoTimerKey = `${plan.id}__w${wk}__${ex.id}__s${setIdx}`;
        const alreadyRunning = !!setRestTimer?.running && setRestTimer.exerciseId === ex.id;
        if (!alreadyRunning) {
          startOrToggleSetRestTimer(autoTimerKey, ex, setIdx + 1, restSec);
        }
      }
      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offlineNow) {
        setQueuedNoticeId(ex.id);
        setTimeout(() => setQueuedNoticeId(prev => (prev === ex.id ? null : prev)), 4000);
      } else {
        setQueuedNoticeId(null);
      }
      if (shouldAutoCheck) {
        triggerExerciseCompleteCelebration(dKey);
      } else if (shouldAutoUncheck) {
        setJustCompletedExKey(prev => (prev === dKey ? null : prev));
      }
    } catch (err) {
      console.warn('Failed to save exercise sets:', err);
      setQueuedNoticeId(null);
      setSaveFailure({
        message: `Your sets for ${ex.name || 'this exercise'} were not saved.`,
        retry: () => {
          void setQueueRef.current?.flush(dKey);
        },
      });
      throw err;
    }
  };

  /**
   * Save this exercise's sets now (blur, the Save button, adding or removing a set).
   * Anything still waiting on the debounce is written immediately.
   */
  /** Working -> warm-up -> drop -> failure -> working, one tap on the set number. */
  const cycleSetType = (plan: WorkoutPlan, wk: number, ex: WorkoutExercise, setIdx: number) => {
    const dKey = draftKey(plan.id, wk, ex.id);
    const current = readDraftEntries(plan, wk, ex);
    const next = nextSetType(current[setIdx]?.setType);
    const updated = current.map((s, idx) => (idx === setIdx ? { ...s, setNumber: idx + 1, setType: next } : s));
    writeDraftEntries(dKey, updated);
    rememberExerciseContext(dKey, plan, wk, ex);
    void setQueueRef.current?.flush(dKey);
  };

  /** Sets each exercise of the plan holds values for this week, for the superset strip. */
  const supersetSetCounts = (plan: WorkoutPlan, wk: number): Record<string, number> => {
    const counts: Record<string, number> = {};
    const wKey = weekKey(wk - 1);
    for (const exercise of plan.exercises || []) {
      const entry = plan.exerciseLogs?.[wKey]?.[exercise.id];
      /* The same rule the tick uses: a row counts when either column is filled. Counting only
         rows with both would leave the strip a set behind the card it sits in. */
      counts[exercise.id] = heldSetCount(entry?.setEntries || []);
    }
    return counts;
  };

  const saveExerciseSets = (
    plan: WorkoutPlan,
    wk: number,
    ex: WorkoutExercise,
    overrideEntries?: SetLogEntry[]
  ): Promise<void> => {
    const dKey = draftKey(plan.id, wk, ex.id);
    rememberExerciseContext(dKey, plan, wk, ex);
    if (overrideEntries) writeDraftEntries(dKey, overrideEntries);
    return setQueueRef.current?.flush(dKey) ?? Promise.resolve();
  };

  /**
   * The Save button in a sets table.
   *
   * Sets already save themselves, so pressing Save used to do nothing visible: it flushed a queue
   * that was usually empty, and the only sign was a small chip in the card head. Now it writes and
   * then says so, in the same toast the rest of the app uses, whether there was anything waiting
   * or the rows were already saved.
   */
  const saveSetsFromButton = async (plan: WorkoutPlan, wk: number, ex: WorkoutExercise) => {
    const dKey = draftKey(plan.id, wk, ex.id);
    await saveExerciseSets(plan, wk, ex);
    const state = setQueueRef.current?.state(dKey);
    if (state === 'error') {
      showProfileToast('error', t('ex.save.failedToast').replace('{name}', ex.name || ''));
      return;
    }
    if (state !== 'saved') {
      /* Nothing was waiting to be written. Saying "saved" here would confirm a write that never
         happened, which is exactly how a no-op button press came to look like a save. */
      showProfileToast('success', t('ex.save.alreadySaved').replace('{name}', ex.name || ''));
      return;
    }
    showProfileToast('success', t('ex.save.savedToast').replace('{name}', ex.name || ''));
  };

  /** Leaving the exercise, the tab or the week writes whatever is still pending. */
  const flushPendingSetSaves = () => {
    void setQueueRef.current?.flushAll();
  };

  // Switching tab, week or plan counts as leaving the exercise.
  useEffect(() => {
    flushPendingSetSaves();
  }, [activeTab, selectedWeek, activePlan?.id]);

  // Closing the app or switching away from it: give the pending write its best chance.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPendingSetSaves();
    };
    window.addEventListener('pagehide', flushPendingSetSaves);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushPendingSetSaves);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  /**
   * Leaving a set field writes it. Tapping the next field of the same exercise is not
   * leaving: phones report no related target, so the check runs one task later.
   */
  const handleSetFieldBlur = (
    plan: WorkoutPlan,
    wk: number,
    ex: WorkoutExercise,
    card: HTMLElement | null
  ) => {
    setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      if (card && active && card.contains(active)) return;
      void saveExerciseSets(plan, wk, ex);
    }, 0);
  };

  // --- PER-EXERCISE WEEKLY NOTE CHECKITEM & PERSISTENCE ---
  const isExerciseNoteEnabled = (plan: WorkoutPlan, wk: number, exId: string): boolean => {
    const key = draftKey(plan.id, wk, exId);
    if (key in exerciseNoteEnabledOverrides) return exerciseNoteEnabledOverrides[key];
    const entry = plan.exerciseLogs?.[weekKey(wk - 1)]?.[exId];
    if (typeof entry?.noteEnabled === 'boolean') return entry.noteEnabled;
    return Boolean(entry?.notes?.trim());
  };

  const getCurrentExerciseWeekNote = (plan: WorkoutPlan, wk: number, exId: string): string => {
    const key = draftKey(plan.id, wk, exId);
    if (key in exerciseNoteDrafts) return exerciseNoteDrafts[key];
    return plan.exerciseLogs?.[weekKey(wk - 1)]?.[exId]?.notes || '';
  };

  const updateExerciseWeekNoteDraft = (plan: WorkoutPlan, wk: number, exId: string, value: string) => {
    const key = draftKey(plan.id, wk, exId);
    setExerciseNoteDrafts(prev => ({ ...prev, [key]: value }));
  };

  const toggleExerciseWeekNote = async (plan: WorkoutPlan, wk: number, ex: WorkoutExercise, enabled: boolean) => {
    if (!isOwnPlan(plan)) return;
    const key = draftKey(plan.id, wk, ex.id);
    setExerciseNoteEnabledOverrides(prev => ({ ...prev, [key]: enabled }));
    const wKey = weekKey(wk - 1);
    try {
      await patchExerciseLogEntry(plan.id, wKey, ex.id, {
        noteEnabled: enabled,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.warn('Failed to toggle exercise week note:', err);
    }
  };

  const saveExerciseWeekNote = async (plan: WorkoutPlan, wk: number, ex: WorkoutExercise) => {
    if (!isOwnPlan(plan)) return;
    const key = draftKey(plan.id, wk, ex.id);
    const wKey = weekKey(wk - 1);
    const raw = key in exerciseNoteDrafts ? exerciseNoteDrafts[key] : getCurrentExerciseWeekNote(plan, wk, ex.id);
    const cleaned = raw.trim();
    const prevLogged = plan.exerciseLogs?.[wKey]?.[ex.id] || {};
    const prevNotes = (prevLogged.notes || '').trim();
    const isEnabled = isExerciseNoteEnabled(plan, wk, ex.id);
    if (cleaned === prevNotes && prevLogged.noteEnabled === isEnabled) return;

    try {
      await patchExerciseLogEntry(plan.id, wKey, ex.id, {
        notes: cleaned,
        noteEnabled: isEnabled,
        updatedAt: new Date().toISOString(),
      });
      setExerciseNoteDrafts(prev => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setSavedNoticeId(`exnote_${ex.id}`);
      setTimeout(() => setSavedNoticeId(prev => (prev === `exnote_${ex.id}` ? null : prev)), 2000);
    } catch (err) {
      console.warn('Failed to save exercise week note:', err);
    }
  };

  // Warm-up Countdown Timer Effect
  useEffect(() => {
    if (!warmupTimer || !warmupTimer.running) return;
    const id = setInterval(() => {
      setWarmupTimer(prev => {
        if (!prev || !prev.running) return prev;
        if (prev.remainingSec <= 1) {
          return { ...prev, remainingSec: 0, running: false, finished: true };
        }
        return { ...prev, remainingSec: prev.remainingSec - 1 };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [warmupTimer?.running]);

  // Sync active rest timer to localStorage on every update
  useEffect(() => {
    persistActiveRestTimer(currentUser, setRestTimer);
  }, [setRestTimer, currentUser]);

  // Timestamp-based Rest Timer Countdown Effect (resilient to background tab throttling & reloads)
  useEffect(() => {
    if (!setRestTimer || !setRestTimer.running) return;
    const id = setInterval(() => {
      setSetRestTimer(prev => {
        if (!prev || !prev.running) return prev;
        const nextRem = prev.endAtMs
          ? Math.ceil((prev.endAtMs - Date.now()) / 1000)
          : prev.remainingSec - 1;
        if (nextRem <= 0) {
          return { ...prev, remainingSec: 0, running: false, finished: true };
        }
        if (nextRem === prev.remainingSec) return prev;
        return { ...prev, remainingSec: nextRem };
      });
    }, 400);

    const handleVisibilityResume = () => {
      setSetRestTimer(prev => {
        if (!prev || !prev.running || !prev.endAtMs) return prev;
        const nextRem = Math.ceil((prev.endAtMs - Date.now()) / 1000);
        if (nextRem <= 0) {
          return { ...prev, remainingSec: 0, running: false, finished: true };
        }
        return { ...prev, remainingSec: nextRem };
      });
    };
    document.addEventListener('visibilitychange', handleVisibilityResume);
    window.addEventListener('focus', handleVisibilityResume);

    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', handleVisibilityResume);
      window.removeEventListener('focus', handleVisibilityResume);
    };
  }, [setRestTimer?.running]);

  const scheduleBackendRestTimer = (timer: {
    timerKey: string;
    exerciseName: string;
    setNumber: number;
    totalSec: number;
    endAtMs: number;
  }) => {
    if (!hasTelegramUsernameRef.current) return;
    authFetch('/api/rest-timer/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: currentUser,
        timerKey: timer.timerKey,
        exerciseName: timer.exerciseName,
        setNumber: timer.setNumber,
        totalSec: timer.totalSec,
        endAtMs: timer.endAtMs,
      }),
    }).catch(() => {});
  };

  // Flush any rest alert that is due, so the Telegram message goes out at the
  // same moment the on-screen alert does. Safe to call with nothing pending.
  const tickBackendRestTimer = () => {
    if (!hasTelegramUsernameRef.current) return;
    authFetch('/api/rest-timer/tick', { method: 'POST' }).catch(() => {});
  };

  const cancelBackendRestTimer = (timerKey?: string) => {
    authFetch('/api/rest-timer/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: currentUser, timerKey }),
    }).catch(() => {});
  };

  // Play selected sound, trigger SW Notification & show dismissible alert when rest timer completes
  useEffect(() => {
    if (!setRestTimer?.finished) return;
    playRestFinishedChime(restSoundRef.current);
    tickBackendRestTimer();
    // The page is awake here, so it raises the notification itself; drop the
    // service-worker copy so the member does not get two alerts.
    cancelServiceWorkerRestAlert();
    triggerBrowserRestNotification(
      `Rest Complete (${setRestTimer.totalSec}s)`,
      `${setRestTimer.exerciseName} — Set ${setRestTimer.setNumber} ready!`,
      setRestTimer.timerKey
    );
    const bannerId = `${setRestTimer.timerKey}_${Date.now()}`;
    setRestAlertBanner({
      id: bannerId,
      timerKey: setRestTimer.timerKey,
      exerciseId: setRestTimer.exerciseId,
      exerciseName: setRestTimer.exerciseName,
      setNumber: setRestTimer.setNumber,
      totalSec: setRestTimer.totalSec,
    });
    const autoClear = setTimeout(() => {
      setRestAlertBanner(prev => (prev?.id === bannerId ? null : prev));
    }, 9000);
    return () => clearTimeout(autoClear);
  }, [setRestTimer?.finished, setRestTimer?.timerKey]);

  const persistRestPrefsToProfile = (nextSeconds: number, nextSound: RestSoundType) => {
    const baseAccount = matchedAccountRef.current;
    if (!baseAccount || baseAccount.username?.toLowerCase().trim() === 'admin' || !baseAccount.password) return;
    const nextAccount: UserAccount = {
      ...baseAccount,
      restTimerPrefs: {
        seconds: nextSeconds,
        sound: nextSound,
      },
    };
    setLocalAccountOverride(nextAccount);
    saveUserAccountDoc(nextAccount).catch(() => {});
  };

  const updateDefaultRestSeconds = (seconds: number) => {
    const clamped = Math.min(600, Math.max(10, Math.round(seconds)));
    setDefaultRestSeconds(clamped);
    setCustomRestInput(String(clamped));
    saveStoredRestSeconds(currentUser, clamped);
    persistRestPrefsToProfile(clamped, restSound);
  };

  const updateRestSound = (sound: RestSoundType) => {
    setRestSound(sound);
    saveStoredRestSound(currentUser, sound);
    persistRestPrefsToProfile(defaultRestSeconds, sound);
  };

  const startOrToggleSetRestTimer = (
    timerKey: string,
    ex: WorkoutExercise,
    setNumber: number,
    overrideSec?: number
  ) => {
    const totalSec = Math.min(600, Math.max(10, Math.round(overrideSec ?? defaultRestSeconds)));
    setRestAlertBanner(null);

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }

    const now = Date.now();
    if (setRestTimer && setRestTimer.timerKey === timerKey && overrideSec === undefined) {
      if (setRestTimer.remainingSec <= 0 || setRestTimer.finished) {
        const endAtMs = now + totalSec * 1000;
        const next: ActiveRestTimerState = {
          timerKey,
          exerciseId: ex.id,
          exerciseName: ex.name,
          setNumber,
          remainingSec: totalSec,
          totalSec,
          endAtMs,
          running: true,
          finished: false,
        };
        setSetRestTimer(next);
        scheduleBackendRestTimer({ timerKey, exerciseName: ex.name, setNumber, totalSec, endAtMs });
        scheduleServiceWorkerRestAlert(
          endAtMs,
          `Rest complete (${totalSec}s)`,
          `${ex.name} — set ${setNumber} ready`,
          timerKey
        );
        return;
      }
      if (setRestTimer.running) {
        const rem = setRestTimer.endAtMs
          ? Math.max(1, Math.ceil((setRestTimer.endAtMs - now) / 1000))
          : setRestTimer.remainingSec;
        setSetRestTimer({ ...setRestTimer, remainingSec: rem, endAtMs: undefined, running: false, finished: false });
        cancelBackendRestTimer(timerKey);
        cancelServiceWorkerRestAlert();
        return;
      }
      const endAtMs = now + setRestTimer.remainingSec * 1000;
      setSetRestTimer({ ...setRestTimer, endAtMs, running: true, finished: false });
      scheduleBackendRestTimer({
        timerKey,
        exerciseName: ex.name,
        setNumber,
        totalSec: setRestTimer.totalSec,
        endAtMs,
      });
      scheduleServiceWorkerRestAlert(
        endAtMs,
        `Rest complete (${setRestTimer.totalSec}s)`,
        `${ex.name} — set ${setNumber} ready`,
        timerKey
      );
      return;
    }

    const endAtMs = now + totalSec * 1000;
    const next: ActiveRestTimerState = {
      timerKey,
      exerciseId: ex.id,
      exerciseName: ex.name,
      setNumber,
      remainingSec: totalSec,
      totalSec,
      endAtMs,
      running: true,
      finished: false,
    };
    setSetRestTimer(next);
    scheduleBackendRestTimer({ timerKey, exerciseName: ex.name, setNumber, totalSec, endAtMs });
    scheduleServiceWorkerRestAlert(
      endAtMs,
      `Rest complete (${totalSec}s)`,
      `${ex.name} — set ${setNumber} ready`,
      timerKey
    );
  };

  const stopSetRestTimer = () => {
    if (setRestTimer?.timerKey) {
      cancelBackendRestTimer(setRestTimer.timerKey);
    }
    cancelServiceWorkerRestAlert();
    setSetRestTimer(null);
  };

  const addSecondsToActiveRestTimer = (extraSeconds: number) => {
    setRestAlertBanner(null);
    if (!setRestTimer) return;
    const now = Date.now();
    const curRem = setRestTimer.running && setRestTimer.endAtMs
      ? Math.max(0, Math.ceil((setRestTimer.endAtMs - now) / 1000))
      : setRestTimer.remainingSec;
    const nextRemaining = Math.min(600, Math.max(1, curRem + extraSeconds));
    const endAtMs = now + nextRemaining * 1000;
    const nextState: ActiveRestTimerState = {
      ...setRestTimer,
      remainingSec: nextRemaining,
      totalSec: Math.max(setRestTimer.totalSec, nextRemaining),
      endAtMs,
      running: true,
      finished: false,
    };
    setSetRestTimer(nextState);
    scheduleBackendRestTimer({
      timerKey: nextState.timerKey,
      exerciseName: nextState.exerciseName,
      setNumber: nextState.setNumber,
      totalSec: nextState.totalSec,
      endAtMs,
    });
  };

  const startOrToggleWarmupTimer = (wu: WarmupExercise) => {
    const mins = parseFloat((wu.minutes || '').trim());
    const totalSec = Number.isFinite(mins) && mins > 0 ? Math.round(mins * 60) : 300;
    setWarmupTimer(prev => {
      if (prev && prev.wuId === wu.id) {
        if (prev.remainingSec <= 0) {
          return { wuId: wu.id, remainingSec: totalSec, totalSec, running: true, finished: false };
        }
        return { ...prev, running: !prev.running, finished: false };
      }
      return { wuId: wu.id, remainingSec: totalSec, totalSec, running: true, finished: false };
    });
  };

  const resetWarmupTimer = (wu: WarmupExercise) => {
    const mins = parseFloat((wu.minutes || '').trim());
    const totalSec = Number.isFinite(mins) && mins > 0 ? Math.round(mins * 60) : 300;
    setWarmupTimer({ wuId: wu.id, remainingSec: totalSec, totalSec, running: false, finished: false });
  };

  // --- WARM-UP EXERCISES & SEPARATE WEEKLY WARM-UP SETS ---
  const warmupDraftKey = (planId: string, wk: number, wuId: string) => `${planId}__wu_w${wk}__${wuId}`;

  const getWarmupSetEntries = (plan: WorkoutPlan, wk: number, wu: WarmupExercise): SetLogEntry[] => {
    const key = warmupDraftKey(plan.id, wk, wu.id);
    if (warmupDraftSets[key]) return warmupDraftSets[key];
    const logged = plan.warmupLogs?.[weekKey(wk - 1)]?.[wu.id];
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    if (logged?.setEntries && logged.setEntries.length > 0) {
      return logged.setEntries.map((s, idx) => ({
        setNumber: idx + 1,
        weight: s.weight ?? '',
        unit: s.unit || planUnit,
        reps: s.reps ?? '',
        rpe: s.rpe ?? '',
      }));
    }
    const parsedCount = wu.targetSets?.trim()
      ? parseSetsCount(wu.targetSets.trim())
      : parseSetsCount(wu.target || '2');
    const initialCount = Math.min(10, Math.max(1, parsedCount || 2));
    return Array.from({ length: initialCount }, (_, idx) => ({
      setNumber: idx + 1,
      weight: '',
      unit: planUnit,
      reps: '',
      rpe: '',
    }));
  };

  const handleAddWarmupExercise = async (plan: WorkoutPlan) => {
    if (!isOwnPlan(plan)) return;
    const cleanName = newWarmupDraft.name.trim();
    if (!cleanName) return;
    const cleanMinutes = newWarmupDraft.minutes.trim();
    const cleanSets = newWarmupDraft.targetSets.trim();
    const cleanTarget = newWarmupDraft.target.trim();
    const newItem: WarmupExercise = {
      id: `wu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      ...(cleanMinutes ? { minutes: cleanMinutes } : {}),
      ...(cleanSets ? { targetSets: cleanSets } : {}),
      ...(cleanTarget ? { target: cleanTarget } : {}),
      ...(newWarmupDraft.notes.trim() ? { notes: newWarmupDraft.notes.trim() } : {}),
    };
    const nextPlan: WorkoutPlan = {
      ...plan,
      warmupExercises: [...(plan.warmupExercises || []), newItem],
    };
    setNewWarmupDraft({ name: '', minutes: '5', targetSets: '2', target: '', notes: '' });
    setShowAddWarmupForm(false);
    setShowWarmupSection(true);
    try {
      await saveWorkoutPlanDoc(nextPlan);
      setSavedNoticeId(`wu_${plan.id}`);
      setTimeout(() => setSavedNoticeId(prev => (prev === `wu_${plan.id}` ? null : prev)), 2000);
    } catch (err) {
      console.warn('Failed to add warm-up exercise:', err);
    }
  };

  const startEditWarmup = (wu: WarmupExercise) => {
    setEditingWarmupId(wu.id);
    setEditWarmupDraft({
      name: wu.name || '',
      minutes: wu.minutes || '',
      targetSets: wu.targetSets || '',
      target: wu.target || '',
      notes: wu.notes || '',
    });
  };

  const saveEditWarmup = async (plan: WorkoutPlan, wu: WarmupExercise) => {
    if (!isOwnPlan(plan) || !editWarmupDraft) return;
    const cleanName = editWarmupDraft.name.trim() || wu.name;
    const cleanMinutes = editWarmupDraft.minutes.trim();
    const cleanSets = editWarmupDraft.targetSets.trim();
    const cleanTarget = editWarmupDraft.target.trim();
    const cleanNotes = editWarmupDraft.notes.trim();

    const updatedWu: WarmupExercise = {
      id: wu.id,
      name: cleanName,
      ...(cleanMinutes ? { minutes: cleanMinutes } : {}),
      ...(cleanSets ? { targetSets: cleanSets } : {}),
      ...(cleanTarget ? { target: cleanTarget } : {}),
      ...(cleanNotes ? { notes: cleanNotes } : {}),
    };

    const nextWarmups = (plan.warmupExercises || []).map(w => (w.id === wu.id ? updatedWu : w));
    const newCount = cleanSets ? Math.min(10, Math.max(1, parseSetsCount(cleanSets))) : null;
    const wKey = weekKey(selectedWeek - 1);
    const key = warmupDraftKey(plan.id, selectedWeek, wu.id);
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';

    let nextPlan: WorkoutPlan = {
      ...plan,
      warmupExercises: nextWarmups,
    };

    if (newCount !== null) {
      const curr = getWarmupSetEntries(plan, selectedWeek, wu);
      let resized = curr;
      if (curr.length < newCount) {
        const lastUnit = curr[curr.length - 1]?.unit || planUnit;
        resized = [
          ...curr,
          ...Array.from({ length: newCount - curr.length }, (_, i) => ({
            setNumber: curr.length + i + 1,
            weight: '',
            unit: lastUnit,
            reps: '',
            rpe: '',
          })),
        ];
      } else if (curr.length > newCount) {
        const copy = [...curr];
        while (copy.length > newCount) {
          const tail = copy[copy.length - 1];
          if (!tail.weight.trim() && !tail.reps.trim() && !(tail.rpe || '').trim()) {
            copy.pop();
          } else {
            break;
          }
        }
        resized = copy;
      }
      setWarmupDraftSets(prev => ({ ...prev, [key]: resized }));
      const existingLog = plan.warmupLogs?.[wKey]?.[wu.id];
      if (existingLog) {
        nextPlan = {
          ...nextPlan,
          warmupLogs: {
            ...(plan.warmupLogs || {}),
            [wKey]: {
              ...(plan.warmupLogs?.[wKey] || {}),
              [wu.id]: {
                ...existingLog,
                setEntries: resized,
                updatedAt: new Date().toISOString(),
              },
            },
          },
        };
      }
    }

    setEditingWarmupId(null);
    setEditWarmupDraft(null);
    try {
      await saveWorkoutPlanDoc(nextPlan);
      setSavedNoticeId(`wu_saved_${wu.id}`);
      setTimeout(() => setSavedNoticeId(prev => (prev === `wu_saved_${wu.id}` ? null : prev)), 2000);
    } catch (err) {
      console.warn('Failed to update warm-up exercise:', err);
    }
  };

  const handleDeleteWarmupExercise = async (plan: WorkoutPlan, wuId: string) => {
    if (!isOwnPlan(plan)) return;
    if (warmupTimer?.wuId === wuId) setWarmupTimer(null);
    const nextPlan: WorkoutPlan = {
      ...plan,
      warmupExercises: (plan.warmupExercises || []).filter(w => w.id !== wuId),
    };
    try {
      await saveWorkoutPlanDoc(nextPlan);
    } catch (err) {
      console.warn('Failed to delete warm-up exercise:', err);
    }
  };

  const toggleWarmupCompleted = async (plan: WorkoutPlan, wk: number, wu: WarmupExercise) => {
    if (!isOwnPlan(plan)) return;
    const wKey = weekKey(wk - 1);
    const existing: WarmupLogEntry = plan.warmupLogs?.[wKey]?.[wu.id] || {};
    const nextPlan: WorkoutPlan = {
      ...plan,
      warmupLogs: {
        ...(plan.warmupLogs || {}),
        [wKey]: {
          ...(plan.warmupLogs?.[wKey] || {}),
          [wu.id]: {
            ...existing,
            completed: !existing.completed,
            updatedAt: new Date().toISOString(),
          },
        },
      },
    };
    try {
      await saveWorkoutPlanDoc(nextPlan);
    } catch (err) {
      console.warn('Failed to toggle warm-up completion:', err);
    }
  };

  const saveWarmupSets = async (
    plan: WorkoutPlan,
    wk: number,
    wu: WarmupExercise,
    overrideEntries?: SetLogEntry[]
  ) => {
    if (!isOwnPlan(plan)) return;
    const wKey = weekKey(wk - 1);
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    const rawEntries = overrideEntries || getWarmupSetEntries(plan, wk, wu);
    const cleanedEntries: SetLogEntry[] = rawEntries.map((s, idx) => ({
      setNumber: idx + 1,
      weight: sanitizeNonNegative(s.weight),
      unit: s.unit || planUnit,
      reps: sanitizeNonNegative(s.reps),
      rpe: sanitizeNonNegative(s.rpe),
    }));
    const existing: WarmupLogEntry = plan.warmupLogs?.[wKey]?.[wu.id] || {};
    const prevNormalized = JSON.stringify(
      (existing.setEntries || []).map(s => ({
        w: (s.weight || '').trim(),
        u: s.unit || planUnit,
        r: (s.reps || '').trim(),
        e: (s.rpe || '').trim(),
      }))
    );
    const nextNormalized = JSON.stringify(
      cleanedEntries.map(s => ({ w: s.weight, u: s.unit || planUnit, r: s.reps, e: s.rpe }))
    );
    if (prevNormalized === nextNormalized && existing.setEntries) return;

    const nextPlan: WorkoutPlan = {
      ...plan,
      warmupLogs: {
        ...(plan.warmupLogs || {}),
        [wKey]: {
          ...(plan.warmupLogs?.[wKey] || {}),
          [wu.id]: {
            ...existing,
            setEntries: cleanedEntries,
            updatedAt: new Date().toISOString(),
          },
        },
      },
    };
    try {
      await saveWorkoutPlanDoc(nextPlan);
      setSavedNoticeId(`wu_saved_${wu.id}`);
      setTimeout(() => setSavedNoticeId(prev => (prev === `wu_saved_${wu.id}` ? null : prev)), 2000);
    } catch (err) {
      console.warn('Failed to save warm-up sets:', err);
    }
  };

  const updateWarmupSetField = (
    plan: WorkoutPlan,
    wk: number,
    wu: WarmupExercise,
    setIdx: number,
    field: 'weight' | 'reps' | 'rpe' | 'unit',
    value: string
  ) => {
    if ((field === 'weight' || field === 'reps' || field === 'rpe') && NEGATIVE_VALUE.test(value)) return;
    const key = warmupDraftKey(plan.id, wk, wu.id);
    const current = getWarmupSetEntries(plan, wk, wu);
    const updated = current.map((s, idx) =>
      idx === setIdx ? { ...s, setNumber: idx + 1, [field]: value } : s
    );
    setWarmupDraftSets(prev => ({ ...prev, [key]: updated }));
    if (field === 'unit') {
      saveWarmupSets(plan, wk, wu, updated);
    }
  };

  const adjustWarmupSetCount = (plan: WorkoutPlan, wk: number, wu: WarmupExercise, delta: 1 | -1) => {
    if (!isOwnPlan(plan)) return;
    const key = warmupDraftKey(plan.id, wk, wu.id);
    const current = getWarmupSetEntries(plan, wk, wu);
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    let next = current;
    if (delta === 1 && current.length < 10) {
      const lastUnit = current[current.length - 1]?.unit || planUnit;
      next = [...current, { setNumber: current.length + 1, weight: '', unit: lastUnit, reps: '', rpe: '' }];
    } else if (delta === -1 && current.length > 1) {
      next = current.slice(0, current.length - 1);
    } else {
      return;
    }
    setWarmupDraftSets(prev => ({ ...prev, [key]: next }));
    saveWarmupSets(plan, wk, wu, next);
  };

  const sessionNoteDraftKey = (planId: string, wk: number, dayFilter: string) =>
    `${planId}__w${wk}__${getSessionNoteKey(dayFilter)}`;

  const isSessionNoteEnabled = (plan: WorkoutPlan, wk: number, dayFilter: string): boolean => {
    const dKey = sessionNoteDraftKey(plan.id, wk, dayFilter);
    if (dKey in sessionNoteEnabledOverrides) return sessionNoteEnabledOverrides[dKey];
    const wKey = weekKey(wk - 1);
    const noteKey = getSessionNoteKey(dayFilter);
    const entry = plan.exerciseLogs?.[wKey]?.[noteKey];
    if (typeof entry?.noteEnabled === 'boolean') return entry.noteEnabled;
    return Boolean(entry?.notes?.trim());
  };

  const toggleSessionNoteEnabled = async (plan: WorkoutPlan, wk: number, dayFilter: string, enabled: boolean) => {
    if (!isOwnPlan(plan)) return;
    const dKey = sessionNoteDraftKey(plan.id, wk, dayFilter);
    setSessionNoteEnabledOverrides(prev => ({ ...prev, [dKey]: enabled }));
    const wKey = weekKey(wk - 1);
    const noteKey = getSessionNoteKey(dayFilter);
    const prevEntry = plan.exerciseLogs?.[wKey]?.[noteKey] || {};
    const updatedWeekLogs: Record<string, ExerciseLogEntry> = {
      ...(plan.exerciseLogs?.[wKey] || {}),
      [noteKey]: {
        ...prevEntry,
        noteEnabled: enabled,
        day: dayFilter === 'ALL' ? 'All Days' : dayFilter.trim(),
        updatedAt: new Date().toISOString(),
      },
    };
    try {
      await saveWorkoutPlanDoc({
        ...plan,
        exerciseLogs: {
          ...(plan.exerciseLogs || {}),
          [wKey]: updatedWeekLogs,
        },
      });
    } catch (err) {
      console.warn('Failed to toggle session notes:', err);
    }
  };

  const getCurrentSessionNote = (plan: WorkoutPlan, wk: number, dayFilter: string): string => {
    const dKey = sessionNoteDraftKey(plan.id, wk, dayFilter);
    if (dKey in sessionNoteDrafts) return sessionNoteDrafts[dKey];
    const wKey = weekKey(wk - 1);
    const noteKey = getSessionNoteKey(dayFilter);
    return plan.exerciseLogs?.[wKey]?.[noteKey]?.notes || '';
  };

  const updateSessionNoteDraft = (plan: WorkoutPlan, wk: number, dayFilter: string, value: string) => {
    const dKey = sessionNoteDraftKey(plan.id, wk, dayFilter);
    setSessionNoteDrafts(prev => ({ ...prev, [dKey]: value }));
  };

  const saveSessionNotes = async (
    plan: WorkoutPlan,
    wk: number,
    dayFilter: string,
    overrideText?: string
  ) => {
    if (!isOwnPlan(plan)) return;
    const wKey = weekKey(wk - 1);
    const noteKey = getSessionNoteKey(dayFilter);
    const dKey = sessionNoteDraftKey(plan.id, wk, dayFilter);
    const rawText = overrideText !== undefined ? overrideText : (dKey in sessionNoteDrafts ? sessionNoteDrafts[dKey] : getCurrentSessionNote(plan, wk, dayFilter));
    const cleanedNotes = rawText.trim();

    const prevEntry = plan.exerciseLogs?.[wKey]?.[noteKey];
    const prevNotes = (prevEntry?.notes || '').trim();
    const enabled = isSessionNoteEnabled(plan, wk, dayFilter);
    if (cleanedNotes === prevNotes && prevEntry?.noteEnabled === enabled) return;

    const updatedWeekLogs: Record<string, ExerciseLogEntry> = {
      ...(plan.exerciseLogs?.[wKey] || {}),
    };

    if (cleanedNotes === '' && !enabled) {
      delete updatedWeekLogs[noteKey];
    } else {
      updatedWeekLogs[noteKey] = {
        ...(prevEntry || {}),
        notes: cleanedNotes,
        noteEnabled: enabled,
        day: dayFilter === 'ALL' ? 'All Days' : dayFilter.trim(),
        updatedAt: new Date().toISOString(),
      };
    }

    const nextPlan: WorkoutPlan = {
      ...plan,
      exerciseLogs: {
        ...(plan.exerciseLogs || {}),
        [wKey]: updatedWeekLogs,
      },
    };

    try {
      await saveWorkoutPlanDoc(nextPlan);
      setSessionNoteDrafts(prev => {
        const next = { ...prev };
        delete next[dKey];
        return next;
      });
      const badgeId = `session_note_${plan.id}_${wKey}_${noteKey}`;
      setSavedNoticeId(badgeId);
      setTimeout(() => setSavedNoticeId(prev => (prev === badgeId ? null : prev)), 2500);
    } catch (err) {
      console.warn('Failed to save session notes:', err);
    }
  };

  const persistWaterToProfile = (
    nextCount: number,
    remEnabled = waterReminderEnabledRef.current,
    remInterval = waterReminderIntervalRef.current,
    updatedAtIso = new Date().toISOString(),
    goalOverride?: { targetGlasses: number; targetLiters: number }
  ) => {
    const todayKey = getTodayDateKey();
    const tzOffset = -new Date().getTimezoneOffset();
    const goalInfo = goalOverride || computeWaterGoalFromBodyWeightEntries(bodyWeightEntries);

    // Always sync live count & personalized target to backend server cache so /water & closed-tab reminders stay current immediately

    const baseAccount = matchedAccountRef.current;
    if (!baseAccount || baseAccount.username?.toLowerCase().trim() === 'admin') return;
    const nextAccount: UserAccount = {
      ...baseAccount,
      waterIntake: {
        date: todayKey,
        glasses: nextCount,
        goalGlasses: goalInfo.targetGlasses,
        targetLiters: goalInfo.targetLiters,
        updatedAt: updatedAtIso,
        timezoneOffsetMinutes: tzOffset,
        reminderEnabled: remEnabled,
        reminderIntervalMinutes: remInterval,
      },
    };
    setLocalAccountOverride(nextAccount);
    saveUserAccountDoc(nextAccount).catch((err) => {
      console.warn('Failed to persist water intake to profile:', err);
    });
  };

  const adjustWaterGlasses = (delta: 1 | -1) => {
    const next = Math.max(0, Math.min(40, waterGlassesRef.current + delta));
    const updatedAtIso = new Date().toISOString();
    waterGlassesRef.current = next;
    setWaterGlasses(next);
    try {
      localStorage.setItem(
        getWaterStorageKey(currentUser),
        JSON.stringify({ count: next, updatedAt: updatedAtIso })
      );
    } catch {
      // ignore storage quota errors
    }
    persistWaterToProfile(next, waterReminderEnabledRef.current, waterReminderIntervalRef.current, updatedAtIso);
  };

  const resetWaterGlasses = () => {
    const updatedAtIso = new Date().toISOString();
    waterGlassesRef.current = 0;
    setWaterGlasses(0);
    try {
      localStorage.setItem(
        getWaterStorageKey(currentUser),
        JSON.stringify({ count: 0, updatedAt: updatedAtIso })
      );
    } catch {
      // ignore
    }
    persistWaterToProfile(0, waterReminderEnabledRef.current, waterReminderIntervalRef.current, updatedAtIso);
  };

  const saveWaterReminderPrefs = (enabled: boolean, intervalMinutes: number) => {
    const clampedInterval = Math.min(1440, Math.max(1, Math.round(intervalMinutes || 30)));
    waterReminderEnabledRef.current = enabled;
    waterReminderIntervalRef.current = clampedInterval;
    setWaterReminderEnabled(enabled);
    setWaterReminderIntervalMinutes(clampedInterval);
    setCustomWaterIntervalInput(String(clampedInterval));
    saveStoredWaterReminder(currentUser, enabled, clampedInterval);
    persistWaterToProfile(waterGlassesRef.current, enabled, clampedInterval);
  };

  const handleSaveBodyWeight = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const numeric = parseFloat(bodyWeightValueInput.replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 600) {
      setBodyWeightNotice('Enter a valid positive weight.');
      setTimeout(() => setBodyWeightNotice(null), 3000);
      return;
    }
    const cleanDate = bodyWeightDateInput.trim() || getTodayDateKey();
    const rounded = Math.round(numeric * 10) / 10;
    const cleanNote = bodyWeightNoteInput.trim();
    const editingIdx = editingBodyWeightId ? bodyWeightEntries.findIndex(item => item.id === editingBodyWeightId) : -1;
    const existingIdx = editingIdx >= 0 ? editingIdx : bodyWeightEntries.findIndex(item => item.date === cleanDate);
    const nextEntry: BodyWeightEntry = {
      id: existingIdx >= 0 ? bodyWeightEntries[existingIdx].id : `bw_${cleanDate}_${Date.now().toString(36)}`,
      date: cleanDate,
      weight: rounded,
      unit: bodyWeightUnitInput,
      ...(cleanNote ? { note: cleanNote } : {}),
      updatedAt: new Date().toISOString(),
    };
    const nextList = (
      existingIdx >= 0
        ? bodyWeightEntries.map((item, idx) => (idx === existingIdx ? nextEntry : item))
        : [...bodyWeightEntries, nextEntry]
    ).sort((a, b) => a.date.localeCompare(b.date));

    setBodyWeightEntries(nextList);
    saveStoredBodyWeight(currentUser, nextList);
    setBodyWeightValueInput('');
    setBodyWeightNoteInput('');
    setEditingBodyWeightId(null);
    setBodyWeightNotice(existingIdx >= 0 ? `Updated ${cleanDate} (${rounded} ${bodyWeightUnitInput})` : `Saved ${rounded} ${bodyWeightUnitInput} for ${cleanDate}`);
    setTimeout(() => setBodyWeightNotice(null), 3500);

    const updatedGoal = computeWaterGoalFromBodyWeightEntries(nextList);
    const todayKey = getTodayDateKey();
    const tzOffset = -new Date().getTimezoneOffset();
    const nowIso = new Date().toISOString();


    const baseBwAccount = matchedAccountRef.current;
    if (baseBwAccount && baseBwAccount.username?.toLowerCase().trim() !== 'admin') {
      const nextAccount: UserAccount = {
        ...baseBwAccount,
        bodyWeightHistory: nextList,
        waterIntake: {
          ...(baseBwAccount.waterIntake || {}),
          date: todayKey,
          glasses: waterGlassesRef.current,
          goalGlasses: updatedGoal.targetGlasses,
          targetLiters: updatedGoal.targetLiters,
          updatedAt: nowIso,
          timezoneOffsetMinutes: tzOffset,
          reminderEnabled: waterReminderEnabledRef.current,
          reminderIntervalMinutes: waterReminderIntervalRef.current,
        },
      };
      setLocalAccountOverride(nextAccount);
      saveUserAccountDoc(nextAccount).catch(() => {});
    }
  };

  const handleDeleteBodyWeight = (entryId: string) => {
    const target = bodyWeightEntries.find(item => item.id === entryId);
    if (armedDeleteBodyWeightId !== entryId) {
      setArmedDeleteBodyWeightId(entryId);
      setBodyWeightNotice(target ? `Tap delete again to remove ${target.date} (${target.weight} ${target.unit})` : 'Tap delete again to confirm');
      setTimeout(() => { setArmedDeleteBodyWeightId(null); setBodyWeightNotice(null); }, 4000);
      return;
    }
    setArmedDeleteBodyWeightId(null);
    if (target && bodyWeightDateInput === target.date) {
      setBodyWeightValueInput('');
      setBodyWeightNoteInput('');
      setBodyWeightDateInput(getTodayDateKey());
      setEditingBodyWeightId(null);
    }
    setBodyWeightNotice(target ? `Deleted ${target.date}` : 'Deleted');
    setTimeout(() => setBodyWeightNotice(null), 3500);
    const nextList = bodyWeightEntries.filter(item => item.id !== entryId);
    setBodyWeightEntries(nextList);
    saveStoredBodyWeight(currentUser, nextList);
    const updatedGoal = computeWaterGoalFromBodyWeightEntries(nextList);
    const todayKey = getTodayDateKey();
    const tzOffset = -new Date().getTimezoneOffset();
    const nowIso = new Date().toISOString();

    const baseBwAccount = matchedAccountRef.current;
    if (baseBwAccount && baseBwAccount.username?.toLowerCase().trim() !== 'admin') {
      const nextAccount: UserAccount = {
        ...baseBwAccount,
        bodyWeightHistory: nextList,
        waterIntake: {
          ...(baseBwAccount.waterIntake || {}),
          date: todayKey,
          glasses: waterGlassesRef.current,
          goalGlasses: updatedGoal.targetGlasses,
          targetLiters: updatedGoal.targetLiters,
          updatedAt: nowIso,
          timezoneOffsetMinutes: tzOffset,
          reminderEnabled: waterReminderEnabledRef.current,
          reminderIntervalMinutes: waterReminderIntervalRef.current,
        },
      };
      setLocalAccountOverride(nextAccount);
      saveUserAccountDoc(nextAccount).catch(() => {});
    }
  };

  const waterGoalSummary = useMemo(
    () => computeWaterGoalFromBodyWeightEntries(bodyWeightEntries),
    [bodyWeightEntries]
  );

  /**
   * Save the three answers on the member's own account document, the same way the body
   * weight history is saved. An admin account is skipped: it has no member record to write.
   *
   * The local copy is set only after the write has landed, and a refused write is rethrown
   * so the card can say so. Before this, the answers were stored optimistically, the write
   * was refused for a field the allowlists did not carry, and the card came back on the next
   * reload with nothing said.
   */
  const handleSaveTrainingProfile = async (profile: TrainingProfile) => {
    const base = matchedAccountRef.current;
    if (!base || base.username?.toLowerCase().trim() === 'admin') return;
    const nextAccount: UserAccount = { ...base, trainingProfile: profile };
    await saveUserAccountDoc(nextAccount);
    setLocalAccountOverride(nextAccount);
    setTrainingSetupDismissed(true);
    setTrainingSetupEditing(false);
  };

  const handleQuickWaterWeightSave = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = parseFloat(quickWaterWeightInput.replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 600) return;
    const today = getTodayDateKey();
    const rounded = Math.round(numeric * 10) / 10;
    const existingIdx = bodyWeightEntries.findIndex(item => item.date === today);
    const nextEntry: BodyWeightEntry = {
      id: existingIdx >= 0 ? bodyWeightEntries[existingIdx].id : `bw_${today}_${Date.now().toString(36)}`,
      date: today,
      weight: rounded,
      unit: quickWaterWeightUnit,
      ...(existingIdx >= 0 && bodyWeightEntries[existingIdx].note ? { note: bodyWeightEntries[existingIdx].note } : {}),
      updatedAt: new Date().toISOString(),
    };
    const nextList = (
      existingIdx >= 0
        ? bodyWeightEntries.map((item, idx) => (idx === existingIdx ? nextEntry : item))
        : [...bodyWeightEntries, nextEntry]
    ).sort((a, b) => a.date.localeCompare(b.date));
    setBodyWeightEntries(nextList);
    saveStoredBodyWeight(currentUser, nextList);
    setQuickWaterWeightInput('');

    const updatedGoal = computeWaterGoalFromBodyWeightEntries(nextList);
    const tzOffset = -new Date().getTimezoneOffset();
    const nowIso = new Date().toISOString();


    const baseBwAccount = matchedAccountRef.current;
    if (baseBwAccount && baseBwAccount.username?.toLowerCase().trim() !== 'admin') {
      const nextAccount: UserAccount = {
        ...baseBwAccount,
        bodyWeightHistory: nextList,
        waterIntake: {
          ...(baseBwAccount.waterIntake || {}),
          date: today,
          glasses: waterGlassesRef.current,
          goalGlasses: updatedGoal.targetGlasses,
          targetLiters: updatedGoal.targetLiters,
          updatedAt: nowIso,
          timezoneOffsetMinutes: tzOffset,
          reminderEnabled: waterReminderEnabledRef.current,
          reminderIntervalMinutes: waterReminderIntervalRef.current,
        },
      };
      setLocalAccountOverride(nextAccount);
      saveUserAccountDoc(nextAccount).catch(() => {});
    }
  };

  /**
   * Saves this user's background image. A member's own account document is the only
   * document they may write, so the image goes there through the server. Admin
   * sessions have no member account and keep using their own settings document.
   */
  const persistUserBackground = async (imageUrl: string, dimPercent: number) => {
    const updatedAt = new Date().toISOString();
    const account = matchedAccountRef.current;
    const isAdminSession = currentUser.trim().toLowerCase() === 'admin';
    if (!isAdminSession) {
      if (!account?.id) {
        // The account document has not arrived yet: say so instead of writing to a
        // settings document a member is not allowed to touch.
        throw new Error(t('prof.bgSaveFailed'));
      }
      await saveUserAccountDoc({
        ...account,
        websiteBackground: { imageUrl, dimPercent, updatedAt },
      } as UserAccount);
      return;
    }
    await saveAdminSettingDoc({
      id: getUserBgSettingId(currentUser),
      username: currentUser,
      imageUrl,
      dimPercent,
      updatedAt,
    } as AdminSetting);
  };

  /** One feedback line at a time: a leftover timer from an earlier save must not clear it. */
  const showBgFeedback = (type: 'success' | 'error', text: string, clearAfterMs?: number) => {
    if (bgFeedbackTimerRef.current) clearTimeout(bgFeedbackTimerRef.current);
    bgFeedbackTimerRef.current = null;
    setBgFeedback({ type, text });
    if (clearAfterMs) {
      bgFeedbackTimerRef.current = setTimeout(() => setBgFeedback(null), clearAfterMs);
    }
  };

  const handleUploadBgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBgFeedback(null);
    if (!file.type.startsWith('image/')) {
      showBgFeedback('error', t('prof.bgNotImage'));
      return;
    }
    setIsUploadingBg(true);
    try {
      const dataUrl = await compressBackgroundImageToDataUrl(file);
      const clampedDim = Math.min(95, Math.max(20, Math.round(userBgDimPercent)));

      // Saved on the member's own account document: the settings document is
      // admin-only, and writing there is what answered a member's upload with "Forbidden".
      await persistUserBackground(dataUrl, clampedDim);

      setUserBgImageUrl(dataUrl);
      setUserBgDimPercent(clampedDim);
      saveStoredUserBg(currentUser, dataUrl, clampedDim);

      // Optional best-effort local Node Express mirror (never throws if absent on Vercel serverless)

      showBgFeedback('success', t('prof.bgSaved'), 4000);
    } catch (err: any) {
      showBgFeedback('error', err?.message || t('prof.bgSaveFailed'));
    } finally {
      setIsUploadingBg(false);
      if (bgFileInputRef.current) bgFileInputRef.current.value = '';
    }
  };

  const handleBgDimChange = (nextDim: number) => {
    const clamped = Math.min(95, Math.max(20, Math.round(nextDim)));
    setUserBgDimPercent(clamped);
    saveStoredUserBg(currentUser, userBgImageUrl, clamped);
    if (bgDimSaveTimerRef.current) clearTimeout(bgDimSaveTimerRef.current);
    bgDimSaveTimerRef.current = setTimeout(() => {
      if (!userBgImageUrl) return;
      persistUserBackground(userBgImageUrl, clamped).catch((err: any) => {
        showBgFeedback('error', err?.message || t('prof.bgSaveFailed'));
      });
    }, 350);
  };

  const handleRemoveUserBg = async () => {
    setBgFeedback(null);
    setUserBgImageUrl('');
    setUserBgDimPercent(72);
    saveStoredUserBg(currentUser, '', 72);
    try {
      await persistUserBackground('', 72);
      showBgFeedback('success', t('prof.bgRemoved'), 3500);
    } catch (err: any) {
      showBgFeedback('error', err?.message || t('prof.bgSaveFailed'));
    }
  };

  const dispatchWaterTelegramAlert = async (manual = false) => {
    if (isSendingWaterAlert || !hasTelegramUsernameRef.current) return;
    const tgCfg = activeTelegramConfigRef.current || activeTelegramConfig;
    const wlStatus = memberWhitelistStatusRef.current;
    const targetChat = resolvedMemberChatIdRef.current || resolvedMemberChatId;
    const liveGlasses = waterGlassesRef.current;
    const displayName = resolvedDisplayNameRef.current || currentUser;

    if (!telegramEnabledForMembers || !telegramBotReady) {
      if (manual) {
        setWaterAlertNotice({ type: 'error', text: 'Telegram Bot is not enabled in Admin Panel.' });
        setTimeout(() => setWaterAlertNotice(null), 4000);
      }
      return;
    }
    if (!telegramWaterAlertsOn) {
      if (manual) {
        setWaterAlertNotice({ type: 'error', text: 'Water intake alerts are turned off in Admin Panel.' });
        setTimeout(() => setWaterAlertNotice(null), 4000);
      }
      return;
    }
    if (isAdminViewer && wlStatus !== 'active') {
      if (manual) {
        setWaterAlertNotice({ type: 'error', text: 'Your Telegram account must be whitelisted by Admin first.' });
        setTimeout(() => setWaterAlertNotice(null), 4500);
      }
      return;
    }
    if (!targetChat) {
      if (manual) {
        setWaterAlertNotice({ type: 'error', text: 'Save your Chat ID in Profile -> Telegram Bot first.' });
        setTimeout(() => setWaterAlertNotice(null), 4500);
      }
      return;
    }

    setIsSendingWaterAlert(true);
    try {
      const targetGlasses = waterGoalSummary.targetGlasses;
      const targetLiters = waterGoalSummary.targetLiters;
      const note =
        liveGlasses >= targetGlasses
          ? 'Great work staying hydrated!'
          : 'Time for another glass of water to fuel your recovery!';
      const msg = formatWaterIntakeTelegramMessage(
        displayName,
        liveGlasses,
        targetGlasses,
        note,
        targetLiters
      );
      const res = await sendDirectTelegramMessage(tgCfg.botToken, targetChat, msg);
      if (res.success) {
        setWaterAlertNotice({
          type: 'success',
          text: manual ? 'Water alert sent to Telegram Bot!' : 'Scheduled hydration alert sent!',
        });
      } else if (manual) {
        setWaterAlertNotice({ type: 'error', text: res.error || 'Failed to send water alert' });
      }
    } catch (err: any) {
      if (manual) {
        setWaterAlertNotice({ type: 'error', text: err?.message || 'Failed to send water alert' });
      }
    } finally {
      setIsSendingWaterAlert(false);
      setTimeout(() => setWaterAlertNotice(null), 4000);
    }
  };

  const startEditExercise = (ex: WorkoutExercise) => {
    const { setsDisplay, repsDisplay } = getExerciseTargetDisplay(ex);
    setEditingExerciseId(ex.id);
    setEditDraft({
      name: ex.name || '',
      day: ex.day || '',
      sets: setsDisplay || '',
      reps: repsDisplay || '',
      targetRpe: ex.targetRpe || '',
      targetRir: ex.targetRir || '',
      notes: ex.notes || '',
      videoUrl: ex.videoUrl || '',
      isSuperset: !!ex.isSuperset,
      supersetGroup: ex.supersetGroup || '',
    });
  };

  const saveEditExercise = async (plan: WorkoutPlan, ex: WorkoutExercise) => {
    if (!editDraft || !isOwnPlan(plan)) return;
    let nextSets = editDraft.sets.trim();
    let nextReps = editDraft.reps.trim();
    const split = splitSetsAndReps(nextSets);
    if (split) {
      nextSets = split.sets;
      if (!nextReps) nextReps = split.reps;
    }

    const updatedEx: WorkoutExercise = {
      id: ex.id,
      name: editDraft.name.trim() || ex.name,
      ...(editDraft.day.trim() ? { day: editDraft.day.trim() } : {}),
      ...(nextSets ? { sets: nextSets } : {}),
      ...(nextReps ? { reps: nextReps } : {}),
      ...(editDraft.targetRpe.trim() ? { targetRpe: editDraft.targetRpe.trim() } : {}),
      ...(editDraft.targetRir.trim() ? { targetRir: editDraft.targetRir.trim() } : {}),
      ...(editDraft.notes.trim() ? { notes: editDraft.notes.trim() } : {}),
      ...(editDraft.videoUrl.trim() ? { videoUrl: editDraft.videoUrl.trim() } : {}),
      ...(editDraft.isSuperset ? { isSuperset: true } : {}),
      ...(editDraft.isSuperset && editDraft.supersetGroup.trim() ? { supersetGroup: editDraft.supersetGroup.trim() } : {}),
    };

    const nextExercises = plan.exercises.map(item => (item.id === ex.id ? updatedEx : item));
    const newTargetCount = parseSetsCount(updatedEx.sets);

    // Resize current week set rows if user changed target Sets count and no weights/reps have been dropped unexpectedly
    const dKey = draftKey(plan.id, selectedWeek, ex.id);
    const currEntries = getCurrentSetEntries(plan, selectedWeek, ex);
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    let resizedEntries = currEntries;
    if (currEntries.length < newTargetCount) {
      resizedEntries = [
        ...currEntries,
        ...Array.from({ length: newTargetCount - currEntries.length }, (_, i) => ({
          setNumber: currEntries.length + i + 1,
          weight: '',
          unit: planUnit,
          reps: '',
          rpe: '',
          rir: '',
        })),
      ];
    } else if (currEntries.length > newTargetCount) {
      // Only shrink trailing empty sets so logged weights/reps/RPE/RIR are never lost
      const copy = [...currEntries];
      while (copy.length > newTargetCount) {
        const tail = copy[copy.length - 1];
        if (!tail.weight.trim() && !tail.reps.trim() && !(tail.rpe || '').trim() && !(tail.rir || '').trim()) {
          copy.pop();
        } else {
          break;
        }
      }
      resizedEntries = copy;
    }

    const wKey = weekKey(selectedWeek - 1);
    const updatedWeekLog: ExerciseLogEntry | undefined = plan.exerciseLogs?.[wKey]?.[ex.id]
      ? {
          ...plan.exerciseLogs[wKey][ex.id],
          sets: String(resizedEntries.length),
          setEntries: resizedEntries,
        }
      : undefined;

    const nextPlan: WorkoutPlan = {
      ...plan,
      exercises: nextExercises,
      ...(editDraft.targetRpe.trim() ? { hasRpeColumn: true } : {}),
      ...(editDraft.targetRir.trim() ? { hasRirColumn: true } : {}),
      ...(updatedWeekLog
        ? {
            exerciseLogs: {
              ...(plan.exerciseLogs || {}),
              [wKey]: {
                ...(plan.exerciseLogs?.[wKey] || {}),
                [ex.id]: updatedWeekLog,
              },
            },
          }
        : {}),
    };

    setDraftSets(prev => ({ ...prev, [dKey]: resizedEntries }));
    setEditingExerciseId(null);
    setEditDraft(null);

    try {
      await saveWorkoutPlanDoc(nextPlan);
      setSavedNoticeId(ex.id);
      setTimeout(() => setSavedNoticeId(prev => (prev === ex.id ? null : prev)), 2000);
    } catch (err) {
      console.warn('Failed to update exercise:', err);
    }
  };

  const toggleExercise = (plan: WorkoutPlan, weekIdx: number, exerciseId: string) => {
    if (!isOwnPlan(plan)) return;
    const key = weekKey(weekIdx);
    const dKey = draftKey(plan.id, weekIdx + 1, exerciseId);
    const current = plan.progress?.[key] || [];
    const wasChecked = current.includes(exerciseId);
    if (wasChecked) {
      manuallyUncheckedRef.current.add(dKey);
      manuallyCheckedRef.current.delete(dKey);
    } else {
      manuallyUncheckedRef.current.delete(dKey);
      manuallyCheckedRef.current.add(dKey);
    }
    // Transaction on this week only, so a tick in another tab is merged, not erased.
    setExerciseCompletion(plan.id, key, exerciseId, !wasChecked)
      .then(() => setSaveFailure(null))
      .catch((err) => {
        console.warn('Failed to save progress to Firestore:', err);
        setSaveFailure({
          message: 'That tick was not saved.',
          retry: () => {
            setExerciseCompletion(plan.id, key, exerciseId, !wasChecked)
              .then(() => setSaveFailure(null))
              .catch((retryErr) => console.warn('Retry failed for the progress save:', retryErr));
          },
        });
      });
  };

  const confirmDeletePlan = async () => {
    if (!planToDelete || !isOwnPlan(planToDelete)) return;
    const id = planToDelete.id;
    setIsDeletingPlan(true);
    if (selectedPlanId === id) setSelectedPlanId(null);
    setPlans((prev) => prev.filter((p) => p.id !== id));
    try {
      await deleteWorkoutPlanDoc(id);
      setPlanToDelete(null);
    } catch (err) {
      console.warn('Failed to delete plan from Firestore:', err);
    } finally {
      setIsDeletingPlan(false);
    }
  };

  const handleExportPlanPdf = (plan: WorkoutPlan) => {
    if (!isOwnPlan(plan)) return;
    setOpenExportMenu(null);
    try {
      const filename = exportWorkoutPlanToPdf(plan, {
        ownerName: resolvedDisplayName,
        waterGlasses,
        waterGoalGlasses: waterGoalSummary.targetGlasses,
        waterTargetLiters: waterGoalSummary.targetLiters,
      });
      setExportNotice(`Exported ${filename}`);
      setTimeout(() => setExportNotice(prev => (prev === `Exported ${filename}` ? null : prev)), 3000);
    } catch (err) {
      console.warn('PDF export failed:', err);
    }
  };

  const handleExportPlanExcel = async (plan: WorkoutPlan) => {
    if (!isOwnPlan(plan) || isExportingExcel) return;
    setOpenExportMenu(null);
    setIsExportingExcel(true);
    try {
      const filename = await exportWorkoutPlanToExcel(plan, {
        ownerName: resolvedDisplayName,
        waterGlasses,
      });
      setExportNotice(`Exported ${filename}`);
      setTimeout(() => setExportNotice(prev => (prev === `Exported ${filename}` ? null : prev)), 3000);
    } catch (err) {
      console.warn('Excel export failed:', err);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportAllPlansPdf = () => {
    const owned = myPlans.filter(p => isOwnPlan(p));
    if (owned.length === 0) return;
    setOpenExportMenu(null);
    const filename = exportAllWorkoutPlansToPdf(owned, {
      ownerName: resolvedDisplayName,
      waterGlasses,
      waterGoalGlasses: waterGoalSummary.targetGlasses,
      waterTargetLiters: waterGoalSummary.targetLiters,
    });
    setExportNotice(`Exported all ${owned.length} workouts -> ${filename}`);
    setTimeout(() => setExportNotice(prev => (prev?.includes(filename) ? null : prev)), 3500);
  };

  const handleExportAllPlansExcel = async () => {
    const owned = myPlans.filter(p => isOwnPlan(p));
    if (owned.length === 0 || isExportingExcel) return;
    setOpenExportMenu(null);
    setIsExportingExcel(true);
    try {
      const filename = await exportAllWorkoutPlansToExcel(owned, {
        ownerName: resolvedDisplayName,
        waterGlasses,
      });
      setExportNotice(`Exported all ${owned.length} workouts -> ${filename}`);
      setTimeout(() => setExportNotice(prev => (prev?.includes(filename) ? null : prev)), 3500);
    } catch (err) {
      console.warn('Multi-workout Excel export failed:', err);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleSendSheetToTelegram = async (plan: WorkoutPlan, format: 'pdf' | 'excel') => {
    if (!isOwnPlan(plan) || isSendingSheetToBot || !hasTelegramUsername) return;
    setOpenExportMenu(null);
    if (!telegramBotReady) {
      setExportNotice('Telegram Bot is not configured in Admin Panel yet.');
      setTimeout(() => setExportNotice(null), 4000);
      return;
    }
    // The server owns the token now; the client only names the chat.
    const botToken = '';
    // The whitelist lives in the admin document, which members cannot read any more.
    // The server checks the allowlist on every send, so a member only needs their chat id.
    if (isAdminViewer && memberWhitelistStatus !== 'active') {
      setExportNotice('Telegram account must be whitelisted by Admin to send sheets to Bot.');
      setTimeout(() => setExportNotice(null), 4500);
      return;
    }
    if (!resolvedMemberChatId) {
      setExportNotice('Save your personal Telegram Chat ID in Profile -> Telegram Bot first.');
      setTimeout(() => setExportNotice(null), 4500);
      return;
    }

    setIsSendingSheetToBot(format);
    try {
      if (format === 'pdf') {
        const { filename, buffer } = exportWorkoutPlanToPdfBuffer(plan, {
          ownerName: resolvedDisplayName,
          waterGlasses,
          waterGoalGlasses: waterGoalSummary.targetGlasses,
          waterTargetLiters: waterGoalSummary.targetLiters,
        });
        const caption = `📄 <b>${plan.title}</b> (PDF)\nAthlete: <b>${resolvedDisplayName}</b> • ${plan.exercises.length} exercises • ${plan.weeks}w`;
        const res = await sendTelegramDocumentFile({
          botToken,
          chatId: resolvedMemberChatId,
          bytes: buffer,
          filename,
          mimeType: 'application/pdf',
          caption,
        });
        setExportNotice(res.success ? `Sent ${filename} to Telegram Bot!` : (res.error || 'Failed to send PDF to Bot'));
      } else {
        const { filename, buffer } = await exportWorkoutPlanToExcelBuffer(plan, {
          ownerName: resolvedDisplayName,
          waterGlasses,
        });
        const caption = `📊 <b>${plan.title}</b> (Excel .xlsx)\nIncludes Workout Sheet, Daily Analytics, Set-by-Set Log, Warm-up & Hydration & Notes.`;
        const res = await sendTelegramDocumentFile({
          botToken,
          chatId: resolvedMemberChatId,
          bytes: buffer,
          filename,
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          caption,
        });
        setExportNotice(res.success ? `Sent ${filename} to Telegram Bot!` : (res.error || 'Failed to send Excel sheet to Bot'));
      }
    } catch (err: any) {
      setExportNotice(err?.message || 'Failed to send sheet to Telegram Bot');
    } finally {
      setIsSendingSheetToBot(null);
      setTimeout(() => setExportNotice(null), 4000);
    }
  };

  const renderExportControl = (
    plan: WorkoutPlan,
    menuId: 'toolbar' | 'dashboard' | 'profile',
    variant: 'toolbar' | 'hero' | 'profile'
  ) => {
    const isOpen = openExportMenu === menuId;
    const buttonClasses =
      variant === 'hero'
        ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400 text-white text-xs font-bold shadow-lg shadow-red-950/50 transition-all cursor-pointer whitespace-nowrap shrink-0'
        : variant === 'profile'
        ? 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-neutral-200 cursor-pointer whitespace-nowrap shrink-0'
        : 'h-9 px-2.5 sm:px-3 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold border bg-red-500 hover:bg-red-400 text-white border-red-500 cursor-pointer whitespace-nowrap';

    const busy = isExportingExcel || isSendingSheetToBot !== null;

    const dropdownMenu =
      isOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="menu"
              data-export-menu-portal="true"
              style={
                exportMenuCoords
                  ? {
                      position: 'fixed',
                      left: `${exportMenuCoords.left}px`,
                      ...(exportMenuCoords.top !== undefined ? { top: `${exportMenuCoords.top}px` } : {}),
                      ...(exportMenuCoords.bottom !== undefined ? { bottom: `${exportMenuCoords.bottom}px` } : {}),
                      width: '264px',
                    }
                  : {
                      position: 'fixed',
                      top: '-9999px',
                      left: '-9999px',
                      width: '264px',
                    }
              }
              className="rounded-xl border border-white/20 bg-neutral-950/98 backdrop-blur-xl shadow-2xl shadow-black/80 p-1.5 z-[9999] space-y-1"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => handleExportPlanPdf(plan)}
                className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-red-500/15 text-left transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Export as PDF (.pdf)</div>
                  <div className="text-[11px] text-neutral-400 leading-snug">Combined by days, RPE &amp; weekly history</div>
                </div>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isExportingExcel}
                onClick={() => handleExportPlanExcel(plan)}
                className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-emerald-500/15 disabled:opacity-50 text-left transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Export as Excel (.xlsx)</div>
                  <div className="text-[11px] text-neutral-400 leading-snug">Full sheet, Previous, analytics &amp; weekly logs</div>
                </div>
              </button>

              {myPlans.filter(p => isOwnPlan(p)).length > 1 && (
                <div className="border-t border-white/10 my-1 pt-1 space-y-1">
                  <div className="px-3 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                    All Workouts ({myPlans.filter(p => isOwnPlan(p)).length} Splits)
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleExportAllPlansPdf}
                    className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-amber-500/15 text-left transition-colors cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">Export All Workouts (.pdf)</div>
                      <div className="text-[11px] text-neutral-400 leading-snug">{t('ex.allSplitsPdf')}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isExportingExcel}
                    onClick={handleExportAllPlansExcel}
                    className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-emerald-500/15 disabled:opacity-50 text-left transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">Export All Workouts (.xlsx)</div>
                      <div className="text-[11px] text-neutral-400 leading-snug">1 tab per split + combined analytics</div>
                    </div>
                  </button>
                </div>
              )}

              {hasTelegramUsername && (
                <div className="border-t border-white/10 my-1 pt-1 space-y-1">
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isSendingSheetToBot !== null}
                    onClick={() => handleSendSheetToTelegram(plan, 'pdf')}
                    className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-sky-500/15 disabled:opacity-50 text-left transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">{t('plan.sendPdfToBot')}</div>
                      <div className="text-[11px] text-neutral-400 leading-snug">{t('ui.deliversPdf')}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isSendingSheetToBot !== null}
                    onClick={() => handleSendSheetToTelegram(plan, 'excel')}
                    className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-sky-500/15 disabled:opacity-50 text-left transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">{t('ui.sendExcelBot')}</div>
                      <div className="text-[11px] text-neutral-400 leading-snug">{t('ui.deliversXlsx')}</div>
                    </div>
                  </button>
                </div>
              )}
            </div>,
            document.body
          )
        : null;

    return (
      <div className="relative" data-export-menu-root="true">
        <button
          ref={(el) => {
            exportButtonRefs.current[menuId] = el;
          }}
          type="button"
          onClick={() => setOpenExportMenu(prev => (prev === menuId ? null : menuId))}
          aria-expanded={isOpen}
          aria-haspopup="menu"
          aria-label={fill(t('gym.exportAria'), { plan: plan.title })}
          className={buttonClasses}
          title={
            hasTelegramUsername
              ? t('ui.exportAriaBot')
              : t('ui.exportAria')
          }
        >
          {busy ? (
            <Loader2 className={`w-3.5 h-3.5 animate-spin ${variant === 'hero' ? 'text-white' : 'text-red-400'}`} />
          ) : (
            <Download className={`w-3.5 h-3.5 ${variant === 'hero' ? 'text-white' : 'text-red-400'}`} />
          )}
          <span className={variant === 'toolbar' ? 'hidden sm:inline' : ''}>{t('sheet.export')}</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>

        {dropdownMenu}
      </div>
    );
  };

  // Helper to resolve the canonical writable UserAccount document for currentUser
  const resolveWritableAccount = async (): Promise<UserAccount | null> => {
    if (matchedAccountRef.current) return { ...matchedAccountRef.current };
    const clean = (currentUser || '').toLowerCase().trim();
    if (!clean || clean === 'admin') return null;
    try {
      const fsUsers = await getFirestoreUserAccounts();
      const found = fsUsers.find(
        u =>
          u.username?.toLowerCase().trim() === clean ||
          u.id?.toLowerCase().trim() === clean ||
          u.id?.toLowerCase().trim() === `user_${clean}`
      );
      if (found) return { ...found };
    } catch {
      // ignore lookup error
    }
    return null;
  };

  const migrateUserLocalStorageKeys = (oldUsername: string, newUsername: string) => {
    const cleanOld = (oldUsername || '').trim().toLowerCase();
    const cleanNew = (newUsername || '').trim().toLowerCase();
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;
    try {
      const pairs: Array<[string, string]> = [
        [getWaterStorageKey(cleanOld), getWaterStorageKey(cleanNew)],
        [getWaterReminderStorageKey(cleanOld), getWaterReminderStorageKey(cleanNew)],
        [getBodyWeightStorageKey(cleanOld), getBodyWeightStorageKey(cleanNew)],
        [getUserBgStorageKey(cleanOld), getUserBgStorageKey(cleanNew)],
        [getRestTimerStorageKey(cleanOld), getRestTimerStorageKey(cleanNew)],
        [getRestSoundStorageKey(cleanOld), getRestSoundStorageKey(cleanNew)],
        [getActiveRestTimerStorageKey(cleanOld), getActiveRestTimerStorageKey(cleanNew)],
      ];
      for (const [oldKey, newKey] of pairs) {
        if (oldKey === newKey) continue;
        const existingVal = localStorage.getItem(oldKey);
        if (existingVal !== null && localStorage.getItem(newKey) === null) {
          localStorage.setItem(newKey, existingVal);
        }
        localStorage.removeItem(oldKey);
      }
    } catch {
      // ignore localStorage migration errors
    }
  };

  const handleSaveProfileDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    const trimmedName = profileDisplayName.trim();
    if (!trimmedName) {
      const msg = 'Display name cannot be empty.';
      setProfileFeedback({ type: 'error', text: msg });
      showProfileToast('error', msg);
      return;
    }

    const baseAccount = await resolveWritableAccount();
    if (!baseAccount) {
      const msg = 'Account profile is still syncing. Please wait a moment and try again.';
      setProfileFeedback({ type: 'error', text: msg });
      showProfileToast('error', msg);
      return;
    }

    const localCheck = validateUsernameAvailability({
      candidateUsername: profileUsername,
      mode: 'user',
      excludeUserId: baseAccount.id,
      userAccounts,
      adminSettings,
    });
    if (!localCheck.valid) {
      const msg = localCheck.message || 'Username already exists! Please choose a different username.';
      setProfileFeedback({ type: 'error', text: msg });
      showProfileToast('error', msg);
      return;
    }

    setIsSavingProfile(true);
    try {
      // Live Firestore re-check to prevent race conditions across devices/tabs
      const mergedById = new Map<string, UserAccount>();
      userAccounts.forEach(u => {
        if (u?.id) mergedById.set(u.id, u);
      });
      try {
        const fsUsers = await getFirestoreUserAccounts();
        fsUsers.forEach(u => {
          if (u?.id) mergedById.set(u.id, u);
        });
      } catch {
        // Fallback to subscribed accounts
      }

      const liveCheck = validateUsernameAvailability({
        candidateUsername: profileUsername,
        mode: 'user',
        excludeUserId: baseAccount.id,
        userAccounts: Array.from(mergedById.values()),
        adminSettings,
      });
      if (!liveCheck.valid) {
        const msg = liveCheck.message || 'Username already exists! Please choose a different username.';
        setProfileFeedback({ type: 'error', text: msg });
        showProfileToast('error', msg);
        return;
      }

      const oldUsername = (baseAccount.username || currentUser).trim();
      const cleanNewUsername = liveCheck.cleanUsername;
      const usernameChanged = oldUsername.toLowerCase() !== cleanNewUsername.toLowerCase();

      const nextAccount: UserAccount = {
        ...baseAccount,
        username: cleanNewUsername,
        displayName: trimmedName,
        gender: profileGender,
        weightUnitPreference: profileWeightUnit,
      };
      const persistedAccount = await saveUserAccountDoc(nextAccount);
      setLocalAccountOverride(persistedAccount);

      if (usernameChanged) {
        migrateUserLocalStorageKeys(oldUsername, cleanNewUsername);
        await cascadeUsernameRename({
          oldUsername,
          newUsername: cleanNewUsername,
          adminSettings,
        });
        await onUsernameChanged?.(cleanNewUsername);
      }

      await logActivity(
        cleanNewUsername,
        'profile_updated',
        usernameChanged
          ? `Updated profile & changed username from "${oldUsername}" to "${cleanNewUsername}" (${profileWeightUnit.toUpperCase()}).`
          : `Updated display name to "${trimmedName}" (${profileWeightUnit.toUpperCase()}).`
      ).catch(() => {});

      const okMsg = usernameChanged
        ? `Profile saved and login username updated to @${cleanNewUsername}!`
        : 'Profile details saved and synchronized!';
      setProfileFeedback({ type: 'success', text: okMsg });
      showProfileToast('success', okMsg);
      setTimeout(() => setProfileFeedback(null), 4000);
    } catch (err: any) {
      const rawErr = err?.message || String(err);
      const errMsg = rawErr.toLowerCase().includes('already exists') ? rawErr : `Failed to save profile: ${rawErr}`;
      setProfileFeedback({ type: 'error', text: errMsg });
      showProfileToast('error', errMsg);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (!oldPasswordInput) {
      setPasswordFeedback({ type: 'error', text: 'Please enter your current (old) password.' });
      return;
    }
    if (!newPasswordInput) {
      setPasswordFeedback({ type: 'error', text: 'Please enter a new password.' });
      return;
    }
    if (newPasswordInput.length < 8) {
      setPasswordFeedback({ type: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setPasswordFeedback({ type: 'error', text: 'New password and Confirm New Password do not match.' });
      return;
    }
    if (oldPasswordInput === newPasswordInput) {
      setPasswordFeedback({ type: 'error', text: 'New password must be different from your current password.' });
      return;
    }

    setIsChangingPassword(true);
    try {
      // The browser must not hash or store the password. The server verifies the current
      // one and writes the new hash with admin credentials, so no password hash has to
      // live in a document the client can read.
      const res = await apiChangePassword(oldPasswordInput, newPasswordInput);
      if (!res.success) {
        setPasswordFeedback({ type: 'error', text: res.error || 'Could not change the password.' });
        return;
      }
      setOldPasswordInput('');
      setNewPasswordInput('');
      setConfirmPasswordInput('');
      await logActivity(currentUser, 'password_changed', `Member "${currentUser}" changed their account password.`).catch(() => {});
      // The password-changed security notice is sent by the server, from the event
      // itself (server/authService securityAlert). The browser does not send it and
      // cannot claim the security category on /api/telegram/send.
      setPasswordFeedback({ type: 'success', text: 'Password updated securely!' });
      setTimeout(() => setPasswordFeedback(null), 5000);
    } catch (err: any) {
      setPasswordFeedback({ type: 'error', text: `Failed to update password: ${err?.message || String(err)}` });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const activeTelegramConfig = useMemo(() => getTelegramConfig(adminSettings), [adminSettings]);

  // Members no longer read the settings document (it holds the bot token and the
  // whitelist with other members' chat ids). publicSettings carries the booleans they
  // need instead, and the server enforces the real allowlist on every send.
  const publicTelegram = ((adminSettings && adminSettings[0]) || {}) as any;
  const isAdminViewer = Boolean(activeTelegramConfig.botToken?.trim());
  const telegramBotReady = isAdminViewer || Boolean(publicTelegram.telegramBotConfigured);
  const telegramEnabledForMembers = isAdminViewer ? activeTelegramConfig.enabled : Boolean(publicTelegram.telegramEnabled);
  const telegramWaterAlertsOn = isAdminViewer ? activeTelegramConfig.notifyWater !== false : publicTelegram.telegramNotifyWater !== false;

  const memberWhitelistStatus = useMemo<'active' | 'paused' | 'not_whitelisted'>(() => {
    const cleanBareHandle = tgUsernameInput.trim().replace(/^@/, '').toLowerCase();
    const cleanChat = tgChatIdInput.trim();
    const cleanUserLower = currentUser.toLowerCase().trim();

    const matchingAuth = (activeTelegramConfig.authorizedUsers || []).filter((u) => {
      const uApp = (u.appUsername || '').trim().toLowerCase();
      const uBare = (u.telegramUsername || '').trim().replace(/^@/, '').toLowerCase();
      const uChat = (u.chatId || '').trim();
      return (
        (uApp && uApp === cleanUserLower) ||
        (cleanBareHandle && uBare === cleanBareHandle) ||
        (cleanChat && uChat === cleanChat)
      );
    });

    if (matchingAuth.some((u) => u.isActive === false)) return 'paused';
    if (matchingAuth.some((u) => u.isActive !== false)) return 'active';

    const inWhitelist =
      Boolean(cleanBareHandle) &&
      (activeTelegramConfig.whitelistedUsernames || []).some(
        (w) => (w || '').trim().replace(/^@/, '').toLowerCase() === cleanBareHandle
      );
    const isPrimaryChat =
      Boolean(cleanChat && activeTelegramConfig.chatId?.trim()) &&
      activeTelegramConfig.chatId!.trim() === cleanChat;

    return inWhitelist || isPrimaryChat ? 'active' : 'not_whitelisted';
  }, [activeTelegramConfig, tgUsernameInput, tgChatIdInput, currentUser]);

  const resolvedMemberChatId = useMemo(() => {
    const fromInput = tgChatIdInput.trim();
    if (fromInput) return fromInput;
    const fromAccount = matchedAccount?.telegramChatId?.trim();
    if (fromAccount) return fromAccount;

    const cleanUserLower = currentUser.toLowerCase().trim();
    const cleanBareHandle = tgUsernameInput.trim().replace(/^@/, '').toLowerCase();
    const matchingAuth = (activeTelegramConfig.authorizedUsers || []).find((u) => {
      if (u.isActive === false || !u.chatId?.trim()) return false;
      const uApp = (u.appUsername || '').trim().toLowerCase();
      const uBare = (u.telegramUsername || '').trim().replace(/^@/, '').toLowerCase();
      return (uApp && uApp === cleanUserLower) || (cleanBareHandle && uBare === cleanBareHandle);
    });
    return matchingAuth?.chatId?.trim() || '';
  }, [tgChatIdInput, matchedAccount?.telegramChatId, activeTelegramConfig.authorizedUsers, currentUser, tgUsernameInput]);

  const hasTelegramUsername = Boolean((matchedAccount?.telegramUsername || '').trim());

  activeTelegramConfigRef.current = activeTelegramConfig;
  memberWhitelistStatusRef.current = memberWhitelistStatus;
  resolvedMemberChatIdRef.current = resolvedMemberChatId;
  hasTelegramUsernameRef.current = hasTelegramUsername;

  useEffect(() => {
    if (!hasTelegramUsername || !waterReminderEnabled) return;
    if (memberWhitelistStatus !== 'active' || !resolvedMemberChatId) return;
    if (!activeTelegramConfig.enabled || activeTelegramConfig.notifyWater === false || !activeTelegramConfig.botToken.trim()) return;

    const intervalMs = Math.max(1, Math.min(1440, waterReminderIntervalMinutes || 30)) * 60 * 1000;
    const timer = window.setInterval(() => {
      dispatchWaterTelegramAlert(false);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    hasTelegramUsername,
    waterReminderEnabled,
    waterReminderIntervalMinutes,
    memberWhitelistStatus,
    resolvedMemberChatId,
    activeTelegramConfig.enabled,
    activeTelegramConfig.notifyWater,
    activeTelegramConfig.botToken,
  ]);

  const handleSaveMemberTelegram = async (e: React.FormEvent) => {
    e.preventDefault();
    setTelegramFeedback(null);
    const cleanHandle = tgUsernameInput.trim()
      ? (tgUsernameInput.trim().startsWith('@') ? tgUsernameInput.trim().toLowerCase() : `@${tgUsernameInput.trim().toLowerCase()}`)
      : '';
    const cleanChatId = tgChatIdInput.trim();

    setIsSavingTelegram(true);
    try {
      const baseAccount = await resolveWritableAccount();
      if (!baseAccount) {
        setTelegramFeedback({ type: 'error', text: 'Account profile is still syncing. Please wait a moment and try again.' });
        return;
      }
      const nextAccount: UserAccount = {
        ...baseAccount,
        telegramUsername: cleanHandle || undefined,
        telegramChatId: cleanChatId || undefined,
        telegramNotificationsEnabled: tgNotificationsEnabled,
      };
      await saveUserAccountDoc(nextAccount);
      setLocalAccountOverride(nextAccount);

      // Update ONLY an existing Admin-approved authorizedUsers entry for this member (never self-whitelist)
      const cleanUserLower = currentUser.toLowerCase().trim();
      const hasExistingEntry = (activeTelegramConfig.authorizedUsers || []).some(
        (u) =>
          (u.appUsername || '').trim().toLowerCase() === cleanUserLower ||
          (cleanHandle && u.telegramUsername.toLowerCase() === cleanHandle)
      );
      if (hasExistingEntry && activeTelegramConfig.botToken) {
        const updatedTgCfg = {
          ...activeTelegramConfig,
          authorizedUsers: (activeTelegramConfig.authorizedUsers || []).map((u) => {
            const matchesThisMember =
              (u.appUsername || '').trim().toLowerCase() === cleanUserLower ||
              (cleanHandle && u.telegramUsername.toLowerCase() === cleanHandle);
            if (!matchesThisMember) return u;
            return {
              ...u,
              chatId: cleanChatId || u.chatId,
              appUsername: u.appUsername || currentUser,
              confirmed: Boolean(cleanChatId || u.chatId),
            };
          }),
        };
        await persistTelegramConfig(updatedTgCfg, async (setting) => {
          await saveAdminSettingDoc(setting);
        }).catch(() => {});
      }

      await logActivity(currentUser, 'telegram_profile_updated', `Updated Telegram settings (${cleanHandle || 'no handle'}${cleanChatId ? `, Chat ID: ${cleanChatId}` : ''}).`).catch(() => {});
      setTelegramFeedback({ type: 'success', text: 'Telegram settings saved!' });
      setTimeout(() => setTelegramFeedback(null), 4000);
    } catch (err: any) {
      setTelegramFeedback({ type: 'error', text: `Failed to save Telegram settings: ${err?.message || String(err)}` });
    } finally {
      setIsSavingTelegram(false);
    }
  };

  const handleAutoDetectTelegramChatId = async () => {
    setTelegramFeedback(null);
    if (!activeTelegramConfig.botToken?.trim()) {
      setTelegramFeedback({ type: 'error', text: 'Bot token is not configured by Admin yet. Ask your coach/admin to set the Telegram Bot Token first.' });
      return;
    }
    const cleanInputHandle = tgUsernameInput.trim().toLowerCase();
    if (!cleanInputHandle) {
      setTelegramFeedback({ type: 'error', text: 'Enter your exact Telegram @username first, then click Auto-Detect.' });
      return;
    }
    setIsDetectingTelegram(true);
    try {
      const detailed = await fetchTelegramChatIdsDetailed(activeTelegramConfig.botToken);
      const candidates = [
        cleanInputHandle.startsWith('@') ? cleanInputHandle : `@${cleanInputHandle}`,
        cleanInputHandle.replace(/^@/, ''),
      ].filter(Boolean);

      let foundChatId = '';
      let foundHandle = '';
      for (const c of candidates) {
        if (detailed.mapped[c]?.chatId) {
          foundChatId = detailed.mapped[c].chatId;
          foundHandle = c.startsWith('@') ? c : `@${c}`;
          break;
        }
      }
      if (!foundChatId && detailed.senders.length > 0) {
        const matchingSender = detailed.senders.find(s =>
          candidates.some(c =>
            s.username?.toLowerCase() === c ||
            s.username?.replace(/^@/, '').toLowerCase() === c
          )
        );
        if (matchingSender) {
          foundChatId = matchingSender.chatId;
          foundHandle = matchingSender.username || foundHandle;
        }
      }

      if (foundChatId) {
        setTgChatIdInput(foundChatId);
        if (foundHandle && !tgUsernameInput.trim()) setTgUsernameInput(foundHandle);
        setTelegramFeedback({ type: 'success', text: `Detected Chat ID ${foundChatId}! Click {t('prof.saveTelegram')} to lock it in.` });
      } else {
        setTelegramFeedback({
          type: 'error',
          text: 'No matching message found yet. Open the Telegram bot, send /start or /confirm, and click Auto-Detect again.',
        });
      }
    } catch (err: any) {
      setTelegramFeedback({ type: 'error', text: `Auto-detect failed: ${err?.message || String(err)}` });
    } finally {
      setIsDetectingTelegram(false);
    }
  };

  const handleSendTestTelegram = async () => {
    setTelegramFeedback(null);
    const token = activeTelegramConfig.botToken?.trim();
    const chatId = tgChatIdInput.trim();
    if (!token) {
      setTelegramFeedback({ type: 'error', text: 'Telegram Bot Token is not configured in Admin Settings yet.' });
      return;
    }
    if (!chatId) {
      setTelegramFeedback({ type: 'error', text: 'Please enter or Auto-Detect your Telegram Chat ID first.' });
      return;
    }
    setIsTestingTelegram(true);
    try {
      const msg =
        `🏋️ <b>{t('ui.profileTest')}</b>\n\n` +
        `Hello <b>${resolvedDisplayName}</b> (@${currentUser})!\n` +
        `Your Telegram notifications are linked and working properly.`;
      const res = await sendDirectTelegramMessage(token, chatId, msg);
      if (res.success) {
        setTelegramFeedback({ type: 'success', text: 'Test alert sent to your Telegram!' });
      } else {
        setTelegramFeedback({ type: 'error', text: res.error || 'Telegram API rejected the message.' });
      }
    } catch (err: any) {
      setTelegramFeedback({ type: 'error', text: err?.message || 'Failed to send test alert.' });
    } finally {
      setIsTestingTelegram(false);
    }
  };

  const handleSaveMember2FA = async (secret: string, backupCodes: string[], code?: string) => {
    // The secret never lands on the account document: the server verifies the code,
    // stores the secret in the protected store, and keeps only the on/off flag here.
    const res = await apiTwoFactorSetup({ enabled: true, secret, backupCodes, code });
    if (!res.success) {
      throw new Error(res.error || 'Could not enable two-factor authentication.');
    }
    const baseAccount = await resolveWritableAccount();
    if (baseAccount) {
      setLocalAccountOverride({
        ...baseAccount,
        twoFactorEnabled: true,
        twoFactorSecret: '',
        twoFactorBackupCodes: [],
        twoFactorBackupCodesRemaining: res.backupCodesRemaining ?? backupCodes.length,
        twoFactorCreatedAt: new Date().toISOString(),
      });
    }
    await logActivity(currentUser, 'security_2fa_enabled', `Member "${currentUser}" enabled 2FA from Profile.`).catch(() => {});
  };

  const handleDisableMember2FA = async () => {
    const res = await apiTwoFactorSetup({ enabled: false });
    if (!res.success) {
      throw new Error(res.error || 'Could not disable two-factor authentication.');
    }
    const baseAccount = await resolveWritableAccount();
    if (baseAccount) {
      setLocalAccountOverride({
        ...baseAccount,
        twoFactorEnabled: false,
        twoFactorSecret: '',
        twoFactorBackupCodes: [],
        twoFactorBackupCodesRemaining: 0,
        twoFactorCreatedAt: '',
      });
    }
    await logActivity(currentUser, 'security_2fa_disabled', `Member "${currentUser}" disabled 2FA from Profile.`).catch(() => {});
  };

  const startModifyWorksheet = (plan: WorkoutPlan) => {
    setEditingExerciseId(null);
    setEditDraft(null);
    setWorksheetImportNotice(null);
    setWorksheetEditPlanId(plan.id);
    setWorksheetDraft({
      title: plan.title || '',
      description: plan.description || '',
      instructions: plan.instructions || '',
      weeks: Math.max(1, plan.weeks || 1),
      defaultWeightUnit: plan.defaultWeightUnit || 'kg',
      sourceFileName: plan.sourceFileName,
      hasRpeColumn: planHasRpeColumn(plan),
      hasRirColumn: planHasRirColumn(plan),
      exercises: (plan.exercises || []).map((ex) => {
        const { setsDisplay, repsDisplay } = getExerciseTargetDisplay(ex);
        return {
          id: ex.id,
          day: ex.day || '',
          name: ex.name || '',
          sets: setsDisplay || '',
          reps: repsDisplay || '',
          targetRpe: ex.targetRpe || '',
          targetRir: ex.targetRir || '',
          notes: ex.notes || '',
          videoUrl: ex.videoUrl || '',
          isSuperset: !!ex.isSuperset,
          supersetGroup: ex.supersetGroup || '',
        };
      }),
    });
  };

  const handleImportSheetIntoWorksheetDraft = async (file: File, plan: WorkoutPlan) => {
    if (!worksheetDraft) return;
    setWorksheetImportNotice('Scanning updated worksheet file...');
    try {
      const detected = await parseSheetFileAllSheets(file);
      const workoutTabs = detected.filter(s => s.suggestedRole === 'workout' && s.exercises.length > 0);
      const fallbackTab = detected.find(s => s.exercises.length > 0);
      const activeTabs = workoutTabs.length > 0 ? workoutTabs : fallbackTab ? [fallbackTab] : [];

      if (activeTabs.length === 0) {
        setWorksheetImportNotice('No exercise rows found in the uploaded file.');
        return;
      }

      // If this workbook splits days across separate tabs AND the target plan corresponds to one specific day tab,
      // match that specific tab; otherwise consolidate ALL workout tabs (including Week 1..N tabs & multi-day tabs).
      const matchingDayTab =
        activeTabs.length > 1
          ? activeTabs.find(
              s =>
                s.name.trim().toLowerCase() === plan.title.trim().toLowerCase() ||
                (plan.sheetName &&
                  !plan.sheetName.includes(',') &&
                  plan.sheetName.toLowerCase().includes(s.name.toLowerCase()) &&
                  !plan.exercises.some(e => e.day && e.day.trim().toLowerCase() !== plan.title.trim().toLowerCase()))
            )
          : undefined;

      const tabsToMerge = matchingDayTab ? [matchingDayTab] : activeTabs;
      const consolidated = consolidateMultiTabWorkoutSheets(
        tabsToMerge.map(t => ({
          name: t.name,
          exercises: t.exercises,
          hasRpeColumn: t.hasRpeColumn,
          hasRirColumn: t.hasRirColumn,
          detectedDataWeeks: t.detectedDataWeeks,
        }))
      );

      let importedExercises = consolidated.exercises;
      const importedDays = Array.from(
        new Set(importedExercises.map(ex => (ex.day || '').trim()).filter(Boolean))
      );

      // If this plan only covers ONE day out of a multi-day sheet, filter to that day; otherwise keep ALL days
      const existingPlanDays = new Set(
        (plan.exercises || []).map(e => normalizeExerciseMatchKey(e.day, false)).filter(Boolean)
      );
      if (importedDays.length > 1 && existingPlanDays.size === 1) {
        const planTitleKey = normalizeExerciseMatchKey(plan.title, false);
        const sheetNameSegments = (plan.sheetName || '')
          .split(/[·,]/)
          .map(seg => normalizeExerciseMatchKey(seg, false))
          .filter(Boolean);
        const matchingDay = importedDays.find(d => {
          const dayKey = normalizeExerciseMatchKey(d, false);
          return (
            Boolean(dayKey) &&
            (dayKey === planTitleKey ||
              existingPlanDays.has(dayKey) ||
              sheetNameSegments.some(seg => seg === dayKey))
          );
        });
        if (matchingDay) {
          const dayFiltered = importedExercises.filter(ex => !ex.day || ex.day === matchingDay);
          if (dayFiltered.length > 0) importedExercises = dayFiltered;
        }
      }

      // Preview matched existing IDs right inside the draft
      const usedExistingIds = new Set<string>();
      const mappedExercises = importedExercises.map((row) => {
        const strictName = normalizeExerciseMatchKey(row.name, false);
        const looseName = normalizeExerciseMatchKey(row.name, true);
        const normDay = normalizeExerciseMatchKey(row.day, false);
        const matched =
          (strictName && normDay
            ? plan.exercises.find(
                e =>
                  !usedExistingIds.has(e.id) &&
                  normalizeExerciseMatchKey(e.name, false) === strictName &&
                  normalizeExerciseMatchKey(e.day, false) === normDay
              )
            : undefined) ||
          (strictName && normDay
            ? plan.exercises.find(e => {
                if (usedExistingIds.has(e.id) || normalizeExerciseMatchKey(e.name, false) !== strictName) return false;
                const exDay = normalizeExerciseMatchKey(e.day, false);
                return exDay !== '' && (exDay.includes(normDay) || normDay.includes(exDay));
              })
            : undefined) ||
          (looseName && normDay
            ? plan.exercises.find(e => {
                if (usedExistingIds.has(e.id) || normalizeExerciseMatchKey(e.name, true) !== looseName) return false;
                const exDay = normalizeExerciseMatchKey(e.day, false);
                return exDay !== '' && (exDay === normDay || exDay.includes(normDay) || normDay.includes(exDay));
              })
            : undefined) ||
          (strictName
            ? plan.exercises.find(e => !usedExistingIds.has(e.id) && normalizeExerciseMatchKey(e.name, false) === strictName)
            : undefined) ||
          (looseName
            ? plan.exercises.find(e => !usedExistingIds.has(e.id) && normalizeExerciseMatchKey(e.name, true) === looseName)
            : undefined);

        if (matched) usedExistingIds.add(matched.id);

        return {
          ...(matched ? { id: matched.id } : {}),
          day: row.day || '',
          name: row.name || '',
          sets: row.sets || '',
          reps: row.reps || '',
          targetRpe: row.rpe || matched?.targetRpe || '',
          targetRir: row.rir || matched?.targetRir || '',
          // A rest cell the app cannot read leaves the exercise with no rest rather than
          // borrowing a number, so the timer falls back to the Profile default.
          ...(parseRestSeconds(row.rest) ? { restSeconds: parseRestSeconds(row.rest) as number } : {}),
          notes: row.notes || '',
          videoUrl: row.video || '',
          isSuperset: !!row.isSuperset,
          supersetGroup: row.supersetGroup || '',
          ...(row.loggedWeight ? { loggedWeight: row.loggedWeight } : {}),
          ...(row.loggedUnit ? { loggedUnit: row.loggedUnit } : {}),
          ...(row.loggedReps ? { loggedReps: row.loggedReps } : {}),
          ...(row.weeklyLogs ? { weeklyLogs: row.weeklyLogs } : {}),
          ...(row.completed !== undefined ? { completed: row.completed } : {}),
        };
      });

      const infoText = detected
        .filter(s => s.suggestedRole === 'instructions' && s.textContent.trim() !== '')
        .map(s => s.textContent.trim())
        .join('\n\n');

      const detectedUnit = tabsToMerge.find(t => t.detectedWeightUnit)?.detectedWeightUnit;
      const prefilledCount = mappedExercises.filter(
        m => m.weeklyLogs || m.loggedWeight || m.loggedReps || m.targetRpe || m.targetRir || m.completed
      ).length;
      const detectedWeekNumbers = new Set<number>();
      mappedExercises.forEach(m => {
        Object.keys(m.weeklyLogs || {}).forEach(k => {
          const n = Number(k);
          if (n >= 1 && n <= 52) detectedWeekNumbers.add(n);
        });
      });
      const weekSummaryList = Array.from(detectedWeekNumbers)
        .sort((a, b) => a - b)
        .map(w => `W${w}`)
        .join(', ');

      setWorksheetDraft((prev) =>
        prev
          ? {
              ...prev,
              weeks: Math.max(prev.weeks, consolidated.highestWeek || 1),
              defaultWeightUnit: detectedUnit || prev.defaultWeightUnit,
              sourceFileName: file.name,
              hasRpeColumn: consolidated.hasRpeColumn,
              hasRirColumn: consolidated.hasRirColumn,
              replaceExistingWeekLogs: prefilledCount > 0 ? true : Boolean(prev.replaceExistingWeekLogs),
              sessions: detected.flatMap(tab => tab.sessions || []),
              sessionWarnings: detected.flatMap(tab => tab.sessionWarnings || []),
              instructions: infoText || prev.instructions,
              exercises: mappedExercises,
            }
          : prev
      );
      const sheetSessions = detected.flatMap(tab => tab.sessions || []);
      const sheetSessionWarnings = detected.flatMap(tab => tab.sessionWarnings || []);
      setWorksheetImportNotice(
        `Loaded ${mappedExercises.length} exercises from "${file.name}" (${usedExistingIds.size} matched${prefilledCount > 0 ? `, ${prefilledCount} rows with training data${weekSummaryList ? ` across ${weekSummaryList}` : ''}` : ''})${sheetSessions.length > 0 ? `, ${sheetSessions.length} session duration row(s) will be restored on save` : ''}. Click Save Worksheet to apply.${sheetSessionWarnings.length > 0 ? ` ${sheetSessionWarnings.join(' ')}` : ''}`
      );
    } catch (err: any) {
      setWorksheetImportNotice(`Failed to read file: ${err?.message || String(err)}`);
    } finally {
      if (worksheetFileInputRef.current) worksheetFileInputRef.current.value = '';
    }
  };

  const saveModifiedWorksheet = async (plan: WorkoutPlan) => {
    if (!worksheetDraft || !isOwnPlan(plan)) return;
    setIsSavingWorksheet(true);
    try {
      const merged = mergeUpdatedWorksheetIntoPlan(plan, {
        title: worksheetDraft.title,
        description: worksheetDraft.description,
        instructions: worksheetDraft.instructions,
        weeks: worksheetDraft.weeks,
        defaultWeightUnit: worksheetDraft.defaultWeightUnit,
        sourceFileName: worksheetDraft.sourceFileName,
        hasRpeColumn: worksheetDraft.hasRpeColumn,
        hasRirColumn: worksheetDraft.hasRirColumn,
        replaceExistingWeekLogs: Boolean(worksheetDraft.replaceExistingWeekLogs),
        sessions: worksheetDraft.sessions,
        exercises: worksheetDraft.exercises.map(row => {
          const split = splitSetsAndReps(row.sets, false);
          return {
            id: row.id,
            day: row.day,
            name: row.name,
            sets: split ? split.sets : row.sets,
            reps: row.reps.trim() || (split ? split.reps : ''),
            targetRpe: row.targetRpe?.trim() || '',
            targetRir: row.targetRir?.trim() || '',
            notes: row.notes,
            videoUrl: row.videoUrl,
            isSuperset: row.isSuperset,
            supersetGroup: row.supersetGroup,
            loggedWeight: row.loggedWeight,
            loggedUnit: row.loggedUnit,
            loggedReps: row.loggedReps,
            weeklyLogs: row.weeklyLogs,
            completed: row.completed,
          };
        }),
      });

      await saveWorkoutPlanDoc(merged);

      // Clear cached drafts for this plan so normalized sets re-sync cleanly while keeping saved logs
      setDraftSets(prev => {
        const next = { ...prev };
        Object.keys(next).forEach(k => {
          if (k.startsWith(`${plan.id}__`)) delete next[k];
        });
        return next;
      });

      setWorksheetEditPlanId(null);
      setWorksheetDraft(null);
      setWorksheetImportNotice(null);
      setSavedNoticeId(`plan_${plan.id}`);
      setTimeout(() => setSavedNoticeId(prev => (prev === `plan_${plan.id}` ? null : prev)), 2500);
    } catch (err: any) {
      setWorksheetImportNotice(`Failed to save worksheet changes: ${err?.message || String(err)}`);
    } finally {
      setIsSavingWorksheet(false);
    }
  };

  const openPlan = (id: string) => {
    setSelectedPlanId(id);
    const targetPlan = myPlans.find((p) => p.id === id);
    const week = lastUsedWeekOf(targetPlan) || 1;
    const next = nextDayOf(targetPlan, week);
    setSelectedWeek(next?.week || week);
    setSelectedDayFilter(next?.day || 'ALL');
    setEditingExerciseId(null);
    setEditDraft(null);
    setInlineVideoExId(null);
    setWorksheetEditPlanId(null);
    setWorksheetDraft(null);
    setWorksheetImportNotice(null);
  };

  const jumpToSearchedExercise = (targetPlanId: string, ex: WorkoutExercise) => {
    const targetPlan = myPlans.find(p => p.id === targetPlanId);
    if (!targetPlan) return;
    const switchingPlan = activePlan?.id !== targetPlanId;
    if (switchingPlan) {
      pendingJumpPlanRef.current = targetPlanId;
      openPlan(targetPlanId);
    } else {
      setEditingExerciseId(null);
      setEditDraft(null);
      setInlineVideoExId(null);
    }
    const targetDays = new Set(
      (targetPlan.exercises || []).map(item => item.day?.trim()).filter(Boolean)
    );
    const targetDay = ex.day?.trim() || '';
    if (targetDays.size > 1 && targetDay) {
      setSelectedDayFilter(targetDay);
    } else {
      setSelectedDayFilter('ALL');
    }

    setExerciseSearchQuery('');
    setOpenExerciseIds(prev => {
      const next = prev.includes(ex.id) ? prev : [...prev, ex.id];
      try { sessionStorage.setItem(openExStorageKey(), JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
    const hKey = `${targetPlanId}__${ex.id}`;
    if (highlightClearTimerRef.current) {
      clearTimeout(highlightClearTimerRef.current);
    }
    setHighlightedExerciseKey(hKey);
    highlightClearTimerRef.current = setTimeout(() => {
      setHighlightedExerciseKey(prev => (prev === hKey ? null : prev));
    }, 2800);

    // Scroll after the target day/plan has actually rendered; retry a few
    // frames instead of trusting one fixed timeout.
    let attempts = 0;
    const scrollToTarget = () => {
      const el = document.getElementById(`exercise-card-${targetPlanId}-${ex.id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (attempts++ < 20) {
        requestAnimationFrame(scrollToTarget);
      }
    };
    requestAnimationFrame(scrollToTarget);
  };

  /* A workout that is not on any plan. It is kept on the device until a save lands, and the writer
     is the only thing that changes when the freeSessions collection exists. */
  const [freeSession, setFreeSession] = useState<FreeSession | null>(null);
  const [freeSessionOpen, setFreeSessionOpen] = useState(false);
  const openFreeSession = () => {
    const draft = currentUser ? readDraft(window.localStorage, currentUser) : null;
    setFreeSession(draft || newSession(getTodayDateKey(), Date.now()));
    setFreeSessionOpen(true);
  };
  const updateFreeSession = (next: FreeSession) => {
    setFreeSession(next);
    if (currentUser) writeDraft(window.localStorage, currentUser, next, Date.now());
  };
  /* The read half: the member's own sessions, read once and refreshed after a landed save. */
  const { sessions: freeSessions, error: freeSessionsError, refresh: refreshFreeSessions } = useFreeSessions(currentUser, loadFreeSessions);
  const freeSessionWriter = React.useMemo<FreeSessionWriter>(() => ({
    save: async (session) => {
      /* The real writer: the freeSessions collection exists, so a save lands on the member's
         own document and the draft is cleared only when it does. */
      const result = await freeSessionWriterFor(currentUser).save(session);
      if (result.ok && currentUser) clearDraft(window.localStorage, currentUser);
      // The list under the card reads the same collection, so it refreshes only when the write
      // reports that it landed.
      refreshAfterSave(result, refreshFreeSessions);
      return result;
    },
  }), [currentUser]);

  const renderWorkoutsWorkspace = (showEmptyState = true, allowModify = true, previewLimit?: number) => {
    if (myPlans.length === 0) {
      if (!showEmptyState) return null;
      return (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              {t('nav.workouts')} ({myPlans.length})
            </h2>
            {allowModify && (
              <button
                onClick={() => setActiveTab('upload')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" /> {t('ui.uploadAction')}
              </button>
            )}
          </div>
          <EmptyPlans onUpload={() => setActiveTab('upload')} />
        </div>
      );
    }

    const plan = activePlan!;
    const completion = planCompletion(plan);
    const weeks = Math.max(1, plan.weeks || 1);
    const planUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
    const doneIds = plan.progress?.[weekKey(selectedWeek - 1)] || [];
    const weekDone = doneIds.length;
    const weekPct = plan.exercises.length > 0 ? Math.round((weekDone / plan.exercises.length) * 100) : 0;
    const showRpe = planHasRpeColumn(plan);
    const trimmedSearchQuery = exerciseSearchQuery.trim().toLowerCase();

    const dayFilteredExercises =
      selectedDayFilter === 'ALL' || activePlanDays.length === 0
        ? plan.exercises
        : plan.exercises.filter(e => e.day?.trim() === selectedDayFilter);

    const visibleExercises = trimmedSearchQuery
      ? dayFilteredExercises.filter(
          e =>
            (e.name || '').toLowerCase().includes(trimmedSearchQuery) ||
            (e.day || '').toLowerCase().includes(trimmedSearchQuery) ||
            (e.notes || '').toLowerCase().includes(trimmedSearchQuery)
        )
      : dayFilteredExercises;

    /* The dashboard shows the day's opening exercises only; the tab shows all
       of them. One list, one toggle, two lengths. */
    const listedExercises = previewLimit ? visibleExercises.slice(0, previewLimit) : visibleExercises;

    return (
      <div className={`space-y-4 tv-workouts tv-workouts-${theme}`}>
        {(theme === 'volt' || theme === 'calm' || theme === 'scoreboard') && (
          <section className={`tv-plan-band tv-plan-band-${theme}`} aria-label={plan.title}>
            <div className="tv-plan-band-copy">
              <span className="tv-plan-band-lbl">{t('sheet.weekN')} <bdi dir="ltr">{selectedWeek}</bdi></span>
              <strong>{plan.title}</strong>
            </div>
            {theme === 'volt' && (
              <>
                <div className="tv-charge" aria-hidden>
                  {Array.from({ length: 12 }).map((_, i) => (
                    <i key={i} className={weekPct >= ((i + 1) / 12) * 100 ? 'is-full' : ''} />
                  ))}
                </div>
                <div className="tv-arena-pct" dir="ltr">{weekPct}<small>%</small></div>
              </>
            )}
            {theme === 'calm' && (
              <div className="tv-ring tv-ring-sm" aria-hidden>
                <svg viewBox="0 0 84 84">
                  <circle className="tv-ring-track" cx="42" cy="42" r="34" />
                  <circle className="tv-ring-fill" cx="42" cy="42" r="34"
                    strokeDasharray={2 * Math.PI * 34}
                    strokeDashoffset={2 * Math.PI * 34 - (weekPct / 100) * 2 * Math.PI * 34} />
                </svg>
                <span dir="ltr">{weekPct}%</span>
              </div>
            )}
            {theme === 'scoreboard' && (
              <div className="tv-score-fig" dir="ltr">
                <strong>{weekDone}</strong><span>/</span><strong>{plan.exercises.length}</strong>
              </div>
            )}
          </section>
        )}
        {/* CHOOSE WORKOUT TITLE PICKER */}
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="rd-bar-label">
              <Dumbbell className="w-3.5 h-3.5" /> {t('sheet.workouts')} <span dir="ltr" className="rd-bar-count">({myPlans.length})</span>
            </h2>
            <div className="flex items-center gap-2">
              <select
                value={plan.id}
                onChange={(e) => openPlan(e.target.value)}
                className="hidden sm:block bg-neutral-950 border border-white/15 rounded-xl px-3 py-1.5 text-xs font-semibold text-white max-w-[220px]"
              >
                {myPlans.map(p => <option key={p.id} value={p.id}>{p.title} ({p.exercises.length} ex)</option>)}
              </select>
              {allowModify && (
                <button
                  onClick={() => setActiveTab('upload')}
                  className="rd-btn rd-btn-sm"
                >
                  <Upload className="w-3.5 h-3.5" /> {t('ui.uploadAction')}
                </button>
              )}
            </div>
          </div>

          <div className="flex gap-2 overflow-x-auto no-scrollbar snap-x -mx-3 px-3 sm:mx-0 sm:px-0 sm:flex-wrap">
            {myPlans.map(p => {
              const sel = p.id === plan.id;
              return (
                <button
                  key={p.id}
                  onClick={() => openPlan(p.id)}
                  className={`rd-chip snap-start shrink-0${sel ? ' is-on' : ''}`}
                >
                  <span className="truncate max-w-[150px]">{p.title}</span>
                  <span className="rd-chip-count" dir="ltr">{p.exercises.length}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* CROSS-PLAN EXERCISE SEARCH BAR */}
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-3 sm:p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={exerciseSearchQuery}
                onChange={(e) => setExerciseSearchQuery(e.target.value)}
                placeholder={t('sheet.searchPlaceholder')}
                className="rd-field w-full h-10 pl-10 pr-9 text-ellipsis"
              />
              {exerciseSearchQuery && (
                <button
                  type="button"
                  onClick={() => setExerciseSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  title={t('ui.clearSearch')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {trimmedSearchQuery && (
              <div className="text-xs font-semibold text-neutral-300 px-2 shrink-0 flex items-center justify-between sm:justify-start gap-2">
                <span>
                  <strong className="text-white">{globalExerciseSearchResults.length}</strong> match{globalExerciseSearchResults.length === 1 ? '' : 'es'} across all plans
                </span>
                <button
                  type="button"
                  onClick={() => setExerciseSearchQuery('')}
                  className="text-red-400 hover:text-red-300 underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          {trimmedSearchQuery && (
            globalExerciseSearchResults.length === 0 ? (
              <div className="text-xs text-neutral-400 bg-neutral-950/60 border border-white/10 rounded-xl px-3 py-2.5">
                No movements matched "<span className="text-white font-semibold">{exerciseSearchQuery.trim()}</span>" across your {myPlans.length} plan{myPlans.length === 1 ? '' : 's'}.
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {globalExerciseSearchResults.slice(0, 30).map((item) => {
                  const target = getExerciseTargetDisplay(item.ex);
                  return (
                    <button
                      key={`${item.planId}-${item.ex.id}`}
                      type="button"
                      onClick={() => jumpToSearchedExercise(item.planId, item.ex)}
                      className="w-full text-left flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-neutral-950/80 hover:bg-red-950/30 border border-white/10 hover:border-red-500/40 transition-colors cursor-pointer group"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-bold text-white truncate">
                            {item.ex.name}
                          </span>
                          <span
                            className={`text-xs font-bold px-2 py-0.5 rounded-md border ${
                              item.isCurrentPlan
                                ? 'bg-red-500/15 text-red-300 border-red-500/30'
                                : 'bg-white/5 text-neutral-300 border-white/10'
                            }`}
                          >
                            {item.planTitle}
                          </span>
                          {item.ex.day?.trim() && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-200 border border-amber-500/30">
                              {item.ex.day.trim()}
                            </span>
                          )}
                        </div>
                        {(target.setsDisplay || target.repsDisplay) && (
                          <div className="text-xs text-neutral-400 mt-0.5">
                            {t('sheet.target')}: {[target.setsDisplay && <span key="s"><bdi dir="ltr">{target.setsDisplay}</bdi> {t('sheet.setsWord')}</span>, target.repsDisplay && <span key="r"><bdi dir="ltr">{target.repsDisplay}</bdi> {t('sheet.repsWord')}</span>].filter(Boolean).map((node, i) => <span key={i}>{i > 0 ? ' × ' : ''}{node}</span>)}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 text-xs font-bold text-red-400 group-hover:text-red-300">
                        Jump →
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          )}
        </div>

        {/* ACTIVE WORKOUT HEADER SUMMARY + WEIGHT UNIT SELECTOR */}
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-white">{plan.title}</h2>
              {plan.description && <p className="text-[13px] text-neutral-400 mt-1">{plan.description}</p>}
              <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-neutral-500">
                <span className="inline-flex items-center gap-1"><Dumbbell className="w-3.5 h-3.5 text-neutral-500" /> <bdi dir="ltr">{plan.exercises.length}</bdi> {t('sheet.exercises')}</span>
                <span className="inline-flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5 text-neutral-500" /> {rtl ? <><bdi dir="ltr">{weeks}</bdi>{' '}{t('sheet.weeks')}</> : <>{`${weeks} week${weeks === 1 ? '' : 's'}`}</>}</span>
                {plan.exercises.some(e => e.isSuperset) && (
                  <span className="inline-flex items-center gap-1 text-fuchsia-300 bg-fuchsia-500/15 border border-fuchsia-400/30 rounded-full px-2 py-0.5 font-semibold text-xs">
                    <Zap className="w-3 h-3" /> {t('sheet.supersets')}
                  </span>
                )}
                {plan.sheetName && (
                  <span className="text-neutral-400 bg-white/5 border border-white/10 rounded-full px-2 py-0.5 font-mono text-xs">
                    {t('sheet.tab')} <bdi dir="ltr">{plan.sheetName}</bdi>
                  </span>
                )}
                {plan.assignedByAdmin && (
                  <span className="text-red-300 bg-red-500/10 border border-red-500/20 rounded-full px-2 py-0.5">{t('sheet.assignedByCoach')}</span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto sm:shrink-0">
              <div className="inline-flex items-center rounded-xl bg-neutral-950 border border-white/15 p-0.5 shrink-0" title={t('ex.defaultUnitTip')}>
                {(['kg', 'lbs'] as WeightUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => changePlanWeightUnit(plan, u)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer ${
                      planUnit === u ? 'bg-white/12 text-white' : 'text-neutral-500 hover:text-white'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>

              {allowModify && (
                <button
                  type="button"
                  onClick={() => {
                    if (worksheetEditPlanId === plan.id) {
                      setWorksheetEditPlanId(null);
                      setWorksheetDraft(null);
                    } else {
                      startModifyWorksheet(plan);
                    }
                  }}
                  className={`rd-btn rd-btn-o rd-btn-sm flex-1 sm:flex-none min-w-0${
                    worksheetEditPlanId === plan.id ? ' is-on' : ''
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                  <span className="whitespace-nowrap sm:hidden">{worksheetEditPlanId === plan.id ? 'Close' : t('ui.modifyAction')}</span>
                  <span className="hidden sm:inline">{worksheetEditPlanId === plan.id ? t('gym.closeEditor') : t('gym.modifyWorksheet')}</span>
                </button>
              )}

              {renderExportControl(plan, 'toolbar', 'toolbar')}

              {allowModify && (
                <button
                  type="button"
                  onClick={() => setPlanToDelete(plan)}
                  aria-label={t('plan.delete')}
                  className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-white/10 text-neutral-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {savedNoticeId === `plan_${plan.id}` && (
            <div className="mt-3 flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Worksheet updated cleanly — all saved weights, reps, weekly history &amp; checkmarks were preserved!</span>
            </div>
          )}

          <div className="mt-4">
            <div className="flex items-center justify-between text-xs text-neutral-400 mb-1">
              <span>{t('sheet.overallProgress')}</span>
              <span className="text-white font-bold tabular-nums">{completion.pct}%</span>
            </div>
            <div className="rd-prog"><i style={{ width: `${completion.pct}%` }} /></div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {openSession ? (
              <SessionFinishControl
                session={openSession}
                now={sessionClock}
                armed={finishArmed}
                onArm={() => setFinishArmed(true)}
                onCancel={() => setFinishArmed(false)}
                onConfirm={() => void finishSession()}
                remainingCount={Math.max(0, (activePlan?.exercises?.length || 0) - ((activePlan?.progress?.[weekKey(selectedWeek - 1)] || []).length))}
                buttonClass="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 px-3 py-2 text-xs font-bold text-white cursor-pointer"
              />
            ) : (
              <button
                type="button"
                onClick={() => void startSession()}
                className="rd-btn rd-btn-sm"
              >
                <Play className="w-3.5 h-3.5" />
                {t('session.start')}
              </button>
            )}
            {lastMinutes !== null && (
              <span className="text-[11px] font-semibold text-neutral-400">
                {`${t('dash.duration')}: `}<bdi dir="ltr">{lastMinutes}</bdi>{' '}{t('session.min')}
              </span>
            )}
          </div>
        </div>

        {/* FULL WORKSHEET MODIFIER PANEL (PRESERVES SAVED DATA — MY WORKOUTS ONLY) */}
        {allowModify && worksheetEditPlanId === plan.id && worksheetDraft && (
          <div className="gym-card rounded-2xl border border-emerald-500/35 bg-neutral-950/90 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  {fill(t('gym.modifyWorksheetTitle'), { plan: plan.title })}
                </h3>
                <p className="text-xs text-emerald-300/90 mt-0.5 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  {t('gym.savedDataProtected')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={worksheetFileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,.txt,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportSheetIntoWorksheetDraft(f, plan);
                  }}
                />
                <button
                  type="button"
                  onClick={() => worksheetFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/40 text-sky-200 text-xs font-bold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Import Updated File (.xlsx/.csv)
                </button>
              </div>
            </div>

            {worksheetImportNotice && (
              <div className="text-xs text-sky-200 bg-sky-950/40 border border-sky-500/30 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span>{worksheetImportNotice}</span>
                {worksheetDraft.exercises.some(m => m.weeklyLogs || m.loggedWeight || m.loggedReps || m.completed) && (
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-200 bg-black/40 border border-amber-400/30 rounded-lg px-2.5 py-1 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={Boolean(worksheetDraft.replaceExistingWeekLogs)}
                      onChange={(e) => setWorksheetDraft({ ...worksheetDraft, replaceExistingWeekLogs: e.target.checked })}
                      className="accent-amber-500 w-3.5 h-3.5 cursor-pointer"
                    />
                    Overwrite existing week logs from file
                  </label>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.workoutTitle')}</span>
                <input
                  value={worksheetDraft.title}
                  onChange={(e) => setWorksheetDraft({ ...worksheetDraft, title: e.target.value })}
                  className="bg-neutral-900 border border-white/15 focus:border-emerald-500/60 rounded-xl px-3 py-2 text-xs text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.weeks')}</span>
                <input
                  type="number"
                  min={1}
                  max={52}
                  value={worksheetDraft.weeks}
                  onChange={(e) => setWorksheetDraft({ ...worksheetDraft, weeks: Math.min(52, Math.max(1, parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 1)) })}
                  className="bg-neutral-900 border border-white/15 focus:border-emerald-500/60 rounded-xl px-3 py-2 text-xs text-white outline-none"
                />
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.defaultWeightUnit')}</span>
                <div className="inline-flex rounded-xl bg-neutral-900 border border-white/15 p-1 w-fit">
                  {(['kg', 'lbs'] as WeightUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setWorksheetDraft({ ...worksheetDraft, defaultWeightUnit: u })}
                      className={`px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer ${
                        worksheetDraft.defaultWeightUnit === u ? 'bg-red-600 text-white' : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">Information &amp; Instructions</span>
                <textarea
                  rows={2}
                  value={worksheetDraft.instructions}
                  onChange={(e) => setWorksheetDraft({ ...worksheetDraft, instructions: e.target.value })}
                  placeholder={t('ph.warmupNotes')}
                  className="bg-neutral-900 border border-white/15 focus:border-emerald-500/60 rounded-xl px-3 py-2 text-xs text-white outline-none resize-y"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.description')}</span>
                <textarea
                  rows={2}
                  value={worksheetDraft.description}
                  onChange={(e) => setWorksheetDraft({ ...worksheetDraft, description: e.target.value })}
                  placeholder={t('ph.focusNotes')}
                  className="bg-neutral-900 border border-white/15 focus:border-emerald-500/60 rounded-xl px-3 py-2 text-xs text-white outline-none resize-y"
                />
              </label>
            </div>

            {/* Editable Worksheet Table */}
            <div className="rounded-xl border border-white/10 bg-black/40 overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[960px]">
                <thead>
                  <tr className="text-xs uppercase tracking-wider text-neutral-500 bg-neutral-900/80">
                    <th className="px-2 py-2 w-32">{t('ex.day')}</th>
                    <th className="px-2 py-2 w-20">{t('ex.type')}</th>
                    <th className="px-2 py-2">{t('ex.exerciseName')}</th>
                    <th className="px-2 py-2 w-20">{t('ex.sets')}</th>
                    <th className="px-2 py-2 w-24">{t('ex.reps')}</th>
                    <th className="px-2 py-2 w-20">RPE</th>
                    <th className="px-2 py-2 w-20">RIR / RIP</th>
                    <th className="px-2 py-2">{t('ex.notes')}</th>
                    <th className="px-2 py-2 w-56">{t('ex.videoUrl')}</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {worksheetDraft.exercises.map((row, rIdx) => (
                    <tr
                      key={row.id || `new-${rIdx}`}
                      className={`border-t border-white/5 ${row.isSuperset ? 'bg-fuchsia-950/25 border-l-4 border-l-fuchsia-400' : ''}`}
                    >
                      <td className="px-1.5 py-1">
                        <input
                          value={row.day}
                          onChange={(e) => {
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = { ...next[rIdx], day: e.target.value };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          placeholder={t('ph.day')}
                          className="w-full bg-neutral-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-amber-200 outline-none"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = { ...next[rIdx], isSuperset: !next[rIdx].isSuperset };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          className={`px-2 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1 cursor-pointer ${
                            row.isSuperset
                              ? 'bg-fuchsia-500/25 border-fuchsia-400/60 text-fuchsia-200'
                              : 'bg-neutral-900 border-white/10 text-neutral-400'
                          }`}
                        >
                          <Zap className="w-3 h-3" /> {row.isSuperset ? (row.supersetGroup || 'SS')  : t('ex.std')}
                        </button>
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          value={row.name}
                          onChange={(e) => {
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = { ...next[rIdx], name: e.target.value };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          className="w-full bg-neutral-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-white outline-none"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          value={row.sets}
                          onChange={(e) => {
                            const val = e.target.value;
                            const sp = splitSetsAndReps(val);
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = sp
                              ? { ...next[rIdx], sets: sp.sets, reps: next[rIdx].reps || sp.reps }
                              : { ...next[rIdx], sets: val };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          placeholder="4"
                          className="w-full bg-neutral-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-white font-mono outline-none"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          value={row.reps}
                          onChange={(e) => {
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = { ...next[rIdx], reps: e.target.value };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          placeholder="5-12"
                          className="w-full bg-neutral-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-white font-mono outline-none"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          value={row.targetRpe || ''}
                          onChange={(e) => {
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = { ...next[rIdx], targetRpe: e.target.value };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          placeholder="8"
                          className="w-full bg-neutral-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-amber-200 font-mono outline-none"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <span
                          title={t('ex.rirReadOnly')}
                          className={`inline-flex items-center justify-center w-full rounded-lg px-2 py-1 text-xs font-mono border ${
                            row.targetRir?.trim()
                              ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                              : 'bg-neutral-900/50 border-white/5 text-neutral-600'
                          }`}
                        >
                          {row.targetRir?.trim() || '—'}
                        </span>
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          value={row.notes}
                          dir="auto"
                          onChange={(e) => {
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = { ...next[rIdx], notes: e.target.value };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          className="w-full bg-neutral-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-neutral-300 outline-none"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          value={row.videoUrl}
                          onChange={(e) => {
                            const next = [...worksheetDraft.exercises];
                            next[rIdx] = { ...next[rIdx], videoUrl: e.target.value };
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          placeholder="https://youtube.com/..."
                          className="w-full bg-neutral-900 border border-white/10 rounded-lg px-2 py-1 text-xs font-mono text-sky-300 outline-none"
                        />
                      </td>
                      <td className="px-1 py-1 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            const next = worksheetDraft.exercises.filter((_, i) => i !== rIdx);
                            setWorksheetDraft({ ...worksheetDraft, exercises: next });
                          }}
                          className="p-1.5 text-neutral-500 hover:text-red-400 rounded-lg hover:bg-red-500/10 cursor-pointer"
                          title={t('ex.removeExercise')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  setWorksheetDraft({
                    ...worksheetDraft,
                    exercises: [
                      ...worksheetDraft.exercises,
                      {
                        day: activePlanDays[0] || '',
                        name: '',
                        sets: '3',
                        reps: '8-12',
                        targetRpe: '',
                        targetRir: '',
                        notes: '',
                        videoUrl: '',
                        isSuperset: false,
                        supersetGroup: '',
                      },
                    ],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-neutral-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Exercise Row
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setWorksheetEditPlanId(null);
                    setWorksheetDraft(null);
                    setWorksheetImportNotice(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-neutral-800 text-neutral-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingWorksheet}
                  onClick={() => saveModifiedWorksheet(plan)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold shadow cursor-pointer"
                >
                  {isSavingWorksheet ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Save Worksheet (Keep Saved Data)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* INFORMATION & INSTRUCTIONS CARD */}
        {plan.instructions && plan.instructions.trim() !== '' && (
          <div className="rounded-2xl border border-sky-500/30 bg-sky-950/15 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowInstructions(v => !v)}
              className="w-full min-h-11 px-4 py-3 flex items-center justify-between text-left hover:bg-sky-500/5 transition-colors cursor-pointer"
            >
              <div className={`flex items-center gap-2 text-xs font-bold text-sky-300 ${rtl ? '' : 'uppercase tracking-wider'}`}>
                <FileText className="w-4 h-4 text-sky-400" />
                <span>{t('sheet.instructions')}</span>
              </div>
              {showInstructions ? <ChevronUp className="w-4 h-4 text-sky-400" /> : <ChevronDown className="w-4 h-4 text-sky-400" />}
            </button>
            {showInstructions && (
              <div className="px-4 pb-4 pt-1 border-t border-sky-500/20 text-xs text-sky-100/90 whitespace-pre-wrap leading-relaxed">
                {plan.instructions}
              </div>
            )}
          </div>
        )}

        {/* Week and day chips: a completed week takes the green outline with a
            check, the current week and the chosen day take the accent fill. */}
        <div className="space-y-3">
          {weeks > 1 && (
            <div className="rd-chips">
              <span className="rd-chips-label">{t('sheet.weekLabel')}</span>
              {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => {
                const wkDone = (plan.progress?.[weekKey(w - 1)] || []).length;
                const complete = plan.exercises.length > 0 && wkDone === plan.exercises.length;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setSelectedWeek(w)}
                    aria-pressed={selectedWeek === w}
                    className={`rd-chip${selectedWeek === w ? ' is-on' : complete ? ' is-ok' : ''}`}
                  >
                    {t('sheet.weekN')} <bdi dir="ltr">{w}</bdi>
                    {complete && <Check className="w-3.5 h-3.5" />}
                  </button>
                );
              })}
            </div>
          )}

          {activePlanDays.length > 1 && (
            <div className="rd-chips">
              <span className="rd-chips-label">{t('sheet.dayLabel')}</span>
              <button
                type="button"
                onClick={() => setSelectedDayFilter('ALL')}
                aria-pressed={selectedDayFilter === 'ALL'}
                className={`rd-chip${selectedDayFilter === 'ALL' ? ' is-on' : ''}`}
              >
                {t('sheet.allDays')} (<bdi dir="ltr">{plan.exercises.length}</bdi>)
              </button>
              {activePlanDays.map(dayName => {
                const count = plan.exercises.filter(e => e.day?.trim() === dayName).length;
                return (
                  <button
                    key={dayName}
                    type="button"
                    onClick={() => setSelectedDayFilter(dayName)}
                    aria-pressed={selectedDayFilter === dayName}
                    className={`rd-chip${selectedDayFilter === dayName ? ' is-on' : ''}`}
                  >
                    {dayName} (<bdi dir="ltr">{count}</bdi>)
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Week progress */}
        <div>
          <div className="rd-line-meta">
            <span>
              {t('sheet.weekN')} <bdi dir="ltr">{selectedWeek}</bdi> · <bdi dir="ltr">{weekDone}/{plan.exercises.length}</bdi> {t('dash.done')}
            </span>
            <span className="rd-fig" dir="ltr">{weekPct}%</span>
          </div>
          <div className="rd-prog"><i style={{ width: `${weekPct}%` }} /></div>
        </div>

        {/* WARM-UP SECTION (TOP OF WORKOUT PLAN — SEPARATE WARM-UP SETS) */}
        {(() => {
          const warmupList = plan.warmupExercises || [];
          const wKey = weekKey(selectedWeek - 1);
          const warmupDoneCount = warmupList.filter(wu => Boolean(plan.warmupLogs?.[wKey]?.[wu.id]?.completed)).length;

          return (
            <div className="rounded-2xl border border-white/10 bg-neutral-900/70 overflow-hidden">
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowWarmupSection(v => !v)}
                  className="flex items-center gap-2 text-left cursor-pointer min-w-0"
                >
                  <Flame className="w-4 h-4 text-neutral-400 shrink-0" />
                  <span className={`text-xs font-bold text-white ${rtl ? '' : 'uppercase tracking-wider'}`}>
                    {t('sheet.warmup')} (<bdi dir="ltr">{warmupList.length}</bdi>)
                  </span>
                  {warmupList.length > 0 && (
                    <span className="text-xs tabular-nums text-neutral-400">
                      <bdi dir="ltr">{warmupDoneCount}/{warmupList.length}</bdi> {t('sheet.doneWord')} · {t('sheet.weekN')} <bdi dir="ltr">{selectedWeek}</bdi>
                    </span>
                  )}
                  {showWarmupSection ? (
                    <ChevronUp className="w-4 h-4 text-neutral-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-neutral-500" />
                  )}
                </button>

                {allowModify && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowWarmupSection(true);
                      setShowAddWarmupForm(v => !v);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-neutral-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t('sheet.addWarmup')}
                  </button>
                )}
              </div>

              {showWarmupSection && (
                <div className="px-4 pb-4 pt-2 border-t border-white/10 space-y-3">
                  {allowModify && showAddWarmupForm && (
                    <div className="gym-card rounded-xl border border-amber-500/30 bg-neutral-950/80 p-3 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <label className="flex flex-col gap-1 sm:col-span-5">
                          <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.warmupDrill')}</span>
                          <input
                            value={newWarmupDraft.name}
                            onChange={(e) => setNewWarmupDraft({ ...newWarmupDraft, name: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddWarmupExercise(plan);
                              }
                            }}
                            placeholder={t('ph.warmupExample')}
                            className="bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                          />
                        </label>

                        <div className="flex flex-col gap-1 sm:col-span-3">
                          <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.minutes')}</span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              max="120"
                              value={newWarmupDraft.minutes}
                              onChange={(e) => setNewWarmupDraft({ ...newWarmupDraft, minutes: e.target.value })}
                              placeholder="5"
                              aria-label={t('ar.warmupMinutes')}
                              className="w-full min-w-0 bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono tabular-nums outline-none"
                            />
                            {['3', '5', '10'].map(preset => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setNewWarmupDraft(prev => ({ ...prev, minutes: preset }))}
                                className={`h-7 px-1.5 rounded text-xs font-mono font-bold border cursor-pointer shrink-0 ${
                                  newWarmupDraft.minutes === preset
                                    ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                                    : 'bg-neutral-900 border-white/10 text-neutral-400 hover:text-white'
                                }`}
                              >
                                {preset}m
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-col gap-1 sm:col-span-2">
                          <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.targetSets')}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const cur = parseInt(newWarmupDraft.targetSets || '2', 10) || 2;
                                setNewWarmupDraft(prev => ({ ...prev, targetSets: String(Math.max(1, cur - 1)) }));
                              }}
                              aria-label={t('ar.warmupDec')}
                              className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer shrink-0"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              max="10"
                              value={newWarmupDraft.targetSets}
                              onChange={(e) => setNewWarmupDraft({ ...newWarmupDraft, targetSets: e.target.value })}
                              aria-label={t('ar.warmupSets')}
                              className="w-full min-w-0 text-center bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg px-1.5 py-1.5 text-xs text-white font-mono tabular-nums outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const cur = parseInt(newWarmupDraft.targetSets || '2', 10) || 2;
                                setNewWarmupDraft(prev => ({ ...prev, targetSets: String(Math.min(10, cur + 1)) }));
                              }}
                              aria-label={t('ar.warmupInc')}
                              className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <label className="flex flex-col gap-1 sm:col-span-2">
                          <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.repsPace')}</span>
                          <input
                            value={newWarmupDraft.target}
                            onChange={(e) => setNewWarmupDraft({ ...newWarmupDraft, target: e.target.value })}
                            placeholder={t('ph.reps')}
                            className="bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                          />
                        </label>
                      </div>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('gym.warmupCue')}</span>
                        <input
                          value={newWarmupDraft.notes}
                          onChange={(e) => setNewWarmupDraft({ ...newWarmupDraft, notes: e.target.value })}
                          placeholder={t('ph.warmupTempo')}
                          className="bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg px-3 py-1.5 text-xs text-neutral-200 outline-none"
                        />
                      </label>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddWarmupForm(false);
                            setNewWarmupDraft({ name: '', minutes: '5', targetSets: '2', target: '', notes: '' });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-neutral-800 text-neutral-300 text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!newWarmupDraft.name.trim()}
                          onClick={() => handleAddWarmupExercise(plan)}
                          className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-black text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" /> Save Warm-up
                        </button>
                      </div>
                    </div>
                  )}

                  {warmupList.length === 0 ? (
                    <p className="rd-note">
                      {t('sheet.noWarmup')}
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {warmupList.map((wu, wuIdx) => {
                        const wuEntry = plan.warmupLogs?.[wKey]?.[wu.id];
                        const wuDone = Boolean(wuEntry?.completed);
                        const wuSetEntries = getWarmupSetEntries(plan, selectedWeek, wu);
                        const isWuSavedRecently = savedNoticeId === `wu_saved_${wu.id}`;
                        const isEditingWu = editingWarmupId === wu.id && editWarmupDraft !== null;
                        const activeTimer = warmupTimer?.wuId === wu.id ? warmupTimer : null;
                        const configuredMins = parseFloat((wu.minutes || '').trim());
                        const hasMinutes = Number.isFinite(configuredMins) && configuredMins > 0;
                        const targetSetsNum = wu.targetSets?.trim()
                          ? parseSetsCount(wu.targetSets.trim())
                          : null;

                        return (
                          <div
                            key={wu.id}
                            className={`gym-card rounded-xl border p-3 space-y-2.5 transition-colors ${
                              wuDone
                                ? 'border-amber-400/50 bg-amber-950/25'
                                : 'border-white/10 bg-neutral-900/75'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => toggleWarmupCompleted(plan, selectedWeek, wu)}
                                  className="mt-0.5 text-amber-400 shrink-0 hover:scale-110 transition-transform cursor-pointer"
                                  title={wuDone ? 'Mark warm-up incomplete' : 'Mark warm-up done'}
                                >
                                  {wuDone ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5 text-neutral-600" />}
                                </button>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <span className="text-xs font-mono text-amber-400/80">W#{wuIdx + 1}</span>
                                    <span className={`text-sm font-bold ${wuDone ? 'line-through opacity-75' : 'text-white'}`}>
                                      {wu.name}
                                    </span>
                                    {(hasMinutes || targetSetsNum || wu.target) && (
                                      <span className="text-xs font-mono tabular-nums text-amber-200/90 inline-flex items-center gap-1.5">
                                        {hasMinutes && (
                                          <span className="inline-flex items-center gap-1">
                                            <Clock className="w-3 h-3 text-amber-400" />
                                            {wu.minutes} min
                                          </span>
                                        )}
                                        {hasMinutes && (targetSetsNum || wu.target) && <span aria-hidden="true">·</span>}
                                        {targetSetsNum && <span>{targetSetsNum} sets</span>}
                                        {targetSetsNum && wu.target && <span aria-hidden="true">·</span>}
                                        {wu.target && <span>{wu.target}</span>}
                                      </span>
                                    )}
                                    {isWuSavedRecently && (
                                      <span className="text-xs font-mono text-emerald-300 inline-flex items-center gap-1">
                                        <Check className="w-3 h-3" /> Saved
                                      </span>
                                    )}
                                  </div>
                                  {wu.notes && !isEditingWu && (
                                    <p className="text-xs text-neutral-400 mt-0.5" dir="auto">{wu.notes}</p>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {hasMinutes && (
                                  <div className="inline-flex items-center gap-1 mr-1">
                                    <button
                                      type="button"
                                      onClick={() => startOrToggleWarmupTimer(wu)}
                                      className={`h-7 px-2 rounded-lg border text-xs font-mono tabular-nums font-bold inline-flex items-center gap-1 cursor-pointer ${
                                        activeTimer?.finished
                                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                          : activeTimer?.running
                                          ? 'bg-amber-500/25 border-amber-400/60 text-amber-100'
                                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-amber-200'
                                      }`}
                                      title={activeTimer?.running ? 'Pause warm-up timer' : 'Start warm-up timer'}
                                    >
                                      {activeTimer?.running ? <Pause className="w-3 h-3" /> : <Timer className="w-3 h-3" />}
                                      {activeTimer
                                        ? activeTimer.finished
                                          ? 'Done!'
                                          : formatTimerClock(activeTimer.remainingSec)
                                        : formatTimerClock(Math.round(configuredMins * 60))}
                                    </button>
                                    {activeTimer && (
                                      <button
                                        type="button"
                                        onClick={() => resetWarmupTimer(wu)}
                                        aria-label={t('ar.warmupReset')}
                                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
                                        title={t('ar.warmupReset')}
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                )}
                                {allowModify && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => (isEditingWu ? setEditingWarmupId(null) : startEditWarmup(wu))}
                                      aria-label={`Edit warm-up ${wu.name}`}
                                      className="p-1.5 text-neutral-400 hover:text-amber-300 rounded-lg hover:bg-white/5 cursor-pointer"
                                      title={t('ar.warmupEdit')}
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteWarmupExercise(plan, wu.id)}
                                      aria-label={`Remove warm-up ${wu.name}`}
                                      className="p-1.5 text-neutral-500 hover:text-red-400 rounded-lg hover:bg-red-500/10 cursor-pointer"
                                      title={t('ar.warmupRemove')}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {allowModify && isEditingWu && editWarmupDraft && (
                              <div className="gym-card rounded-xl border border-amber-500/30 bg-black/50 p-3 space-y-2 text-xs">
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                  <label className="flex flex-col gap-1 sm:col-span-5">
                                    <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.warmup')}</span>
                                    <input
                                      value={editWarmupDraft.name}
                                      onChange={(e) => setEditWarmupDraft({ ...editWarmupDraft, name: e.target.value })}
                                      className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white outline-none"
                                    />
                                  </label>
                                  <label className="flex flex-col gap-1 sm:col-span-2">
                                    <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.minutes')}</span>
                                    <input
                                      type="number"
                                      min="0"
                                      max="120"
                                      value={editWarmupDraft.minutes}
                                      onChange={(e) => setEditWarmupDraft({ ...editWarmupDraft, minutes: e.target.value })}
                                      placeholder="5"
                                      className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white font-mono tabular-nums outline-none"
                                    />
                                  </label>
                                  <label className="flex flex-col gap-1 sm:col-span-2">
                                    <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.targetSets')}</span>
                                    <input
                                      type="number"
                                      min="1"
                                      max="10"
                                      value={editWarmupDraft.targetSets}
                                      onChange={(e) => setEditWarmupDraft({ ...editWarmupDraft, targetSets: e.target.value })}
                                      placeholder="2"
                                      className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white font-mono tabular-nums outline-none"
                                    />
                                  </label>
                                  <label className="flex flex-col gap-1 sm:col-span-3">
                                    <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.repsPace')}</span>
                                    <input
                                      value={editWarmupDraft.target}
                                      onChange={(e) => setEditWarmupDraft({ ...editWarmupDraft, target: e.target.value })}
                                      placeholder={t('ph.reps')}
                                      className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white font-mono outline-none"
                                    />
                                  </label>
                                  <label className="flex flex-col gap-1 sm:col-span-12">
                                    <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.notes')}</span>
                                    <input
                                      value={editWarmupDraft.notes}
                                      onChange={(e) => setEditWarmupDraft({ ...editWarmupDraft, notes: e.target.value })}
                                      className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-neutral-200 outline-none"
                                    />
                                  </label>
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => { setEditingWarmupId(null); setEditWarmupDraft(null); }}
                                    className="px-3 py-1 rounded-lg bg-neutral-800 text-neutral-300 text-xs font-semibold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => saveEditWarmup(plan, wu)}
                                    className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" /> Save Warm-up
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Warm-up separate set logging rows */}
                            <div className="rounded-lg border border-white/10 bg-neutral-950/70 p-2.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold uppercase tracking-wider text-amber-300/90 font-mono tabular-nums">
                                  {t('gym.warmupSets')} ({wuSetEntries.length}{targetSetsNum ? ` / ${t('gym.target')} ${targetSetsNum}` : ''})
                                </span>
                                <div className="flex items-center gap-1">
                                  {allowModify && worksheetEditPlanId === plan.id && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => adjustWarmupSetCount(plan, selectedWeek, wu, -1)}
                                        disabled={wuSetEntries.length <= 1}
                                        aria-label={t('ar.warmupRemove')}
                                        className="h-7 w-7 inline-flex items-center justify-center rounded-md bg-white/5 hover:bg-white/10 disabled:opacity-30 text-neutral-300 cursor-pointer"
                                      >
                                        <Minus className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => adjustWarmupSetCount(plan, selectedWeek, wu, 1)}
                                        aria-label={t('ar.warmupAdd')}
                                        className="h-7 w-7 inline-flex items-center justify-center rounded-md bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => saveWarmupSets(plan, selectedWeek, wu)}
                                    className="h-7 px-2 rounded-md bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/35 text-amber-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Check className="w-3 h-3" /> Save
                                  </button>
                                </div>
                              </div>

                              {/* Auto-fit like the working sets: labels and every row
                                  carry the same fluid template themselves. No subgrid:
                                  browsers without it drop the template entirely and
                                  the row stacks vertically (seen live 2026-12-28). */}
                              <div className="flex flex-col gap-y-1.5">
                              <div
                                className={`grid ${
                                  showRpe
                                    ? 'grid-cols-[auto_minmax(0,1.5fr)_minmax(4ch,0.8fr)_minmax(4ch,0.7fr)]'
                                    : 'grid-cols-[auto_minmax(0,1.5fr)_minmax(4ch,0.9fr)]'
                                } gap-x-1.5 sm:gap-x-2 sm:hidden text-xs uppercase tracking-wider text-neutral-500 font-mono px-0.5`}
                              >
                                <span className="text-center">{t('ex.set')}</span><span>{t('ex.weight')}</span><span>{t('ex.reps')}</span>{showRpe && <span>RPE</span>}
                              </div>

                              <>
                                {wuSetEntries.map((sRow, sIdx) => {
                                  const sUnit: WeightUnit = sRow.unit || planUnit;
                                  return (
                                    <div
                                      key={sIdx}
                                      className={`grid ${
                                        showRpe
                                          ? 'grid-cols-[auto_minmax(0,1.5fr)_minmax(4ch,0.8fr)_minmax(4ch,0.7fr)]'
                                          : 'grid-cols-[auto_minmax(0,1.5fr)_minmax(4ch,0.9fr)]'
                                      } gap-x-1.5 sm:gap-x-2 items-center`}
                                    >
                                      <span className="h-10 sm:h-auto px-2.5 sm:px-3 whitespace-nowrap flex items-center justify-center text-xs font-mono font-bold text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg sm:py-1">
                                        <span className="sm:hidden">W{sIdx + 1}</span>
                                        <span className="hidden sm:inline">{t('sheet.set')} <bdi dir="ltr">{sIdx + 1}</bdi></span>
                                      </span>
                                      <div className="relative flex items-center min-w-0">
                                        <span className="hidden sm:block absolute left-2 text-xs uppercase font-mono text-neutral-500 pointer-events-none">Wt</span>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={sRow.weight}
                                          onChange={(e) => updateWarmupSetField(plan, selectedWeek, wu, sIdx, 'weight', e.target.value)}
                                          onBlur={() => saveWarmupSets(plan, selectedWeek, wu)}
                                          placeholder="0"
                                          aria-label={`${t('gym.warmup')} ${wu.name} ${t('gym.set')} ${sIdx + 1} ${t('gym.weight')} (${sUnit})`}
                                          className="w-full min-w-0 h-10 sm:h-auto bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg pl-2.5 pr-10 sm:pl-7 sm:pr-10 sm:py-1 text-sm sm:text-xs text-white font-mono font-semibold outline-none rd-set-input"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => updateWarmupSetField(plan, selectedWeek, wu, sIdx, 'unit', sUnit === 'kg' ? 'lbs' : 'kg')}
                                          aria-label={t('ar.warmupUnit')}
                                          className="rd-unit-btn absolute right-1 h-7 sm:h-auto px-1 sm:py-0.5 rounded bg-white/10 text-xs font-bold uppercase text-neutral-200 cursor-pointer"
                                        >
                                          {sUnit}
                                        </button>
                                      </div>
                                      <label className="relative flex items-center min-w-0">
                                        <span className="hidden sm:block absolute left-2 text-xs uppercase font-mono text-neutral-500 pointer-events-none">{t('ex.reps')}</span>
                                        <input
                                          type="text"
                                          inputMode="numeric"
                                          value={sRow.reps}
                                          onChange={(e) => updateWarmupSetField(plan, selectedWeek, wu, sIdx, 'reps', e.target.value)}
                                          onBlur={() => saveWarmupSets(plan, selectedWeek, wu)}
                                          placeholder="0"
                                          aria-label={`${t('gym.warmup')} ${wu.name} ${t('gym.set')} ${sIdx + 1} ${t('gym.reps')}`}
                                          className="w-full min-w-0 h-10 sm:h-auto bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg px-2.5 sm:pl-9 sm:pr-2 sm:py-1 text-sm sm:text-xs text-white font-mono font-semibold outline-none rd-set-input"
                                        />
                                      </label>
                                      {showRpe && (
                                        <label className="relative flex items-center min-w-0">
                                          <span className="hidden sm:block absolute left-2 text-xs uppercase font-mono text-neutral-500 pointer-events-none">RPE</span>
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            value={sRow.rpe || ''}
                                            onChange={(e) => updateWarmupSetField(plan, selectedWeek, wu, sIdx, 'rpe', e.target.value)}
                                            onBlur={() => saveWarmupSets(plan, selectedWeek, wu)}
                                            placeholder="-"
                                            aria-label={`${t('gym.warmup')} ${wu.name} ${t('gym.set')} ${sIdx + 1} RPE`}
                                            className="w-full min-w-0 h-10 sm:h-auto bg-neutral-900 border border-white/15 focus:border-amber-500/60 rounded-lg px-2.5 sm:pl-8 sm:pr-2 sm:py-1 text-sm sm:text-xs text-white font-mono font-semibold outline-none rd-set-input"
                                          />
                                        </label>
                                      )}
                                    </div>
                                  );
                                })}
                              </>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* REST TIMER: FLOATING ICON + DOCK (countdown and stopwatch) */}
        {/* Floating: rides above the keyboard (--kb-inset) instead of hiding behind it, and the
            focused field is kept clear of it while the keyboard is open. */}
        <button
          type="button"
          onClick={() => setRestTimerDockOpen(v => !v)}
          aria-expanded={restTimerDockOpen}
          aria-label={restTimerDockOpen ? t('gym.restTimerClose') : t('gym.restTimerOpen')}
          data-kb-occluder="bottom-keyboard"
          style={{ bottom: 'calc(5rem + var(--kb-inset, 0px))' }}
          className={`fixed bottom-20 end-4 z-40 h-12 rounded-full border shadow-xl inline-flex items-center justify-center cursor-pointer transition-colors ${
            stopwatch.running && restTimerMode === 'stopwatch' ? 'w-auto min-w-12 px-2.5' : 'w-12'
          } ${
            setRestTimer?.running || stopwatch.running
              ? 'bg-[var(--ac)] text-[var(--on)] border-transparent'
              : 'bg-neutral-900 text-neutral-300 border-white/15 hover:bg-neutral-800'
          }`}
        >
          {setRestTimer && !setRestTimer.finished && restTimerMode === 'countdown' ? (
            <span className="text-xs font-mono font-black tabular-nums">{setRestTimer.remainingSec}</span>
          ) : stopwatch.running && restTimerMode === 'stopwatch' ? (
            <span className="text-[10px] font-mono font-black tabular-nums">{formatStopwatch(stopwatchElapsedMs)}</span>
          ) : (
            <Timer className="w-5 h-5" />
          )}
        </button>

        {restTimerDockOpen && (
        <div
          style={{ bottom: 'calc(9rem + var(--kb-inset, 0px))' }}
          className="fixed inset-x-3 bottom-36 z-40 max-h-[70vh] overflow-y-auto rounded-2xl border border-amber-500/30 bg-neutral-950/97 backdrop-blur p-3 space-y-2.5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRestTimerMode('countdown')}
                className={`h-8 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                  restTimerMode === 'countdown'
                    ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                    : 'bg-neutral-900 border-white/10 text-neutral-400'
                }`}
              >
                Countdown
              </button>
              <button
                type="button"
                onClick={() => setRestTimerMode('stopwatch')}
                className={`h-8 px-3 rounded-lg text-xs font-bold border cursor-pointer ${
                  restTimerMode === 'stopwatch'
                    ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                    : 'bg-neutral-900 border-white/10 text-neutral-400'
                }`}
              >
                Stopwatch
              </button>
            </div>
            <button
              type="button"
              onClick={() => setRestTimerDockOpen(false)}
              aria-label={t('ar.dismissRest')}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {restTimerMode === 'stopwatch' && (
            <div className="rounded-xl border border-white/10 bg-neutral-900/75 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-2xl font-black font-mono tabular-nums text-amber-200">
                {formatStopwatch(stopwatchElapsedMs)}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (stopwatch.running) {
                      setStopwatch(prev => ({
                        running: false,
                        startedAt: null,
                        elapsedMs: prev.startedAt ? Date.now() - prev.startedAt + prev.elapsedMs : prev.elapsedMs,
                      }));
                    } else {
                      setStopwatch(prev => ({ running: true, startedAt: Date.now(), elapsedMs: prev.elapsedMs }));
                    }
                  }}
                  className="h-9 px-3 rounded-lg bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/50 text-amber-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {stopwatch.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {stopwatch.running ? 'Pause' : stopwatchElapsedMs > 0 ? 'Resume' : 'Start'}
                </button>
                <button
                  type="button"
                  onClick={() => setStopwatch({ running: false, startedAt: null, elapsedMs: 0 })}
                  aria-label={t('ar.resetStopwatch')}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <div className={restTimerMode === 'countdown' ? '' : 'hidden'}>
        <div className="rounded-xl border border-white/10 bg-neutral-900/75 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-wider font-bold text-neutral-300">
              <Timer className="w-3.5 h-3.5 text-amber-400" />
              Rest Timer
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {REST_TIMER_PRESETS.map(sec => {
                const activePreset = defaultRestSeconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => updateDefaultRestSeconds(sec)}
                    className={`h-11 sm:h-7 px-2.5 sm:px-2 rounded-lg text-xs font-mono tabular-nums font-bold border transition-all cursor-pointer ${
                      activePreset
                        ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                        : 'bg-neutral-950 border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
              <div className="flex items-center gap-1 ml-1">
                <input
                  type="number"
                  min={10}
                  max={600}
                  step={1}
                  value={customRestInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setCustomRestInput(raw);
                    const n = parseInt(raw, 10);
                    if (Number.isFinite(n) && n >= 10 && n <= 600) {
                      setDefaultRestSeconds(n);
                      saveStoredRestSeconds(currentUser, n);
                    }
                  }}
                  onBlur={() => {
                    const n = parseInt(customRestInput, 10);
                    if (!Number.isFinite(n) || n < 10) {
                      updateDefaultRestSeconds(defaultRestSeconds);
                    } else {
                      updateDefaultRestSeconds(n);
                    }
                  }}
                  aria-label={t('ar.customRest')}
                  className="w-16 sm:w-14 h-11 sm:h-7 bg-neutral-950 border border-white/15 focus:border-amber-500/70 rounded-lg px-1.5 text-xs font-mono tabular-nums text-amber-200 text-center outline-none"
                />
                <span className="text-xs font-mono text-neutral-500">{t('ex.sec')}</span>
              </div>

              {/* Sound Variety Selector + Preview */}
              <div className="flex items-center gap-1 ml-1">
                <Volume2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <select
                  value={restSound}
                  onChange={(e) => {
                    const nextSound = e.target.value as RestSoundType;
                    updateRestSound(nextSound);
                    playRestFinishedChime(nextSound);
                  }}
                  aria-label={t('ar.restSound')}
                  className="h-11 sm:h-7 bg-neutral-950 border border-white/15 focus:border-amber-500/70 rounded-lg px-2 text-xs text-neutral-200 outline-none cursor-pointer"
                >
                  {REST_SOUND_OPTIONS.map(opt => (
                    <option key={opt.id} value={opt.id}>{t(opt.labelKey)}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => playRestFinishedChime(restSound)}
                  className="h-11 sm:h-7 px-3 sm:px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
                  title={t('ar.previewSound')}
                >
                  Test
                </button>
              </div>
            </div>
          </div>

          {setRestTimer && (
            <div className="flex flex-wrap items-center gap-2 bg-black/50 border border-amber-500/35 rounded-xl px-2.5 py-1">
              <span className="text-xs text-neutral-300 truncate max-w-[170px]">
                {setRestTimer.exerciseName} · S{setRestTimer.setNumber}
              </span>
              <span
                className={`text-xs font-mono tabular-nums font-black ${
                  setRestTimer.finished
                    ? 'text-emerald-300'
                    : setRestTimer.running
                    ? 'text-amber-300'
                    : 'text-neutral-300'
                }`}
              >
                {setRestTimer.finished ? 'READY' : formatTimerClock(setRestTimer.remainingSec)}
              </span>
              <button
                type="button"
                onClick={() => addSecondsToActiveRestTimer(15)}
                className="h-6 px-1.5 rounded bg-white/10 hover:bg-white/20 text-xs font-mono text-neutral-200 cursor-pointer"
                title={t('ar.add15')}
              >
                +15s
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetEx =
                    plan.exercises.find(e => e.id === setRestTimer.exerciseId) ||
                    ({ id: setRestTimer.exerciseId, name: setRestTimer.exerciseName } as WorkoutExercise);
                  if (setRestTimer.finished) {
                    startOrToggleSetRestTimer(setRestTimer.timerKey, targetEx, setRestTimer.setNumber, setRestTimer.totalSec);
                  } else {
                    startOrToggleSetRestTimer(setRestTimer.timerKey, targetEx, setRestTimer.setNumber);
                  }
                }}
                aria-label={setRestTimer.running ? t('gym.restTimerPause') : t('gym.restTimerResume')}
                className="h-6 w-6 inline-flex items-center justify-center rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 cursor-pointer"
              >
                {setRestTimer.running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={stopSetRestTimer}
                aria-label={t('ar.dismissRest')}
                className="h-6 w-6 inline-flex items-center justify-center rounded bg-white/5 hover:bg-red-500/25 text-neutral-400 hover:text-red-300 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
          </div>
        </div>
        )}

        {/* EXERCISES LIST */}
        <div className="space-y-3 rd-ex-list">
          {visibleExercises.length === 0 && trimmedSearchQuery && (
            <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/60 p-5 text-center space-y-2">
              <p className="text-xs sm:text-sm text-neutral-300">
                No exercises in <strong className="text-white">{plan.title}</strong>
                {selectedDayFilter !== 'ALL' ? ` (${selectedDayFilter})` : ''} match "<span className="text-red-300">{exerciseSearchQuery.trim()}</span>".
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {selectedDayFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayFilter('ALL')}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer"
                  >
                    Search All Days in {plan.title}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExerciseSearchQuery('')}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold cursor-pointer"
                >
                  Clear Filter
                </button>
              </div>
            </div>
          )}
          {listedExercises.map((ex, idx) => {
            const checked = doneIds.includes(ex.id);
            const isSuperset = !!ex.isSuperset;
            const { setsDisplay, repsDisplay } = getExerciseTargetDisplay(ex);
            const setEntries = getCurrentSetEntries(plan, selectedWeek, ex);
            const prevWeekData = findPreviousWeekSets(plan, selectedWeek, ex, myPlans);
            const weeklyHistory = buildWeeklyHistory(plan, ex, myPlans);
            const videoInfo = getVideoThumbnailInfo(ex.videoUrl);
            const exDKey = draftKey(plan.id, selectedWeek, ex.id);
            const isEditingThis = editingExerciseId === ex.id && editDraft !== null;
            const setSaveState = setSaveStates[exDKey] || 'idle';
            const isCelebrating = justCompletedExKey === exDKey;
            const isJumpHighlighted = highlightedExerciseKey === `${plan.id}__${ex.id}`;
            const recordMatch = matchExercise(catalogIndex, ex.name);
            const exerciseRecords = recordMatch.status === 'matched'
              ? recordBook.byExercise.get(recordMatch.entry.id)
              : undefined;
            /* The line says no records are shown, so it only appears when the card is actually
               empty: an exercise with weight and reps on screen was telling the member the
               opposite of what he could see. */
            const hasNumbersOnScreen = setEntries.some(
              (row) => (row.weight || '').trim() !== '' || (row.reps || '').trim() !== '',
            );
            const showUnmatchedRecord = recordMatch.status === 'unmapped'
              && unmatchedRecordKeys.has((ex.name || '').trim().toLowerCase())
              && !hasNumbersOnScreen;
            const recordsUnit: WeightUnit = plan.defaultWeightUnit || 'kg';
            const supersetHere = ex.isSuperset
              ? supersetPosition(plan, ex.id, supersetSetCounts(plan, selectedWeek))
              : null;
            const partner = supersetHere?.next
              ? plan.exercises.find(e => e.id === supersetHere.next!.exerciseId)
              : undefined;
            /* The plate panel describes a bar loaded with plates, so it only appears for a
               barbell exercise the catalogue knows, and only once there is a weight to load:
               this week's heaviest set, else last week's. */
            const plateSetFor = recordsUnit === 'lbs' ? DEFAULT_LB_PLATE_SET : DEFAULT_PLATE_SET;
            const platePick = pickPlateWeight(
              setEntries,
              prevWeekData?.setEntries,
              recordsUnit,
              editingSetRow?.exKey === exDKey ? editingSetRow.sIdx : null,
            );
            const showPlatePanel = recordMatch.status === 'matched'
              && showsPlateCalculator(recordMatch.entry.equipment)
              && platePick !== null;
            const supersetRest = supersetHere?.next
              ? restBetweenPartners(ex.restSeconds, partner?.restSeconds, defaultRestSeconds)
              : restAfterRound(ex.restSeconds, defaultRestSeconds);
            /* The dialog's "last time" line: the previous logged sets, newest week first. */
            const infoLastSets = (prevWeekData?.setEntries || [])
              .filter((row) => (row.weight || '').trim() !== '' || (row.reps || '').trim() !== '')
              .slice(0, 6);
            const infoLastLabel = prevWeekData
              ? prevWeekData.sourceLabel.replace(/^Week (\d+)$/, (_whole, n: string) => `${t('gym.week')} ${n}`)
              : '';

            const cardClasses = isJumpHighlighted
              ? 'border-amber-400 bg-amber-950/25 ring-2 ring-amber-400/60 shadow-lg shadow-amber-950/30'
              : isCelebrating
              ? 'border-emerald-400/70 bg-emerald-950/30 ring-2 ring-emerald-500/35 animate-exercise-complete'
              : checked
              ? isSuperset
                ? 'border-fuchsia-400/60 border-l-4 border-l-fuchsia-400 bg-fuchsia-950/35'
                : 'border-white/10 bg-neutral-900/70'
              : isSuperset
              ? 'border-fuchsia-500/60 border-l-4 border-l-fuchsia-400 bg-gradient-to-br from-fuchsia-950/35 via-purple-950/20 to-neutral-900/90 shadow-lg shadow-fuchsia-950/20'
              : 'border-white/10 bg-neutral-900/70';

            return (
              <div
                key={ex.id}
                id={`exercise-card-${plan.id}-${ex.id}`}
                data-ex-key={exDKey}
                className={`rd-ex-card${isExerciseOpen(ex.id) ? ' is-open' : ''} rounded-2xl border p-3 transition-all ${cardClasses}`}
              >
                <div className="flex flex-col sm:flex-row items-start gap-4">
                  {/* Left: Checkbox + Details + Editable Target + Sets */}
                  <div className="flex items-start gap-3 flex-1 min-w-0 w-full">
                    <button
                      onClick={() => toggleExercise(plan, selectedWeek - 1, ex.id)}
                      className={`relative mt-0.5 shrink-0 hover:scale-110 transition-transform cursor-pointer ${
                        isCelebrating
                          ? 'text-emerald-400'
                          : isSuperset
                          ? 'text-fuchsia-400'
                          : 'text-red-500'
                      }`}
                      title={checked ? t('ui.markNotDone') : t('ui.markDone')}
                    >
                      {isCelebrating && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full border-2 border-emerald-400 animate-check-ring pointer-events-none"
                        />
                      )}
                      {checked ? (
                        <CheckCircle2 className={`w-6 h-6 ${isCelebrating ? 'animate-check-pop text-emerald-400' : ''}`} />
                      ) : (
                        <Circle className="w-6 h-6 text-neutral-600" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="rd-ex-head flex items-start gap-2"><div className="flex flex-wrap items-center gap-x-2 gap-y-1 flex-1 min-w-0">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          {(theme === 'volt' || theme === 'scoreboard')
                            ? <span className="tv-ex-num" dir="ltr">{String(idx + 1).padStart(2, '0')}</span>
                            : <span className="text-xs font-mono text-neutral-500 shrink-0">#{idx + 1}</span>}
                          <span className={`font-bold text-[15px] ${checked ? 'line-through opacity-75' : ''} ${isSuperset ? 'text-fuchsia-100' : 'text-white'}`}>
                            {ex.name}
                          </span>
                        </span>
                        <span aria-hidden className="basis-full h-0 sm:hidden" />
                        {/* The target, RPE, RIR, superset and day chips moved into the
                            info dialog: the head was carrying the plan's paperwork on a card
                            the member reads with one hand mid-set. */}
                        {videoInfo && (
                          <button
                            type="button"
                            onClick={() => setInlineVideoExId(prev => (prev === ex.id ? null : ex.id))}
                            className="sm:hidden text-xs font-bold text-red-200 bg-red-600/25 border border-red-500/40 px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 cursor-pointer"
                          >
                            {inlineVideoExId === ex.id ? <X className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />} Demo
                          </button>
                        )}
                        {allowModify && (
                          <button
                            type="button"
                            onClick={() => (isEditingThis ? setEditingExerciseId(null) : startEditExercise(ex))}
                            className="text-xs font-semibold text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-2 py-0.5 inline-flex items-center gap-1 cursor-pointer"
                            title={t('ex.freeEdit')}
                          >
                            <Pencil className="w-3 h-3" /> <span className="hidden sm:inline">{isEditingThis ? t('gym.close') : t('sessions.edit')}</span>
                          </button>
                        )}
                        {setSaveState === 'dirty' && (
                          <span className="text-xs font-mono text-amber-200 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {t('ex.save.dirty')}
                          </span>
                        )}
                        {setSaveState === 'saving' && (
                          <span className="text-xs font-mono text-neutral-200 bg-white/10 border border-white/20 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> {t('ex.save.saving')}
                          </span>
                        )}
                        {setSaveState === 'saved' && (
                          <span className="text-xs font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <Check className="w-3 h-3" /> {t('ex.save.saved')}
                          </span>
                        )}
                        {queuedNoticeId === ex.id && (
                          <span className="text-xs font-mono text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                            <CloudOff className="w-3 h-3" /> Saved on device
                          </span>
                        )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setExerciseInfoId(ex.id)}
                          aria-label={`${t('ex.infoTitle')}: ${ex.name}`}
                          title={t('ex.infoTitle')}
                          data-testid="exercise-info-button"
                          className="rd-ex-info shrink-0 text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-2 py-0.5 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleExerciseOpen(ex.id)}
                          aria-expanded={isExerciseOpen(ex.id)}
                          aria-label={isExerciseOpen(ex.id) ? `${t('gym.collapseExercise')} ${ex.name}` : `${t('gym.expandExercise')} ${ex.name}`}
                          className="rd-ex-chevron shrink-0 text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-2 py-0.5 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isExerciseOpen(ex.id) ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {isExerciseOpen(ex.id) && (<>
                      {/* The expanded body uses the whole card, not the column left
                          beside the done-checkbox, so the set row has the width it
                          needs on a phone. */}
                      <div className="rd-ex-body space-y-2">
                      {isCelebrating && justCompletedMotivation && (
                        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs text-emerald-100 animate-motivation-slide">
                          <Trophy className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="font-bold text-emerald-300">{t('ex.doneBang')}</span>
                          <span className="text-emerald-100/90">{justCompletedMotivation}</span>
                        </div>
                      )}

                      {ex.notes && !(allowModify && isEditingThis) && (
                        <p className="text-[12px] text-neutral-400 leading-relaxed" dir="auto">{ex.notes}</p>
                      )}

                      {/* FREE INLINE EXERCISE MODIFIER (MY WORKOUTS ONLY) */}
                      {allowModify && isEditingThis && editDraft && (
                        <div className="gym-card rounded-xl border border-amber-500/30 bg-black/50 p-3 space-y-2.5 text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1">
                              <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.exerciseName')}</span>
                              <input
                                value={editDraft.name}
                                onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                                className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white outline-none"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.dayHeader')}</span>
                              <input
                                value={editDraft.day}
                                onChange={(e) => setEditDraft({ ...editDraft, day: e.target.value })}
                                placeholder={t('ph.dayName')}
                                className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-amber-200 outline-none"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="text-xs uppercase text-neutral-400 font-semibold">{t('gym.targetSets')}</span>
                              <input
                                value={editDraft.sets}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const sp = splitSetsAndReps(val);
                                  if (sp) {
                                    setEditDraft({ ...editDraft, sets: sp.sets, reps: sp.reps });
                                  } else {
                                    setEditDraft({ ...editDraft, sets: val });
                                  }
                                }}
                                placeholder="4"
                                className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white font-mono outline-none"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.targetRepsRange')}</span>
                              <input
                                value={editDraft.reps}
                                onChange={(e) => setEditDraft({ ...editDraft, reps: e.target.value })}
                                placeholder="5-12"
                                className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-white font-mono outline-none"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="text-xs uppercase text-neutral-400 font-semibold">{t('gym.targetRpe')}</span>
                              <input
                                value={editDraft.targetRpe}
                                onChange={(e) => setEditDraft({ ...editDraft, targetRpe: e.target.value })}
                                placeholder={t('ph.weightExample')}
                                className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-amber-200 font-mono outline-none"
                              />
                            </label>
                            {editDraft.targetRir?.trim() && (
                              <div className="flex flex-col gap-1">
                                <span className="text-xs uppercase text-neutral-400 font-semibold">{t('gym.targetRir')}</span>
                                <div className="bg-neutral-900/60 border border-sky-500/25 rounded-lg px-2.5 py-1.5 text-sky-200 font-mono select-text">
                                  {editDraft.targetRir}
                                </div>
                              </div>
                            )}
                            <label className="flex flex-col gap-1 sm:col-span-2">
                              <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.videoUrl')}</span>
                              <input
                                value={editDraft.videoUrl}
                                onChange={(e) => setEditDraft({ ...editDraft, videoUrl: e.target.value })}
                                placeholder="https://..."
                                className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-sky-300 font-mono outline-none"
                              />
                            </label>
                            <label className="flex flex-col gap-1 sm:col-span-2">
                              <span className="text-xs uppercase text-neutral-400 font-semibold">{t('ex.notes')}</span>
                              <input
                                value={editDraft.notes}
                                onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })}
                                className="bg-neutral-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-neutral-200 outline-none"
                              />
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditDraft({ ...editDraft, isSuperset: !editDraft.isSuperset })}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1 cursor-pointer ${
                                  editDraft.isSuperset
                                    ? 'bg-fuchsia-500/25 border-fuchsia-400/60 text-fuchsia-200'
                                    : 'bg-neutral-900 border-white/15 text-neutral-400'
                                }`}
                              >
                                <Zap className="w-3.5 h-3.5" />
                                {editDraft.isSuperset ? 'Superset Enabled' : 'Mark as Superset'}
                              </button>
                              {editDraft.isSuperset && (
                                <input
                                  value={editDraft.supersetGroup}
                                  onChange={(e) => setEditDraft({ ...editDraft, supersetGroup: e.target.value })}
                                  placeholder={t('ph.group')}
                                  className="w-28 bg-neutral-900 border border-fuchsia-500/40 rounded-lg px-2 py-1 text-xs text-fuchsia-200 outline-none"
                                />
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => { setEditingExerciseId(null); setEditDraft(null); }}
                                className="px-3 py-1.5 rounded-lg bg-neutral-800 text-neutral-300 text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => saveEditExercise(plan, ex)}
                                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" /> Save Changes
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {supersetHere && (
                        <SupersetStrip position={supersetHere} rest={supersetRest} />
                      )}

                      {/* Plates and warm-up, and the records with the last five sessions, moved
                          into the info dialog: they are reading material, not something the member
                          touches between sets. */}

                      {/* SETS TABLE (Weight + Reps + RPE + Per-Set Rest Timer) */}
                      <div className={`gym-card rd-set-card rounded-xl border p-2.5 sm:p-3 space-y-2 ${isSuperset ? 'border-fuchsia-500/30 bg-black/45' : 'border-white/10 bg-neutral-950/60'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                            {t('gym.week')} {selectedWeek} · {t('gym.sets')} ({setEntries.length})
                          </span>
                          <div className="flex items-center gap-1.5">
                            {allowModify && worksheetEditPlanId === plan.id && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => adjustSetCount(plan, selectedWeek, ex, -1)}
                                  disabled={setEntries.length <= 1}
                                  aria-label={t('ar.removeLastSet')}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 text-neutral-300 cursor-pointer"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => adjustSetCount(plan, selectedWeek, ex, 1)}
                                  aria-label={t('ex.addSet')}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => void saveSetsFromButton(plan, selectedWeek, ex)}
                              aria-live="polite"
                              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                setSaveState === 'saved'
                                  ? 'bg-emerald-600/25 hover:bg-emerald-600/40 border-emerald-400/40 text-emerald-200'
                                  : isSuperset
                                  ? 'bg-fuchsia-600/25 hover:bg-fuchsia-600/40 border-fuchsia-400/40 text-fuchsia-200'
                                  : 'bg-red-600/25 hover:bg-red-600/40 border-red-500/30 text-red-200'
                              }`}
                            >
                              {setSaveState === 'saving' ? (
                                <><Loader2 className="w-3 h-3 animate-spin" /> {t('ex.save.saving')}</>
                              ) : setSaveState === 'saved' ? (
                                <><Check className="w-3 h-3" /> {t('ex.save.saved')}</>
                              ) : (
                                <><Check className="w-3 h-3" /> {t('ex.save.button')}</>
                              )}
                            </button>
                          </div>
                        </div>

                        {(() => {
                          /* The per-set RIR column only earns its width when the
                             sheet actually gives a different RIR per set. When it
                             only repeats the exercise target, the "RIR 1-2" chip
                             in the card head already says it, and the column used
                             to squeeze the weight and reps fields on a phone. */
                          const hasSheetRirDisplay = setEntries.some(s => (s.rir || '').trim() !== '');
                          /* Auto-fit columns, no fixed pixel widths: the set number,
                             RIR reading and rest timer size to their own content
                             (auto), reps/RPE keep a character-based floor and then
                             share the leftover space, and the weight field takes the
                             largest share. Labels and every row carry the same
                             template themselves — no subgrid, which browsers
                             without support drop entirely, stacking the row
                             vertically (seen live on Ebrahim's phone 2026-12-28). */
                          const setGridClasses =
                            showRpe && hasSheetRirDisplay
                              ? 'grid-cols-[auto_minmax(0,1.8fr)_minmax(3.25ch,0.5fr)_minmax(4.25ch,0.55fr)_auto_auto] sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.7fr)_auto_auto]'
                              : showRpe
                              ? 'grid-cols-[auto_minmax(0,1.6fr)_minmax(4ch,0.6fr)_minmax(4ch,0.55fr)_auto] sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.7fr)_auto]'
                              : hasSheetRirDisplay
                              ? 'grid-cols-[auto_minmax(0,1.6fr)_minmax(4ch,0.6fr)_auto_auto] sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_auto_auto]'
                              : 'grid-cols-[auto_minmax(0,1.6fr)_minmax(4ch,0.6fr)_auto] sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_auto]';
                          return (
                            <div className="flex flex-col gap-y-1.5">
                              {/* column labels, phones only */}
                              <div
                                className={`grid ${setGridClasses} gap-x-1 max-[22rem]:gap-x-0.5 sm:gap-x-2 sm:hidden text-[10px] text-neutral-500 font-mono px-0.5 ${rtl ? '' : 'uppercase tracking-wider'}`}
                              >
                                <span className="text-center">{'#'}</span>
                                <span className="ps-1 truncate">{t('sheet.weight')}</span>
                                <span className="truncate">{t('ex.reps')}</span>
                                {showRpe && <span className="truncate">RPE</span>}
                                {hasSheetRirDisplay && <span className="truncate">RIR</span>}
                                <span className="text-center truncate">{t('sheet.rest')}</span>
                              </div>

                              <>
                                {setEntries.map((setRow, sIdx) => {
                                  const prevForThisSet = prevWeekData?.setEntries[sIdx];
                                  const setUnit: WeightUnit = setRow.unit || planUnit;
                                  const setTimerKey = `${plan.id}__w${selectedWeek}__${ex.id}__s${sIdx}`;
                                  const isThisTimer = setRestTimer?.timerKey === setTimerKey;
                                  const isTimerRunning = isThisTimer && !!setRestTimer?.running;
                                  const isTimerDone = isThisTimer && !!setRestTimer?.finished;
                                  const sheetRirDisplay = (setRow.rir || '').trim() || (ex.targetRir || '').trim();

                                  /* The row carries the same auto-fit template as the labels. */
                                  const rowGridClasses = `${setGridClasses} gap-x-1 max-[22rem]:gap-x-0.5 sm:gap-x-2`;

                            return <SetEntryRow
                              key={sIdx}
                              setRow={setRow}
                              sIdx={sIdx}
                              setUnit={setUnit}
                              ex={ex}
                              prevForThisSet={prevForThisSet}
                              showRpe={showRpe}
                              hasSheetRirDisplay={hasSheetRirDisplay}
                              rowGridClasses={rowGridClasses}
                              sheetRirDisplay={sheetRirDisplay}
                              isSuperset={isSuperset}
                              rtl={rtl}
                              timer={{ isThisTimer, isTimerRunning, isTimerDone, remainingSeconds: setRestTimer?.remainingSec ?? 0, defaultRestSeconds }}
                              formatClock={formatTimerClock}
                              onFocusWeight={() => setEditingSetRow({ exKey: exDKey, sIdx })}
                              onField={(field, value) => updateSetField(plan, selectedWeek, ex, sIdx, field, value)}
                              onBlur={() => handleSetFieldBlur(plan, selectedWeek, ex, document.activeElement as HTMLElement | null)}
                              onCycleType={() => cycleSetType(plan, selectedWeek, ex, sIdx)}
                              onTimerToggle={() => startOrToggleSetRestTimer(setTimerKey, ex, sIdx + 1)}
                              onTimerStop={stopSetRestTimer}
                            />
                          })}
                              </>
                            </div>
                          );
                        })()}
                      </div>

                      {/* PER-EXERCISE WEEK NOTE CHECKITEM (DISABLED BY DEFAULT UNTIL ENABLED) */}
                      {(() => {
                        const noteEnabled = isExerciseNoteEnabled(plan, selectedWeek, ex.id);
                        const exNoteVal = getCurrentExerciseWeekNote(plan, selectedWeek, ex.id);
                        const savedExNote = (plan.exerciseLogs?.[weekKey(selectedWeek - 1)]?.[ex.id]?.notes || '').trim();
                        const hasUnsavedExNote =
                          draftKey(plan.id, selectedWeek, ex.id) in exerciseNoteDrafts &&
                          exNoteVal.trim() !== savedExNote;
                        const isExNoteSaved = savedNoticeId === `exnote_${ex.id}`;

                        return (
                          <div className="rounded-xl border border-white/10 bg-neutral-950/50 px-3 py-2 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex min-h-11 -my-1 items-center gap-2 pr-2 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={noteEnabled}
                                  onChange={(e) => toggleExerciseWeekNote(plan, selectedWeek, ex, e.target.checked)}
                                  className="w-5 h-5 rounded accent-red-500 cursor-pointer"
                                />
                                <span className="text-xs font-semibold text-neutral-300">
                                  {t('sheet.note')} ({t('sheet.weekN')} <bdi dir="ltr">{selectedWeek}</bdi>)
                                </span>
                              </label>

                              {noteEnabled && (
                                <div className="flex items-center gap-2">
                                  {isExNoteSaved && (
                                    <span className="text-xs font-mono text-emerald-300 inline-flex items-center gap-1">
                                      <Check className="w-3 h-3" /> Saved
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => saveExerciseWeekNote(plan, selectedWeek, ex)}
                                    className={`h-7 px-2.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                                      hasUnsavedExNote
                                        ? 'bg-red-600/80 hover:bg-red-500 border-red-400 text-white'
                                        : 'bg-white/5 hover:bg-white/10 border-white/15 text-neutral-200'
                                    }`}
                                  >
                                    <Check className="w-3 h-3" /> {t('gym.saveNote')}
                                  </button>
                                </div>
                              )}
                            </div>

                            {noteEnabled && (
                              <textarea
                                rows={2}
                                value={exNoteVal}
                                onChange={(e) => updateExerciseWeekNoteDraft(plan, selectedWeek, ex.id, e.target.value)}
                                onBlur={() => saveExerciseWeekNote(plan, selectedWeek, ex)}
                                placeholder={fill(t('gym.notePlaceholder'), {
                                  w: selectedWeek,
                                  ex: `\u2068${ex.name}\u2069`,
                                })}
                                aria-label={fill(t('gym.noteAria'), { ex: ex.name, w: selectedWeek })}
                                dir="auto"
                                className="w-full bg-neutral-900 border border-white/15 focus:border-red-500/60 rounded-lg px-3 py-2 text-xs text-white placeholder:text-neutral-500 outline-none resize-y leading-relaxed"
                              />
                            )}
                          </div>
                        );
                      })()}

                      {/* WEEKLY HISTORY */}
                      {weeklyHistory.length > 0 && (() => {
                        const hasAnyHistoryRpe = weeklyHistory.some(rec =>
                          rec.setEntries.some(s => getRpeIntensityMeta(s.rpe) !== null)
                        );
                        return (
                          <div className="rounded-xl border border-indigo-500/20 bg-indigo-950/15 p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => toggleHistoryOpen(ex.id)}
                                aria-expanded={openHistoryIds.includes(ex.id)}
                                className={`flex items-center gap-1.5 text-xs font-bold text-indigo-300 cursor-pointer ${rtl ? '' : 'uppercase tracking-wider'}`}
                              >
                                <History className="w-3.5 h-3.5 text-indigo-400" />
                                <span>{t('sheet.history')}</span>
                                {openHistoryIds.includes(ex.id) ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>
                              {hasAnyHistoryRpe && (
                                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-neutral-400">
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> {t('gym.intensityLight')}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" /> {t('gym.intensityMod')}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-orange-400" /> {t('gym.intensityHard')}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-red-500" /> {t('gym.intensityMax')}
                                  </span>
                                </div>
                              )}
                            </div>
                            {openHistoryIds.includes(ex.id) && (
                            <div className="space-y-1.5">
                              {weeklyHistory.map((rec, rIdx) => (
                                <div
                                  key={`${rec.weekLabel}-${rIdx}`}
                                  className="flex flex-col gap-1 text-xs bg-black/30 border border-white/5 rounded-lg px-2.5 py-1.5"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-indigo-200 min-w-[68px]">
                                      {rec.weekNum ? `${t('gym.week')} ${rec.weekNum}` : rec.weekLabel}
                                    </span>
                                    <div className="flex flex-wrap gap-1.5 flex-1">
                                      {rec.setEntries.map((s) => {
                                        const rpeMeta = getRpeIntensityMeta(s.rpe);
                                        return (
                                          <span
                                            key={s.setNumber}
                                            title={rpeMeta ? `RPE ${s.rpe} — ${rpeMeta.level} Intensity` : undefined}
                                            className={`inline-flex items-center gap-1.5 font-mono text-xs px-2 py-0.5 rounded border ${
                                              rpeMeta
                                                ? rpeMeta.chipClass
                                                : 'bg-neutral-900 border-white/10 text-neutral-200'
                                            }`}
                                          >
                                            {rpeMeta && (
                                              <span
                                                className={`w-2 h-2 rounded-full shrink-0 ${rpeMeta.dotClass}`}
                                                aria-hidden="true"
                                              />
                                            )}
                                            <span>
                                              <span className="text-red-300 font-semibold">S{s.setNumber}:</span>{' '}
                                              {s.weight ? `${s.weight} ${s.unit || planUnit}` : '—'} × {s.reps || '—'}
                                              {s.rpe ? (
                                                <span className={`font-semibold ${rpeMeta ? rpeMeta.textClass : 'text-amber-300'}`}>
                                                  {' '}· RPE {s.rpe}
                                                </span>
                                              ) : null}
                                              {s.rir ? <span className="text-sky-300"> · RIR {s.rir}</span> : null}
                                            </span>
                                          </span>
                                        );
                                      })}
                                    </div>
                                  </div>
                                  {rec.note && (
                                    <p className="text-xs text-neutral-300 pl-[76px] italic">
                                      Note: {rec.note}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                            )}
                          </div>
                        );
                      })()}
                      </div>
                      </>)}
                      </div>  
                   </div>

                  {/* The card's reading material, behind the info icon: the plan's paperwork,
                      the plates and warm-up ramp, and the records with the last five sessions.
                      Portalled to the body so a card animation cannot trap the fixed overlay. */}
                  {exerciseInfoId === ex.id && createPortal(
                    <div
                      className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby={`exercise-info-title-${ex.id}`}
                      data-testid="exercise-info-dialog"
                      onClick={() => setExerciseInfoId(null)}
                    >
                      <div
                        className="gym-card w-full max-w-md max-h-[92vh] overflow-y-auto bg-neutral-900 border-t sm:border border-white/15 rounded-t-3xl sm:rounded-3xl p-3 sm:p-4 pb-6 shadow-2xl space-y-3"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">{t('ex.infoTitle')}</p>
                            <h3 id={`exercise-info-title-${ex.id}`} className="text-[15px] font-bold text-white truncate">{ex.name}</h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExerciseInfoId(null)}
                            aria-label={t('gym.close')}
                            data-testid="exercise-info-close"
                            className="shrink-0 p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <dl className="divide-y divide-white/5">
                          {([
                            { label: t('ex.infoPlan'), value: plan.title },
                            { label: t('ex.infoWeek'), value: `${selectedWeek} ${t('dash.of')} ${Math.max(1, plan.weeks || 1)}` },
                            ...([setsDisplay, repsDisplay].filter(Boolean).length
                              ? [{ label: t('ex.infoTarget'), value: [setsDisplay, repsDisplay].filter(Boolean).join('\u00d7'), ltr: true }]
                              : []),
                            ...(showRpe && ex.targetRpe ? [{ label: 'RPE', value: String(ex.targetRpe), ltr: true }] : []),
                            ...(ex.targetRir?.trim() ? [{ label: 'RIR', value: ex.targetRir.trim(), ltr: true }] : []),
                            /* The row's label already says "superset"; the value is the group
                               letter, so the dialog does not print the word twice. */
                            ...(isSuperset ? [{ label: t('ex.infoSuperset'), value: ex.supersetGroup.trim() || '—' }] : []),
                            ...(ex.day ? [{ label: t('ex.infoDay'), value: ex.day }] : []),
                          ] as { label: string; value: string; ltr?: boolean }[]).map((row) => (
                            <div key={row.label} className="flex items-center justify-between gap-3 py-2">
                              <dt className="shrink-0 text-[12px] text-neutral-400">{row.label}</dt>
                              <dd
                                className={`text-end text-[13px] font-semibold text-white ${row.ltr ? 'gym-num' : ''}`}
                                dir={row.ltr ? 'ltr' : undefined}
                              >
                                {row.value}
                              </dd>
                            </div>
                          ))}
                        </dl>

                        {showPlatePanel && (
                          <PlateCalculator targetKg={platePick.kg} plateSet={plateSetFor} source={platePick.source} />
                        )}

                        {(exerciseRecords || showUnmatchedRecord) && (
                          <ExerciseRecordsCard
                            records={exerciseRecords}
                            unmatched={!exerciseRecords && showUnmatchedRecord}
                            unit={recordsUnit}
                            record={recordFlash[exDKey] || null}
                          />
                        )}

                        <div className="rounded-xl border border-white/10 bg-neutral-950/60 p-2.5">
                          <p className="text-[11px] font-bold text-neutral-300">
                            {t('ex.infoLastTime')}{infoLastLabel ? ` · ${infoLastLabel}` : ''}
                          </p>
                          {infoLastSets.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {infoLastSets.map((set, setIndex) => (
                                <span
                                  key={setIndex}
                                  dir="ltr"
                                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[12px] font-mono text-neutral-100"
                                >
                                  <span className="text-neutral-500">#{setIndex + 1}</span>
                                  <bdi>{set.weight ? `${set.weight} ${set.unit || plan.defaultWeightUnit || 'kg'}` : '—'} × {set.reps || '—'}</bdi>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="mt-1 text-[12px] text-neutral-500">{t('ex.infoNoLastTime')}</p>
                          )}
                        </div>
                      </div>
                    </div>,
                    document.body,
                  )}

                  {/* Right: VIDEO THUMBNAIL CARD (Opens inline WebView player directly on page) */}
                  {isExerciseOpen(ex.id) && videoInfo && (
                    <div className="hidden sm:block w-44 shrink-0 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setInlineVideoExId(prev => (prev === ex.id ? null : ex.id))}
                        className={`group relative w-full aspect-video rounded-xl overflow-hidden border transition-all cursor-pointer block text-left bg-neutral-950 shadow-md ${
                          inlineVideoExId === ex.id
                            ? 'border-red-500 ring-2 ring-red-500/40'
                            : 'border-white/15 hover:border-red-500/60'
                        }`}
                        title={inlineVideoExId === ex.id ? `Close ${ex.name} WebView player` : `Play ${ex.name} inside website`}
                      >
                        {videoInfo.thumbnailUrl ? (
                          <img
                            src={videoInfo.thumbnailUrl}
                            alt={`${ex.name} video thumbnail`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            loading="lazy"
                          />
                        ) : videoInfo.provider === 'direct' ? (
                          <video
                            src={videoInfo.normalizedUrl}
                            muted
                            preload="metadata"
                            playsInline
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-neutral-900 via-red-950/30 to-black flex flex-col items-center justify-center p-2">
                            <Video className="w-6 h-6 text-red-400/80 mb-1" />
                            <span className="text-xs text-neutral-300 font-semibold truncate max-w-full">
                              {videoInfo.providerLabel}
                            </span>
                          </div>
                        )}

                        <div className="absolute inset-0 bg-black/35 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                          <div className="w-9 h-9 rounded-full bg-red-600/90 group-hover:bg-red-500 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                            {inlineVideoExId === ex.id ? (
                              <X className="w-4 h-4" />
                            ) : (
                              <Play className="w-4 h-4 fill-white ml-0.5" />
                            )}
                          </div>
                        </div>

                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 border border-white/10 text-xs font-mono text-white">
                          {inlineVideoExId === ex.id ? 'Playing Inline' : `${videoInfo.providerLabel} · Watch`}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {/* INLINE IN-PAGE WEBVIEW VIDEO PLAYER (YOUTUBE / VIMEO / DRIVE / DIRECT) */}
                {isExerciseOpen(ex.id) && videoInfo && inlineVideoExId === ex.id && (
                  <div className="mt-3 rounded-xl border border-red-500/35 bg-black overflow-hidden shadow-xl">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-neutral-950 border-b border-white/10">
                      <div className="flex items-center gap-2 min-w-0">
                        <Video className="w-3.5 h-3.5 text-red-500 shrink-0" />
                        <span className="text-xs font-bold text-white truncate">
                          {ex.name} — {videoInfo.providerLabel} WebView
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveVideoModal({
                              exerciseName: ex.name,
                              url: videoInfo.normalizedUrl,
                              embedUrl: videoInfo.embedUrl,
                              provider: videoInfo.provider,
                            })
                          }
                          className="text-xs font-semibold text-neutral-200 hover:text-white inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer"
                          title={t('ex.expandModal')}
                        >
                          <Maximize2 className="w-3 h-3" /> Expand
                        </button>
                        <a
                          href={videoInfo.normalizedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-semibold text-red-300 hover:text-red-200 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-500/10 border border-red-500/20"
                        >
                          Link <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => setInlineVideoExId(null)}
                          className="p-1 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
                          title={t('ex.closeVideo')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="aspect-video max-h-[420px] w-full bg-black flex items-center justify-center">
                      {videoInfo.embedUrl ? (
                        <iframe
                          src={videoInfo.embedUrl}
                          title={`${ex.name} WebView`}
                          className="w-full h-full border-0"
                          referrerPolicy="strict-origin-when-cross-origin"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          allowFullScreen
                        />
                      ) : videoInfo.provider === 'direct' ? (
                        <video
                          src={videoInfo.normalizedUrl}
                          controls
                          autoPlay
                          playsInline
                          className="w-full h-full"
                        />
                      ) : (
                        <div className="text-center p-5 space-y-2.5">
                          <Video className="w-8 h-8 text-red-500 mx-auto" />
                          <p className="text-xs text-neutral-300">
                            {videoInfo.providerLabel} prevents inline iframe playback on third-party sites.
                          </p>
                          <a
                            href={videoInfo.normalizedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
                          >
                            Open {videoInfo.providerLabel} Video <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {previewLimit && visibleExercises.length > previewLimit && (
            <button
              type="button"
              onClick={() => setActiveTab('workouts')}
              className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 py-2.5 text-[12px] font-bold cursor-pointer"
            >
              {`${t('dash.seeAll')} (${previewLimit} / ${visibleExercises.length})`}
              <span aria-hidden className="leading-none">{rtl ? '\u2190' : '\u2192'}</span>
            </button>
          )}
          {visibleExercises.length === 0 && (
            <p className="text-sm text-neutral-500 text-center py-6">{t('ui.noExercisesFilter')}</p>
          )}

          {/* SESSION NOTES (CHECKITEM DISABLED BY DEFAULT UNTIL ENABLED, SAVED UNDER plan.exerciseLogs FOR CURRENT WEEK & DAY) */}
          {(() => {
            const wKey = weekKey(selectedWeek - 1);
            const noteKey = getSessionNoteKey(selectedDayFilter);
            const sessionNoteValue = getCurrentSessionNote(plan, selectedWeek, selectedDayFilter);
            const savedEntry = plan.exerciseLogs?.[wKey]?.[noteKey];
            const savedBadgeKey = `session_note_${plan.id}_${wKey}_${noteKey}`;
            const isNoteSavedRecently = savedNoticeId === savedBadgeKey;
            const sessionEnabled = isSessionNoteEnabled(plan, selectedWeek, selectedDayFilter);
            const scopeLabel =
              selectedDayFilter === 'ALL'
                ? activePlanDays.length > 1
                  ? 'All Days'
                  : activePlanDays[0] || 'Full Session'
                : selectedDayFilter;
            const hasUnsavedChanges =
              sessionNoteDraftKey(plan.id, selectedWeek, selectedDayFilter) in sessionNoteDrafts &&
              sessionNoteValue.trim() !== (savedEntry?.notes || '').trim();

            return (
              <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sessionEnabled}
                      onChange={(e) => toggleSessionNoteEnabled(plan, selectedWeek, selectedDayFilter, e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--ac)] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-neutral-500 shrink-0" />
                        <h3 className="text-[13px] font-bold text-white">{t('ex.sessionNotes')}</h3>
                      </div>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        {t('gym.week')} {selectedWeek} <span aria-hidden="true">·</span> {scopeLabel}
                        {savedEntry?.updatedAt && (
                          <>
                            {' '}
                            <span aria-hidden="true">·</span> {t('gym.updated')}{' '}
                            {new Date(savedEntry.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </>
                        )}
                      </p>
                    </div>
                  </label>

                  {sessionEnabled && (
                    <div className="flex items-center gap-2 shrink-0">
                      {isNoteSavedRecently && (
                        <span className="text-xs font-mono text-emerald-300 inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> {t('gym.saved')}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => saveSessionNotes(plan, selectedWeek, selectedDayFilter)}
                        className={`h-9 px-3.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          hasUnsavedChanges
                            ? 'bg-red-600 hover:bg-red-500 border-red-400 text-white shadow-sm'
                            : 'bg-white/5 hover:bg-white/10 border-white/15 text-neutral-200'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        {t('gym.saveNotes')}
                      </button>
                    </div>
                  )}
                </div>

                {sessionEnabled && (
                  <textarea
                    rows={3}
                    value={sessionNoteValue}
                    onChange={(e) => updateSessionNoteDraft(plan, selectedWeek, selectedDayFilter, e.target.value)}
                    onBlur={() => saveSessionNotes(plan, selectedWeek, selectedDayFilter)}
                    placeholder={fill(t('gym.sessionNotesPlaceholder'), {
                      w: selectedWeek,
                      // The day label is the sheet's own text and may be Latin; isolated, it
                      // stays whole instead of re-ordering the Arabic around it. It leads the
                      // sentence so a truncated line keeps the part that names the workout.
                      scope: `\u2068${scopeLabel}\u2069`,
                    })}
                    aria-label={fill(t('gym.sessionNotesFor'), { w: selectedWeek, scope: scopeLabel })}
                    dir="auto"
                    className="w-full bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-500 outline-none resize-y leading-relaxed"
                  />
                )}
              </div>
            );
          })()}
        </div>
      </div>
    );
  };

  const renderDashboard = () => {
    /* One dashboard for every theme: the layout is the same and the theme only
       changes tokens, so the accent is the one thing that differs. Everything
       below reads real plan and weight data; nothing here is invented. */
    const planExercises = activePlan?.exercises || [];
    const planDays: string[] = [];
    planExercises.forEach((ex) => {
      const day = ex.day?.trim();
      if (day && !planDays.includes(day)) planDays.push(day);
    });
    /* The hero shows the day the app is on. All Days stays a real choice the member
       can make in the picker; when he has not made one, the plan's next day is the
       selection (see the effect that opens a plan), so the chip row, the hero and
       Start today's workout all read the same day. */
    const lastUsed = lastUsedWeekOf(activePlan);
    const nextDay = nextDayOf(activePlan, selectedWeek);
    const heroDay = selectedDayFilter === 'ALL' ? '' : selectedDayFilter;
    const heroWeek = selectedWeek;
    const dayScoped = heroDay
      ? planExercises.filter((ex) => ex.day?.trim() === heroDay)
      : planExercises;
    const weekDoneIds = activePlan ? (activePlan.progress?.[weekKey(heroWeek - 1)] || []) : [];
    const dayDone = dayScoped.filter((ex) => weekDoneIds.includes(ex.id)).length;
    const dayPct = dayScoped.length > 0 ? Math.round((dayDone / dayScoped.length) * 100) : stats.pct;
    const heroTitle = heroDay
      ? dayNameOnly(heroDay)
      : (activePlan ? t('sheet.allDays') : resolvedDisplayName);
    const heroDayIndex = heroDay ? planDays.indexOf(heroDay) + 1 : 0;
    const heroWeekLabel = lastUsed === 0
      ? `${t('dash.todayWeek')} ${selectedWeek}`
      : heroWeek === lastUsed
      ? `${t('dash.lastWeek')} ${lastUsed}`
      : `${t('dash.nextWeek')} ${heroWeek}`;
    const logged = activePlan ? planLoggedTotals(activePlan) : { sets: 0, volumeKg: 0 };
    const latestWeight = [...bodyWeightEntries].sort((a, b) => a.date.localeCompare(b.date)).slice(-1)[0];

    /* Structural themes: the dashboard is composed from the same live blocks
       below, but Volt, Calm and Scoreboard each arrange different components
       around them. Classic and Cards keep the original composition exactly. */
    const heroHead = (
        <div className="rd-hero-head">
          <span className="rd-lbl">{heroWeekLabel}</span>
          {activePlan && (
            <div className="rd-hero-tools">
              {exportNotice && (
                <span className="rd-notice">
                  <Check className="w-3.5 h-3.5" /> {exportNotice}
                </span>
              )}
              {renderExportControl(activePlan, 'dashboard', 'hero')}
            </div>
          )}
        </div>
    );
    const heroMeta = (
        <p className="rd-hero-meta">
          {/* Each count and its noun are one string: in Arabic the number has to
              sit inside the same run, or the bidi reorder puts it on the wrong
              side of the word. */}
          {heroDayIndex > 0 && (
            <>
              {activePlan && (
                <>
                  <span>{activePlan.title}</span>
                  <span aria-hidden> · </span>
                </>
              )}
              <span>{`${t('dash.day')} ${heroDayIndex}`}</span>
              <span aria-hidden> · </span>
            </>
          )}
          <span>{`${dayScoped.length} ${t('dash.exShort')}`}</span>
          <span aria-hidden> · </span>
          <span data-testid="dash-done-count">{`${dayDone} ${t('dash.done')}`}</span>
          {/* Firestore answers from its local copy first and from the server a moment later, so
              the first paint of these numbers can be one write behind. Saying so is the honest
              fix: a number that changes by itself reads as a bug, and hiding it offline is worse. */}
          <CachedCountsNote fromCache={planSyncState.fromCache} />
          {openSession && (
            <>
              <span aria-hidden> · </span>
              <span>{`${openSessionShownMinutes} ${t('session.min')}`}</span>
            </>
          )}
        </p>
    );
    const heroProgress = (
        <div
          className="rd-prog rd-hero-prog"
          role="progressbar"
          aria-valuenow={dayPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t('dash.planProgress')}
        >
          <i style={{ width: `${Math.min(100, Math.max(0, dayPct))}%` }} />
        </div>
    );
    const heroActions = (
        <div className="rd-hero-actions">
          <button
            type="button"
            className="rd-btn"
            disabled={!activePlan}
            onClick={() => {
              /* Start always lands on a real day: the one the hero shows, or the day
                 the plan puts next when the member is browsing All Days. */
              const targetDay = heroDay || nextDay?.day || '';
              const targetWeek = !heroDay && nextDay?.week ? nextDay.week : selectedWeek;
              if (targetDay && targetDay !== selectedDayFilter) setSelectedDayFilter(targetDay);
              if (targetWeek !== selectedWeek) setSelectedWeek(targetWeek);
              if (!openSession) void startSession(targetWeek, targetDay);
              setActiveTab('workouts');
            }}
          >
            <Play className="w-4 h-4" />
            {t('dash.startToday')}
          </button>
          {/* The row stays open after a choice, so the active day is always visible
              once the member has used it; Change day only hides it again. */}
          <button
            type="button"
            className="rd-btn rd-btn-o"
            aria-expanded={dashboardDayPicker}
            onClick={() => setDashboardDayPicker((open) => !open)}
          >
            {t('dash.changeDay')}
            <ChevronDown className="w-4 h-4" />
          </button>
          {openSession && (
            <SessionFinishControl
              session={openSession}
              now={sessionClock}
              armed={finishArmed}
              onArm={() => setFinishArmed(true)}
              onCancel={() => setFinishArmed(false)}
              onConfirm={() => void finishSession()}
              remainingCount={Math.max(0, (activePlan?.exercises?.length || 0) - ((activePlan?.progress?.[weekKey(selectedWeek - 1)] || []).length))}
              buttonClass="rd-btn rd-btn-o"
            />
          )}
        </div>
    );
    const dayChips = dashboardDayPicker ? (
          <div className="rd-chips">
            <button
              type="button"
              aria-pressed={selectedDayFilter === 'ALL'}
              className={`rd-chip${selectedDayFilter === 'ALL' ? ' is-on' : ''}`}
              onClick={() => setSelectedDayFilter('ALL')}
            >
              {t('sheet.allDays')}
            </button>
            {planDays.map((day) => (
              <button
                key={day}
                type="button"
                aria-pressed={selectedDayFilter === day}
                className={`rd-chip${selectedDayFilter === day ? ' is-on' : ''}`}
                onClick={() => setSelectedDayFilter(day)}
              >
                {day}
              </button>
            ))}
          </div>
    ) : null;
    const hero = (
      <div className="rd-hero">
        {heroHead}
        <h1 className="rd-hero-title">{heroTitle}</h1>
        {heroMeta}
        {heroProgress}
        {heroActions}
        {dayChips}
      </div>
    );
    const tileData = [
      { label: t('admin.col.planDone'), value: `${stats.pct}%` },
      { label: t('dash.setsLogged'), value: logged.sets.toLocaleString() },
      { label: t('dash.weeks'), value: `${selectedWeek} / ${Math.max(1, activePlan?.weeks || 1)}` },
      { label: t('ui.latestWeight'), value: latestWeight ? `${latestWeight.weight} ${latestWeight.unit}` : '—' },
    ];
    const tiles = (
      <div className="rd-tiles">
        {tileData.map((tile) => (
          <div key={tile.label} className="rd-tile">
            <span className="rd-tile-label">{tile.label}</span>
            <span className="rd-tile-value" dir="ltr">{tile.value}</span>
          </div>
        ))}
      </div>
    );
      {/* WORKOUT HYDRATION / WATER INTAKE TRACKER + BODY-WEIGHT LITERS CALCULATION */}
    const water = (() => {
        const targetGlasses = waterGoalSummary.targetGlasses;
        const targetLiters = waterGoalSummary.targetLiters;
        const consumedLiters = Number((waterGlasses * 0.25).toFixed(2));
        const remainingLiters = Math.max(0, Number((targetLiters - consumedLiters).toFixed(2)));
        const pct = Math.min(100, Math.round((waterGlasses / Math.max(1, targetGlasses)) * 100));
        return (
      <div className="rd-water rd-card" data-band="paper">
        <div className="rd-water-head">
          <h2 className="rd-card-title">{t('water.title')}</h2>
          <span className="rd-water-fig" dir="ltr">{consumedLiters} / {targetLiters} L</span>
        </div>
        <div
          className="rd-prog rd-water-prog"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t('water.title')}
        >
          <i style={{ width: `${pct}%`, backgroundColor: waterGlasses >= targetGlasses ? 'var(--ok)' : 'var(--water)' }} />
        </div>
        {theme === 'calm' && (
          <div className="tv-drops" aria-hidden>
            {Array.from({ length: Math.min(16, Math.max(1, targetGlasses)) }).map((_, i) => (
              <i key={i} className={i < waterGlasses ? 'is-full' : ''} />
            ))}
          </div>
        )}
        {theme === 'volt' && (
          <div className="tv-fuel" aria-hidden>
            {Array.from({ length: 10 }).map((_, i) => (
              <i key={i} className={pct >= (i + 1) * 10 ? 'is-full' : ''} />
            ))}
          </div>
        )}
        <div className="rd-water-row">
          <button
            type="button"
            onClick={() => adjustWaterGlasses(-1)}
            disabled={waterGlasses === 0}
            aria-label={t('water.decreaseAria')}
            className="rd-round"
          >
            <span aria-hidden>&minus;</span>
          </button>
          <span className="rd-water-count">
            <bdi className="rd-water-count-fig">{waterGlasses}</bdi> {t('water.glasses')}
            <span className="rd-water-of"> {t('dash.of')} <bdi>{targetGlasses}</bdi></span>
          </span>
          <button
            type="button"
            onClick={() => adjustWaterGlasses(1)}
            disabled={waterGlasses >= 40}
            aria-label={t('water.increaseAria')}
            className="rd-round rd-round-blue"
          >
            <span aria-hidden>+</span>
          </button>
        </div>

        {/* The target maths and the reset stay one tap away instead of sitting in
            the row and competing with the count. */}
        <details className="rd-more">
          <summary>{t('water.calc')}</summary>
          <div className="rd-more-body">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {waterGoalSummary.hasWeight ? (
                <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--mu)' }}>
                  <Scale className="w-3 h-3" style={{ color: 'var(--water)' }} />
                  <span dir={rtl ? 'rtl' : 'ltr'} className="water-formula">
                    {t('water.calc')} (<bdi dir="ltr">{waterGoalSummary.weightDisplay} × 35 {rtl ? 'مل/كجم' : 'ml/kg'}</bdi> = <strong style={{ color: 'var(--tx)' }}><bdi dir="ltr">{targetLiters} L</bdi>{t('water.perDay')}</strong>)
                  </span>
                </span>
              ) : (
                <form onSubmit={handleQuickWaterWeightSave} className="inline-flex flex-wrap items-center gap-1.5">
                  <span style={{ color: 'var(--mu)' }}>{t('water.enterWeight')}</span>
                  <input
                    type="number"
                    step="0.1"
                    min="20"
                    max="400"
                    value={quickWaterWeightInput}
                    onChange={(e) => setQuickWaterWeightInput(e.target.value)}
                    placeholder="e.g. 75"
                    className="w-20 h-8 rounded-lg px-2 text-xs outline-none"
                    style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--line)', color: 'var(--tx)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setQuickWaterWeightUnit(u => (u === 'kg' ? 'lbs' : 'kg'))}
                    className="h-8 px-2 rounded-lg text-[10px] font-bold uppercase cursor-pointer"
                    style={{ backgroundColor: 'var(--line)', color: 'var(--tx)' }}
                  >
                    {quickWaterWeightUnit}
                  </button>
                  <button
                    type="submit"
                    className="h-8 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer"
                    style={{ backgroundColor: 'var(--water)', color: '#06121c' }}
                  >
                    {t('water.calculate')}
                  </button>
                </form>
              )}
              <span style={{ color: 'var(--mu)' }}>
                {waterGlasses >= targetGlasses
                  ? t('water.reached')
                  : <><bdi dir="ltr">{remainingLiters}</bdi> {t('water.left')}</>}
              </span>
            </div>
            <button
              type="button"
              onClick={resetWaterGlasses}
              className="rd-more-link"
            >
              {t('water.resetTitle')}
            </button>
          </div>
        </details>

        {/* Telegram Water Intake Alert Controls (only shown when member has a Telegram username) */}
        {hasTelegramUsername && (
          <details className="rd-more">
            <summary>{t('water.botReminder')}</summary>
            <div className="rd-more-body flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => saveWaterReminderPrefs(!waterReminderEnabled, waterReminderIntervalMinutes)}
                className={`h-8 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  waterReminderEnabled
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-neutral-300'
                }`}
              >
                <Bell className={`w-3.5 h-3.5 ${waterReminderEnabled ? 'text-emerald-400' : 'text-sky-400'}`} />
                <span>{t('water.botReminder')}: {waterReminderEnabled ? t('water.on') : t('water.off')}</span>
              </button>

              <div className="flex flex-wrap items-center gap-1">
                {WATER_REMINDER_PRESETS.map((mins) => {
                  const isSelected = waterReminderIntervalMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => saveWaterReminderPrefs(waterReminderEnabled, mins)}
                      className={`h-7 px-2 rounded-lg text-[11px] font-mono tabular-nums font-bold border cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-sky-500/25 border-sky-400/60 text-sky-200'
                          : 'bg-neutral-950 border-white/10 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {mins}m
                    </button>
                  );
                })}

                <div className="flex items-center gap-1 ml-1">
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={customWaterIntervalInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCustomWaterIntervalInput(raw);
                      const n = parseInt(raw, 10);
                      if (Number.isFinite(n) && n >= 1 && n <= 1440) {
                        saveWaterReminderPrefs(waterReminderEnabled, n);
                      }
                    }}
                    onBlur={() => {
                      const n = parseInt(customWaterIntervalInput, 10);
                      if (!Number.isFinite(n) || n < 1) {
                        setCustomWaterIntervalInput(String(waterReminderIntervalMinutes));
                      } else {
                        saveWaterReminderPrefs(waterReminderEnabled, n);
                      }
                    }}
                    aria-label={t('water.customInterval')}
                    className="w-14 h-7 bg-neutral-950 border border-white/15 focus:border-sky-500/70 rounded-lg px-1.5 text-[11px] font-mono tabular-nums text-sky-200 text-center outline-none"
                  />
                  <span className="text-[10px] font-mono text-neutral-500">{t('ex.min')}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {waterReminderEnabled && (
                <span className="text-[10px] font-mono text-emerald-300/90">
                  Active every {waterReminderIntervalMinutes}m (even when closed)
                </span>
              )}
              {waterAlertNotice && (
                <span className={`text-[11px] font-mono ${waterAlertNotice.type === 'success' ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {waterAlertNotice.text}
                </span>
              )}
              <button
                type="button"
                disabled={isSendingWaterAlert}
                onClick={() => dispatchWaterTelegramAlert(true)}
                className="h-8 px-3 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 disabled:opacity-50 border border-sky-500/35 text-sky-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title={t('water.sendToBotTip')}
              >
                {isSendingWaterAlert ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{t('ui.sendAlertBot')}</span>
              </button>
            </div>
          </div>
          </details>
        )}
      </div>
        );
      })();
    const todayList = activePlan ? (
        <div className="rd-card">
          <div className="rd-card-head">
            <h2 className="rd-card-title">{t('dash.todayList')}</h2>
            <span className="rd-fig" dir="ltr">{dayDone} / {dayScoped.length}</span>
          </div>
          <ul className="rd-list">
            {dayScoped.slice(0, 6).map((ex, exIndex) => {
              const done = weekDoneIds.includes(ex.id);
              return (
                <li key={ex.id}>
                  <button
                    type="button"
                    onClick={() => toggleExercise(activePlan, heroWeek - 1, ex.id)}
                    aria-pressed={done}
                    className="rd-row"
                  >
                    {(theme === 'volt' || theme === 'scoreboard') && (
                      <span className="tv-row-num" dir="ltr">{String(exIndex + 1).padStart(2, '0')}</span>
                    )}
                    <span className={`rd-check${done ? ' is-done' : ''}`} aria-hidden>
                      {done && <Check className="w-4 h-4" />}
                    </span>
                    <span className={`rd-name${done ? ' is-done' : ''}`}>{ex.name}</span>
                    {ex.sets && ex.reps && (
                      <span className="rd-tag" dir="ltr">{`${ex.sets}×${ex.reps}`}</span>
                    )}
                    {theme === 'scoreboard' && (
                      <span className={`tv-row-status${done ? ' is-done' : ''}`}>{done ? t('dash.done') : '—'}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {(dayScoped.length > 6 || (Boolean(heroDay) && planExercises.length > dayScoped.length)) && (
            <button type="button" className="rd-link" onClick={() => setActiveTab('workouts')}>
              {t('dash.seeAll')}
              <span aria-hidden>{rtl ? '\u2190' : '\u2192'}</span>
            </button>
          )}
        </div>
    ) : null;
    const scoreWeek = theme === 'scoreboard' && activePlan ? (() => {
        /* The week card closes the sheet: the same logged sets and volume the
           progress screen reports, the last session's minutes, and the fill bar. */
        /* No tonnage figure. Weight moved moves with the load rather than with the work, so
           it cannot be compared across exercises; the logged-set count is the number that
           means something, and it is the one left standing here. */
        const logged = planLoggedTotals(activePlan);
        const figures = [
          { label: t('dash.setsLogged'), value: logged.sets.toLocaleString() },
          ...(lastMinutes !== null ? [{ label: t('dash.duration'), value: `${lastMinutes}` }] : []),
        ];
        return (
          <div className="sb-week">
            <div className="sb-week-head">
              <span className="sb-week-sub">{stats.done} {t('dash.of')} {stats.total} {t('dash.setsDone')}</span>
              <span className="sb-week-title">{t('dash.thisWeek')}</span>
            </div>
            <div className={`sb-week-figs${figures.length === 3 ? '' : ' is-two'}`}>
              {figures.map((figure) => (
                <div key={figure.label} className="sb-week-fig">
                  <span className="sb-week-label">{figure.label}</span>
                  <span className="gym-num sb-week-value" dir="ltr">{figure.value}</span>
                </div>
              ))}
            </div>
            <div className="sb-week-bar" aria-hidden>
              <span style={{ width: `${Math.min(100, Math.max(0, stats.pct))}%` }} />
            </div>
          </div>
        );
      })() : null;

    if (theme === 'volt') {
      /* Arena: a start band with segmented charge, then the lineup, a stat
         ticker, and fuel (water) last. */
      return (
        <div className="rd-dash tv-dash tv-volt">
          <section className="tv-arena">
            {heroHead}
            <div className="tv-arena-main">
              <div className="tv-arena-copy">
                <h1 className="rd-hero-title">{heroTitle}</h1>
                {heroMeta}
              </div>
              <div className="tv-arena-pct" dir="ltr">{dayPct}<small>%</small></div>
            </div>
            <div className="tv-charge" role="progressbar" aria-valuenow={dayPct} aria-valuemin={0} aria-valuemax={100} aria-label={t('dash.planProgress')}>
              {Array.from({ length: 12 }).map((_, i) => (
                <i key={i} className={dayPct >= ((i + 1) / 12) * 100 ? 'is-full' : ''} />
              ))}
            </div>
            {heroActions}
            {dayChips}
          </section>
          {todayList}
          <div className="tv-ticker">{tiles}</div>
          {water}
        </div>
      );
    }
    if (theme === 'calm') {
      /* Recovery: a progress ring beside the day, hydration first, then the
         gentle checklist, and the stats settled at the bottom. */
      const ringR = 34;
      const ringC = 2 * Math.PI * ringR;
      return (
        <div className="rd-dash tv-dash tv-calm">
          <section className="tv-calm-head">
            {heroHead}
            <div className="tv-calm-main">
              <div className="tv-ring" role="progressbar" aria-valuenow={dayPct} aria-valuemin={0} aria-valuemax={100} aria-label={t('dash.planProgress')}>
                <svg viewBox="0 0 84 84" aria-hidden>
                  <circle className="tv-ring-track" cx="42" cy="42" r={ringR} />
                  <circle
                    className="tv-ring-fill"
                    cx="42" cy="42" r={ringR}
                    strokeDasharray={ringC}
                    strokeDashoffset={ringC - (Math.min(100, Math.max(0, dayPct)) / 100) * ringC}
                  />
                </svg>
                <span dir="ltr">{dayPct}%</span>
              </div>
              <div className="tv-calm-copy">
                <h1 className="rd-hero-title">{heroTitle}</h1>
                {heroMeta}
              </div>
            </div>
            {heroActions}
            {dayChips}
          </section>
          {water}
          {todayList}
          {tiles}
        </div>
      );
    }
    if (theme === 'scoreboard') {
      /* Score sheet: a black score strip, stats as ruled table rows, the
         fixture list, water as a score row, then the week card. */
      return (
        <div className="rd-dash tv-dash tv-score">
          <section className="tv-score-strip">
            {heroHead}
            <div className="tv-score-main">
              <div className="tv-score-copy">
                <h1 className="rd-hero-title">{heroTitle}</h1>
                {heroMeta}
              </div>
              <div className="tv-score-fig" dir="ltr">
                <strong>{dayDone}</strong><span>/</span><strong>{dayScoped.length}</strong>
              </div>
            </div>
            {heroProgress}
            {heroActions}
            {dayChips}
          </section>
          <div className="tv-table" role="table" aria-label={t('dash.planProgress')}>
            {tileData.map((tile) => (
              <div key={tile.label} className="tv-table-row" role="row">
                <span role="cell">{tile.label}</span>
                <strong role="cell" dir="ltr">{tile.value}</strong>
              </div>
            ))}
          </div>
          {todayList}
          {water}
          {scoreWeek}
        </div>
      );
    }
    return (
      <div className="rd-dash">
        {hero}
        {tiles}
        {water}
        {todayList}
        {scoreWeek}
      </div>
    );
  };

  const renderBodyWeight = () => {
    const toDisplayWeight = (w: number, u: WeightUnit): number => {
      if (u === bodyWeightChartUnit) return Math.round(w * 10) / 10;
      const converted = u === 'kg' ? w * 2.20462 : w / 2.20462;
      return Math.round(converted * 10) / 10;
    };

    const chartData = [...bodyWeightEntries]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((entry) => ({
        date: entry.date,
        label: entry.date.slice(5),
        weight: toDisplayWeight(entry.weight, entry.unit),
        rawWeight: entry.weight,
        rawUnit: entry.unit,
        note: entry.note || '',
      }));

    const latest = chartData.length > 0 ? chartData[chartData.length - 1] : null;
    const first = chartData.length > 0 ? chartData[0] : null;
    const netChange = latest && first ? Math.round((latest.weight - first.weight) * 10) / 10 : null;
    const minVal = chartData.length > 0 ? Math.min(...chartData.map(d => d.weight)) : null;
    const maxVal = chartData.length > 0 ? Math.max(...chartData.map(d => d.weight)) : null;

    return (
      <div className="space-y-5">
        {/* Hero Header */}
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 text-neutral-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-white">{t('trends.bodyTitle')}</h2>
              <p className="text-xs text-neutral-400 mt-0.5">{t('trends.bodySubtitle')}</p>
            </div>
          </div>

          <div className="inline-flex items-center rounded-xl bg-neutral-950 border border-white/15 p-1">
            {(['kg', 'lbs'] as WeightUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => {
                    if (u === bodyWeightChartUnit) return;
                    setBodyWeightChartUnit(u);
                    setBodyWeightUnitInput(u);
                    const typed = parseFloat(bodyWeightValueInput.replace(',', '.'));
                    if (Number.isFinite(typed) && typed > 0) {
                      const converted = u === 'lbs' ? typed * 2.20462 : typed / 2.20462;
                      setBodyWeightValueInput(String(Math.round(converted * 10) / 10));
                    }
                  }}
                className={`px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer ${
                  bodyWeightChartUnit === u ? 'bg-white/12 text-white' : 'text-neutral-500 hover:text-white'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-white/10 bg-neutral-900/70 p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">{t('ui.latestWeight')}</div>
            <div dir="ltr" className="text-xl font-black text-white font-mono tabular-nums mt-1">
              {latest ? `${latest.weight} ${bodyWeightChartUnit}` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-neutral-900/70 p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">{t('plan.starting')}</div>
            <div dir="ltr" className="text-xl font-black text-neutral-200 font-mono tabular-nums mt-1">
              {first ? `${first.weight} ${bodyWeightChartUnit}` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-neutral-900/70 p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">{t('ui.netChange')}</div>
            <div
              dir="ltr"
              className={`text-xl font-black font-mono tabular-nums mt-1 ${
                netChange === null ? 'text-neutral-500' : 'text-white'
              }`}
            >
              {netChange === null ? '—' : `${netChange > 0 ? '+' : ''}${netChange} ${bodyWeightChartUnit}`}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-neutral-900/70 p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">{t('ui.rangeLogs')}</div>
            <div dir="ltr" className="text-sm font-bold text-white font-mono tabular-nums mt-1.5">
              {minVal !== null && maxVal !== null ? `${minVal}–${maxVal} ${bodyWeightChartUnit}` : 'No entries'}
            </div>
            <div className="text-[11px] text-neutral-400 mt-0.5">{`${chartData.length} ${t('bw.checkIns')}`}</div>
          </div>
        </div>

        {/* Daily Hydration Target calculated from body weight */}
        <div className="rd-card rounded-2xl border border-white/10 bg-neutral-900/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-neutral-400 shrink-0">
              <Droplets className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[13px] font-bold text-white">{t('bw.waterTitle')}</div>
              <div dir="ltr" className="text-[11px] text-neutral-400">
                {(waterGoalSummary.hasWeight ? t('bw.waterFormula') : t('bw.waterDefault'))
                  .replace('{w}', String(waterGoalSummary.weightDisplay))
                  .replace('{l}', String(waterGoalSummary.targetLiters))
                  .replace('{g}', String(waterGoalSummary.targetGlasses))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span className="text-[15px] font-bold text-white">{waterGoalSummary.targetLiters} L</span>
            <span className="text-[11px] text-neutral-400">{t('bw.perDay')}</span>
          </div>
        </div>

        {/* Daily Input Form */}
        <form onSubmit={handleSaveBodyWeight} className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-neutral-200 uppercase tracking-wider">{t('ui.logDailyWeight')}</h3>
            {bodyWeightNotice && (
              <span className="text-xs font-mono text-emerald-300 inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> {bodyWeightNotice}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <label className="flex flex-col gap-1 sm:col-span-3">
              <span className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">{t('ex.date')}</span>
              <input
                type="date"
                value={bodyWeightDateInput}
                onChange={(e) => setBodyWeightDateInput(e.target.value)}
                required
                className="h-10 bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-xl px-3 text-xs text-white font-mono outline-none"
              />
            </label>

            <div className="flex flex-col gap-1 sm:col-span-3">
              <span className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">{t('bw.weightField')} ({bodyWeightUnitInput})</span>
              <div className="relative flex items-center">
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  max="600"
                  value={bodyWeightValueInput}
                  onChange={(e) => setBodyWeightValueInput(e.target.value)}
                  placeholder={t('bw.weightPlaceholder')}
                  required
                  className="w-full h-10 bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-xl pl-3 pr-14 text-sm text-white font-mono tabular-nums outline-none"
                />
                <button
                  type="button"
                  onClick={() => setBodyWeightUnitInput(u => (u === 'kg' ? 'lbs' : 'kg'))}
                  className="absolute right-1.5 h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold uppercase text-neutral-200 cursor-pointer"
                >
                  {bodyWeightUnitInput}
                </button>
              </div>
            </div>

            <label className="flex flex-col gap-1 sm:col-span-4">
              <span className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">{t('bw.noteOptional')}</span>
              <input
                type="text"
                value={bodyWeightNoteInput}
                onChange={(e) => setBodyWeightNoteInput(e.target.value)}
                placeholder={t('ph.refeed')}
                dir="auto"
                className="h-10 bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-xl px-3 text-xs text-white outline-none"
              />
            </label>

            {editingBodyWeightId && (
              <div className="flex items-end sm:col-span-2">
                <button type="button" onClick={() => { setEditingBodyWeightId(null); setBodyWeightValueInput(''); setBodyWeightNoteInput(''); setBodyWeightDateInput(getTodayDateKey()); }} className="w-full h-10 px-4 rounded-xl border border-white/15 text-neutral-200 text-xs font-bold cursor-pointer">
                  {rtl ? 'إلغاء التعديل' : 'Cancel edit'}
                </button>
              </div>
            )}
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                data-primary="true"
                className="w-full h-10 px-4 rounded-xl bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-lg shadow-red-950/40 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> {editingBodyWeightId ? (rtl ? 'تحديث الوزن' : 'Update Weight') : t('bw.logWeight')}
              </button>
            </div>
          </div>
        </form>

        {/* Trend Line Chart */}
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-neutral-200 uppercase tracking-wider flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-red-500" /> {t('bw.weightTrend')} ({bodyWeightChartUnit})
            </h3>
            {chartData.length > 0 && (
              <span className="text-[11px] font-mono text-neutral-400">
                {chartData[0].date} → {chartData[chartData.length - 1].date}
              </span>
            )}
          </div>

          {chartData.length === 0 ? (
            <div className="gym-card h-56 rounded-xl border border-dashed border-white/10 bg-neutral-950/50 flex flex-col items-center justify-center text-center p-4">
              <Scale className="w-8 h-8 text-neutral-600 mb-2" />
              <p className="text-xs font-semibold text-neutral-300">{t('ui.noWeightYet')}</p>
              <p className="text-[11px] text-neutral-500 mt-1">{t('trends.logHint')}</p>
            </div>
          ) : (
            <div className="w-full h-64 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                  <XAxis
                    dataKey="label"
                    stroke="#737373"
                    tick={{ fill: '#a3a3a3', fontSize: 11 }}
                  />
                  <YAxis
                    stroke="#737373"
                    domain={['auto', 'auto']}
                    tick={{ fill: '#a3a3a3', fontSize: 11 }}
                    tickFormatter={(v) => `${v}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0a0a0a',
                      borderColor: 'rgba(255,255,255,0.15)',
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: '#fff',
                    }}
                    formatter={(val: unknown) => [`${val} ${bodyWeightChartUnit}`, 'Weight']}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.date || ''}
                  />
                  <Line
                    type="monotone"
                    dataKey="weight"
                    stroke="#ef4444"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#ef4444', strokeWidth: 2, stroke: '#171717' }}
                    activeDot={{ r: 6, fill: '#f87171', stroke: '#fff', strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* History List */}
        {bodyWeightEntries.length > 0 && (
          <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4 sm:p-5 space-y-2.5">
            <h3 className="text-xs font-bold text-neutral-200 uppercase tracking-wider">{t('trends.historyTitle')}</h3>
            <div className="space-y-1.5">
              {[...bodyWeightEntries]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-neutral-950/70 px-3.5 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                      <span className="text-xs font-mono text-neutral-400">{entry.date}</span>
                      <span className="text-sm font-black text-white font-mono tabular-nums">
                        {toDisplayWeight(entry.weight, entry.unit)} {bodyWeightChartUnit}
                      </span>
                      {entry.unit !== bodyWeightChartUnit && (
                        <span className="text-[11px] font-mono text-neutral-500">
                          ({entry.weight} {entry.unit})
                        </span>
                      )}
                      {entry.note && <span className="text-xs text-neutral-400 truncate" dir="auto">{entry.note}</span>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setBodyWeightDateInput(entry.date);
                          setBodyWeightValueInput(String(entry.weight));
                          setBodyWeightUnitInput(entry.unit);
                          setBodyWeightNoteInput(entry.note || '');
                          setEditingBodyWeightId(entry.id);
                        }}
                        aria-label={`${t('bw.editEntry')} ${entry.date}`}
                        className="p-1.5 text-neutral-400 hover:text-amber-300 rounded-lg hover:bg-white/5 cursor-pointer"
                        title={t('ex.loadToEdit')}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBodyWeight(entry.id)}
                        aria-label={`${t('bw.deleteEntry')} ${entry.date}`}
                        className={armedDeleteBodyWeightId === entry.id ? 'px-2 py-1 text-[11px] font-bold text-white bg-red-600 rounded-lg cursor-pointer' : 'p-1.5 text-neutral-500 hover:text-red-400 rounded-lg hover:bg-red-500/10 cursor-pointer'}
                        title={t('ex.deleteEntry')}
                      >
                        {armedDeleteBodyWeightId === entry.id ? (rtl ? 'متأكد؟' : 'Sure?') : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  /**
   * Has he already trained in the app?
   *
   * The three-question card is the first-run prompt: it opens with "before we start". A member
   * who has already logged five weeks of work is not before anything, so the card stops being
   * the first thing he sees. Its answers stay reachable from «عدّل إجاباتك» on the overview.
   */
  const memberHasHistory = useMemo(() => {
    if (myPlans.some((plan) => planLoggedTotals(plan).sets > 0)) return true;
    return (freeSessions || []).some((session) =>
      (session.exercises || []).some((exercise) =>
        (exercise.sets || []).some((set) => {
          const reps = parseFloat(String(set.reps || '').replace(',', '.'));
          return Number.isFinite(reps) && reps > 0;
        }),
      ),
    );
  }, [myPlans, freeSessions]);

  const renderProgress = () => (
    <div className="space-y-4">
      {/* A member only: an admin account has no member record to write the answers to.
          And only before he has started: the card says "three questions before we start", so a
          member with five weeks of logged work is not before anything. He keeps the answers
          button on the progress overview, and this card reopens from it. */}
      {(!trainingSetupDismissed || trainingSetupEditing)
        && Boolean(matchedAccount)
        && matchedAccount?.username?.toLowerCase().trim() !== 'admin'
        && (trainingSetupEditing
          || (!isTrainingProfileAnswered(trainingProfile) && !memberHasHistory)) && (
        <TrainingSetupCard
          profile={trainingProfile}
          defaultUnit={matchedAccount?.weightUnitPreference || 'kg'}
          onSave={handleSaveTrainingProfile}
          onSkip={() => {
            setTrainingSetupDismissed(true);
            setTrainingSetupEditing(false);
          }}
        />
      )}
      <AnatomyScreen
        plans={plans}
        freeSessions={freeSessions}
        offsetMinutes={localOffsetMinutes()}
        entitlements={entitlements}
        profile={trainingProfile}
        bodyWeightKg={waterGoalSummary.weightKg}
        onEditAnswers={matchedAccount?.username?.toLowerCase().trim() === 'admin'
          ? undefined
          : () => setTrainingSetupEditing(true)}
      />
      {myPlans.length === 0 ? (
        <EmptyPlans onUpload={() => setActiveTab('upload')} />
      ) : (
        <div className="space-y-3">
          {myPlans.map((plan) => {
            const c = planCompletion(plan);
            const weeks = Math.max(1, plan.weeks || 1);
            const ruled = theme === 'scoreboard';
            return (
              <div key={plan.id} className={ruled ? 'sb-plan' : 'gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-4'}>
                <div className={ruled ? 'sb-plan-head' : 'flex items-center justify-between mb-2'}>
                  <span className={ruled ? 'sb-plan-title' : 'font-bold text-white text-[14px]'}>{plan.title}</span>
                  <span className={ruled ? 'gym-num sb-plan-pct' : 'text-white font-bold text-sm tabular-nums'}><bdi dir="ltr">{c.pct}%</bdi></span>
                </div>
                {!ruled && (
                  <div className="rd-prog mb-3"><i style={{ width: `${c.pct}%` }} /></div>
                )}
                <div className={ruled ? 'sb-weeks' : 'flex flex-wrap gap-2'}>
                  {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => {
                    const wkDone = (plan.progress?.[weekKey(w - 1)] || []).length;
                    const complete = plan.exercises.length > 0 && wkDone === plan.exercises.length;
                    if (ruled) {
                      /* The mockup's week strip: one ruled cell per week, the week
                         being trained filled in ink, the fraction in mono. */
                      return (
                        <span key={w} className={`sb-week-cell${w === selectedWeek ? ' is-current' : ''}`}>
                          <span className="sb-week-cell-no"><bdi dir="ltr">{w}</bdi></span>
                          <span className="sb-week-cell-fig">
                            <bdi dir="ltr">{complete ? '\u2713' : `${wkDone}/${plan.exercises.length}`}</bdi>
                          </span>
                        </span>
                      );
                    }
                    return (
                      <span
                        key={w}
                        className={`rd-chip${wkDone > 0 && !complete ? ' is-on' : ''}${complete ? ' is-ok' : ''}`}
                      >
                        {t('progress.week')} <bdi dir="ltr">{w}</bdi>
                        {complete ? ' ✓' : <> · <bdi dir="ltr">{wkDone}/{plan.exercises.length}</bdi></>}
                      </span>
                    );
                  })}
                </div>
                <SessionList plan={plan} />
                {entitlements.charts.enabled ? (
                  <ProgressTrends
                    plan={plan}
                    allowedCharts={entitlements.charts.allowed}
                    freeSessions={freeSessions}
                  />
                ) : (
                  <div
                    data-testid="charts-locked"
                    className="gym-card h-48 rounded-xl border border-dashed border-white/10 bg-neutral-950/50 flex flex-col items-center justify-center text-center p-4 gap-1.5"
                  >
                    <Lock className="w-6 h-6 text-neutral-600" />
                    <p className="text-xs font-semibold text-neutral-300">{t('pkg.chartsLocked')}</p>
                    <p className="text-[11px] text-neutral-500 max-w-xs">{t('pkg.chartsLockedHint')}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderProfile = () => {
    const profileThemeClass = theme === 'volt' || theme === 'calm' || theme === 'scoreboard' ? ` tv-profile tv-profile-${theme}` : '';
    const isBotTokenReady = !!activeTelegramConfig.botToken?.trim();
    const is2FAEnabled = !!matchedAccount?.twoFactorEnabled;

    return (
      <div className={`space-y-5${profileThemeClass}`}>
        {/* Profile Header Card */}
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-white/8 border border-white/10 text-white font-bold text-lg flex items-center justify-center uppercase">
                {resolvedDisplayName.charAt(0)}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[16px] font-bold text-white">{resolvedDisplayName}</h2>
                  <span className="text-[11px] font-mono text-neutral-400 bg-white/5 border border-white/10 rounded-md px-2 py-0.5">
                    @{currentUser}
                  </span>
                  {is2FAEnabled && (
                    <span className="text-[10px] text-neutral-300 bg-white/5 border border-white/12 rounded-full px-2 py-0.5 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" /> 2FA Active
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  {t('prof.tagline')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {activePlan && renderExportControl(activePlan, 'profile', 'profile')}
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/35 border border-red-500/30 text-xs font-bold text-red-200 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> {t('prof.signOut')}
              </button>
            </div>
          </div>
        </div>

        {/* Package — what this account's plan opens */}
        <div
          data-testid="member-package"
          className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 space-y-2.5"
        >
          <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
            <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-amber-300">
              <Crown className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white">{t('pkg.title')}</h3>
              <p className="text-[11px] text-neutral-400">{t('pkg.sub')}</p>
            </div>
          </div>
          <p data-testid="member-package-name" className="text-sm font-bold text-white">
            {lang === 'ar' ? entitlements.packageNameAr : entitlements.packageNameEn}
          </p>
          <ul className="text-[11px] text-neutral-400 space-y-1">
            <li>
              • {t('pkg.charts')}:{' '}
              <span className="text-neutral-200">
                {entitlements.charts.enabled
                  ? entitlements.charts.allowed
                      .map((id) => t(`pkg.chart.${id}`))
                      .join(' · ')
                  : t('pkg.off')}
              </span>
            </li>
            <li>
              • {t('pkg.themes')}:{' '}
              <span className="text-neutral-200">
                {entitlements.themes.choiceOpen
                  ? entitlements.themes.allowed
                      .map((id) => (lang === 'ar' ? THEME_META[id].ar : THEME_META[id].en))
                      .join(' · ')
                  : t('pkg.themesLockedShort')}
              </span>
            </li>
            <li>
              • {t('pkg.bot')}:{' '}
              <span className="text-neutral-200">
                {entitlements.bot.enabled ? (
                  <bdi dir="ltr">{entitlements.bot.commands.map((c) => `/${c}`).join(' ')}</bdi>
                ) : (
                  t('pkg.off')
                )}
              </span>
            </li>
            {entitlements.bot.dailyMessages !== null && (
              <li>
                • {t('pkg.botLimit')}:{' '}
                <span className="text-neutral-200">{entitlements.bot.dailyMessages}</span>
              </li>
            )}
            <li>
              • {t('pkg.memberSend')}:{' '}
              <span className="text-neutral-200">
                {entitlements.bot.memberSend.enabled
                  ? entitlements.bot.memberSend.perDay === null
                    ? t('pkg.on')
                    : `${entitlements.bot.memberSend.perDay} ${t('pkg.perDay')}`
                  : t('pkg.off')}
              </span>
            </li>
          </ul>
          {entitlements.isLegacyDefault && !entitlementsLoading && (
            <p className="text-[10px] text-neutral-500">{t('pkg.legacy')}</p>
          )}
        </div>

        {/* Appearance — the member's theme */}
        <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 space-y-3.5">
          <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
            <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-neutral-400">
              <Palette className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white">{t('theme.title')}</h3>
              <p className="text-[11px] text-neutral-400">{t('theme.sub')}</p>
            </div>
          </div>

          {entitlements.themes.choiceOpen ? (
            <ThemePicker
              theme={theme}
              selected={theme}
              adminDefault={adminDefault}
              onSelect={(id) => setTheme(id)}
              labels={{ gymDefault: t('theme.gymDefault') }}
              options={THEME_IDS.filter((id) => entitlements.themes.allowed.includes(id)).map((id) => ({
                id,
                name: lang === 'ar' ? THEME_META[id].ar : THEME_META[id].en,
                swatch: THEME_META[id].swatch,
              }))}
            />
          ) : (
            <p data-testid="theme-locked" className="text-[11px] text-neutral-400 leading-relaxed rounded-xl border border-dashed border-white/10 bg-neutral-950/50 p-3">
              {t('pkg.themesLocked')}
            </p>
          )}

          <p data-theme-note="true" className="text-[11px] text-neutral-500">
            {clampedByPackage ? (
              <span data-testid="theme-clamped">{t('pkg.themeClamped')}</span>
            ) : saveState === 'device-only' ? (
              t('theme.savedDeviceOnly')
            ) : saveState === 'saving' ? (
              t('theme.saving')
            ) : (
              <>
                {hasOwnChoice ? t('theme.saved') : t('theme.onGymDefault')}{' '}
                <span className="font-mono">
                  {lang === 'ar' ? THEME_META[adminDefault].ar : THEME_META[adminDefault].en}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="rd-profile-grid grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* 1. Profile Name & Preferences */}
          <form onSubmit={handleSaveProfileDetails} className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 space-y-4">
            <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
              <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-neutral-400">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">{t('profile.infoTitle')}</h3>
                <p className="text-[11px] text-neutral-400">{t('profile.infoSub')}</p>
              </div>
            </div>

            {profileFeedback && (
              <div className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
                profileFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}>
                {profileFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{profileFeedback.text}</span>
              </div>
            )}

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.fullName')}</span>
                <input
                  type="text"
                  value={profileDisplayName}
                  onChange={(e) => setProfileDisplayName(e.target.value)}
                  placeholder={t('profile.phName')}
                  className="w-full bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                  required
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.loginUsername')}</span>
                <input
                  type="text"
                  value={profileUsername}
                  onChange={(e) => setProfileUsername(e.target.value)}
                  placeholder={t('profile.phUsername')}
                  minLength={2}
                  maxLength={128}
                  className="w-full bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none"
                  required
                />
                <span className="text-[10px] text-neutral-500 block">
                  {t('prof.usernameHint')}
                </span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.gender')}</span>
                  <select
                    value={profileGender}
                    onChange={(e) => setProfileGender(e.target.value)}
                    className="w-full bg-neutral-950 border border-white/15 focus:border-red-500/60 rounded-xl px-3 py-2.5 text-xs text-white outline-none"
                  >
                    <option value="male">{t('profile.male')}</option>
                    <option value="female">{t('profile.female')}</option>
                    <option value="other">{t('profile.other')}</option>
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold block">{t('profile.defaultUnit')}</span>
                  <div className="inline-flex rounded-xl bg-neutral-950 border border-white/15 p-1 w-full">
                    {(['kg', 'lbs'] as WeightUnit[]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setProfileWeightUnit(u)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold uppercase cursor-pointer ${
                          profileWeightUnit === u ? 'bg-red-600 text-white' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSavingProfile}
              data-primary="true"
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-red-950/40"
            >
              {isSavingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {t('prof.saveChanges')}
            </button>
          </form>

          {/* 2. Change Password (Old -> New -> Confirm New) */}
          <form onSubmit={handleChangeOwnPassword} className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 space-y-4">
            <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
               <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-neutral-400">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">{t('profile.changePassword')}</h3>
                <p className="text-[11px] text-neutral-400">{t('profile.changePasswordSub')}</p>
              </div>
            </div>

            {passwordFeedback && (
              <div className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
                passwordFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}>
                {passwordFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{passwordFeedback.text}</span>
              </div>
            )}

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.oldPassword')}</span>
                <div className="relative">
                  <input
                    type={showOldPass ? 'text' : 'password'}
                    id="change-current-password"
                    name="current-password"
                    value={oldPasswordInput}
                    onChange={(e) => setOldPasswordInput(e.target.value)}
                    placeholder={t('profile.phCurrent')}
                    autoComplete="current-password"
                    className="w-full bg-neutral-950 border border-white/15 focus:border-amber-500/60 rounded-xl px-3.5 py-2.5 pr-10 text-sm text-white outline-none"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowOldPass(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                    aria-label={t('profile.ariaOld')}
                  >
                    {showOldPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.newPassword')}</span>
                <div className="relative">
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    id="change-new-password"
                    name="new-password"
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder={t('profile.phNew')}
                    autoComplete="new-password"
                    className="w-full bg-neutral-950 border border-white/15 focus:border-amber-500/60 rounded-xl px-3.5 py-2.5 pr-10 text-sm text-white outline-none"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                    aria-label={t('profile.ariaNew')}
                  >
                    {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.confirmPassword')}</span>
                <div className="relative">
                  <input
                    type={showConfirmPass ? 'text' : 'password'}
                    id="change-confirm-password"
                    name="confirm-password"
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    placeholder={t('profile.phConfirm')}
                    autoComplete="new-password"
                    className="w-full bg-neutral-950 border border-white/15 focus:border-amber-500/60 rounded-xl px-3.5 py-2.5 pr-10 text-sm text-white outline-none"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPass(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                    aria-label={t('profile.ariaConfirm')}
                  >
                    {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
            </div>

            <button
              type="submit"
              disabled={isChangingPassword}
               className="rd-btn w-full disabled:opacity-50"
            >
              {isChangingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              {t('prof.updatePassword')}
            </button>
          </form>

          {/* 3. Telegram Bot Integration & Notifications */}
          <form onSubmit={handleSaveMemberTelegram} className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                 <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-neutral-400">
                  <Send className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white">{t('profile.telegramTitle')}</h3>
                  <p className="text-[11px] text-neutral-400">{t('profile.telegramSub')}</p>
                </div>
              </div>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                memberWhitelistStatus === 'active'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : memberWhitelistStatus === 'paused'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              }`}>
                {memberWhitelistStatus === 'active'
                  ? 'Whitelisted 🟢'
                  : memberWhitelistStatus === 'paused'
                    ? 'Paused by Admin ⏸️'
                    : t('prof.whitelistPending')}
              </span>
            </div>

            {memberWhitelistStatus !== 'active' && (
              <div className={`p-3 rounded-xl text-[11px] flex items-start gap-2 border ${
                memberWhitelistStatus === 'paused'
                  ? 'bg-rose-500/10 border-rose-500/25 text-rose-200'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
              }`}>
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {memberWhitelistStatus === 'paused'
                    ? 'Your Telegram bot access is currently paused by the Admin. Contact your Coach/Admin to re-enable bot access.'
                    : t('prof.whitelistHint')}
                </span>
              </div>
            )}

            {telegramFeedback && (
              <div className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
                telegramFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}>
                {telegramFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{telegramFeedback.text}</span>
              </div>
            )}

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.telegramUsername')}</span>
                <input
                  type="text"
                  value={tgUsernameInput}
                  onChange={(e) => setTgUsernameInput(e.target.value)}
                  placeholder={t('profile.phTelegram')}
                  dir="ltr"
                  className="w-full bg-neutral-950 border border-white/15 focus:border-white/30 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none text-start"
                />
              </label>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">{t('profile.telegramChatId')}</span>
                  <button
                    type="button"
                    disabled={isDetectingTelegram || !isBotTokenReady}
                    onClick={handleAutoDetectTelegramChatId}
                    className="text-[11px] font-semibold text-white underline underline-offset-2 hover:text-neutral-300 disabled:opacity-40 cursor-pointer"
                  >
                    {isDetectingTelegram ? 'Scanning bot...' : t('prof.autoDetect')}
                  </button>
                </div>
                <input
                  type="text"
                  value={tgChatIdInput}
                  onChange={(e) => setTgChatIdInput(e.target.value)}
                  placeholder={t('ph.telegramStart')}
                  dir="auto"
                  className="w-full bg-neutral-950 border border-white/15 focus:border-white/30 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none text-start"
                />
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-neutral-950/70 border border-white/10 cursor-pointer">
                <div className="flex items-center gap-2 text-xs text-neutral-200">
                  <Bell className="w-4 h-4 text-neutral-400" />
                  <span>{t('profile.telegramAlerts')}</span>
                </div>
                <input
                  type="checkbox"
                  checked={tgNotificationsEnabled}
                  onChange={(e) => setTgNotificationsEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[var(--ac)] cursor-pointer"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={isSavingTelegram}
                 className="rd-btn flex-1 disabled:opacity-50"
              >
                {isSavingTelegram ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                {t('prof.saveTelegram')}
              </button>
              <button
                type="button"
                disabled={isTestingTelegram || !isBotTokenReady || !tgChatIdInput.trim()}
                onClick={handleSendTestTelegram}
                className="py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/15 text-neutral-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isTestingTelegram ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {t('prof.sendTest')}
              </button>
            </div>
          </form>

          {/* 4. Two-Factor Authentication & Security */}
          <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/70 p-5 flex flex-col space-y-4">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex min-w-0 items-center gap-2.5">
                   <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-neutral-400">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white">{t('profile.twoFaTitle')}</h3>
                    <p className="text-[11px] text-neutral-400">{t('profile.twoFaSub')}</p>
                  </div>
                </div>
                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  is2FAEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-neutral-800 border-white/10 text-neutral-400'
                }`}>
                  {is2FAEnabled ? 'Active' : t('prof.twoFaDisabled')}
                </span>
              </div>

              <p className="text-xs text-neutral-300 leading-relaxed">
                {is2FAEnabled
                  ? `2FA is active on @${currentUser}. You have ${(matchedAccount?.twoFactorBackupCodes || []).length} emergency backup codes remaining.`
                  : t('prof.twoFaBody')}
              </p>

              <div className="rounded-xl bg-neutral-950/70 border border-white/10 p-3.5 grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[10px] uppercase text-neutral-500 font-semibold">{t('ui.plans')}</div>
                  <div className="text-base font-black text-white">{stats.plans}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-neutral-500 font-semibold">{t('ui.exercises')}</div>
                  <div className="text-base font-black text-white">{stats.totalExercises}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-neutral-500 font-semibold">{t('ui.progress')}</div>
                  <div className="text-base font-bold text-white tabular-nums">{stats.pct}%</div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIs2FAModalOpen(true)}
              data-primary="true"
              className={`rd-btn w-full ${
                is2FAEnabled
                  ? 'bg-white/8 hover:bg-white/12 border border-white/15 text-white'
                   : 'bg-[var(--ac)] text-[var(--on)] border-transparent'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap text-[13px]">{is2FAEnabled ? 'Manage 2FA & Backup Codes' : t('prof.enableTwoFa')}</span>
            </button>
          </div>

          {/* 5. Custom Website Background Image (Isolated Per User) */}
          <div className="gym-card lg:col-span-2 rounded-2xl border border-white/10 bg-neutral-900/70 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                 <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-neutral-400">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white">{t('profile.bgTitle')}</h3>
                  <p className="text-[11px] text-neutral-400">
                    {t('prof.bgIntro')} <span className="text-neutral-200 font-mono">@{currentUser}</span>
                  </p>
                </div>
              </div>
              {userBgImageUrl && (
                 <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-neutral-300">
                  Custom Background Active
                </span>
              )}
            </div>

            {bgFeedback && (
              <div className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
                bgFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}>
                {bgFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{bgFeedback.text}</span>
              </div>
            )}

            <input
              ref={bgFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/*"
              onChange={handleUploadBgFile}
              className="hidden"
            />

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              <div className="md:col-span-5">
                <div className="relative h-36 rounded-xl overflow-hidden border border-white/15 bg-neutral-950 flex items-center justify-center">
                  {userBgImageUrl ? (
                    <>
                      <div
                        className="absolute inset-0 bg-cover bg-center bg-no-repeat"
                        style={{ backgroundImage: `url("${userBgImageUrl}")` }}
                      />
                      <div
                        className="absolute inset-0 bg-black"
                        style={{ opacity: userBgDimPercent / 100 }}
                      />
                      <div className="relative z-10 px-3 py-1 rounded-lg bg-black/60 border border-white/15 text-[11px] font-semibold text-white">
                        Preview ({userBgDimPercent}% dim overlay)
                      </div>
                    </>
                  ) : (
                    <div className="text-center px-4 space-y-1">
                      <ImageIcon className="w-6 h-6 text-neutral-600 mx-auto" />
                      <p className="text-xs font-semibold text-neutral-400">{t('profile.bgDefault')}</p>
                      <p className="text-[10px] text-neutral-500">{t('ui.onlyVisible')}</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="md:col-span-7 space-y-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isUploadingBg}
                    onClick={() => bgFileInputRef.current?.click()}
                     className="rd-btn disabled:opacity-50"
                  >
                    {isUploadingBg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    {userBgImageUrl ? 'Change Background Image' : t('prof.uploadBg')}
                  </button>

                  {userBgImageUrl && (
                    <button
                      type="button"
                      disabled={isUploadingBg}
                      onClick={handleRemoveUserBg}
                      className="py-2.5 px-4 rounded-xl bg-white/5 hover:bg-red-500/20 border border-white/15 hover:border-red-500/40 text-neutral-300 hover:text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove Background
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="uppercase tracking-wider text-neutral-400 font-semibold">
                      {t('prof.bgDim')}
                    </span>
                    <span className="font-mono text-fuchsia-300 font-bold">{userBgDimPercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={95}
                    step={5}
                    value={userBgDimPercent}
                    onChange={(e) => handleBgDimChange(Number(e.target.value))}
                    aria-label={t('ar.overlayDarkness')}
                    className="w-full accent-fuchsia-500 cursor-pointer"
                  />
                  <p className="text-[11px] text-neutral-500">
                    {t('prof.bgFormats')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // The shell shortens by the keyboard height (--kb-inset), so the screen that scrolls
  // inside <main> stays exactly the part you can see.
  return (
    <div
      className="gym-shell relative h-[100dvh] flex flex-col bg-black text-white overflow-hidden selection:bg-red-900 selection:text-red-100 font-sans"
      style={{ height: 'calc(100dvh - var(--kb-inset, 0px))' }}
    >
      {profileToast && (
        <div
          role="alert"
          className={`fixed top-16 right-4 sm:right-6 z-[10000] max-w-md w-[calc(100vw-2rem)] sm:w-auto flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl ${
            profileToast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/60 text-rose-100 shadow-rose-950/60'
              : 'bg-emerald-950/95 border-emerald-500/60 text-emerald-100 shadow-emerald-950/60'
          }`}
        >
          {profileToast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span className="text-xs font-semibold leading-snug flex-1">{profileToast.text}</span>
          <button
            type="button"
            onClick={() => setProfileToast(null)}
            className="p-1 rounded-lg hover:bg-white/10 text-neutral-300 hover:text-white cursor-pointer"
            title={t('profile.ariaDismiss')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {userBgImageUrl && (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-300"
            style={{ backgroundImage: `url("${userBgImageUrl}")` }}
          />
          <div
            className="absolute inset-0 bg-black transition-opacity duration-200"
            style={{ opacity: Math.min(0.95, Math.max(0.2, userBgDimPercent / 100)) }}
          />
        </div>
      )}
      {/* Header */}
        <header data-kb-occluder="top" className="gym-header relative z-40 border-b border-red-500/20 bg-black/80 backdrop-blur-xl sticky top-0 shrink-0 pt-[env(safe-area-inset-top)]">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          <button onClick={() => setActiveTab('dashboard')} className="flex items-center gap-2.5 group cursor-pointer min-w-0">
            <div className="p-2 rounded-xl bg-gradient-to-tr from-red-700 to-red-500 text-white shadow-lg shadow-red-950/50 shrink-0">
              <Dumbbell className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="flex flex-col leading-tight text-left">
              <span className="font-black text-sm sm:text-base tracking-tight text-white">GYM WORKOUT</span>
              <span className="text-[8px] sm:text-[9px] uppercase tracking-[0.25em] text-red-500 font-bold">{t('plan.trainHard')}</span>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {/* phone: avatar */}
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              aria-label={t('ar.profile')}
              className={`sm:hidden h-10 w-10 rounded-full font-black text-sm uppercase flex items-center justify-center border ${
                activeTab === 'profile' ? 'bg-red-600 border-red-400 text-white' : 'bg-neutral-900 border-white/15 text-red-300'
              }`}
            >
              {resolvedDisplayName.charAt(0)}
            </button>
            {/* desktop: name chip */}
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                activeTab === 'profile' ? 'bg-red-600/25 border-red-500/50 text-red-200' : 'bg-neutral-900 border-white/10 hover:border-red-500/40 text-neutral-300'
              }`}
            >
              <User className="w-3.5 h-3.5 text-red-400" />
              <span className="max-w-[120px] truncate">{resolvedDisplayName}</span>
            </button>
            <button
              onClick={toggleLang}
              aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
              title={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
              className="min-h-11 min-w-11 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl bg-neutral-900 border border-white/10 hover:border-red-500/40 text-xs font-semibold text-neutral-200 cursor-pointer"
            >
              <Globe className="w-4 h-4" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'EN' : 'ع'}</span>
            </button>
            <button
              onClick={onLogout}
              aria-label={t('nav.logout')}
              className="h-10 w-10 sm:w-auto sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-neutral-900 border border-white/10 hover:border-red-500/40 text-xs font-semibold text-neutral-200 cursor-pointer"
            >
              <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">{t('nav.logout')}</span>
            </button>
          </div>
        </div>

        {/* Desktop tabs: text only, muted until active, accent underline. */}
        <nav className="rd-tabs hidden sm:block">
          <div className="rd-tabs-inner">
            {GYM_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className={`rd-tab${activeTab === tab.id ? ' is-on' : ''}`}
              >
                {t(`nav.${tab.id}`)}
              </button>
            ))}
          </div>
        </nav>
      </header>

      {/* Content */}
        <main className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain [-webkit-overflow-scrolling:touch]">
          <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:pb-8">
          {(saveFailure || !isOnline || planSyncState.pendingWrites) && (
            <div className="mb-3">
              {saveFailure ? (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-300 mt-0.5 shrink-0" />
                  <div className="flex-1">
                    <p className="text-xs font-bold text-rose-100">{t('ui.notSaved')}</p>
                    <p className="text-[13px] text-rose-200/90">{saveFailure.message}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => saveFailure.retry()}
                    className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-[13px] text-amber-100">
                  {isOnline
                    ? 'Saving… your sets are on this device and will reach the server in a moment.'
                    : 'You are offline. Sets are saved on this device and will sync when you are back online.'}
                </div>
              )}
            </div>
          )}
          {activeTab === 'dashboard' && renderDashboard()}
          {activeTab === 'workouts' && (
            <div>
              <div className="mb-3 space-y-2">
                {!freeSessionOpen ? (
                  <button
                    type="button"
                    onClick={openFreeSession}
                    className="w-full rounded-xl border border-white/10 bg-neutral-900/70 px-3 py-2 text-[12px] font-semibold text-neutral-200 cursor-pointer"
                  >
                    {t('free.open')}
                  </button>
                ) : freeSession ? (
                  <>
                    <FreeSessionCard
                      session={freeSession}
                      todayISO={getTodayDateKey()}
                      unit={(activePlan?.defaultWeightUnit || 'kg') as WeightUnit}
                      /* A typed name goes through the same matcher a plan exercise goes through, so
                         an alias matches here too; a name the catalogue does not know stays as the
                         member typed it and is labelled as not in the catalogue. */
                      match={(name) => {
                        const found = matchExercise(catalogIndex, name);
                        if (found.status !== 'matched') return null;
                        // The catalogue names are bilingual; the member sees their own language.
                        return {
                          id: found.entry.id,
                          name: lang === 'ar' ? found.entry.name.ar : found.entry.name.en,
                        };
                      }}
                      onChange={updateFreeSession}
                      {...freeSessionCardProps(
                        freeSession,
                        {
                          planLogs: activePlan?.exerciseLogs,
                          offsetMinutes: localOffsetMinutes(),
                          unit: (activePlan?.defaultWeightUnit || 'kg') as WeightUnit,
                          countsForStreak: true,
                        },
                        freeSessionWriter,
                        /* What the loader read, so the sentence and the streak card read one scan. */
                        freeSessions,
                      )}
                    />
                    {/* A read that failed keeps the last list it had, which can be empty on a first
                        load. Saying so is the difference between "you have recorded nothing" and
                        "we could not read what you recorded". */}
                    {freeSessionsError && (
                      <p className="text-[10px] text-rose-300" data-free-list-error="true">{t('free.list.loadFailed')}</p>
                    )}
                    <FreeSessionList
                      sessions={freeSessions}
                      day={freeSession.date || getTodayDateKey()}
                      unit={(activePlan?.defaultWeightUnit || 'kg') as WeightUnit}
                      /* The owner may delete their own session; the rules allow it, and the list
                         re-reads from the collection so the row leaves without a reload. */
                      onDelete={async (id) => {
                        try {
                          await deleteFreeSessionDoc(id);
                        } catch {
                          return false;
                        }
                        refreshFreeSessions();
                        return true;
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setFreeSessionOpen(false)}
                      className="w-full rounded-xl border border-white/10 bg-neutral-900/70 px-3 py-1.5 text-[11px] text-neutral-400 cursor-pointer"
                    >
                      {t('free.close')}
                    </button>
                  </>
                ) : null}
              </div>
              {renderWorkoutsWorkspace(true, true)}
            </div>
          )}
          {activeTab === 'weight' && renderBodyWeight()}
          {activeTab === 'upload' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-black text-white">{t('plan.uploadSheet')}</h2>
                <p className="text-[13px] text-neutral-400 mt-0.5">
                  {t('sheet.introBody')}
                </p>
              </div>
              <div className="gym-card rounded-2xl border border-white/10 bg-neutral-900/40 p-4">
                <SheetUploader
                  mode="user"
                  currentUser={currentUser}
                  existingPlans={myPlans}
                  activePlanId={activePlan?.id || ''}
                  onSaved={(_, firstPlanId) => {
                    if (firstPlanId) {
                      clearPlanDraftCaches(firstPlanId);
                      openPlan(firstPlanId);
                    }
                    setActiveTab('dashboard');
                  }}
                />
              </div>
            </div>
          )}
          {activeTab === 'progress' && renderProgress()}
          {activeTab === 'profile' && renderProfile()}
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav
        data-kb-occluder="bottom"
        style={{ bottom: 'var(--kb-inset, 0px)' }}
        className="gym-nav sm:hidden fixed bottom-0 inset-x-0 z-40 bg-black/85 backdrop-blur-xl border-t border-red-500/20 pb-[env(safe-area-inset-bottom)]"
      >
        <ThemedNav
          theme={theme}
          active={activeTab}
          onSelect={(id) => setActiveTab(id as GymTab)}
          items={GYM_TABS.map((tab) => ({ id: tab.id, label: t(`nav.${tab.id}`), icon: tab.icon }))}
        />
      </nav>

      {/* Video Player / Preview Modal */}
      {activeVideoModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveVideoModal(null)}
        >
          <div
            className="w-full max-w-2xl bg-neutral-950 border border-white/15 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <Video className="w-4 h-4 text-neutral-400 shrink-0" />
                <h3 className="text-sm font-bold text-white truncate">{activeVideoModal.exerciseName}</h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={activeVideoModal.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-red-300 hover:text-red-200 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/20"
                >
                  Open Link <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setActiveVideoModal(null)}
                  className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="aspect-video bg-black flex items-center justify-center">
              {activeVideoModal.embedUrl ? (
                <iframe
                  src={activeVideoModal.embedUrl}
                  title={activeVideoModal.exerciseName}
                  className="w-full h-full border-0"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              ) : activeVideoModal.provider === 'direct' ? (
                <video
                  src={activeVideoModal.url}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full"
                />
              ) : (
                <div className="text-center p-6 space-y-3">
                  <Video className="w-10 h-10 text-red-500 mx-auto" />
                  <p className="text-xs text-neutral-300">
                    This video host cannot be embedded directly inside the modal.
                  </p>
                  <a
                    href={activeVideoModal.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
                  >
                    Watch Demo Video <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Custom Delete Workout Plan Confirmation Modal */}
      {planToDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isDeletingPlan && setPlanToDelete(null)}
        >
          <div
            className="gym-card w-full max-w-md bg-neutral-900 border border-white/15 rounded-3xl p-6 shadow-2xl relative overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-400">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">{t('plan.deleteConfirm')}</h3>
                <p className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">{t('ui.irreversible')}</p>
              </div>
            </div>
            <p className="text-sm text-neutral-300 leading-relaxed mb-6">
              Are you sure you want to delete{' '}
              <span className="text-white font-semibold">&ldquo;{planToDelete.title}&rdquo;</span> ({planToDelete.exercises.length} exercises)?
              All logged sets, weights, and weekly history for this plan will be permanently removed.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={isDeletingPlan}
                onClick={() => setPlanToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider text-neutral-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingPlan}
                onClick={confirmDeletePlan}
                className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider bg-rose-600 hover:bg-rose-500 text-white shadow cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {isDeletingPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rest Timer Finished In-App Alert Banner */}
      {restAlertBanner && (
        <div
          role="status"
          aria-live="polite"
          className="kb-lift-banner fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-5 right-3 sm:right-5 left-3 sm:left-auto sm:w-96 z-[9990] rounded-2xl border border-emerald-400/50 bg-neutral-950/95 backdrop-blur-xl shadow-2xl shadow-black/75 p-3.5 flex items-start gap-3 animate-motivation-slide"
        >
          <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 shrink-0">
            <Volume2 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-extrabold text-emerald-300 uppercase tracking-wider">
              Rest Complete ({restAlertBanner.totalSec}s)
            </div>
            <p className="text-xs text-white font-semibold truncate mt-0.5">
              {restAlertBanner.exerciseName} — Set {restAlertBanner.setNumber}
            </p>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              Ready for your next set. Stay focused!
            </p>
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => {
                  startOrToggleSetRestTimer(
                    restAlertBanner.timerKey,
                    { id: restAlertBanner.exerciseId, name: restAlertBanner.exerciseName } as WorkoutExercise,
                    restAlertBanner.setNumber,
                    defaultRestSeconds
                  );
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Restart {defaultRestSeconds}s
              </button>
              <button
                type="button"
                onClick={() => setRestAlertBanner(null)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-neutral-200 text-[11px] font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRestAlertBanner(null)}
            aria-label={t('profile.ariaCloseRest')}
            className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Member 2FA Setup Modal */}
      {is2FAModalOpen && (
        <TwoFactorSetupModal
          isOpen={is2FAModalOpen}
          onClose={() => setIs2FAModalOpen(false)}
          username={currentUser}
          isAlreadyEnabled={!!matchedAccount?.twoFactorEnabled}
          currentSecret={matchedAccount?.twoFactorSecret || ''}
          currentBackupCodes={matchedAccount?.twoFactorBackupCodes || []}
          remainingBackupCodes={matchedAccount?.twoFactorBackupCodesRemaining}
          onSave2FA={handleSaveMember2FA}
          onDisable2FA={handleDisableMember2FA}
        />
      )}
    </div>
  );
};

const EmptyPlans: React.FC<{ onUpload: () => void }> = ({ onUpload }) => {
  const { t } = useLang();
  return (
    <div className="gym-card rounded-2xl border border-dashed border-white/15 bg-neutral-900/40 p-8 text-center">
      <div className="mx-auto w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-neutral-300 mb-3">
        <Play className="w-6 h-6" />
      </div>
      <p className="text-sm font-bold text-white">{t('empty.noPlans')}</p>
      <p className="text-[12px] text-neutral-500 mt-1 mb-4">{t('empty.noPlansHint')}</p>
      <button
        onClick={onUpload}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-500 hover:bg-red-400 text-white text-sm font-bold cursor-pointer"
      >
        <Upload className="w-4 h-4" /> {t('empty.upload')}
      </button>
    </div>
  );
};

export default GymApp;
