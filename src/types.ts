import type { TrainingProfile } from './lib/trainingProfile.js';

export interface BodyWeightEntry {
  id: string;
  date: string;       // YYYY-MM-DD
  weight: number;
  unit: WeightUnit;
  note?: string;
  updatedAt?: string;
}

export interface UserAccount {
  /** Set by the server when the account document still carries a legacy password hash. */
  hasLegacyPassword?: boolean;
  id: string;
  username: string;
  displayName?: string;
  password?: string;
  /** Set when a member files a forgotten-password request from the login screen. */
  passwordResetRequestedAt?: string | null;
  /** Set when the password last changed, so the admin can see how old it is. */
  passwordChangedAt?: string | null;
  role?: string;
  gender?: 'male' | 'female' | 'other' | string;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorBackupCodes?: string[];
  /**
   * How many unused recovery codes the account has left. The codes themselves live in
   * the server-side secret store, so the document only carries the count.
   */
  twoFactorBackupCodesRemaining?: number;
  twoFactorCreatedAt?: string;
  telegramUsername?: string;
  telegramChatId?: string;
  telegramNotificationsEnabled?: boolean;
  weightUnitPreference?: WeightUnit;
  waterIntake?: {
    date: string;
    glasses: number;
    goalGlasses?: number;
    targetLiters?: number;
    updatedAt?: string;
    timezoneOffsetMinutes?: number;
    reminderEnabled?: boolean;
    reminderIntervalMinutes?: number;
  };
  bodyWeightHistory?: BodyWeightEntry[];
  /**
   * The three answers from the setup card: training age, whether he follows a programme,
   * and his core lifts when he knows them. Optional because a member can skip the card.
   */
  trainingProfile?: TrainingProfile;
  restTimerPrefs?: {
    seconds?: number;
    sound?: string;
  };
  /**
   * This member's own website background: a compressed data URL plus its dim overlay.
   * It lives on the member's account document because it is their data; adminSettings
   * is admin-only, so a member write there is refused with "Forbidden".
   */
  websiteBackground?: {
    imageUrl: string;
    dimPercent: number;
    updatedAt: string;
  };
  /**
   * This member's own theme pick (a ThemeId). It lives on the account document for the
   * same reason the background does: adminSettings is admin-only, so a member can
   * neither read nor write a theme there.
   */
  theme?: string;
}

export interface AdminAccount {
  id: string;
  username: string;
  password?: string;
  role?: string;
  createdAt?: string;
  lastLogin?: string;
  notes?: string;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorBackupCodes?: string[];
  /**
   * How many unused recovery codes the account has left. The codes themselves live in
   * the server-side secret store, so the document only carries the count.
   */
  twoFactorBackupCodesRemaining?: number;
  twoFactorCreatedAt?: string;
}

export interface TelegramCapturedSender {
  chatId: string;
  username: string; // e.g. '@ebrahimayman' or ''
  firstName: string;
  lastName?: string;
  text: string;
  date: number;
  timestamp: string;
  isConfirmedCommand?: boolean;
}

export interface TelegramAuthorizedUser {
  id: string;
  telegramUsername: string; // e.g. '@ebrahimayman'
  chatId?: string; // numeric chat ID
  appUsername?: string; // e.g. 'mariem' or 'ebrahim'
  confirmed: boolean; // true once user has confirmed via the bot
  confirmedAt?: string;
  lastNotifiedAt?: string;
  isActive: boolean; // toggle delivery for this specific user
  role?: 'partner' | 'admin' | 'guest';
}

export interface TelegramAlertOptions {
  targetUsername?: string; // Delivers specifically to this single user account / telegram handle
  excludeUsername?: string; // Excludes sender from receiving their own alert (e.g. sender of chat or letter)
  adminSettings?: AdminSetting[];
  customConfig?: TelegramConfig;
  userAccounts?: UserAccount[];
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  enabled: boolean;
  notifySecurity: boolean;
  notifyWater?: boolean;
  waterReminderMinutes?: number;
  lastTestedAt?: string;
  whitelistedUsernames?: string[]; // e.g. ['@ebrahimayman', '@mariem']
  authorizedUsers?: TelegramAuthorizedUser[]; // Multi-user confirmed access registry
  capturedSenders?: TelegramCapturedSender[]; // Recent senders & messages detected from bot
  autoSyncProfiles?: boolean; // automatically sync telegram usernames from user profiles into whitelist
  webhookUrl?: string; // e.g. https://domain.vercel.app/api/telegram/webhook
  webhookEnabled?: boolean;
  webhookLastCheckedAt?: string;
  webhookStatusMessage?: string;
}

export interface TelegramDiagnosticReport {
  success: boolean;
  latencyMs: number;
  error?: string;
  checks: {
    tokenProvided: boolean;
    apiReachable: boolean;
    botAuthenticated: boolean;
    webhookHealthy: boolean;
  };
  bot?: {
    id: number | string;
    username: string;
    firstName: string;
    canJoinGroups?: boolean;
  };
  webhook?: {
    url?: string;
    pendingUpdateCount?: number;
    lastErrorMessage?: string;
  };
  testMessageSent: boolean;
  testMessageDelivered: boolean;
  testMessageError?: string;
  rawTelegramResponse?: any;
}

export const DEFAULT_TELEGRAM_CONFIG: TelegramConfig = {
  botToken: '',
  chatId: '',
  enabled: false,
  notifySecurity: true,
  notifyWater: true,
  waterReminderMinutes: 60,
  whitelistedUsernames: [],
  authorizedUsers: [],
  capturedSenders: [],
  autoSyncProfiles: false,
  webhookUrl: '',
  webhookEnabled: false
};

export interface AdminSetting {
  id: string;
  password?: string;
  username?: string;
  adminAccounts?: AdminAccount[];
  favicon?: string;
  autoLogoutMinutes?: number;
  autoLogoutEnabled?: boolean;
  loginLockoutSeconds?: number;
  loginMaxAttempts?: number;
  telegramConfig?: TelegramConfig;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorBackupCodes?: string[];
  /**
   * How many unused recovery codes the account has left. The codes themselves live in
   * the server-side secret store, so the document only carries the count.
   */
  twoFactorBackupCodesRemaining?: number;
  twoFactorCreatedAt?: string;
  imageUrl?: string;
  dimPercent?: number;
  /** Default member theme for the whole gym ('appTheme' settings doc). */
  defaultTheme?: string;
  /** A single member's chosen theme. Unused on adminSettings now that the member's
   *  choice lives on their own account document (`UserAccount.theme`). */
  theme?: string;
  updatedAt?: string;
}

export interface UserActivityLog {
  id: string;
  username: string;
  action: string;
  details: string;
  timestamp: string;
}

// ==========================================
// GYM / WORKOUT MODELS
// ==========================================

export interface WorkoutExercise {
  id: string;
  name: string;           // Exercise name
  day?: string;           // Linked day / section header (e.g. "Day 1 - Push")
  sets?: string;          // Number of sets (e.g. "4")
  reps?: string;          // Repetitions (e.g. "5-12")
  targetRpe?: string;     // Target / prescribed RPE from uploaded sheet or coach (e.g. "8", "7-8")
  targetRir?: string;     // Target / prescribed RIR (Reps In Reserve) from uploaded sheet or coach (e.g. "2", "1-2")
  notes?: string;         // Coach notes / form cues
  videoUrl?: string;      // Demo video link
  /** Rest after each set, in seconds. Absent means "no rest set for this exercise",
   *  which is not the same as zero: the timer then uses the member's Profile default. */
  restSeconds?: number;
  /** The catalogue entry this exercise was decided to be, when an admin mapped its name.
   *  Absent means nobody has decided yet; the name is then matched against the catalogue's
   *  own names and aliases, and an unmapped name shows as not in the catalogue. */
  catalogueId?: string;
  isSuperset?: boolean;   // Highlighted as superset exercise
  supersetGroup?: string; // Optional superset group label (e.g. "SS1", "A1")
}

export type WeightUnit = 'kg' | 'lbs';

/** What kind of set this was. Absent means a working set, which is what every set
 *  logged before types existed is, so no old row changes meaning. */
export type SetType = 'working' | 'warmup' | 'drop' | 'failure';

export interface SetLogEntry {
  setNumber: number; // 1, 2, 3...
  /** Working by default. A warm-up set is logged and shown but never counts toward
   *  records, personal bests or working-set volume. */
  setType?: SetType;
  weight: string;    // Weight lifted (e.g. "80")
  unit?: WeightUnit; // Weight unit ("kg" or "lbs")
  reps: string;      // Reps completed (e.g. "10")
  rpe?: string;      // Rate of Perceived Exertion (e.g. "8", "8.5")
  rir?: string;      // Reps In Reserve (RIR / RIP, e.g. "2")
  /**
   * When this set was performed (ISO). Written once, when the set first holds a value,
   * and never rewritten by an ordinary edit, so correcting an old week cannot move the
   * set into a newer window. Cleared when the set is cleared. Absent on imported and
   * legacy rows, which are never back-filled with a guessed time.
   */
  performedAt?: string;
  /**
   * The device's UTC offset, in minutes east of UTC, at the moment the set was performed. It is
   * written with performedAt and travels with it, so a set performed in another timezone or on
   * the other side of a daylight-saving change still belongs to the day it was actually done.
   * Absent on sets saved before this existed, which fall back to the reader's current offset.
   */
  performedOffsetMinutes?: number;
}

export interface ExerciseLogEntry {
  sets?: string;
  reps?: string;
  weight?: string;
  unit?: WeightUnit;
  setEntries?: SetLogEntry[]; // Per-set weight (with unit), reps, RPE & RIR log
  notes?: string;
  noteEnabled?: boolean;      // Checkbox toggle state for this exercise + week note
  day?: string;
  updatedAt?: string;
}

export interface WarmupExercise {
  id: string;
  name: string;
  minutes?: string;     // Dedicated warm-up duration in minutes (e.g. "5")
  targetSets?: string;  // Structured target set count (e.g. "2")
  target?: string;      // Optional reps/cue or legacy combined target (e.g. "12 reps", "2 x 12")
  notes?: string;
}

export interface WarmupLogEntry {
  completed?: boolean;
  minutesCompleted?: string;    // Optional logged duration in minutes
  setEntries?: SetLogEntry[];   // Separate warm-up sets (weight, unit, reps, rpe)
  notes?: string;
  updatedAt?: string;
}

export interface WorkoutSession {
  id: string;
  weekKey: string;
  startedAt: string;   // ISO, written when the member starts the session
  endedAt?: string;    // ISO, written when the member finishes it
  /*
   * Set when the session was finished after it had been open longer than a session may
   * claim (see SESSION_MAX_MINUTES in GymApp). The value is the cap that was applied, so
   * the row says why its duration is what it is instead of quietly holding a two-day
   * "session". Absent on every session that was finished inside the cap, and on every
   * session written before this existed.
   */
  cappedAtMinutes?: number;
  /* The plan day the session trained, e.g. "Day 1 - Torso A". An empty string means
     the member started it with All Days selected; sessions written before the app
     recorded days have no day at all, so their day is unknown, not All Days. */
  day?: string;
}

export interface WorkoutPlan {
  id: string;
  ownerUsername: string;         // The gym member this plan belongs to (data isolation key)
  title: string;
  description?: string;
  instructions?: string;         // Extracted from Information / Instructions sheet tab
  sheetName?: string;            // Original Excel sheet tab name
  defaultWeightUnit?: WeightUnit;// Preferred default weight unit ('kg' or 'lbs')
  weeks: number;                 // Optional repeatable duration in weeks (>= 1)
  hasRpeColumn?: boolean;        // Whether the uploaded/created plan includes an RPE column
  hasRirColumn?: boolean;        // Whether the uploaded/created plan includes an RIR (RIP) column
  warmupExercises?: WarmupExercise[]; // Dedicated warm-up exercises at the top of the plan
  warmupLogs?: { [weekKey: string]: { [warmupId: string]: WarmupLogEntry } }; // Separate warm-up set logs per week
  exercises: WorkoutExercise[];
  sourceFileName?: string;       // Original uploaded sheet file name
  createdBy: string;             // Username that created/uploaded the plan
  assignedByAdmin?: boolean;     // true when an admin uploaded & assigned the plan
  progress?: { [weekKey: string]: string[] }; // weekKey (e.g. "w1") -> completed exercise IDs
  sessions?: WorkoutSession[];     // Real start/end pairs; duration is their difference only
  exerciseLogs?: { [weekKey: string]: { [exerciseId: string]: ExerciseLogEntry } }; // Logged sets, weights (kg/lbs), reps, RPE, RIR & notes per week/exercise
  previousLogs?: { [exerciseId: string]: ExerciseLogEntry }; // Last recorded performance snapshot before current edit
  createdAt: string;
  updatedAt?: string;
}
