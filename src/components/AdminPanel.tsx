import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { DbCopyPanel } from './DbCopyPanel';
import { Dialog } from './admin/Dialog';
import { 
  Users, KeyRound, UserPlus, Lock, LogOut, CheckCircle, AlertCircle, 
  Trash2, Edit3, ShieldAlert, ShieldCheck, Database, RefreshCw, Home,
  LogIn, Eye, EyeOff, MessageSquareHeart, Gift, Calendar, Mail, HelpCircle, Images, 
  Clock, Search, Sparkles, Heart, ImageIcon, Upload, Download, FileText,
  Check, X, Sliders, User, HeartHandshake, Link, Unlink, Activity, Play,
  CheckCircle2, XCircle, AlertTriangle, Bug, Terminal, Copy, FileCheck, ChevronDown, ChevronUp,
  Crown, Plus, Shield, DollarSign, Layers, Ticket, Tag, Percent,
  Compass, Navigation, ChevronRight, Wrench, Code, Cake, Timer, SlidersHorizontal, Send,
  Music, Headphones, Volume2, VolumeX, Pause, ExternalLink, Dumbbell, Globe, Palette, Library,
  GripVertical, RotateCcw
} from 'lucide-react';
import { apiTwoFactorSetup, authFetch } from '../lib/authClient';
import { useLang } from '../lib/lang';
import { DEFAULT_THEME, THEME_IDS, THEME_META, ThemeId, isThemeId } from '../lib/theme';
import { formatDateTime } from '../lib/i18n';
import { actionLabel, addressFrom, detailsText, isTestRow, matchesActivityQuery, rowTime } from '../lib/activityText';

/** The tester's six categories, in the panel's language. */
/** A test status, in the panel's language. The case id stays English; this is the label. */
const TEST_STATUS_AR: Record<string, string> = { all: 'الكل', passed: 'نجح', warning: 'تحذير', failed: 'فشل' };

const CATEGORY_AR: Record<string, string> = {
  'Database & Cloud Services': 'قواعد البيانات والسحابة',
  'Data Schema & Integrity': 'بنية البيانات وسلامتها',
  'Workout & Telegram Engine': 'محرك التمرين وتيليجرام',
  'Browser & Runtime APIs': 'المتصفح وواجهات التشغيل',
  'Component & Navigation': 'المكوّنات والتنقل',
  'Responsiveness & Layout': 'التوافق مع الشاشات والتخطيط',
};

import imageCompression from 'browser-image-compression';
import { 
  UserAccount, AdminSetting, AdminAccount, UserActivityLog,
  TelegramConfig, DEFAULT_TELEGRAM_CONFIG,
  TelegramAuthorizedUser, TelegramCapturedSender, TelegramDiagnosticReport
} from '../types';
import { runAutomatedWebsiteTests, FullTestReport, TestCaseResult } from '../utils/autoTester';
import CatalogueAdmin from './admin/catalogue/CatalogueAdmin';
import { SEED_CATALOG } from '../lib/exerciseCatalog/catalog.seed';
import { apiRepository } from '../lib/exerciseCatalog/library/repository';
import { 
  getTelegramConfig, 
  saveTelegramConfig as persistTelegramConfig, 
  testTelegramConnection,
  runTelegramBotDiagnostics,
  setTelegramWebhook,
  getTelegramWebhookInfo,
  deleteTelegramWebhook,
  extractTelegramUsernamesFromProfiles,
  mergeProfileUsernamesIntoWhitelist,
  sendDirectTelegramMessage,
  addAuthorizedTelegramUser,
  removeAuthorizedTelegramUser,
  toggleAuthorizedTelegramUserStatus,
  fetchTelegramChatIdsFromUpdates,
  fetchTelegramChatIdsDetailed,
  fetchCapturedTelegramSenders,
  clearCapturedTelegramSenders,
  autoResolveTelegramUsers,
  testTelegramMultiBroadcast,
  syncTelegramBotCommands,
  TELEGRAM_COMMAND_DEFINITIONS
} from '../lib/telegramService';

import { HorizontalScrollWrapper } from './HorizontalScrollWrapper';
import { SecurityLogsDashboard } from './SecurityLogsDashboard';
import { AdminWorkoutManager } from './gym/AdminWorkoutManager';
import { AdminPackagesSection } from './admin/AdminPackagesSection';
import { MemberAssignmentTable } from './admin/MemberAssignmentTable';
import {
  readStoredNavOrder,
  storeNavOrder,
  clearStoredNavOrder,
  orderSections,
  moveSection,
} from './admin/navOrder';
import { EntitlementStoreProvider } from './admin/entitlementStore';
import { TwoFactorSetupModal } from './TwoFactorSetupModal';
import { saveUserAccountDoc, 
  deleteUserAccountDoc, 
  saveAdminSettingDoc,
  subscribeToActivityLogs,
  clearAllActivityLogs,
  getFirestoreActivityLogs,
  purgeSeededActivityLogs,
  logActivity,
  useDatabaseStatus,
  useSupabaseTableDiagnostics,
  TableDiagnosticStatus,
  migrateAndDeduplicateFirestoreToSupabase,
  MigrationResult,
  syncAllDataToSupabase,
  SupabaseSyncSummary,
  SYNC_TABLES_LIST,
  SyncTableKey,
  syncSingleTableFirestoreToSupabase,
  syncSingleTableSupabaseToFirestore,
  syncAllTablesFirestoreToSupabase,
  syncAllTablesSupabaseToFirestore,
  TableSyncResult,
  getFirestoreUserAccounts,
  cascadeUsernameRename
} from '../lib/syncService';
import { validateUsernameAvailability } from '../lib/usernameUtils';
import { isSupabaseConfigured } from '../lib/supabase';
import { isFirestoreOnline } from '../lib/firebase';
import { hashPassword } from '../utils/crypto';
import ExerciseMappingPanel from './admin/ExerciseMappingPanel';

export const SUPABASE_SCHEMA_FIX_SQL = `-- COMPLETE ALL-IN-ONE SUPABASE SCHEMA SETUP SCRIPT
-- Paste into Supabase Dashboard -> SQL Editor and click "Run"

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. User Accounts Table
CREATE TABLE IF NOT EXISTS public.user_accounts (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT,
  display_name TEXT,
  gender TEXT,
  weight_unit_preference TEXT DEFAULT 'kg',
  role TEXT DEFAULT 'user',
  visible_tabs JSONB,
  two_factor_enabled BOOLEAN DEFAULT FALSE,
  two_factor_secret TEXT,
  two_factor_backup_codes JSONB DEFAULT '[]'::jsonb,
  two_factor_created_at TIMESTAMPTZ,
  telegram_username TEXT,
  telegram_chat_id TEXT,
  telegram_notifications_enabled BOOLEAN DEFAULT TRUE,
  water_intake JSONB,
  body_weight_history JSONB DEFAULT '[]'::jsonb,
  rest_timer_prefs JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS weight_unit_preference TEXT DEFAULT 'kg';
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN DEFAULT FALSE;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS two_factor_secret TEXT;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS two_factor_backup_codes JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS two_factor_created_at TIMESTAMPTZ;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS telegram_username TEXT;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS telegram_notifications_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS water_intake JSONB;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS body_weight_history JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.user_accounts ADD COLUMN IF NOT EXISTS rest_timer_prefs JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_accounts_username_lower
  ON public.user_accounts (LOWER(TRIM(username)));
ALTER TABLE public.user_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "User accounts access policy" ON public.user_accounts;
CREATE POLICY "User accounts access policy" ON public.user_accounts FOR ALL USING (true) WITH CHECK (true);

-- 2. Profiles Table
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower
  ON public.profiles (LOWER(TRIM(username)));
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Profiles access policy" ON public.profiles;
CREATE POLICY "Profiles access policy" ON public.profiles FOR ALL USING (true) WITH CHECK (true);

-- Auto-sync trigger from user_accounts to profiles & cascade username renames to workout_plans
CREATE OR REPLACE FUNCTION public.handle_user_account_sync_profile()
RETURNS TRIGGER AS $$
BEGIN
  BEGIN
    INSERT INTO public.profiles (id, username, display_name)
    VALUES (NEW.id, NEW.username, COALESCE(NEW.display_name, NEW.username))
    ON CONFLICT (id) DO UPDATE
    SET username = EXCLUDED.username,
        display_name = EXCLUDED.display_name,
        updated_at = NOW();
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  IF TG_OP = 'UPDATE' AND LOWER(TRIM(OLD.username)) IS DISTINCT FROM LOWER(TRIM(NEW.username)) THEN
    BEGIN
      UPDATE public.workout_plans
      SET owner_username = NEW.username,
          updated_at = NOW()
      WHERE LOWER(TRIM(owner_username)) = LOWER(TRIM(OLD.username));

      UPDATE public.workout_plans
      SET created_by = NEW.username
      WHERE LOWER(TRIM(created_by)) = LOWER(TRIM(OLD.username));
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS on_user_account_sync_profile ON public.user_accounts;
CREATE TRIGGER on_user_account_sync_profile
  AFTER INSERT OR UPDATE ON public.user_accounts
  FOR EACH ROW EXECUTE FUNCTION public.handle_user_account_sync_profile();

-- 3. Activity Logs Table
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT,
  timestamp TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Activity logs access policy" ON public.activity_logs;
CREATE POLICY "Activity logs access policy" ON public.activity_logs FOR ALL USING (true) WITH CHECK (true);

-- 4. Admin Settings Table
CREATE TABLE IF NOT EXISTS public.admin_settings (
  id TEXT PRIMARY KEY,
  password TEXT,
  username TEXT,
  admin_accounts JSONB,
  visible_tabs JSONB,
  favicon TEXT,
  image_url TEXT,
  dim_percent INT,
  auto_logout_minutes INT DEFAULT 15,
  auto_logout_enabled BOOLEAN DEFAULT FALSE,
  login_lockout_seconds INT DEFAULT 60,
  login_max_attempts INT DEFAULT 5,
  telegram_config JSONB,
  two_factor_enabled BOOLEAN DEFAULT FALSE,
  two_factor_secret TEXT,
  two_factor_backup_codes JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS admin_accounts JSONB;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS telegram_config JSONB;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS dim_percent INT;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS login_lockout_seconds INT DEFAULT 60;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS login_max_attempts INT DEFAULT 5;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN DEFAULT FALSE;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS two_factor_secret TEXT;
ALTER TABLE public.admin_settings ADD COLUMN IF NOT EXISTS two_factor_backup_codes JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin settings access policy" ON public.admin_settings;
CREATE POLICY "Admin settings access policy" ON public.admin_settings FOR ALL USING (true) WITH CHECK (true);

-- 5. Workout Plans Table
CREATE TABLE IF NOT EXISTS public.workout_plans (
  id TEXT PRIMARY KEY,
  owner_username TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  instructions TEXT,
  sheet_name TEXT,
  default_weight_unit TEXT DEFAULT 'kg',
  weeks INT DEFAULT 1,
  has_rpe_column BOOLEAN DEFAULT FALSE,
  has_rir_column BOOLEAN DEFAULT FALSE,
  warmup_exercises JSONB DEFAULT '[]'::jsonb,
  warmup_logs JSONB DEFAULT '{}'::jsonb,
  exercises JSONB DEFAULT '[]'::jsonb,
  source_file_name TEXT,
  created_by TEXT,
  assigned_by_admin BOOLEAN DEFAULT FALSE,
  progress JSONB DEFAULT '{}'::jsonb,
  exercise_logs JSONB DEFAULT '{}'::jsonb,
  previous_logs JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS instructions TEXT;
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS sheet_name TEXT;
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS default_weight_unit TEXT DEFAULT 'kg';
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS has_rpe_column BOOLEAN DEFAULT FALSE;
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS has_rir_column BOOLEAN DEFAULT FALSE;
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS warmup_exercises JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS warmup_logs JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS exercise_logs JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.workout_plans ADD COLUMN IF NOT EXISTS previous_logs JSONB DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS idx_workout_plans_owner_lower
  ON public.workout_plans (LOWER(TRIM(owner_username)));
ALTER TABLE public.workout_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Workout plans access policy" ON public.workout_plans;
CREATE POLICY "Workout plans access policy" ON public.workout_plans FOR ALL USING (true) WITH CHECK (true);`;

const getLogIcon = (action: string) => {
  const normalized = action.toLowerCase();
  if (normalized.includes('login')) return <LogIn className="w-3.5 h-3.5 text-emerald-400" />;
  if (normalized.includes('logout')) return <LogOut className="w-3.5 h-3.5 text-neutral-400" />;
  if (normalized.includes('created')) return <Sparkles className="w-3.5 h-3.5 text-rose-400" />;
  if (normalized.includes('updated')) return <Edit3 className="w-3.5 h-3.5 text-sky-400" />;
  if (normalized.includes('deleted')) return <Trash2 className="w-3.5 h-3.5 text-rose-500" />;
  if (normalized.includes('reacted')) return <Heart className="w-3.5 h-3.5 text-pink-400 fill-pink-400 animate-pulse" />;
  if (normalized.includes('sent') || normalized.includes('letter')) return <Mail className="w-3.5 h-3.5 text-indigo-400" />;
  if (normalized.includes('chat')) return <MessageSquareHeart className="w-3.5 h-3.5 text-rose-400" />;
  return <Database className="w-3.5 h-3.5 text-blue-400" />;
};

// The sync grid prints the raw status string from the diagnostics probe. Map the
// words it can return to translated labels; anything unmapped keeps the raw value.
const SYNC_STATUS_KEY: Record<string, string> = {
  unconfigured: 'sync.status.unconfigured',
  missing: 'sync.status.missing',
  error: 'sync.status.error',
};

interface AdminPanelProps {
  userAccounts: UserAccount[];
  adminSettings: AdminSetting[];
  onLogout: () => void;
  onUsernameChanged?: (newUsername: string) => Promise<void> | void;
  /** The roster is read from the server, so a create or a delete has to ask for it again. */
  onRosterChanged?: () => Promise<void> | void;
}

/** Where the last auto-test report is kept, so the section opens with an answer. */
const LAST_TEST_REPORT_KEY = 'gym_admin_last_test_report';

/** The section a fresh load lands on: the hash when it names one, otherwise the accounts. */
function initialSectionId(): string {
  const fromHash = typeof window === 'undefined' ? '' : window.location.hash.replace('#', '');
  return fromHash && /_section$/.test(fromHash) ? fromHash : 'users_section';
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ 
  userAccounts, 
  adminSettings, 
  onLogout,
  onUsernameChanged,
  onRosterChanged
}) => {
  const { t, lang, toggleLang } = useLang();
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newUserGender, setNewUserGender] = useState<string>('male');
  const [newUserTelegram, setNewUserTelegram] = useState('');
  /** The create/edit user form is a dialog, opened by the button or a row's pencil. */
  const [userFormOpen, setUserFormOpen] = useState(false);
  /** The SEO form is a dialog: the section keeps the status, the editing happens over it. */
  const [seoFormOpen, setSeoFormOpen] = useState(false);
  /** Authorizing a Telegram user is a dialog; the directory below it is the section. */
  const [tgAuthorizeOpen, setTgAuthorizeOpen] = useState(false);
  /** The bot token, group chat and webhook form is a dialog on the settings sub-tab. */
  const [tgSettingsOpen, setTgSettingsOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const closeUserForm = useCallback(() => {
    setUserFormOpen(false);
    setEditingUser(null);
    setEditingUsername('');
    setEditingDisplayName('');
    setEditingPassword('');
    setEditingUserTelegram('');
    setUserErrorMsg(null);
  }, []);
  const [editingUsername, setEditingUsername] = useState('');
  const [editingDisplayName, setEditingDisplayName] = useState('');
  const [editingPassword, setEditingPassword] = useState('');
  const [editingUserGender, setEditingUserGender] = useState<string>('male');
  const [editingUserTelegram, setEditingUserTelegram] = useState('');
  const [userToDelete, setUserToDelete] = useState<UserAccount | null>(null);
  const [toast, setToast] = useState<{ id: number; type: 'error' | 'success'; text: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'error' | 'success', text: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = Date.now();
    setToast({ id, type, text });
    toastTimerRef.current = setTimeout(() => {
      setToast(prev => (prev?.id === id ? null : prev));
    }, 5000);
  }, []);
  const [confirmActionDialog, setConfirmActionDialog] = useState<{
    title: string;
    subtitle: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isConfirmActionRunning, setIsConfirmActionRunning] = useState(false);

  // Telegram Bot & Alert Notifications State
  const [telegramConfig, setTelegramConfig] = useState<TelegramConfig>(() => {
    const doc = adminSettings.find(s => s.id === 'telegramConfig');
    return doc?.telegramConfig || getTelegramConfig(adminSettings);
  });
  const [showBotToken, setShowBotToken] = useState(false);
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);
  const [telegramTestStatus, setTelegramTestStatus] = useState<{ success: boolean; message: string } | null>(null);
  const [isSavingTelegram, setIsSavingTelegram] = useState(false);
  const [telegramSaveStatus, setTelegramSaveStatus] = useState<string | null>(null);

  useEffect(() => {
    const doc = adminSettings.find(s => s.id === 'telegramConfig');
    if (doc?.telegramConfig) {
      setTelegramConfig(doc.telegramConfig);
    }
  }, [adminSettings]);

  const [isResolvingChatIds, setIsResolvingChatIds] = useState(false);
  const [autoResolveStatus, setAutoResolveStatus] = useState<string | null>(null);
  const [detectedSenders, setDetectedSenders] = useState<TelegramCapturedSender[]>(() => {
    return telegramConfig.capturedSenders || [];
  });
  const [isRefreshingSenders, setIsRefreshingSenders] = useState(false);
  const [selectedLinkTargets, setSelectedLinkTargets] = useState<{ [chatId: string]: string }>({});
  const [linkingSenderChatId, setLinkingSenderChatId] = useState<string | null>(null);
  const [copiedChatId, setCopiedChatId] = useState<string | null>(null);

  // Load any cached or server senders on mount
  useEffect(() => {
    fetchCapturedTelegramSenders().then(senders => {
      if (Array.isArray(senders) && senders.length > 0) {
        setDetectedSenders(senders);
      }
    });
  }, []);

  const handleAutoResolveChatIds = async () => {
    if (!telegramConfig.botToken.trim()) {
      setAutoResolveStatus(t('admin.tg.errBotTokenFirst'));
      setTimeout(() => setAutoResolveStatus(null), 4000);
      return;
    }

    setIsResolvingChatIds(true);
    setAutoResolveStatus(null);
    try {
      const res = await autoResolveTelegramUsers(telegramConfig, userAccounts);
      setTelegramConfig(res.updatedConfig);
      if (res.allSenders) {
        setDetectedSenders(res.allSenders);
      }
      await persistTelegramConfig(res.updatedConfig, async (setting) => {
        await saveAdminSettingDoc(setting);
      });

      if (res.newlyResolvedCount > 0) {
        const usernamesList = res.resolvedUsers.map(u => `${u.username} (ID: ${u.chatId})`).join(', ');
        setAutoResolveStatus(`🎉 Success! Auto-detected & verified Chat IDs for ${res.newlyResolvedCount} user(s): ${usernamesList}!`);
      } else {
        const totalKnown = (res.updatedConfig.authorizedUsers || []).filter(u => u.chatId && u.confirmed).length;
        const sendersFound = res.allSenders?.length || 0;
        if (sendersFound > 0) {
          const senderPreview = res.allSenders.slice(0, 3).map(s => `${s.username || s.firstName || 'User'} (ID: ${s.chatId})`).join(', ');
          setAutoResolveStatus(`ℹ️ Found ${sendersFound} recent message(s) from Telegram (${senderPreview}). You can link any of them instantly using the "⚡ Link & Verify" button in the Detected Senders card below!`);
        } else {
          setAutoResolveStatus(`ℹ️ Found ${totalKnown} active user(s) with Chat IDs. To add someone new, ask them to open your bot in Telegram and send "start" or "confirm", then click this button again!`);
        }
      }
    } catch (e: any) {
      setAutoResolveStatus(`❌ Failed to resolve updates: ${e.message || String(e)}`);
    } finally {
      setIsResolvingChatIds(false);
      setTimeout(() => setAutoResolveStatus(null), 8000);
    }
  };

  const handleRefreshDetectedSenders = async () => {
    if (!telegramConfig.botToken.trim()) {
      setAutoResolveStatus(t('admin.tg.errBotTokenFirst'));
      setTimeout(() => setAutoResolveStatus(null), 3000);
      return;
    }
    setIsRefreshingSenders(true);
    try {
      const detailed = await fetchTelegramChatIdsDetailed(telegramConfig.botToken);
      if (detailed.senders) {
        setDetectedSenders(detailed.senders);
        setTelegramConfig(prev => ({
          ...prev,
          capturedSenders: detailed.senders
        }));
      }
      if (detailed.webhookReleased) {
        setAutoResolveStatus(t('admin.tg.noteWebhookUnlocked'));
      } else {
        setAutoResolveStatus(`⚡ Retrieved ${detailed.senders?.length || 0} recent message(s) from Telegram Bot!`);
      }
    } catch (err: any) {
      setAutoResolveStatus(`Failed to fetch updates: ${err.message || String(err)}`);
    } finally {
      setIsRefreshingSenders(false);
      setTimeout(() => setAutoResolveStatus(null), 6000);
    }
  };

  const handleClearDetectedSenders = () => {
    setConfirmActionDialog({
      title: 'Clear Recent Telegram History?',
      subtitle: 'Detected Senders Cache',
      message: t('admin.tg.confirmClearHistory'),
      confirmLabel: 'Clear History',
      onConfirm: async () => {
        await clearCapturedTelegramSenders();
        setDetectedSenders([]);
        setTelegramConfig(prev => ({ ...prev, capturedSenders: [] }));
        setAutoResolveStatus(t('admin.tg.okHistoryCleared'));
        setTimeout(() => setAutoResolveStatus(null), 3000);
      }
    });
  };

  const handleReleaseWebhookAndPull = async () => {
    if (!telegramConfig.botToken.trim()) {
      setAutoResolveStatus(t('admin.tg.errBotTokenFirst'));
      setTimeout(() => setAutoResolveStatus(null), 3000);
      return;
    }
    setIsRefreshingSenders(true);
    setAutoResolveStatus(t('admin.tg.noteReleasing'));
    try {
      await deleteTelegramWebhook(telegramConfig.botToken);
      await new Promise(r => setTimeout(r, 400));
      const detailed = await fetchTelegramChatIdsDetailed(telegramConfig.botToken);
      if (detailed.senders) {
        setDetectedSenders(detailed.senders);
        setTelegramConfig(prev => ({
          ...prev,
          webhookEnabled: false,
          capturedSenders: detailed.senders
        }));
      }
      setAutoResolveStatus(`🎉 Webhook released! Successfully retrieved ${detailed.senders?.length || 0} messages from Telegram!`);
    } catch (err: any) {
      setAutoResolveStatus(`Error: ${err.message || String(err)}`);
    } finally {
      setIsRefreshingSenders(false);
      setTimeout(() => setAutoResolveStatus(null), 6000);
    }
  };

  const handleQuickLinkSender = async (sender: TelegramCapturedSender) => {
    const rawTarget = (
      selectedLinkTargets[sender.chatId] ||
      sender.username ||
      activeCombinedWhitelist[0] ||
      (userAccounts[0] ? `account:${userAccounts[0].username}` : '')
    ).trim();
    if (!rawTarget) {
      setAutoResolveStatus(t('admin.tg.errSelectHandle'));
      setTimeout(() => setAutoResolveStatus(null), 3000);
      return;
    }
    setLinkingSenderChatId(sender.chatId);
    try {
      let matchedAccount = undefined as typeof userAccounts[number] | undefined;
      let cleanUser = '';

      if (rawTarget.startsWith('account:')) {
        const targetAccName = rawTarget.slice('account:'.length).trim();
        matchedAccount = userAccounts.find(
          acc => acc.username.toLowerCase().trim() === targetAccName.toLowerCase()
        );
        const preferredHandle = matchedAccount?.telegramUsername || sender.username || targetAccName;
        cleanUser = preferredHandle.startsWith('@')
          ? preferredHandle.toLowerCase().trim()
          : `@${preferredHandle.toLowerCase().trim()}`;
      } else {
        cleanUser = rawTarget.startsWith('@')
          ? rawTarget.toLowerCase().trim()
          : `@${rawTarget.toLowerCase().trim()}`;
        const bareTarget = cleanUser.replace(/^@/, '');
        matchedAccount = userAccounts.find(
          acc =>
            (acc.telegramUsername && acc.telegramUsername.toLowerCase().trim().replace(/^@/, '') === bareTarget) ||
            acc.username.toLowerCase().trim() === bareTarget
        );
      }

      const existingAuth = (telegramConfig.authorizedUsers || []).find(
        u => u.telegramUsername.toLowerCase().trim() === cleanUser
      );
      const boundAppUsername = matchedAccount?.username || existingAuth?.appUsername || cleanUser.replace(/^@/, '');

      const updatedWithUser = addAuthorizedTelegramUser(telegramConfig, {
        telegramUsername: cleanUser,
        chatId: sender.chatId,
        appUsername: boundAppUsername,
        role: existingAuth?.role || 'partner',
        confirmed: true
      });

      const currentWhitelist = updatedWithUser.whitelistedUsernames || [];
      const updated = currentWhitelist.some(w => w.toLowerCase().trim() === cleanUser)
        ? updatedWithUser
        : { ...updatedWithUser, whitelistedUsernames: [...currentWhitelist, cleanUser] };

      setTelegramConfig(updated);
      setSelectedLinkTargets(prev => {
        const next = { ...prev };
        delete next[sender.chatId];
        return next;
      });
      await persistTelegramConfig(updated, async (setting) => {
        await saveAdminSettingDoc(setting);
      });

      setAutoResolveStatus(`🎉 Linked & Whitelisted ${cleanUser} → "${boundAppUsername}" (Chat ID ${sender.chatId})!`);
    } catch (err: any) {
      setAutoResolveStatus(`Failed to link user: ${err.message || String(err)}`);
    } finally {
      setLinkingSenderChatId(null);
      setTimeout(() => setAutoResolveStatus(null), 6000);
    }
  };

  const handleCopyChatId = (chatId: string) => {
    try {
      navigator.clipboard.writeText(chatId);
      setCopiedChatId(chatId);
      setTimeout(() => setCopiedChatId(null), 2500);
    } catch (e) {
      // ignore
    }
  };


  const handleTestTelegramConnection = async () => {
    if (!telegramConfig.botToken.trim()) {
      setTelegramTestStatus({
        success: false,
        message: t('admin.tg.errBotTokenRequired')
      });
      return;
    }

    setIsTestingTelegram(true);
    setTelegramTestStatus(null);
    try {
      // 1. Try to auto-resolve any missing Chat IDs from Telegram first
      let currentCfg = telegramConfig;
      try {
        const resolveRes = await autoResolveTelegramUsers(telegramConfig, userAccounts);
        if (resolveRes.newlyResolvedCount > 0) {
          currentCfg = resolveRes.updatedConfig;
          setTelegramConfig(currentCfg);
          await persistTelegramConfig(currentCfg, async (setting) => {
            await saveAdminSettingDoc(setting);
          });
        }
      } catch (rErr) {
        console.warn("Auto-resolve during test skipped:", rErr);
      }

      // 2. Dispatch multi-broadcast test alert to all recipients
      const result = await testTelegramMultiBroadcast(currentCfg);
      setTelegramTestStatus({
        success: result.success,
        message: result.message
      });
    } catch (err: any) {
      setTelegramTestStatus({
        success: false,
        message: err.message || 'Failed to ping Telegram Bot API'
      });
    } finally {
      setIsTestingTelegram(false);
    }
  };

  const handleSaveTelegramConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSavingTelegram(true);
    setTelegramSaveStatus(null);
    try {
      await persistTelegramConfig(telegramConfig, async (setting) => {
        await saveAdminSettingDoc(setting);
      });
      setTelegramSaveStatus(t('admin.tg.okConfigSaved'));
      setTgSettingsOpen(false);
      setTimeout(() => setTelegramSaveStatus(null), 4000);
    } catch (err: any) {
      setTelegramTestStatus({
        success: false,
        message: t('admin.tg.errSaveFailed') + ' ' + (err.message || String(err))
      });
    } finally {
      setIsSavingTelegram(false);
    }
  };

  // ==========================================
  // TELEGRAM WHITELIST & WEBHOOK MANAGEMENT
  // ==========================================
  const [newWhitelistUsername, setNewWhitelistUsername] = useState('');

  // Discovered Telegram usernames across registered user accounts
  const discoveredProfileUsernames = useMemo(() => {
    return extractTelegramUsernamesFromProfiles(userAccounts);
  }, [userAccounts]);

  // Combined active whitelist: manual whitelist entries; only merges member profile usernames when explicitly opted in
  const activeCombinedWhitelist = useMemo(() => {
    const manual = telegramConfig.whitelistedUsernames || [];
    if (telegramConfig.autoSyncProfiles === true) {
      return mergeProfileUsernamesIntoWhitelist(manual, userAccounts);
    }
    return manual;
  }, [telegramConfig.whitelistedUsernames, telegramConfig.autoSyncProfiles, userAccounts]);

  // Webhook form state
  const [webhookInputUrl, setWebhookInputUrl] = useState<string>(() => {
    if (telegramConfig.webhookUrl) return telegramConfig.webhookUrl;
    if (typeof window !== 'undefined' && window.location.origin) {
      return `${window.location.origin}/api/telegram/webhook`;
    }
    return '';
  });
  const [isManagingWebhook, setIsManagingWebhook] = useState(false);
  const [webhookInfoData, setWebhookInfoData] = useState<any | null>(null);
  const [webhookStatusNotice, setWebhookStatusNotice] = useState<{ success: boolean; message: string } | null>(null);

  // Synchronize webhookInputUrl if telegramConfig.webhookUrl changes
  useEffect(() => {
    if (telegramConfig.webhookUrl) {
      setWebhookInputUrl(telegramConfig.webhookUrl);
    }
  }, [telegramConfig.webhookUrl]);

  // Whitelist Handlers
  const handleAddWhitelistUsername = () => {
    const raw = newWhitelistUsername.trim();
    if (!raw) return;
    const clean = raw.startsWith('@') ? raw.toLowerCase() : `@${raw.toLowerCase()}`;
    const current = telegramConfig.whitelistedUsernames || [];
    if (!current.includes(clean)) {
      setTelegramConfig(prev => ({
        ...prev,
        whitelistedUsernames: [...(prev.whitelistedUsernames || []), clean]
      }));
    }
    setNewWhitelistUsername('');
  };

  const handleRemoveWhitelistUsername = (userToRemove: string) => {
    setTelegramConfig(prev => ({
      ...prev,
      whitelistedUsernames: (prev.whitelistedUsernames || []).filter(u => u.toLowerCase() !== userToRemove.toLowerCase())
    }));
  };

  const handleSyncAllProfilesToWhitelist = () => {
    const merged = mergeProfileUsernamesIntoWhitelist(telegramConfig.whitelistedUsernames || [], userAccounts);
    setTelegramConfig(prev => ({
      ...prev,
      whitelistedUsernames: merged
    }));
    setTelegramSaveStatus(`Auto-synced ${discoveredProfileUsernames.length} profile Telegram username(s) into whitelist!`);
    setTimeout(() => setTelegramSaveStatus(null), 4000);
  };

  // Webhook Handlers
  const handleSetWebhook = async () => {
    if (!telegramConfig.botToken || !webhookInputUrl) {
      setWebhookStatusNotice({ success: false, message: t('admin.tg.errBothTokenUrl') });
      return;
    }
    setIsManagingWebhook(true);
    setWebhookStatusNotice(null);
    try {
      const res = await setTelegramWebhook(telegramConfig.botToken, webhookInputUrl);
      if (res.success) {
        setTelegramConfig(prev => ({
          ...prev,
          webhookUrl: webhookInputUrl,
          webhookEnabled: true,
          webhookLastCheckedAt: new Date().toISOString()
        }));
        setWebhookStatusNotice({ success: true, message: res.message || 'Webhook activated successfully on Telegram!' });
      } else {
        setWebhookStatusNotice({ success: false, message: res.error || 'Failed to set webhook.' });
      }
    } catch (e: any) {
      setWebhookStatusNotice({ success: false, message: e.message || 'Error configuring webhook.' });
    } finally {
      setIsManagingWebhook(false);
    }
  };

  const handleCheckWebhookInfo = async () => {
    if (!telegramConfig.botToken) {
      setWebhookStatusNotice({ success: false, message: t('admin.tg.errTokenInspect') });
      return;
    }
    setIsManagingWebhook(true);
    setWebhookStatusNotice(null);
    try {
      const res = await getTelegramWebhookInfo(telegramConfig.botToken);
      if (res.success && res.info) {
        setWebhookInfoData(res.info);
        const hasUrl = !!res.info.url;
        setWebhookStatusNotice({
          success: true,
          message: hasUrl 
            ? `Webhook is ACTIVE on: ${res.info.url} (${res.info.pending_update_count || 0} pending updates)`
            : 'No webhook is currently active on this bot (standard push/polling mode).'
        });
      } else {
        setWebhookStatusNotice({ success: false, message: res.error || 'Failed to inspect webhook.' });
      }
    } catch (e: any) {
      setWebhookStatusNotice({ success: false, message: e.message || 'Error checking webhook.' });
    } finally {
      setIsManagingWebhook(false);
    }
  };

  const handleDeleteWebhook = () => {
    if (!telegramConfig.botToken) {
      setWebhookStatusNotice({ success: false, message: t('admin.tg.errTokenRequiredShort') });
      return;
    }
    setConfirmActionDialog({
      title: 'Remove Telegram Webhook?',
      subtitle: 'Bot Connection Mode',
      message: t('admin.tg.confirmRemoveWebhook'),
      confirmLabel: 'Remove Webhook',
      onConfirm: async () => {
        setIsManagingWebhook(true);
        setWebhookStatusNotice(null);
        try {
          const res = await deleteTelegramWebhook(telegramConfig.botToken);
          if (res.success) {
            setTelegramConfig(prev => ({ ...prev, webhookEnabled: false }));
            setWebhookInfoData(null);
            setWebhookStatusNotice({ success: true, message: t('admin.tg.okWebhookRemoved') });
          } else {
            setWebhookStatusNotice({ success: false, message: res.error || 'Failed to delete webhook.' });
          }
        } catch (e: any) {
          setWebhookStatusNotice({ success: false, message: e.message || 'Error deleting webhook.' });
        } finally {
          setIsManagingWebhook(false);
        }
      }
    });
  };

  const [isSyncingCommands, setIsSyncingCommands] = useState(false);

  const handleSyncBotCommands = async () => {
    if (!telegramConfig.botToken?.trim()) {
      setWebhookStatusNotice({ success: false, message: t('admin.tg.errTokenRegister') });
      return;
    }
    setIsSyncingCommands(true);
    setWebhookStatusNotice(null);
    try {
      const res = await syncTelegramBotCommands(telegramConfig.botToken);
      if (res.success) {
        setTelegramConfig(prev => ({
          ...prev,
          webhookEnabled: res.mode === 'webhook',
          webhookLastCheckedAt: new Date().toISOString()
        }));
        const replyInfo = res.repliesSent ? ` (${res.repliesSent} pending message${res.repliesSent === 1 ? '' : 's'} answered)` : '';
        setWebhookStatusNotice({
          success: true,
          message: `${res.message || t('admin.tg.okCommandsRegistered')}${replyInfo}`
        });
      } else {
        setWebhookStatusNotice({ success: false, message: res.error || 'Failed to sync bot commands.' });
      }
    } catch (err: any) {
      setWebhookStatusNotice({ success: false, message: err?.message || 'Error syncing bot commands.' });
    } finally {
      setIsSyncingCommands(false);
    }
  };

  // ==========================================
  // UNIFIED TELEGRAM & SECURITY HUB STATE & ACTIONS
  // ==========================================
  const [telegramHubActiveTab, setTelegramHubActiveTab] = useState<'users' | 'senders' | 'settings'>('users');
  const [telegramUserSearch, setTelegramUserSearch] = useState('');
  const [telegramUserFilter, setTelegramUserFilter] = useState<'all' | 'verified' | 'pending' | 'paused'>('all');
  
  // Telegram Diagnostics State
  const [isDiagnosingTelegram, setIsDiagnosingTelegram] = useState(false);
  const [diagnosticReport, setDiagnosticReport] = useState<TelegramDiagnosticReport | null>(null);
  const [showDiagnosticModal, setShowDiagnosticModal] = useState(false);
  const [diagnosticCustomChatId, setDiagnosticCustomChatId] = useState('');
  const [copyDiagnosticJsonSuccess, setCopyDiagnosticJsonSuccess] = useState(false);

  const [newAuthUsername, setNewAuthUsername] = useState('');
  const [newAuthAppUsername, setNewAuthAppUsername] = useState('');
  const [newAuthChatId, setNewAuthChatId] = useState('');
  const [newAuthRole, setNewAuthRole] = useState<'partner' | 'admin' | 'guest'>('partner');
  const [testingUserId, setTestingUserId] = useState<string | null>(null);
  const [userActionNotice, setUserActionNotice] = useState<{ [userId: string]: string }>({});

  // Consolidated Telegram Users & Whitelist Directory (No Duplication)
  const consolidatedTelegramUsers = useMemo(() => {
    const list: Array<{
      key: string;
      telegramUsername: string;
      id?: string;
      chatId?: string;
      appUsername?: string;
      role: 'partner' | 'admin' | 'guest';
      confirmed: boolean;
      confirmedAt?: string;
      isActive: boolean;
      source: 'registry' | 'whitelist' | 'profile';
      profileAccount?: UserAccount;
    }> = [];

    const processedHandles = new Set<string>();

    // 1. Process authorizedUsers registry
    (telegramConfig.authorizedUsers || []).forEach(u => {
      const handleLower = u.telegramUsername.toLowerCase().trim();
      processedHandles.add(handleLower);
      const matchedProfile = userAccounts.find(
        acc => acc.telegramUsername && acc.telegramUsername.toLowerCase().trim().replace(/^@/, '') === handleLower.replace(/^@/, '')
      ) || (u.appUsername ? userAccounts.find(acc => acc.username.toLowerCase() === u.appUsername!.toLowerCase()) : undefined);

      list.push({
        key: `auth-${u.id}`,
        id: u.id,
        telegramUsername: u.telegramUsername,
        chatId: u.chatId,
        appUsername: u.appUsername || matchedProfile?.username,
        role: u.role || 'partner',
        confirmed: !!u.confirmed,
        confirmedAt: u.confirmedAt,
        isActive: u.isActive !== false,
        source: matchedProfile ? 'profile' : 'registry',
        profileAccount: matchedProfile
      });
    });

    // 2. Process activeCombinedWhitelist (incorporates manual whitelistedUsernames & profile usernames)
    activeCombinedWhitelist.forEach(handle => {
      const handleLower = handle.toLowerCase().trim();
      if (!processedHandles.has(handleLower)) {
        processedHandles.add(handleLower);
        const matchedProfile = userAccounts.find(
          acc => acc.telegramUsername && acc.telegramUsername.toLowerCase().trim().replace(/^@/, '') === handleLower.replace(/^@/, '')
        );

        list.push({
          key: `white-${handleLower}`,
          telegramUsername: handle,
          role: 'partner',
          confirmed: false,
          isActive: true,
          source: matchedProfile ? 'profile' : 'whitelist',
          appUsername: matchedProfile?.username,
          profileAccount: matchedProfile
        });
      }
    });

    return list;
  }, [telegramConfig.authorizedUsers, activeCombinedWhitelist, userAccounts]);

  // Filtered Directory for Search & Status
  const filteredConsolidatedUsers = useMemo(() => {
    return consolidatedTelegramUsers.filter(u => {
      // Status filter
      if (telegramUserFilter === 'verified' && !u.confirmed) return false;
      if (telegramUserFilter === 'pending' && u.confirmed) return false;
      if (telegramUserFilter === 'paused' && u.isActive) return false;

      // Text search
      if (telegramUserSearch.trim()) {
        const query = telegramUserSearch.toLowerCase().trim();
        const matchHandle = u.telegramUsername.toLowerCase().includes(query);
        const matchApp = u.appUsername ? u.appUsername.toLowerCase().includes(query) : false;
        const matchChat = u.chatId ? u.chatId.includes(query) : false;
        const matchRole = u.role.toLowerCase().includes(query);
        if (!matchHandle && !matchApp && !matchChat && !matchRole) return false;
      }

      return true;
    });
  }, [consolidatedTelegramUsers, telegramUserFilter, telegramUserSearch]);

  // Diagnostic Test Runner
  const handleRunDiagnostics = async (customChat?: string) => {
    if (!telegramConfig.botToken.trim()) {
      setTelegramTestStatus({
        success: false,
        message: t('admin.tg.errTokenDiagnostics')
      });
      return;
    }

    setIsDiagnosingTelegram(true);
    setShowDiagnosticModal(true);
    setDiagnosticReport(null);

    const targetChat = (
      customChat !== undefined ? customChat : 
      diagnosticCustomChatId || 
      telegramConfig.chatId || 
      (telegramConfig.authorizedUsers || []).find(u => u.chatId && u.confirmed)?.chatId || 
      ''
    ).trim();

    try {
      const report = await runTelegramBotDiagnostics(telegramConfig.botToken, targetChat);
      setDiagnosticReport(report);
      if (report.success) {
        setTelegramTestStatus({
          success: true,
          message: `${t('admin.tg.diagPassed')} @${report.bot?.username || 'bot'} (${report.latencyMs}ms)`
        });
      } else {
        setTelegramTestStatus({
          success: false,
          message: report.error || 'Diagnostics reported an issue connecting to Telegram.'
        });
      }
    } catch (err: any) {
      setTelegramTestStatus({
        success: false,
        message: `${t('admin.tg.diagFailed')} ${err.message || String(err)}`
      });
    } finally {
      setIsDiagnosingTelegram(false);
    }
  };

  const handleAddTelegramAuthorizedUser = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = newAuthUsername.trim();
    if (!raw) return;

    const cleanHandle = raw.startsWith('@') ? raw.toLowerCase() : `@${raw.toLowerCase()}`;

    // Add to authorized users
    let updated = addAuthorizedTelegramUser(telegramConfig, {
      telegramUsername: cleanHandle,
      chatId: newAuthChatId.trim() || undefined,
      appUsername: newAuthAppUsername.trim() || undefined,
      role: newAuthRole
    });

    // Keep whitelistedUsernames synced as well
    const currentWhitelist = updated.whitelistedUsernames || [];
    if (!currentWhitelist.map(w => w.toLowerCase()).includes(cleanHandle)) {
      updated = {
        ...updated,
        whitelistedUsernames: [...currentWhitelist, cleanHandle]
      };
    }

    setTelegramConfig(updated);
    setNewAuthUsername('');
    setNewAuthAppUsername('');
    setNewAuthChatId('');
    setTgAuthorizeOpen(false);
    
    // Auto-save to persistence
    try {
      await persistTelegramConfig(updated, async (setting) => {
        await saveAdminSettingDoc(setting);
      });
      setTelegramSaveStatus(`Added ${cleanHandle} to Telegram & Security Hub!`);
      setTimeout(() => setTelegramSaveStatus(null), 4000);
    } catch (err: any) {
      console.warn("Could not auto-save after adding authorized user:", err);
    }
  };

  const handleRemoveConsolidatedUser = async (u: { id?: string; telegramUsername: string }) => {
    let updated = { ...telegramConfig };
    if (u.id) {
      updated = removeAuthorizedTelegramUser(updated, u.id);
    }
    const cleanHandle = u.telegramUsername.toLowerCase().trim();
    updated.whitelistedUsernames = (updated.whitelistedUsernames || []).filter(
      h => h.toLowerCase().trim() !== cleanHandle
    );

    setTelegramConfig(updated);
    try {
      await persistTelegramConfig(updated, async (setting) => {
        await saveAdminSettingDoc(setting);
      });
      setTelegramSaveStatus(`User ${u.telegramUsername} removed from Telegram & Security Hub.`);
      setTimeout(() => setTelegramSaveStatus(null), 3000);
    } catch (err: any) {
      console.warn("Could not save user removal:", err);
    }
  };

  const handlePromoteWhitelistUser = async (handle: string, role: 'partner' | 'admin' | 'guest' = 'partner') => {
    const clean = handle.startsWith('@') ? handle.toLowerCase() : `@${handle.toLowerCase()}`;
    const matchedProfile = userAccounts.find(
      acc => acc.telegramUsername && acc.telegramUsername.toLowerCase().trim().replace(/^@/, '') === clean.replace(/^@/, '')
    );
    
    const updated = addAuthorizedTelegramUser(telegramConfig, {
      telegramUsername: clean,
      appUsername: matchedProfile?.username,
      role,
      confirmed: true
    });

    setTelegramConfig(updated);
    try {
      await persistTelegramConfig(updated, async (setting) => {
        await saveAdminSettingDoc(setting);
      });
      setTelegramSaveStatus(`Verified and activated ${clean}!`);
      setTimeout(() => setTelegramSaveStatus(null), 4000);
    } catch (err: any) {
      console.warn("Could not save user promotion:", err);
    }
  };

  const handleRemoveAuthorizedUser = async (id: string) => {
    const updated = removeAuthorizedTelegramUser(telegramConfig, id);
    setTelegramConfig(updated);
    try {
      await persistTelegramConfig(updated, async (setting) => {
        await saveAdminSettingDoc(setting);
      });
      setTelegramSaveStatus(t('admin.tg.okUserRemoved'));
      setTimeout(() => setTelegramSaveStatus(null), 3000);
    } catch (err: any) {
      console.warn("Could not auto-save after removing authorized user:", err);
    }
  };

  const handleToggleAuthorizedUser = async (id: string, currentActive: boolean) => {
    const updated = toggleAuthorizedTelegramUserStatus(telegramConfig, id, !currentActive);
    setTelegramConfig(updated);
    try {
      await persistTelegramConfig(updated, async (setting) => {
        await saveAdminSettingDoc(setting);
      });
    } catch (err: any) {
      console.warn("Could not auto-save toggle state:", err);
    }
  };

  const handleManualConfirmUser = async (userId: string) => {
    const updatedUsers = (telegramConfig.authorizedUsers || []).map(u => {
      if (u.id === userId) {
        return {
          ...u,
          confirmed: true,
          confirmedAt: new Date().toISOString(),
          isActive: true
        };
      }
      return u;
    });

    const updated = {
      ...telegramConfig,
      authorizedUsers: updatedUsers
    };
    setTelegramConfig(updated);
    try {
      await persistTelegramConfig(updated, async (setting) => {
        await saveAdminSettingDoc(setting);
      });
      setTelegramSaveStatus(t('admin.tg.okUserConfirmed'));
      setTimeout(() => setTelegramSaveStatus(null), 4000);
    } catch (err: any) {
      console.warn("Could not save manual confirm:", err);
    }
  };

  const handleTestIndividualUser = async (user: { id?: string; telegramUsername: string; chatId?: string }) => {
    if (!telegramConfig.botToken) {
      setTelegramTestStatus({ success: false, message: t('admin.tg.errTokenTests') });
      return;
    }
    const key = user.id || user.telegramUsername;
    if (!user.chatId) {
      setUserActionNotice(prev => ({ ...prev, [key]: t('admin.toast.noChatId') }));
      setTimeout(() => setUserActionNotice(prev => { const n = { ...prev }; delete n[key]; return n; }), 4000);
      return;
    }

    setTestingUserId(key);
    try {
      const pingMessage = `🏋️ <b>Gym Workout Verification Ping</b> ✅\n\n` +
        `Hello <b>${user.telegramUsername}</b>!\n` +
        `Your personal Telegram access is <b>{t('usr.verifiedActive')}</b> in Gym Workout.\n` +
        `Use <code>/workouts</code>, <code>/pdf</code>, <code>/excel</code>, <code>/water</code>, <code>/progress</code>, or <code>/status</code> to manage your personal training sheets, hydration reminders &amp; security alerts in this chat.\n\n` +
        `<i>Sent at ${new Date().toLocaleTimeString()}</i>`;

      const res = await sendDirectTelegramMessage(telegramConfig.botToken, user.chatId, pingMessage);
      if (res.success) {
        setUserActionNotice(prev => ({ ...prev, [key]: t('admin.toast.testPingSent') }));
      } else {
        setUserActionNotice(prev => ({ ...prev, [key]: `❌ ${res.error || t('admin.toast.failed')}` }));
      }
    } catch (e: any) {
      setUserActionNotice(prev => ({ ...prev, [key]: `❌ ${e.message || t('admin.toast.error')}` }));
    } finally {
      setTestingUserId(null);
      setTimeout(() => setUserActionNotice(prev => { const n = { ...prev }; delete n[key]; return n; }), 4000);
    }
  };

  // Floating Section Index Navigation & Real-time Scroll Tracking State
  const [activeSectionId, setActiveSectionId] = useState<string>(initialSectionId);

  /**
   * Only the section on screen is mounted, and a section stays mounted once it has been
   * opened.
   *
   * Every section used to mount on first paint and hide with CSS, so all thirteen started
   * their reads before the admin had looked at one of them: that is how a panel visit cost
   * ~956 document reads and emptied a day's budget in an hour. Keeping a section mounted
   * after its first visit means going back to it does not re-read what it already has.
   */
  const [mountedSections, setMountedSections] = useState<Set<string>>(
    () => new Set([initialSectionId()])
  );

  // The address bar follows the page, so a reload lands on the same section.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash.replace('#', '') !== activeSectionId) {
      window.history.replaceState(null, '', `#${activeSectionId}`);
    }
  }, [activeSectionId]);

  // Opening a section mounts it, and mounting brings it into view. The nav used to find
  // the element and scroll to it; the element does not exist until this runs.
  useEffect(() => {
    setMountedSections((prev) => (prev.has(activeSectionId) ? prev : new Set([...prev, activeSectionId])));
    const frame = requestAnimationFrame(() => {
      document.getElementById(activeSectionId)?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeSectionId]);

  // SEO settings: stored in Firestore (seo_settings/site), served into the HTML shell.
  const [seoLoading, setSeoLoading] = useState(false);
  const [seoSaving, setSeoSaving] = useState(false);
  const [seoResetArmed, setSeoResetArmed] = useState(false);
  const [seoStored, setSeoStored] = useState(false);
  const [seoForm, setSeoForm] = useState({
    title: '',
    description: '',
    ogImageUrl: '',
    keywords: '',
    canonicalUrl: '',
    robotsIndex: true,
  });
  const [seoDefaults, setSeoDefaults] = useState<typeof seoForm | null>(null);

  const loadSeo = useCallback(async () => {
    setSeoLoading(true);
    try {
      const res = await authFetch('/api/seo/get');
      const data = await res.json().catch(() => null);
      // A success without settings is not a usable answer: reading through it threw a raw
      // TypeError into the toast, which told the admin nothing about what went wrong.
      if (!res.ok || !data?.success || !data.settings) {
        throw new Error(data?.error || 'Could not load the SEO settings');
      }
      setSeoForm({
        title: data.settings.title,
        description: data.settings.description,
        ogImageUrl: data.settings.ogImageUrl,
        keywords: data.settings.keywords,
        canonicalUrl: data.settings.canonicalUrl,
        robotsIndex: Boolean(data.settings.robotsIndex),
      });
      setSeoDefaults(data.defaults);
      setSeoStored(Boolean(data.stored));
    } catch (err: any) {
      showToast('error', err?.message || 'Could not load the SEO settings');
    } finally {
      setSeoLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSeo();
  }, [loadSeo]);

  const saveSeo = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setSeoSaving(true);
    try {
      const res = await authFetch('/api/seo/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(seoForm),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not save the SEO settings');
      setSeoStored(true);
      setSeoFormOpen(false);
      showToast('success', 'SEO settings saved. Reload the site to see them in the HTML.');
    } catch (err: any) {
      showToast('error', err?.message || 'Could not save the SEO settings');
    } finally {
      setSeoSaving(false);
    }
  };

  const resetSeo = async () => {
    // Two-step in-panel confirmation: a native dialog blocks the page and cannot be
    // answered by a synthetic click.
    if (!seoResetArmed) {
      setSeoResetArmed(true);
      showToast('success', 'Click Confirm reset to put every SEO value back to the built-in default.');
      return;
    }
    setSeoResetArmed(false);
    setSeoSaving(true);
    try {
      const res = await authFetch('/api/seo/reset', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not reset the SEO settings');
      setSeoStored(false);
      if (seoDefaults) setSeoForm(seoDefaults);
      showToast('success', 'SEO settings reset to the defaults.');
    } catch (err: any) {
      showToast('error', err?.message || 'Could not reset the SEO settings');
    } finally {
      setSeoSaving(false);
    }
  };
  const [isSectionMenuOpen, setIsSectionMenuOpen] = useState<boolean>(false);
  /** Phone-width control sheet: every header action lives here below md. */
  const [isAdminMenuOpen, setIsAdminMenuOpen] = useState<boolean>(false);
  const [isFloatingNavMinimized, setIsFloatingNavMinimized] = useState<boolean>(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);

  // Active section tracking via IntersectionObserver
  useEffect(() => {
    const sectionIds = [
      'workout_plans_section',
      'users_section',
      'activity_logs_section',
      'security_threats_section',
      'security_favicon_section',
      'telegram_alerts_section',
      'packages_section',
      'credentials_section',
      'db_diagnostics_section',
      'test_report_section',
      'seo_section',
    ];

    const observerOptions: IntersectionObserverInit = {
      root: null,
      rootMargin: '-15% 0px -60% 0px',
      threshold: 0
    };

    const handleIntersect: IntersectionObserverCallback = (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          setActiveSectionId(entry.target.id);
        }
      });
    };

    const observer = new IntersectionObserver(handleIntersect, observerOptions);

    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => {
      sectionIds.forEach((id) => {
        const el = document.getElementById(id);
        if (el) observer.unobserve(el);
      });
    };
    // Re-attached when a section mounts: the element does not exist before that, and an
    // observer cannot watch what is not in the page.
  }, [mountedSections]);

  // Section index list for floating navigation
  const SECTION_LIST = useMemo(() => [
    { id: 'workout_plans_section', label: t('admin.sec.plans'), icon: Dumbbell, badge: t('admin.badge.gym') },
    { id: 'users_section', label: t('admin.sec.users'), icon: Users, count: userAccounts.length },
    { id: 'activity_logs_section', label: t('admin.sec.logs'), icon: Activity, badge: t('admin.badge.logs') },
    { id: 'security_threats_section', label: t('admin.sec.security'), icon: ShieldAlert, badge: t('admin.badge.threats') },
    { id: 'security_favicon_section', label: t('admin.sec.settingsFavicon'), icon: ShieldCheck, badge: t('admin.badge.settings') },
    { id: 'exercise_mapping_section', label: t('admin.sec.mapping'), icon: Tag, badge: t('admin.badge.settings') },
    { id: 'catalogue_section', label: t('admin.sec.catalogue'), icon: Library, badge: t('admin.badge.settings') },
    { id: 'packages_section', label: t('admin.sec.packages'), icon: Crown, badge: t('admin.badge.packages') },
    { id: 'telegram_alerts_section', label: t('admin.sec.telegram'), icon: Send, badge: t('admin.badge.telegram') },
    { id: 'credentials_section', label: t('admin.sec.credentials'), icon: KeyRound, badge: t('admin.badge.auth') },
    { id: 'db_diagnostics_section', label: t('admin.sec.diagnostics'), icon: Database, badge: t('admin.badge.sync') },
    { id: 'test_report_section', label: t('admin.sec.tests'), icon: CheckCircle2, badge: t('admin.badge.tests') },
    { id: 'seo_section', label: t('admin.sec.seo'), icon: Globe, badge: t('admin.badge.meta') },
    { id: 'db_copy_section', label: t('admin.sec.copy'), icon: Database, badge: t('admin.badge.copy') },
  ], [userAccounts.length, t]);

  /*
   * The order of the section nav is the admin's own, and it is kept in this browser per
   * admin (see ./admin/navOrder for why it is not in the shared settings document). What
   * follows only rearranges the same sections: the ids, the labels, the icons and every
   * section's contents are untouched, and an admin who has never dragged anything reads
   * the original order.
   */
  const adminIdentity = useMemo(
    () => ((typeof window === 'undefined' ? '' : localStorage.getItem('love_app_username')) || 'admin'),
    [],
  );
  const defaultNavOrder = useMemo(() => SECTION_LIST.map((section) => section.id), [SECTION_LIST]);
  const [navOrder, setNavOrder] = useState<string[]>(
    () => readStoredNavOrder(adminIdentity, defaultNavOrder) ?? defaultNavOrder,
  );
  const orderedSectionList = useMemo(() => orderSections(SECTION_LIST, navOrder), [SECTION_LIST, navOrder]);
  /** The section being dragged, so the row can show it is in hand. */
  const [draggingSectionId, setDraggingSectionId] = useState<string | null>(null);
  /** Spoken feedback for the keyboard move, and for a restore. */
  const [navAnnouncement, setNavAnnouncement] = useState('');
  /** The pointer gesture in progress: a click still opens the section, a drag reorders. */
  const navDragRef = useRef<{ id: string; startX: number; startY: number; moved: boolean } | null>(null);
  /** Set when a drag ends, so the release that follows does not also open a section. */
  const navDragJustEndedRef = useRef(false);

  const saveNavOrder = useCallback(
    (order: string[], announcement?: string) => {
      setNavOrder(order);
      storeNavOrder(adminIdentity, order);
      if (announcement) setNavAnnouncement(announcement);
    },
    [adminIdentity],
  );

  /** Move one section to a position and save it. Used by the keyboard handle. */
  const moveSectionTo = useCallback(
    (id: string, toIndex: number) => {
      const next = moveSection(navOrder, id, toIndex);
      if (next === navOrder) return;
      const label = SECTION_LIST.find((section) => section.id === id)?.label || '';
      saveNavOrder(next, `${label}: ${t('admin.nav.movedTo')} ${toIndex + 1} / ${next.length}`);
    },
    [navOrder, saveNavOrder, SECTION_LIST, t],
  );

  /** Put the original order back and forget the saved one. */
  const restoreNavOrder = useCallback(() => {
    clearStoredNavOrder(adminIdentity);
    setNavOrder(defaultNavOrder);
    setNavAnnouncement(t('admin.nav.restored'));
  }, [adminIdentity, defaultNavOrder, t]);

  const onNavPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>, id: string) => {
    if (event.button !== 0) return;
    // A finger or a pen picks a row up only by its grip: a scroll gesture over a row must
    // never reorder the panel. A mouse can pick the row up anywhere, which is what makes
    // dragging in the desktop column feel like dragging anything else.
    const fromGrip = Boolean((event.target as HTMLElement | null)?.closest?.('[data-nav-grip]'));
    if (event.pointerType !== 'mouse' && !fromGrip) return;
    navDragJustEndedRef.current = false;
    // No pointer capture here on purpose: capturing would retarget the click that follows a
    // plain press, and clicking a section has to keep working. Every row listens, and they
    // share this ref, so the moves keep arriving over whichever row the pointer is on.
    navDragRef.current = { id, startX: event.clientX, startY: event.clientY, moved: false };
  }, []);

  const onNavPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = navDragRef.current;
      if (!drag) return;
      if (!drag.moved) {
        // A few pixels of slack, so a slightly unsteady click still opens the section.
        if (Math.abs(event.clientY - drag.startY) < 4 && Math.abs(event.clientX - drag.startX) < 4) return;
        drag.moved = true;
        setDraggingSectionId(drag.id);
      }
      const row = (document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null)
        ?.closest('[data-nav-section-id]') as HTMLElement | null;
      const overId = row?.dataset.navSectionId;
      if (!overId || overId === drag.id) return;
      const target = navOrder.indexOf(overId);
      const next = moveSection(navOrder, drag.id, target);
      if (next !== navOrder) setNavOrder(next); // shown live; saved when the drag ends
    },
    [navOrder],
  );

  const endNavDrag = useCallback(() => {
    const drag = navDragRef.current;
    navDragRef.current = null;
    setDraggingSectionId(null);
    if (!drag || !drag.moved) return;
    navDragJustEndedRef.current = true;
    // Clear it shortly after, so a later tap is never swallowed by an older drag; a click
    // that lands right after the release is still the drag's own click and stays suppressed.
    window.setTimeout(() => { navDragJustEndedRef.current = false; }, 250);
    const label = SECTION_LIST.find((section) => section.id === drag.id)?.label || '';
    saveNavOrder(navOrder, `${label}: ${t('admin.nav.movedTo')} ${navOrder.indexOf(drag.id) + 1} / ${navOrder.length}`);
  }, [navOrder, saveNavOrder, SECTION_LIST, t]);

  // A finger that has picked a row up must not scroll the list underneath it: Chrome cancels
  // the pointer stream the moment it decides the gesture is a scroll, which is what turned a
  // grip drag into a dead gesture on a phone. The grip already says touch-action: none; this
  // stops the scroll for the duration of the drag as well.
  useEffect(() => {
    const keepTheGesture = (event: TouchEvent) => {
      if (navDragRef.current) event.preventDefault();
    };
    window.addEventListener('touchmove', keepTheGesture, { passive: false });
    return () => window.removeEventListener('touchmove', keepTheGesture);
  }, []);

  // A drag that ends outside the nav still ends: the order on screen is the one that is saved.
  useEffect(() => {
    if (!draggingSectionId) return;
    const stop = () => endNavDrag();
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [draggingSectionId, endNavDrag]);

  // Admin credentials state (Multi-admin portal support)
  const [adminAccountsList, setAdminAccountsList] = useState<AdminAccount[]>([]);
  const [showAdminPasswordIds, setShowAdminPasswordIds] = useState<Record<string, boolean>>({});
  const [showAllAdminPasswords, setShowAllAdminPasswords] = useState(false);
  const [syncingAdminId, setSyncingAdminId] = useState<string | null>(null);

  // Add new admin modal state
  const [isAddingAdmin, setIsAddingAdmin] = useState(false);
  const [newAdminUser, setNewAdminUser] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [newAdminRole, setNewAdminRole] = useState('Super Admin');
  const [newAdminNotes, setNewAdminNotes] = useState('');

  // Edit existing admin state
  const [editingAdmin, setEditingAdmin] = useState<AdminAccount | null>(null);
  const [editAdminUser, setEditAdminUser] = useState('');
  const [editAdminPass, setEditAdminPass] = useState('');
  const [editAdminRole, setEditAdminRole] = useState('Super Admin');
  const [editAdminNotes, setEditAdminNotes] = useState('');

  // Delete admin confirmation state
  const [adminToDelete, setAdminToDelete] = useState<AdminAccount | null>(null);

  const [adminUsername, setAdminUsername] = useState(() => {
    const envUser = (import.meta as any).env?.VITE_APP_USERNAME || 'Admin';
    return envUser.trim();
  });
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [hasLoadedAdminSettings, setHasLoadedAdminSettings] = useState(false);
  
  // Feedback messages
  const [userSuccessMsg, setUserSuccessMsg] = useState<string | null>(null);
  const [userErrorMsg, setUserErrorMsg] = useState<string | null>(null);
  const [adminSuccessMsg, setAdminSuccessMsg] = useState<string | null>(null);
  const [adminErrorMsg, setAdminErrorMsg] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Favicon upload states
  const [faviconSuccessMsg, setFaviconSuccessMsg] = useState<string | null>(null);
  const [faviconErrorMsg, setFaviconErrorMsg] = useState<string | null>(null);
  const [isUploadingFavicon, setIsUploadingFavicon] = useState(false);
  const [isDragOverFavicon, setIsDragOverFavicon] = useState(false);

  // Security auto-logout and login lockout settings states
  const [secLogoutEnabled, setSecLogoutEnabled] = useState(false);
  const [secLogoutMinutes, setSecLogoutMinutes] = useState(15);
  const [secLockoutSeconds, setSecLockoutSeconds] = useState(900);
  const [secMaxAttempts, setSecMaxAttempts] = useState(5);
  const [hasLoadedSecuritySettings, setHasLoadedSecuritySettings] = useState(false);
  const [secSuccessMsg, setSecSuccessMsg] = useState<string | null>(null);
  const [secErrorMsg, setSecErrorMsg] = useState<string | null>(null);

  // Two-Factor Authentication (TOTP / Google Authenticator) Modal state
  const [twoFactorModalAccount, setTwoFactorModalAccount] = useState<{
    type: 'admin' | 'user';
    id: string;
    username: string;
    enabled: boolean;
    secret: string;
    backupCodes: string[];
    /** Unused recovery codes left, when the codes themselves stay server-side. */
    remainingBackupCodes?: number;
  } | null>(null);

  // Database Connection Health & Table Diagnostics Hooks
  const { status: dbStatus, isChecking: isCheckingDb, refresh: refreshDbStatus } = useDatabaseStatus(30000);
  const { diagnostics: tableDiagnostics, isChecking: isCheckingTables, runDiagnostics: refreshTableDiagnostics } = useSupabaseTableDiagnostics(true);

  /** The Firestore half of the same section: every collection the app uses, counted by the server. */
  type FirestoreHealthRow = {
    collection: string;
    labelKey: string;
    access: 'member' | 'admin' | 'server';
    count: number | null;
    status: string;
    error?: string;
  };
  const [firestoreHealth, setFirestoreHealth] = useState<{
    checkedAt: string;
    collections: FirestoreHealthRow[];
    error?: string;
  } | null>(null);
  const [isCheckingFirestore, setIsCheckingFirestore] = useState(false);
  const refreshFirestoreHealth = useCallback(async () => {
    setIsCheckingFirestore(true);
    try {
      const res = await authFetch('/api/db/health');
      const json = await res.json().catch(() => null);
      if (res.ok && json && Array.isArray(json.collections)) {
        setFirestoreHealth({
          checkedAt: json.checkedAt || new Date().toISOString(),
          collections: json.collections as FirestoreHealthRow[],
        });
      } else {
        setFirestoreHealth({
          checkedAt: new Date().toISOString(),
          collections: [],
          error: (json && typeof json.error === 'string' && json.error) || t('admin.db.fsFailed'),
        });
      }
    } catch (err: any) {
      setFirestoreHealth({
        checkedAt: new Date().toISOString(),
        collections: [],
        error: err?.message || t('admin.db.fsFailed'),
      });
    } finally {
      setIsCheckingFirestore(false);
    }
  }, [t]);
  useEffect(() => {
    void refreshFirestoreHealth();
  }, [refreshFirestoreHealth]);
  const canUseSupabase = isSupabaseConfigured || dbStatus.supabase.configured || Boolean(tableDiagnostics?.configured);
  const [showSqlSetupModal, setShowSqlSetupModal] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [migrationResult, setMigrationResult] = useState<MigrationResult | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  const [isFixingDb, setIsFixingDb] = useState(false);
  const [autoFixMessage, setAutoFixMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleAutoFixDatabase = async () => {
    setIsFixingDb(true);
    setAutoFixMessage(null);
    try {
      await refreshTableDiagnostics();
      const summary = await syncAllDataToSupabase({ userAccounts, adminSettings });
      setSyncDataSummary(summary);
      await refreshDbStatus();
      await refreshTableDiagnostics();

      if (summary.errors.length === 0) {
        setAutoFixMessage({
          type: 'success',
          text: summary.supabaseConfigured
            ? 'Database schema repair & dual-cloud sync completed successfully! Diagnostics refreshed.'
            : 'Firestore cloud health & collections verified! (Optional Supabase env vars not configured.)'
        });
      } else {
        setAutoFixMessage({
          type: 'error',
          text: `Schema sync completed with notices: ${summary.errors[0]}. Click "View SQL Fix Code" to review full SQL script.`
        });
      }
    } catch (err: any) {
      setAutoFixMessage({
        type: 'error',
        text: `Auto-repair error: ${err?.message || String(err)}. Click "View SQL Fix Code" to review SQL script.`
      });
    } finally {
      setIsFixingDb(false);
    }
  };

  const [syncDataSummary, setSyncDataSummary] = useState<SupabaseSyncSummary | null>(null);
  // A green success card must never sit above red failure lines: the card's colour, icon,
  // heading and labels all key on this, so the two can no longer disagree.
  const syncHasErrors = Boolean(syncDataSummary && (syncDataSummary.errors?.length ?? 0) > 0);
  const [isSyncingAllData, setIsSyncingAllData] = useState(false);

  const [syncingTableState, setSyncingTableState] = useState<Record<string, 'to_supabase' | 'to_firestore' | null>>({});
  const [tableSyncResults, setTableSyncResults] = useState<Record<string, TableSyncResult>>({});
  const [bulkSyncDirection, setBulkSyncDirection] = useState<'to_supabase' | 'to_firestore' | null>(null);

  // Automated Test Report state
  /** The catalogue admin writes through the same authenticated API the panel uses. */
  const catalogueRepository = useMemo(
    () => apiRepository('/api/catalogue/admin', ((input: any, init?: any) => authFetch(input, init)) as typeof fetch),
    []
  );
  const [testReport, setTestReport] = useState<FullTestReport | null>(null);
  const [isRunningAutoTests, setIsRunningAutoTests] = useState(false);
  const [testSearchQuery, setTestSearchQuery] = useState('');
  const [testStatusFilter, setTestStatusFilter] = useState<'all' | 'passed' | 'warning' | 'failed'>('all');
  const [testCategoryFilter, setTestCategoryFilter] = useState<string>('all');
  const [expandedTestId, setExpandedTestId] = useState<string | null>(null);
  const [copiedErrors, setCopiedErrors] = useState(false);

  const handleRunAutoTests = async () => {
    setIsRunningAutoTests(true);
    try {
      const report = await runAutomatedWebsiteTests(lang);
      setTestReport(report);
      try {
        localStorage.setItem(LAST_TEST_REPORT_KEY, JSON.stringify(report));
      } catch {
        // Storage full or private mode: the report is still on screen for this visit.
      }
    } catch (err) {
      console.error('Failed to run automated website tests:', err);
    } finally {
      setIsRunningAutoTests(false);
    }
  };

  const handleDownloadTestReport = () => {
    if (!testReport) return;
    const lines = [
      `====================================================`,
      `GYM WORKOUT AUTOMATED TEST REPORT`,
      `====================================================`,
      `Generated At   : ${testReport.timestamp}`,
      `Overall Status : ${testReport.overallStatus.toUpperCase()}`,
      `Execution Time : ${testReport.durationMs} ms`,
      `Total Tests    : ${testReport.totalTests}`,
      `Passed         : ${testReport.passedCount}`,
      `Warnings       : ${testReport.warningCount}`,
      `Failures       : ${testReport.failedCount}`,
      `====================================================\n`
    ];

    testReport.results.forEach((test, idx) => {
      lines.push(`[${idx + 1}] ${test.status.toUpperCase()}: ${test.name}`);
      lines.push(`    Category    : ${test.category}`);
      lines.push(`    Duration    : ${test.durationMs} ms`);
      lines.push(`    Message     : ${test.message}`);
      if (test.details) lines.push(`    Details     : ${test.details}`);
      if (test.remedy)  lines.push(`    Remedy      : ${test.remedy}`);
      lines.push(``);
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `GymWorkout_TestReport_${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyErrors = () => {
    if (!testReport) return;
    const errors = testReport.results.filter(r => r.status === 'failed' || r.status === 'warning');
    if (errors.length === 0) return;

    const errorText = errors.map(e => `[${e.status.toUpperCase()}] ${e.name} (${e.category}): ${e.message} ${e.details ? '| ' + e.details : ''}`).join('\n');
    navigator.clipboard.writeText(errorText);
    setCopiedErrors(true);
    setTimeout(() => setCopiedErrors(false), 2500);
  };

  const handleSyncSingleTable = async (tableKey: SyncTableKey, direction: 'firestore_to_supabase' | 'supabase_to_firestore') => {
    setSyncingTableState(prev => ({ ...prev, [tableKey]: direction === 'firestore_to_supabase' ? 'to_supabase' : 'to_firestore' }));
    setMigrationError(null);
    try {
      const res = direction === 'firestore_to_supabase' 
        ? await syncSingleTableFirestoreToSupabase(tableKey)
        : await syncSingleTableSupabaseToFirestore(tableKey);
      
      setTableSyncResults(prev => ({ ...prev, [tableKey]: res }));
      if (res.errors.length > 0) {
        setMigrationError(`${tableKey} ${t('admin.db.syncNotice')} ${res.errors[0]}`);
      }
      logActivity('Admin', `Sync ${tableKey}`, `Synced ${tableKey} (${direction === 'firestore_to_supabase' ? 'Firestore ➔ Supabase' : 'Supabase ➔ Firestore'}) - ${res.syncedCount} items.`);
      refreshDbStatus();
      refreshTableDiagnostics();
    } catch (err: any) {
      setMigrationError(`${t('admin.db.syncError')} ${tableKey}: ${err?.message || String(err)}`);
    } finally {
      setSyncingTableState(prev => ({ ...prev, [tableKey]: null }));
    }
  };

  const handleBulkSyncTables = async (direction: 'firestore_to_supabase' | 'supabase_to_firestore') => {
    setBulkSyncDirection(direction === 'firestore_to_supabase' ? 'to_supabase' : 'to_firestore');
    setIsSyncingAllData(true);
    setMigrationError(null);
    try {
      const { totalSynced, results, errors } = direction === 'firestore_to_supabase'
        ? await syncAllTablesFirestoreToSupabase()
        : await syncAllTablesSupabaseToFirestore();

      const resultMap: Record<string, TableSyncResult> = {};
      results.forEach(r => { resultMap[r.tableKey] = r; });
      setTableSyncResults(resultMap);

      if (errors.length > 0) {
        setMigrationError(`${t('admin.db.bulkNotices')} (${errors.length}): ${errors.slice(0, 3).join('; ')}`);
      }

      logActivity('Admin', `Bulk Sync (${direction})`, `Synced all tables (${direction === 'firestore_to_supabase' ? 'Firestore ➔ Supabase' : 'Supabase ➔ Firestore'}) - total ${totalSynced} items.`);
      refreshDbStatus();
      refreshTableDiagnostics();
    } catch (err: any) {
      setMigrationError(`${t('admin.db.bulkFailed')} ${err?.message || String(err)}`);
    } finally {
      setIsSyncingAllData(false);
      setBulkSyncDirection(null);
    }
  };

  const handleSyncAllSupabaseData = async () => {
    setIsSyncingAllData(true);
    setMigrationError(null);
    try {
      const summary = await syncAllDataToSupabase({ userAccounts, adminSettings });
      setSyncDataSummary(summary);
      if (summary.errors.length > 0) {
        setMigrationError(`${t('admin.db.dbNotices')} (${summary.errors.length}): ${summary.errors[0]}`);
      }
      const prunedNote = summary.pruned.filter(p => p.includes('deleted')).length
        ? ` Pruned ${summary.pruned.filter(p => p.includes('deleted')).length} Supabase row(s) with no Firestore counterpart.`
        : '';
      await logActivity(
        'Admin',
        'Database Sync',
        (summary.mode === 'firestore_and_supabase'
          ? `Synchronized ${summary.userAccountsSynced} users, ${summary.adminSettingsSynced} settings, ${summary.workoutPlansSynced} workouts across Firestore & Supabase.`
          : `Verified & synced ${summary.userAccountsSynced} users, ${summary.adminSettingsSynced} settings, ${summary.workoutPlansSynced} workouts in Firestore cloud.`) + prunedNote
      );
      await refreshDbStatus();
      await refreshTableDiagnostics();
    } catch (err: any) {
      setMigrationError(err?.message || t('admin.db.syncDbFailed'));
    } finally {
      setIsSyncingAllData(false);
    }
  };

  const handleRunMigration = async () => {
    setIsMigrating(true);
    setMigrationError(null);
    try {
      const res = await migrateAndDeduplicateFirestoreToSupabase();
      setMigrationResult(res);
      logActivity('Admin', 'System Maintenance', 'Ran Firestore to Supabase deduplication & purge migration routine.');
      refreshDbStatus();
    } catch (err: any) {
      setMigrationError(err?.message || t('admin.db.migrationFailed'));
    } finally {
      setIsMigrating(false);
    }
  };

  const handleDownloadReport = () => {
    if (!migrationResult) return;
    
    const lines = [
      `===================================================`,
      `DATABASE MAINTENANCE & MIGRATION REPORT`,
      `===================================================`,
      `Generated At: ${migrationResult.timestamp}`,
      ``,
      `DATABASE HEALTH STATUS:`,
      `---------------------------------------------------`,
      `Firebase DB : ${dbStatus.firebase.online ? t('db.connected') : t('db.offline')} (${dbStatus.firebase.latencyMs}ms) - ${dbStatus.firebase.details}`,
      `Supabase DB : ${dbStatus.supabase.online ? 'Connected' : dbStatus.supabase.configured ? 'Unreachable' : 'Local Fallback Mode'} (${dbStatus.supabase.latencyMs}ms) - ${dbStatus.supabase.details}`,
      ``,
      `MIGRATION & DEDUPLICATION RESULTS:`,
      `---------------------------------------------------`,
      `Activity Logs Examined in Firestore : ${migrationResult.logsProcessed}`,
      `Activity Logs Migrated to Supabase    : ${migrationResult.logsMigrated}`,
      `Activity Logs Purged from Firestore   : ${migrationResult.logsPurgedFromFirestore}`,
      ``,
      `Admin Settings Examined in Firestore : ${migrationResult.settingsProcessed}`,
      `Admin Settings Migrated to Supabase   : ${migrationResult.settingsMigrated}`,
      `Admin Settings Purged from Firestore  : ${migrationResult.settingsPurgedFromFirestore}`,
      ``,
      `NOTICES / LOG DETAILS:`,
      `---------------------------------------------------`
    ];

    if (migrationResult.errors && migrationResult.errors.length > 0) {
      migrationResult.errors.forEach((err, idx) => {
        lines.push(`[Notice ${idx + 1}] ${err}`);
      });
    } else {
      lines.push(`All records successfully verified, deduplicated, and old Firestore copies purged.`);
    }

    lines.push(
      ``,
      `===================================================`,
      `End of Report`,
      `===================================================`
    );

    const reportContent = lines.join('\r\n');
    const blob = new Blob([reportContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const cleanDate = migrationResult.timestamp.replace(/[/, :]/g, '_');
    link.download = `database_maintenance_report_${cleanDate}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // User password visibility states
  /* The member password cell used to keep two pieces of state to flip between eight dots
     and the password. There is no password to show - the server strips it and what it strips
     is a one-way hash - so both went with the control. The admin's own credentials list below
     still has its own reveal, which reads a value the admin settings document really carries. */  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [showEditUserPassword, setShowEditUserPassword] = useState(false);

  // Default member theme ("appTheme" settings doc). Volt until the gym changes it.
  const [defaultMemberTheme, setDefaultMemberTheme] = useState<ThemeId>(DEFAULT_THEME);
  const [hasLoadedThemeSettings, setHasLoadedThemeSettings] = useState(false);
  const [themeSavedMsg, setThemeSavedMsg] = useState<string | null>(null);

  // Sync state when admin credentials load
  useEffect(() => {
    if (adminSettings.length > 0) {
      const adminAccountsDoc = adminSettings.find(s => s.id === 'adminAccounts');
      const legacyCreds = adminSettings.find(s => s.id === 'credentials');

      if (adminAccountsDoc && adminAccountsDoc.adminAccounts && adminAccountsDoc.adminAccounts.length > 0) {
        const normalized = adminAccountsDoc.adminAccounts.map(a => ({
          ...a,
          role: 'Super Admin'
        }));
        setAdminAccountsList(normalized);
        setAdminUsername(adminAccountsDoc.adminAccounts[0].username);
        setHasLoadedAdminSettings(true);
      } else if (legacyCreds && legacyCreds.username) {
        const initialAdmin: AdminAccount = {
          id: 'admin_primary',
          username: legacyCreds.username,
          password: legacyCreds.password || '',
          role: 'Super Admin',
          createdAt: new Date().toISOString(),
          notes: 'Primary System Admin'
        };
        setAdminAccountsList([initialAdmin]);
        setAdminUsername(legacyCreds.username);
        setHasLoadedAdminSettings(true);
      } else {
        setAdminAccountsList([]);
        setHasLoadedAdminSettings(true);
      }
    }
  }, [adminSettings, hasLoadedAdminSettings]);

  // Sync security settings when loaded
  useEffect(() => {
    if (!hasLoadedSecuritySettings && adminSettings.length > 0) {
      const secDoc = adminSettings.find(s => s.id === 'securityConfig');
      if (secDoc) {
        setSecLogoutEnabled(secDoc.autoLogoutEnabled ?? false);
        setSecLogoutMinutes(secDoc.autoLogoutMinutes ?? 15);
        setSecLockoutSeconds(secDoc.loginLockoutSeconds ?? 900);
        setSecMaxAttempts(secDoc.loginMaxAttempts ?? 5);
        setHasLoadedSecuritySettings(true);
      }
    }
  }, [adminSettings, hasLoadedSecuritySettings]);

  // Sync the default member theme when settings load
  useEffect(() => {
    if (!hasLoadedThemeSettings && adminSettings.length > 0) {
      const themeDoc = adminSettings.find(s => s.id === 'appTheme');
      if (themeDoc) {
        if (isThemeId(themeDoc.defaultTheme)) setDefaultMemberTheme(themeDoc.defaultTheme as ThemeId);
        setHasLoadedThemeSettings(true);
      }
    }
  }, [adminSettings, hasLoadedThemeSettings]);

  /**
   * The suite no longer runs by itself when the panel opens.
   *
   * It reads every workout plan, the settings twice and every account (1+N+P+2K), which
   * is the worst growth curve in the panel: ~1,700 reads on a visit once there are 300
   * plans, on a page opened dozens of times a day, and its answer died with the tab. It
   * runs when the button is pressed, and the last report is kept so the section still
   * opens with the previous answer and the time it was taken.
   */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_TEST_REPORT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.results)) setTestReport(parsed as FullTestReport);
    } catch {
      // A corrupt entry is the same as no entry: the section opens with the button.
    }
  }, []);

  // Logs state
  const [logs, setLogs] = useState<UserActivityLog[]>([]);

  /** The rows the cleanup control would remove, counted the same way the server counts them. */
  const testRowCandidates = useMemo(
    () =>
      logs.filter((row) => {
        if (isTestRow(row.action, row.details || '')) return true;
        const origin = addressFrom(row.details || '');
        return Boolean(origin.value) && !origin.isAddress;
      }).length,
    [logs]
  );

  /** The cleanup, only ever on a second click, and it leaves a line saying what went. */
  const runCleanup = async () => {
    setCleanupArmed(false);
    const before = logs.length;
    const deleted = await purgeSeededActivityLogs();
    const fresh = await getFirestoreActivityLogs().catch(() => [] as UserActivityLog[]);
    setLogs(fresh);
    setCleanupNote(
      lang === 'ar'
        ? `اتمسح ${deleted} صف من ${before}، والمسح نفسه متسجل في السجل.`
        : `Removed ${deleted} of ${before} rows; the removal itself is written to the log.`
    );
    await logActivity(
      localStorage.getItem('love_app_username') || adminUsername || 'Admin',
      'activity_logs_cleaned',
      `Removed ${deleted} test or malformed activity rows out of ${before}.`
    ).catch(() => {});
  };
  /**
   * The other control, and a different promise: this one empties the whole trail, both
   * stores, so the screen is empty and stays empty after a reload. It writes no line of
   * its own: an entry in the trail it just cleared would show up as a fresh row and read
   * as "they came back". It shows how many rows it is about to remove, and needs the
   * second click like the cleanup does.
   */
  const runClearAll = async () => {
    setClearAllArmed(false);
    const before = logs.length;
    const cleared = await clearAllActivityLogs();
    const fresh = await getFirestoreActivityLogs().catch(() => [] as UserActivityLog[]);
    setLogs(fresh);
    setClearAllNote(
      lang === 'ar'
        ? cleared.deleted > 0
          ? `اتمسح ${cleared.deleted} صف (${cleared.firestore} من Firestore و${cleared.supabase} من Supabase) من ${before}. السجل بقى فاضي.`
          : 'مفيش صفوف تتمسح، السجل فاضي أصلاً.'
        : cleared.deleted > 0
          ? `Cleared ${cleared.deleted} rows (${cleared.firestore} Firestore, ${cleared.supabase} Supabase) of ${before}. The trail is empty.`
          : 'Nothing to clear; the trail is already empty.'
    );
  };
  const [clearAllArmed, setClearAllArmed] = useState(false);
  const [clearAllNote, setClearAllNote] = useState<string | null>(null);
  const [logSearchQuery, setLogSearchQuery] = useState('');
  
  /**
   * Opening the panel no longer deletes anything.
   *
   * It used to purge "test" rows on mount, with no confirmation and no record of what went:
   * on a screen whose whole job is the audit trail, that was the worst thing it did. The
   * cleanup is now a control in the security section, armed by a first click and confirmed
   * by a second, which says how many rows and what kind, and writes the removal into the log.
   */
  const [cleanupArmed, setCleanupArmed] = useState(false);
  /** A bulk action runs on the second click, the same shape Cross-Database Copy uses. */
  const [armedBulk, setArmedBulk] = useState<string | null>(null);
  const armOrRun = (key: string, run: () => void) => {
    if (armedBulk === key) {
      setArmedBulk(null);
      run();
      return;
    }
    setArmedBulk(key);
    window.setTimeout(() => setArmedBulk((current) => (current === key ? null : current)), 6000);
  };
  const [cleanupNote, setCleanupNote] = useState<string | null>(null);

  /**
   * The trail is read only when a screen that shows it is open.
   *
   * It used to subscribe on mount, which pulled the newest rows from Firestore and every
   * row from Supabase on every panel visit, including visits that never looked at a log.
   * Two sections show it: the activity log and the security dashboard.
   */
  const logsSectionOpen =
    activeSectionId === 'activity_logs_section' || activeSectionId === 'security_threats_section';
  useEffect(() => {
    if (!logsSectionOpen) return;
    const unsubscribe = subscribeToActivityLogs((data) => {
      setLogs(data);
    });
    return () => {
      unsubscribe();
    };
  }, [logsSectionOpen]);

  // Favicon Helpers
  const fileToBase64 = (file: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = error => reject(error);
    });
  };

  const handleFaviconFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setFaviconErrorMsg(t('admin.fav.pickImage'));
      setTimeout(() => setFaviconErrorMsg(null), 3000);
      return;
    }

    setIsUploadingFavicon(true);
    setFaviconSuccessMsg(null);
    setFaviconErrorMsg(null);

    try {
      const options = {
        maxSizeMB: 0.05, // 50KB limit is perfect for a favicon
        maxWidthOrHeight: 128, // Max size 128x128 pixels (great for high-res favicons)
        useWebWorker: true,
        fileType: 'image/png',
        initialQuality: 0.8
      };
      
      const compressedBlob = await imageCompression(file, options);
      const base64String = await fileToBase64(compressedBlob);
      
      await saveAdminSettingDoc({
        id: 'websiteFavicon',
        favicon: base64String
      });

      const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
      await logActivity(currentAdmin, 'admin_favicon_updated', 'Uploaded and set a new website favicon');
      
      setFaviconSuccessMsg(t('admin.fav.updated'));
      setTimeout(() => setFaviconSuccessMsg(null), 3000);
    } catch (err) {
      console.error("Favicon compression/upload error:", err);
      setFaviconErrorMsg(t('admin.fav.uploadFailed'));
      setTimeout(() => setFaviconErrorMsg(null), 3000);
    } finally {
      setIsUploadingFavicon(false);
    }
  };

  const handleResetFavicon = async () => {
    setFaviconSuccessMsg(null);
    setFaviconErrorMsg(null);
    setIsUploadingFavicon(true);
    try {
      await saveAdminSettingDoc({
        id: 'websiteFavicon',
        favicon: ''
      });
      const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
      await logActivity(currentAdmin, 'admin_favicon_reset', 'Reset website favicon to default');
      setFaviconSuccessMsg(t('admin.fav.reset'));
      setTimeout(() => setFaviconSuccessMsg(null), 3000);
    } catch (err) {
      setFaviconErrorMsg(t('admin.fav.resetFailed'));
      setTimeout(() => setFaviconErrorMsg(null), 3000);
    } finally {
      setIsUploadingFavicon(false);
    }
  };

  const getMergedUserAccountsForValidation = async (): Promise<UserAccount[]> => {
    const byId = new Map<string, UserAccount>();
    userAccounts.forEach(u => {
      if (u?.id) byId.set(u.id, u);
    });
    try {
      const liveUsers = await getFirestoreUserAccounts();
      liveUsers.forEach(u => {
        if (u?.id) byId.set(u.id, u);
      });
    } catch {
      // Fallback to subscribed userAccounts prop
    }
    return Array.from(byId.values());
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserSuccessMsg(null);
    setUserErrorMsg(null);

    const rawPass = newPassword.trim();
    if (!newUsername.trim() || !rawPass) {
      /* Name what is missing. "Something is wrong" leaves him hunting the form. */
      const missing = [
        !newUsername.trim() ? t('usr.username') : '',
        !rawPass ? t('usr.password') : '',
      ].filter(Boolean);
      const msg = t('usr.missingFields').replace('{f}', missing.join(' · '));
      setUserErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    const configUser = ((import.meta as any).env?.VITE_APP_USERNAME || '').trim();
    const localCheck = validateUsernameAvailability({
      candidateUsername: newUsername,
      mode: 'user',
      userAccounts,
      adminSettings,
      adminAccounts: adminAccountsList,
      extraAdminUsernames: [configUser, adminUsername],
    });
    if (!localCheck.valid) {
      const msg = localCheck.message || 'Username already exists! Please change it.';
      setUserErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    setIsSyncing(true);
    try {
      const mergedUsers = await getMergedUserAccountsForValidation();
      const liveCheck = validateUsernameAvailability({
        candidateUsername: newUsername,
        mode: 'user',
        userAccounts: mergedUsers,
        adminSettings,
        adminAccounts: adminAccountsList,
        extraAdminUsernames: [configUser, adminUsername],
      });
      if (!liveCheck.valid) {
        const msg = liveCheck.message || 'Username already exists! Please change it.';
        setUserErrorMsg(msg);
        showToast('error', msg);
        return;
      }

      const uPass = await hashPassword(rawPass);
      const cleanTg = newUserTelegram.trim()
        ? (newUserTelegram.trim().startsWith('@') ? newUserTelegram.trim().toLowerCase() : `@${newUserTelegram.trim().toLowerCase()}`)
        : '';

      const newUser: UserAccount = {
        id: `user_${Date.now()}`,
        username: liveCheck.cleanUsername,
        ...(newDisplayName.trim() ? { displayName: newDisplayName.trim() } : {}),
        password: uPass,
        gender: newUserGender,
        role: 'user',
        ...(cleanTg ? { telegramUsername: cleanTg } : {}),
      };
      await saveUserAccountDoc(newUser);

      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewUserGender('male');
      setNewUserTelegram('');
      setUserFormOpen(false);
      const okMsg = `User account "${newUser.username}" created successfully (Password Cryptographically Hashed)!`;
      setUserSuccessMsg(okMsg);
      showToast('success', okMsg);
      // The list above the form is the server's, not this form's: without asking again, the
      // account just created is missing until the page is reloaded.
      void onRosterChanged?.();

      setTimeout(() => setUserSuccessMsg(null), 4000);
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      const formatted = errMsg.toLowerCase().includes('already exists') ? errMsg : `Failed to save user account: ${errMsg}`;
      setUserErrorMsg(formatted);
      showToast('error', formatted);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleUpdateUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserSuccessMsg(null);
    setUserErrorMsg(null);

    if (!editingUser) return;
    const rawPass = editingPassword.trim();

    if (!rawPass && !editingUser.password) {
      const msg = 'Password cannot be empty for an account with no existing password.';
      setUserErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    const configUser = ((import.meta as any).env?.VITE_APP_USERNAME || '').trim();
    const localCheck = validateUsernameAvailability({
      candidateUsername: editingUsername,
      mode: 'user',
      excludeUserId: editingUser.id,
      userAccounts,
      adminSettings,
      adminAccounts: adminAccountsList,
      extraAdminUsernames: [configUser, adminUsername],
    });
    if (!localCheck.valid) {
      const msg = localCheck.message || 'Username already exists! Please change it.';
      setUserErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    setIsSyncing(true);
    try {
      const mergedUsers = await getMergedUserAccountsForValidation();
      const liveCheck = validateUsernameAvailability({
        candidateUsername: editingUsername,
        mode: 'user',
        excludeUserId: editingUser.id,
        userAccounts: mergedUsers,
        adminSettings,
        adminAccounts: adminAccountsList,
        extraAdminUsernames: [configUser, adminUsername],
      });
      if (!liveCheck.valid) {
        const msg = liveCheck.message || 'Username already exists! Please change it.';
        setUserErrorMsg(msg);
        showToast('error', msg);
        return;
      }

      const oldUsername = (editingUser.username || '').trim();
      const cleanNewUsername = liveCheck.cleanUsername;
      const usernameChanged = oldUsername.toLowerCase() !== cleanNewUsername.toLowerCase();
      const uPass = rawPass ? await hashPassword(rawPass) : editingUser.password;
      const cleanTg = editingUserTelegram.trim()
        ? (editingUserTelegram.trim().startsWith('@') ? editingUserTelegram.trim().toLowerCase() : `@${editingUserTelegram.trim().toLowerCase()}`)
        : '';
      const updated: UserAccount = {
        ...editingUser,
        username: cleanNewUsername,
        displayName: editingDisplayName.trim() || cleanNewUsername,
        password: uPass,
        gender: editingUserGender,
        ...(cleanTg ? { telegramUsername: cleanTg } : { telegramUsername: '' }),
        // Setting a password resolves any open request from the login screen.
        ...(rawPass ? { passwordResetRequestedAt: null, passwordChangedAt: new Date().toISOString() } : {}),
      };
      await saveUserAccountDoc(updated);

      if (usernameChanged) {
        const cascade = await cascadeUsernameRename({
          oldUsername,
          newUsername: cleanNewUsername,
          adminSettings,
        });
        const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
        logActivity(
          currentAdmin,
          'user_username_renamed',
          `Renamed member "${oldUsername}" to "${cleanNewUsername}" (${cascade.plansUpdated} plan(s) synced).`
        ).catch(() => {});
      }

      const okMsg = usernameChanged
        ? `User account renamed from "${oldUsername}" to "${cleanNewUsername}" and updated successfully!`
        : `User account "${cleanNewUsername}" updated successfully!`;
      setUserSuccessMsg(okMsg);
      showToast('success', okMsg);
      setUserFormOpen(false);
      setEditingUser(null);
      // A renamed or edited account is still the old row until the roster is re-read.
      void onRosterChanged?.();
      setEditingUsername('');
      setEditingDisplayName('');
      setEditingPassword('');
      setEditingUserGender('male');
      setEditingUserTelegram('');

      setTimeout(() => setUserSuccessMsg(null), 4000);
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      const formatted = errMsg.toLowerCase().includes('already exists') ? errMsg : `Failed to update user account: ${errMsg}`;
      setUserErrorMsg(formatted);
      showToast('error', formatted);
    } finally {
      setIsSyncing(false);
    }
  };

  const [syncingUserId, setSyncingUserId] = useState<string | null>(null);

  const handleSyncUser = async (user: UserAccount) => {
    setUserSuccessMsg(null);
    setUserErrorMsg(null);
    setSyncingUserId(user.id);
    setIsSyncing(true);
    const targetDesc = canUseSupabase ? 'Firestore and Supabase' : 'Firestore';
    try {
      await saveUserAccountDoc(user);
      const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
      await logActivity(currentAdmin, 'user_synced', `Synchronized account "${user.username}" to ${targetDesc}.`);
      setUserSuccessMsg(t('admin.toast.userSynced').replace('{u}', user.username).replace('{d}', targetDesc));
      /* The banner sits at the top of a long card, so a row deep in the list wrote a message
         nobody could see. The toast is fixed on screen and says the same thing. */
      showToast('success', t('admin.toast.userSynced').replace('{u}', user.username).replace('{d}', targetDesc));
      setTimeout(() => setUserSuccessMsg(null), 4000);
    } catch (err: any) {
      setUserErrorMsg(`${t('admin.toast.userSyncFailed').replace('{u}', user.username)} ${err?.message || String(err)}`);
      showToast('error', `${t('admin.toast.userSyncFailed').replace('{u}', user.username)} ${err?.message || String(err)}`);
    } finally {
      setSyncingUserId(null);
      setIsSyncing(false);
    }
  };

  const handleSyncAllUsers = async () => {
    if (userAccounts.length === 0) {
      setUserErrorMsg(t('admin.toast.noAccounts'));
      return;
    }
    setUserSuccessMsg(null);
    setUserErrorMsg(null);
    setIsSyncing(true);
    const targetDesc = canUseSupabase ? 'Firestore and Supabase' : 'Firestore';
    try {
      for (const user of userAccounts) {
        await saveUserAccountDoc(user);
      }
      const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
      await logActivity(currentAdmin, 'all_users_synced', `Synchronized all ${userAccounts.length} user accounts to ${targetDesc}.`);
      setUserSuccessMsg(t('admin.toast.allSynced').replace('{n}', String(userAccounts.length)).replace('{d}', targetDesc));
      showToast('success', t('admin.toast.allSynced').replace('{n}', String(userAccounts.length)).replace('{d}', targetDesc));
      setTimeout(() => setUserSuccessMsg(null), 4000);
    } catch (err: any) {
      setUserErrorMsg(`${t('admin.toast.allSyncFailed')} ${err?.message || String(err)}`);
      showToast('error', `${t('admin.toast.allSyncFailed')} ${err?.message || String(err)}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDeleteUser = async (user: UserAccount) => {
    setUserSuccessMsg(null);
    setUserErrorMsg(null);
    setIsSyncing(true);
    try {
      await deleteUserAccountDoc(user.id);
      setUserSuccessMsg(t('admin.toast.userDeleted').replace('{u}', user.username));
      setUserToDelete(null);
      // Same reason as the create: the deleted row stays on screen until the roster is re-read.
      void onRosterChanged?.();
      setTimeout(() => setUserSuccessMsg(null), 4000);
    } catch (err: any) {
      setUserErrorMsg(`${t('admin.toast.userDeleteFailed')} ${err?.message || String(err)}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveAdminAccountsList = async (updatedList: AdminAccount[], logMsg?: string) => {
    setIsSyncing(true);
    setAdminSuccessMsg(null);
    setAdminErrorMsg(null);
    try {
      // 1. Save adminAccounts document
      await saveAdminSettingDoc({
        id: 'adminAccounts',
        adminAccounts: updatedList
      });

      // 2. Save legacy credentials document for backwards compatibility
      if (updatedList.length > 0) {
        await saveAdminSettingDoc({
          id: 'credentials',
          username: updatedList[0].username,
          password: updatedList[0].password
        });
      }

      setAdminAccountsList(updatedList);
      const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
      await logActivity(currentAdmin, 'admin_credentials_updated', logMsg || `Updated admin credentials in ${canUseSupabase ? 'Firestore & Supabase' : 'Firestore'}.`);
      setAdminSuccessMsg(t('admin.toast.adminCredsSynced'));
      setTimeout(() => setAdminSuccessMsg(null), 4000);
    } catch (err: any) {
      setAdminErrorMsg(`${t('admin.toast.adminCredsFailed')} ${err?.message || String(err)}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddAdminAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminSuccessMsg(null);
    setAdminErrorMsg(null);

    const mergedUsers = await getMergedUserAccountsForValidation();
    const check = validateUsernameAvailability({
      candidateUsername: newAdminUser,
      mode: 'admin',
      userAccounts: mergedUsers,
      adminSettings,
      adminAccounts: adminAccountsList,
    });
    if (!check.valid) {
      const msg = check.message || 'Username already exists! Please change it.';
      setAdminErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    const cleanUser = check.cleanUsername;
    const hashedAdminPass = newAdminPass.trim() ? await hashPassword(newAdminPass.trim()) : '';

    const newAcc: AdminAccount = {
      id: `admin_${Date.now()}`,
      username: cleanUser,
      password: hashedAdminPass,
      role: newAdminRole || 'Super Admin',
      createdAt: new Date().toISOString(),
      notes: newAdminNotes.trim()
    };

    const updated = [...adminAccountsList, newAcc];
    await handleSaveAdminAccountsList(updated, `Created new admin portal credential "${cleanUser}" (${newAcc.role}) [Hashed].`);
    showToast('success', `Admin credential "${cleanUser}" created successfully!`);

    setNewAdminUser('');
    setNewAdminPass('');
    setNewAdminRole('Super Admin');
    setNewAdminNotes('');
    setIsAddingAdmin(false);
  };

  const handleUpdateAdminAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAdmin) return;
    setAdminSuccessMsg(null);
    setAdminErrorMsg(null);

    const mergedUsers = await getMergedUserAccountsForValidation();
    const check = validateUsernameAvailability({
      candidateUsername: editAdminUser,
      mode: 'admin',
      excludeAdminId: editingAdmin.id,
      userAccounts: mergedUsers,
      adminSettings,
      adminAccounts: adminAccountsList,
    });
    if (!check.valid) {
      const msg = check.message || 'Username already exists! Please change it.';
      setAdminErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    const cleanUser = check.cleanUsername;
    const oldAdminUser = (editingAdmin.username || '').trim();
    const activeSessionUser = (localStorage.getItem('love_app_username') || adminUsername || '').trim().toLowerCase();
    const isRenamingActiveAdmin =
      oldAdminUser.toLowerCase() === activeSessionUser &&
      oldAdminUser.toLowerCase() !== cleanUser.toLowerCase();

    const updated = await Promise.all(adminAccountsList.map(async a => {
      if (a.id === editingAdmin.id) {
        const pass = editAdminPass.trim() !== '' ? await hashPassword(editAdminPass.trim()) : a.password;
        return {
          ...a,
          username: cleanUser,
          password: pass,
          role: editAdminRole || 'Super Admin',
          notes: editAdminNotes.trim()
        };
      }
      return a;
    }));

    await handleSaveAdminAccountsList(updated, `Updated admin portal credential "${cleanUser}".`);
    if (isRenamingActiveAdmin) {
      setAdminUsername(cleanUser);
      await onUsernameChanged?.(cleanUser);
    }
    showToast('success', `Admin credential "${cleanUser}" updated successfully!`);
    setEditingAdmin(null);
  };

  const handleDeleteAdminAccount = async (account: AdminAccount) => {
    if (adminAccountsList.length <= 1) {
      setAdminErrorMsg(t('admin.toast.lastAdmin'));
      setAdminToDelete(null);
      return;
    }

    const updated = adminAccountsList.filter(a => a.id !== account.id);
    await handleSaveAdminAccountsList(updated, `Deleted admin credential "${account.username}".`);
    setAdminToDelete(null);
  };

  const handleSyncAdminAccount = async (account: AdminAccount) => {
    setSyncingAdminId(account.id);
    try {
      await handleSaveAdminAccountsList(adminAccountsList, `Synchronized admin credential "${account.username}" across Firestore & Supabase.`);
    } finally {
      setSyncingAdminId(null);
    }
  };

  const handleSyncAllAdmins = async () => {
    await handleSaveAdminAccountsList(adminAccountsList, `Synchronized all ${adminAccountsList.length} admin accounts across Firestore & Supabase.`);
  };

  const handleOpen2FAModalForAdmin = (acc: AdminAccount) => {
    setTwoFactorModalAccount({
      type: 'admin',
      id: acc.id,
      username: acc.username,
      enabled: !!acc.twoFactorEnabled,
      secret: acc.twoFactorSecret || '',
      backupCodes: acc.twoFactorBackupCodes || []
    });
  };

  const handleOpen2FAModalForUser = (user: UserAccount) => {
    setTwoFactorModalAccount({
      type: 'user',
      id: user.id,
      username: user.username,
      enabled: !!user.twoFactorEnabled,
      // Member 2FA material is server-side only; the panel never receives it.
      secret: '',
      backupCodes: [],
      remainingBackupCodes: user.twoFactorBackupCodesRemaining
    });
  };

  const handleSave2FA = async (newSecret: string, newBackupCodes: string[]) => {
    if (!twoFactorModalAccount) return;
    const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';

    if (twoFactorModalAccount.type === 'admin') {
      const updated = adminAccountsList.map(a => {
        if (a.id === twoFactorModalAccount.id || a.username.toLowerCase() === twoFactorModalAccount.username.toLowerCase()) {
          return {
            ...a,
            twoFactorEnabled: true,
            twoFactorSecret: newSecret,
            twoFactorBackupCodes: newBackupCodes,
            twoFactorCreatedAt: new Date().toISOString()
          };
        }
        return a;
      });
      await handleSaveAdminAccountsList(updated, `Activated Two-Factor Authentication (TOTP RFC 6238) for admin "${twoFactorModalAccount.username}".`);
      setTwoFactorModalAccount(prev => prev ? { ...prev, enabled: true, secret: newSecret, backupCodes: newBackupCodes } : null);
    } else {
      const targetUser = userAccounts.find(u => u.id === twoFactorModalAccount.id || u.username.toLowerCase() === twoFactorModalAccount.username.toLowerCase());
      if (targetUser) {
        // The secret is stored server-side; the panel keeps only what it just generated
        // so the admin can hand the member the QR and the recovery codes once.
        const res = await apiTwoFactorSetup({
          enabled: true,
          username: targetUser.username,
          secret: newSecret,
          backupCodes: newBackupCodes
        });
        if (!res.success) throw new Error(res.error || 'Could not enable 2FA.');
        await logActivity(currentAdmin, 'security_2fa_enabled', `Activated Two-Factor Authentication (TOTP RFC 6238) for user "${targetUser.username}".`);
        setTwoFactorModalAccount(prev => prev ? { ...prev, enabled: true, secret: newSecret, backupCodes: newBackupCodes } : null);
      }
    }
  };

  const handleDisable2FA = async () => {
    if (!twoFactorModalAccount) return;
    const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';

    if (twoFactorModalAccount.type === 'admin') {
      const updated = adminAccountsList.map(a => {
        if (a.id === twoFactorModalAccount.id || a.username.toLowerCase() === twoFactorModalAccount.username.toLowerCase()) {
          return {
            ...a,
            twoFactorEnabled: false,
            twoFactorSecret: '',
            twoFactorBackupCodes: [],
            twoFactorCreatedAt: ''
          };
        }
        return a;
      });
      await handleSaveAdminAccountsList(updated, `Disabled Two-Factor Authentication for admin "${twoFactorModalAccount.username}".`);
    } else {
      const targetUser = userAccounts.find(u => u.id === twoFactorModalAccount.id || u.username.toLowerCase() === twoFactorModalAccount.username.toLowerCase());
      if (targetUser) {
        const res = await apiTwoFactorSetup({ enabled: false, username: targetUser.username });
        if (!res.success) throw new Error(res.error || 'Could not disable 2FA.');
        await logActivity(currentAdmin, 'security_2fa_disabled', `Disabled Two-Factor Authentication for user "${targetUser.username}".`);
      }
    }
    setTwoFactorModalAccount(null);
  };

  const handleSaveDefaultTheme = async () => {
    setThemeSavedMsg(null);
    try {
      await saveAdminSettingDoc({
        id: 'appTheme',
        defaultTheme: defaultMemberTheme,
        updatedAt: new Date().toISOString()
      });
      const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
      await logActivity(
        currentAdmin,
        'admin_theme_updated',
        `Default member theme set to "${defaultMemberTheme}"`
      );
      setThemeSavedMsg(t('theme.adminSaved'));
      setTimeout(() => setThemeSavedMsg(null), 3000);
    } catch (err) {
      console.error('Saving the default theme failed:', err);
      setThemeSavedMsg('Failed to save the default theme.');
    }
  };

  const handleSaveSecuritySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecSuccessMsg(null);
    setSecErrorMsg(null);
    setIsSyncing(true);

    try {
      await saveAdminSettingDoc({
        id: 'securityConfig',
        autoLogoutEnabled: secLogoutEnabled,
        autoLogoutMinutes: Number(secLogoutMinutes),
        loginLockoutSeconds: Number(secLockoutSeconds),
        loginMaxAttempts: Number(secMaxAttempts)
      });

      const currentAdmin = localStorage.getItem('love_app_username') || 'Admin';
      await logActivity(
        currentAdmin,
        'admin_security_updated',
        `Configured security: auto-logout ${secLogoutEnabled ? 'Enabled' : 'Disabled'} (${secLogoutMinutes}m), login cooldown ${secLockoutSeconds}s after ${secMaxAttempts} attempts`
      );

      setSecSuccessMsg('Security settings updated successfully!');
      showToast('success', 'Security settings saved.');
      setTimeout(() => setSecSuccessMsg(null), 3000);
    } catch (err) {
      setSecErrorMsg('Failed to save security settings.');
      showToast('error', 'Failed to save security settings.');
      setTimeout(() => setSecErrorMsg(null), 3000);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSimulateTestAlert = async () => {
    try {
      const sampleIps = ['197.38.45.12', '156.204.88.3', '41.233.19.45', '102.189.72.10'];
      const randomIp = sampleIps[Math.floor(Math.random() * sampleIps.length)];
      const randomUser = ['Intruder_Probe', 'Unknown_Visitor', 'admin'][Math.floor(Math.random() * 3)];
      // Marked at the row: the security dashboard reads this and never counts it as an
      // incident, whatever the button was called.
      /* The stamp is the real one: a test row that claims 03:42 while it was written at
         four in the afternoon is the same dishonesty as counting it as an incident. */
      const now = new Date();
      const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      await logActivity(
        randomUser,
        'security_simulated_event',
        `SIMULATED test event (not a real sign-in). Failed login password attempt (4/5). IP: ${randomIp} | Written ${stamp} local time`
      );
      setAdminSuccessMsg(t('admin.toast.testEvent').replace('{u}', randomUser).replace('{ip}', randomIp));
      setTimeout(() => setAdminSuccessMsg(null), 3500);
    } catch {
      setAdminErrorMsg(t('admin.toast.testEventFailed'));
      setTimeout(() => setAdminErrorMsg(null), 3000);
    }
  };

  return (
    <EntitlementStoreProvider>
    <div id="admin_portal_container" className="min-h-screen bg-neutral-950 text-neutral-100 font-sans flex flex-col relative overflow-x-clip">
      {/* FLOATING TOAST NOTIFICATION */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            role="alert"
            className={`fixed top-20 right-4 sm:right-6 z-[10000] max-w-md w-[calc(100vw-2rem)] sm:w-auto flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl ${
              toast.type === 'error'
                ? 'bg-rose-950/95 border-rose-500/60 text-rose-100 shadow-rose-950/60'
                : 'bg-emerald-950/95 border-emerald-500/60 text-emerald-100 shadow-emerald-950/60'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span className="text-xs font-semibold leading-snug flex-1">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 rounded-lg hover:bg-white/10 text-neutral-300 hover:text-white cursor-pointer"
              title={t('adm.dismiss')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ATMOSPHERIC BACKGROUND BLOBS */}
      <div className="absolute top-[-200px] left-[-200px] w-[600px] h-[600px] bg-indigo-600/10 rounded-full blur-[150px] pointer-events-none z-0"></div>
      <div className="absolute top-[-200px] right-[-200px] w-[600px] h-[600px] bg-rose-600/10 rounded-full blur-[150px] pointer-events-none z-0"></div>

      {/* HEADER (PERMANENTLY FIXED ON SCROLL) */}
      <header className="fixed top-0 left-0 right-0 z-50 border-b border-white/10 bg-neutral-950/95 backdrop-blur-2xl px-4 py-3 sm:px-6 shadow-2xl">
        <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="p-2 sm:p-2.5 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 shrink-0">
              <Dumbbell className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-serif text-base sm:text-xl font-bold tracking-tight text-white flex items-center gap-2 whitespace-nowrap">
                Gym Workout
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] uppercase font-mono tracking-wider bg-red-500/20 text-red-300 border border-red-500/25">
                  {t('admin.badge.admin')}
                </span>
              </h1>
              <p className="hidden sm:block text-[10px] text-neutral-400 font-mono tracking-widest uppercase mt-0.5">
                {t('admin.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="hidden md:flex items-center gap-2.5">
            {/* INTEGRATED SECTION INDEX DROPDOWN. Hidden from lg up: the sidebar lists the same
                sections there, and two switchers for one panel is the clutter this replaced. */}
            <div className="relative lg:hidden">
              <button
                type="button"
                onClick={() => setIsSectionMenuOpen(!isSectionMenuOpen)}
                className="px-3 sm:px-3.5 py-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 hover:text-white transition-all duration-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <Compass className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="hidden md:inline font-mono text-[10px] uppercase tracking-wider text-indigo-300">{t('admin.sectionIndex')}</span>
                <span className="max-w-[120px] sm:max-w-[160px] truncate text-white">
                  {SECTION_LIST.find(s => s.id === activeSectionId)?.label || t('admin.sec.plans')}
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-neutral-400 transition-transform duration-200 ${isSectionMenuOpen ? 'rotate-180 text-white' : ''}`} />
              </button>

              {/* DROPDOWN MENU POPOVER */}
              <AnimatePresence>
                {isSectionMenuOpen && (
                  <>
                    {/* BACKDROP TO CLOSE */}
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setIsSectionMenuOpen(false)} 
                    />
                    
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.95 }}
                      className="absolute right-0 top-full mt-2 w-72 bg-neutral-900/95 border border-white/15 rounded-2xl p-3 shadow-2xl backdrop-blur-2xl ring-1 ring-white/10 space-y-1 z-50 max-h-[75vh] overflow-y-auto scrollbar-thin scrollbar-thumb-white/10"
                    >
                      <div className="px-2 py-1.5 mb-1 border-b border-white/10 flex items-center justify-between">
                        <span className="text-[10px] font-mono text-neutral-400 uppercase tracking-wider">{t('admin.nav.jumpToSection')}</span>
                        <span className="text-[9px] font-mono text-indigo-400 font-bold">{orderedSectionList.length} {t('admin.sectionsCount')}</span>
                      </div>
                      
                      {orderedSectionList.map((sec, idx) => {
                        const SecIcon = sec.icon;
                        const isActive = activeSectionId === sec.id;
                        return (
                          <button
                            key={`admin-sec-item-${sec.id}-${idx}`}
                            type="button"
                            onClick={() => {
                              setIsSectionMenuOpen(false);
                              setActiveSectionId(sec.id);
                            }}
                            className={`w-full flex items-center justify-between p-2 rounded-xl text-xs transition-all text-left cursor-pointer group ${
                              isActive
                                ? 'bg-gradient-to-r from-indigo-600/30 via-purple-600/20 to-indigo-600/10 border border-indigo-500/50 text-white font-semibold shadow-lg shadow-indigo-500/10'
                                : 'text-neutral-400 hover:text-white hover:bg-white/5 border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className={`p-1 rounded-lg border transition-all shrink-0 ${
                                isActive
                                  ? 'bg-indigo-500 text-white border-indigo-400'
                                  : 'bg-neutral-950 border-white/10 text-neutral-400 group-hover:text-indigo-300'
                              }`}>
                                <SecIcon className="w-3.5 h-3.5" />
                              </div>
                              <span className="truncate text-[11px]">{sec.label}</span>
                            </div>
                            {'count' in sec && sec.count !== undefined && (
                              <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded-md border shrink-0 ${
                                isActive ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/30' : 'bg-neutral-950 text-neutral-500 border-white/5'
                              }`}>
                                {sec.count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>

            <button
              onClick={handleSyncAllSupabaseData}
              disabled={isSyncingAllData || isSyncing}
              className="px-3 py-2 rounded-xl border border-teal-500/30 bg-teal-500/10 hover:bg-teal-500/20 text-teal-300 hover:text-teal-100 transition-all duration-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
              title={t('adm.syncAllTip')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAllData || isSyncing ? 'animate-spin text-teal-300' : 'text-teal-400'}`} />
              <span className="hidden sm:inline">
                {isSyncingAllData ? t('admin.syncingAll') : t('admin.syncAll')}
              </span>
            </button>

            <button
              onClick={() => setShowSqlSetupModal(true)}
              className="px-3 py-2 rounded-xl border border-indigo-500/40 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 hover:text-white transition-all duration-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
              title={t('adm.viewSqlTip')}
            >
              <Code className="w-3.5 h-3.5 text-indigo-300" />
              <span>{t('admin.fixDb')}</span>
            </button>
            <button
              type="button"
              onClick={toggleLang}
              aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
              title={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
              className="px-3 py-2 rounded-xl border border-white/10 bg-neutral-900 hover:border-red-500/40 text-xs font-semibold text-neutral-200 inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Globe className="w-3.5 h-3.5 text-neutral-400" />
              <span>{lang === 'ar' ? 'EN' : 'ع'}</span>
            </button>
            <button
              onClick={onLogout}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 transition-all cursor-pointer text-rose-400 hover:text-rose-300 hover:bg-rose-950/20 border border-rose-900/10 shadow-sm"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t('admin.lock')}</span>
            </button>
            </div>

            {/* PHONE WIDTH: one control opens every header action, so nothing can sit off-screen */}
            <button
              type="button"
              onClick={() => setIsAdminMenuOpen((open) => !open)}
              aria-expanded={isAdminMenuOpen}
              aria-controls="admin_phone_menu"
              aria-label={t('admin.menu')}
              className="md:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-neutral-900 text-xs font-semibold text-neutral-200 cursor-pointer shadow-sm"
            >
              {isAdminMenuOpen ? <X className="w-4 h-4" /> : <SlidersHorizontal className="w-4 h-4" />}
              <span className="sr-only">{t('admin.menu')}</span>
            </button>
          </div>
        </div>

        <AnimatePresence>
          {isAdminMenuOpen && (
            <motion.div
              id="admin_phone_menu"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="md:hidden mt-2 max-w-[1600px] mx-auto rounded-2xl border border-white/15 bg-neutral-950/98 backdrop-blur-2xl p-2 shadow-2xl max-h-[70vh] overflow-y-auto"
            >
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-1.5">
                <p className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-indigo-300">
                  {t('admin.sectionIndex')}
                </p>
                <div className="max-h-52 overflow-y-auto space-y-0.5 scrollbar-thin scrollbar-thumb-white/10">
                  {orderedSectionList.map((sec, idx) => {
                    const SecIcon = sec.icon;
                    return (
                      <button
                        key={`phone-sec-${sec.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          setIsAdminMenuOpen(false);
                          setActiveSectionId(sec.id);
                        }}
                        className={`w-full flex items-center gap-2 px-2 py-2 rounded-lg text-[11px] cursor-pointer ${
                          activeSectionId === sec.id
                            ? 'bg-indigo-500/25 text-white font-semibold'
                            : 'text-neutral-300 hover:bg-white/5'
                        }`}
                      >
                        <SecIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate text-start">{sec.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsAdminMenuOpen(false);
                  void handleSyncAllSupabaseData();
                }}
                disabled={isSyncingAllData || isSyncing}
                className="w-full mt-1 flex items-center gap-2 px-3 py-3 rounded-xl text-xs font-semibold text-teal-200 hover:bg-teal-500/10 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 text-teal-300 ${isSyncingAllData || isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncingAllData ? t('admin.syncingAll') : t('admin.syncAll')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsAdminMenuOpen(false);
                  setShowSqlSetupModal(true);
                }}
                className="w-full flex items-center gap-2 px-3 py-3 rounded-xl text-xs font-semibold text-indigo-200 hover:bg-indigo-500/10 cursor-pointer"
              >
                <Code className="w-4 h-4 text-indigo-300" />
                <span>{t('admin.fixDb')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsAdminMenuOpen(false);
                  toggleLang();
                }}
                className="w-full flex items-center gap-2 px-3 py-3 rounded-xl text-xs font-semibold text-neutral-200 hover:bg-white/5 cursor-pointer"
              >
                <Globe className="w-4 h-4 text-neutral-400" />
                <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsAdminMenuOpen(false);
                  onLogout();
                }}
                className="w-full flex items-center gap-2 px-3 py-3 rounded-xl text-xs font-semibold text-rose-300 hover:bg-rose-950/30 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{t('admin.lock')}</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* MAIN CONTAINER */}
      {/* SECTION SIDEBAR: one section per page, the way the panel is actually used. */}
      <style>{`[data-admin-paged] [id$="_section"]{display:none} [data-admin-paged] #${activeSectionId}{display:block}`}</style>
      <nav
        aria-label={t('admin.sectionIndex')}
        data-nav-surface="column"
        className="hidden lg:flex fixed top-0 bottom-0 start-0 z-40 w-[272px] flex-col gap-1 overflow-y-auto border-e border-white/10 bg-neutral-950/95 px-3 py-4 backdrop-blur-xl"
      >
        <div className="px-2 pb-3">
          <p className="font-serif text-sm font-bold text-white flex items-center gap-2">
            <Dumbbell className="w-4 h-4 text-red-400" /> Gym Workout
          </p>
          <p className="text-[10px] uppercase tracking-widest text-neutral-500 font-mono mt-0.5">
            {t('admin.badge.admin')}
          </p>
        </div>
        {/* The order of these rows belongs to this admin: drag one, or focus the grip and
            use the arrow keys. The restore control sits above the list, not behind a menu. */}
        <div className="mb-1 flex items-center justify-between gap-2 px-1">
          <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-500">
            {t('admin.nav.order')}
          </span>
          <button
            type="button"
            data-testid="admin-nav-restore-order"
            onClick={restoreNavOrder}
            title={t('admin.nav.restoreTip')}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold text-neutral-300 hover:border-indigo-400/40 hover:bg-indigo-500/10 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3 w-3 shrink-0" />
            <span className="truncate">{t('admin.nav.restoreOrder')}</span>
          </button>
        </div>
        <p aria-live="polite" className="sr-only" data-testid="admin-nav-announce">
          {navAnnouncement}
        </p>
        {orderedSectionList.map((sec) => {
          const Icon = sec.icon;
          const active = sec.id === activeSectionId;
          const dragging = draggingSectionId === sec.id;
          return (
            <div
              key={sec.id}
              data-nav-section-id={sec.id}
              onPointerDown={(event) => onNavPointerDown(event, sec.id)}
              onPointerMove={onNavPointerMove}
              onPointerUp={endNavDrag}
              onPointerCancel={endNavDrag}
              className={`flex items-center gap-0.5 rounded-xl border transition-colors ${
                dragging ? 'border-indigo-400/60 bg-indigo-500/10' : 'border-transparent'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  // The release at the end of a drag must not also open a section.
                  if (navDragJustEndedRef.current) {
                    navDragJustEndedRef.current = false;
                    return;
                  }
                  setActiveSectionId(sec.id);
                  window.scrollTo({ top: 0 });
                }}
                aria-current={active ? 'page' : undefined}
                data-testid={`admin-nav-${sec.id}`}
                className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-2.5 py-2 text-start text-[12px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-indigo-500/30 bg-indigo-500/15 text-white'
                    : 'border-transparent text-neutral-400 hover:bg-white/5 hover:text-white'
                }`}
              >
                {Icon ? <Icon className="h-4 w-4 shrink-0" /> : null}
                <span className="min-w-0 flex-1 truncate">{sec.label}</span>
              </button>
              <button
                type="button"
                data-nav-grip
                data-testid={`admin-nav-handle-${sec.id}`}
                aria-label={`${t('admin.nav.reorder')} ${sec.label}`}
                title={t('admin.nav.reorderTip')}
                onKeyDown={(event) => {
                  const at = navOrder.indexOf(sec.id);
                  if (event.key === 'ArrowUp' && at > 0) {
                    event.preventDefault();
                    moveSectionTo(sec.id, at - 1);
                  } else if (event.key === 'ArrowDown' && at >= 0 && at < navOrder.length - 1) {
                    event.preventDefault();
                    moveSectionTo(sec.id, at + 1);
                  }
                }}
                className="touch-none shrink-0 cursor-grab rounded-lg p-1.5 text-neutral-500 hover:bg-white/10 hover:text-white active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-400"
              >
                <GripVertical className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </nav>

      <main data-admin-paged className="relative z-10 flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 lg:ps-[288px] pt-20 pb-6 flex flex-col gap-6">

        {/* GLOBAL SYNC NOTIFICATION TOAST */}
        <AnimatePresence>
          {syncDataSummary && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className={`w-full p-3.5 bg-gradient-to-r backdrop-blur-md rounded-2xl text-xs shadow-2xl flex flex-col gap-2.5 ${
                syncHasErrors
                  ? 'from-amber-950/90 via-rose-950/90 to-neutral-950/90 border border-amber-500/50 text-amber-100'
                  : 'from-teal-950/90 via-emerald-950/90 to-neutral-950/90 border border-teal-500/40 text-teal-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className={`flex items-center gap-2 font-bold ${syncHasErrors ? 'text-amber-300' : 'text-teal-300'}`}>
                  {syncHasErrors
                    ? <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    : <CheckCircle className="w-4 h-4 text-teal-400 shrink-0" />}
                  <span>
                    {syncHasErrors
                      ? `Synchronized with ${syncDataSummary.errors.length} notice${syncDataSummary.errors.length === 1 ? '' : 's'} (Firestore + Supabase)`
                      : syncDataSummary.mode === 'firestore_and_supabase'
                        ? 'All Collections Synchronized (Firestore + Supabase)'
                        : 'All Collections Synchronized (Firestore Cloud Active)'}
                  </span>
                </div>
                <button
                  onClick={() => setSyncDataSummary(null)}
                  className="p-1 hover:bg-teal-500/20 rounded-md transition-all cursor-pointer text-neutral-400 hover:text-white shrink-0"
                  title={t('adm.closeNotif')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                <div className="bg-black/40 p-2 rounded-xl border border-teal-500/20 flex flex-col items-center">
                  <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('admin.sync.users')}</span>
                  <strong className="text-teal-300 text-xs mt-0.5">{syncDataSummary?.userAccountsSynced ?? 0}</strong>
                </div>
                <div className="bg-black/40 p-2 rounded-xl border border-teal-500/20 flex flex-col items-center">
                  <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('admin.sync.settings')}</span>
                  <strong className="text-teal-300 text-xs mt-0.5">{syncDataSummary?.adminSettingsSynced ?? 0}</strong>
                </div>
                <div className="bg-black/40 p-2 rounded-xl border border-teal-500/20 flex flex-col items-center">
                  <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('admin.sync.workouts')}</span>
                  <strong className="text-teal-300 text-xs mt-0.5">{syncDataSummary?.workoutPlansSynced ?? 0}</strong>
                </div>
                <div className="bg-black/40 p-2 rounded-xl border border-teal-500/20 flex flex-col items-center">
                  <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('admin.sync.logs')}</span>
                  <strong className="text-teal-300 text-xs mt-0.5">{syncDataSummary?.activityLogsSynced ?? 0}</strong>
                </div>
              </div>

              {syncDataSummary?.errors && syncDataSummary.errors.length > 0 && (
                <div className="mt-1 pt-1.5 border-t border-teal-500/20 text-[10px] text-rose-300 space-y-0.5 max-h-20 overflow-y-auto">
                  <span className="font-semibold text-rose-400">{t('admin.sync.notices')}</span>
                  {syncDataSummary.errors.map((err, idx) => (
                    <p key={`sync-summary-err-${idx}`} className="truncate">• {err}</p>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* WORKOUT PLANS & SHEET ASSIGNMENT (GYM) */}
        {/* SEO: the values the HTML shell is served with */}
{mountedSections.has('db_copy_section') && (
        <div id="db_copy_section" className="w-full bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2.5 bg-cyan-500/15 border border-cyan-500/25 rounded-2xl text-cyan-400 shadow-inner">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.copy')}</h2>
              <p className="text-[11px] text-neutral-500">{t('admin.sub.copy')}</p>
            </div>
          </div>
          <DbCopyPanel showToast={showToast} />
        </div>
)}

{mountedSections.has('seo_section') && (
        <div id="seo_section" className="w-full bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/25 rounded-2xl text-emerald-400 shadow-inner">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-serif font-bold text-white tracking-wide">SEO</h2>
              <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.sub.seo')}</p>
            </div>
            <span className={`ms-auto text-[10px] font-mono px-2 py-1 rounded-lg border ${seoStored ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' : 'text-neutral-400 border-white/10 bg-neutral-950/60'}`}>
              {seoLoading ? t('admin.seo.loading') : seoStored ? t('admin.seo.saved') : t('admin.seo.defaults')}
            </span>
          </div>

          <p className="text-xs text-neutral-400 leading-relaxed mb-4">
            {t('admin.seo.help')}
          </p>

          {/* What is actually saved, readable without opening the form. The badge above used
              to say "saved values" while every value lived inside the dialog. */}
          <dl className="mb-5 grid grid-cols-1 lg:grid-cols-2 gap-2" data-testid="seo-saved-values">
            {([
              ['admin.seo.pageTitle', seoForm.title],
              ['admin.seo.canonical', seoForm.canonicalUrl],
              ['admin.seo.shareImage', seoForm.ogImageUrl],
              ['admin.seo.keywords', seoForm.keywords],
            ] as Array<[string, string]>).map(([key, value]) => (
              <div key={key} className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2">
                <dt className="text-[10px] font-mono text-neutral-500">{t(key)}</dt>
                <dd className="mt-0.5 break-words text-[12px] text-neutral-200" dir="auto">
                  {String(value || '').trim() || (lang === 'ar' ? 'فاضي' : 'empty')}
                </dd>
              </div>
            ))}
            <div className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2">
              <dt className="text-[10px] font-mono text-neutral-500">{t('admin.seo.description')}</dt>
              <dd className="mt-0.5 text-[12px] leading-relaxed text-neutral-200" dir="auto">
                {String(seoForm.description || '').trim() || (lang === 'ar' ? 'فاضي' : 'empty')}
              </dd>
            </div>
            <div className="rounded-xl border border-white/10 bg-neutral-950/60 px-3 py-2">
              <dt className="text-[10px] font-mono text-neutral-500">{t('admin.seo.indexTitle')}</dt>
              <dd className={`mt-0.5 text-[12px] font-semibold ${seoForm.robotsIndex ? 'text-emerald-300' : 'text-rose-300'}`}>
                {seoForm.robotsIndex
                  ? (lang === 'ar' ? 'مسموح لمحركات البحث' : 'Search engines allowed')
                  : (lang === 'ar' ? 'ممنوع على محركات البحث' : 'Search engines blocked')}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            data-testid="open-seo-form"
            onClick={() => setSeoFormOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            {lang === 'ar' ? 'تعديل إعدادات SEO' : 'Edit SEO settings'}
          </button>

          {seoFormOpen && (
          <Dialog
            size="lg"
            title={lang === 'ar' ? 'إعدادات SEO' : 'SEO settings'}
            subtitle={t('admin.sub.seo')}
            onClose={() => setSeoFormOpen(false)}
          >
          <form onSubmit={saveSeo} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-mono text-neutral-400">{t('admin.seo.pageTitle')}</span>
              <input
                type="text"
                value={seoForm.title}
                maxLength={120}
                onChange={(e) => setSeoForm(f => ({ ...f, title: e.target.value }))}
                className="bg-neutral-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/40"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-mono text-neutral-400">{t('admin.seo.canonical')}</span>
              <input
                type="url"
                value={seoForm.canonicalUrl}
                maxLength={300}
                onChange={(e) => setSeoForm(f => ({ ...f, canonicalUrl: e.target.value }))}
                className="bg-neutral-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/40"
              />
            </label>

            <label className="flex flex-col gap-1.5 lg:col-span-2">
              <span className="text-[11px] font-mono text-neutral-400">{t('admin.seo.description')}</span>
              <textarea
                value={seoForm.description}
                maxLength={320}
                rows={3}
                onChange={(e) => setSeoForm(f => ({ ...f, description: e.target.value }))}
                className="bg-neutral-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white resize-y focus:outline-none focus:border-emerald-500/40"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-mono text-neutral-400">{t('admin.seo.shareImage')}</span>
              <input
                type="url"
                value={seoForm.ogImageUrl}
                maxLength={500}
                onChange={(e) => setSeoForm(f => ({ ...f, ogImageUrl: e.target.value }))}
                className="bg-neutral-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/40"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-mono text-neutral-400">{t('admin.seo.keywords')}</span>
              <input
                type="text"
                value={seoForm.keywords}
                maxLength={300}
                onChange={(e) => setSeoForm(f => ({ ...f, keywords: e.target.value }))}
                className="bg-neutral-950/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/40"
              />
            </label>

            <div className="flex items-center justify-between p-4 bg-neutral-950/60 rounded-2xl border border-white/10 lg:col-span-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold text-white">{t('admin.seo.indexTitle')}</span>
                <span className="text-[10px] text-neutral-500 font-mono">{t('admin.seo.indexHint')}</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={seoForm.robotsIndex}
                  onChange={(e) => setSeoForm(f => ({ ...f, robotsIndex: e.target.checked }))}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-neutral-800 rounded-full peer peer-focus:ring-2 peer-focus:ring-emerald-500/20 peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-neutral-400 peer-checked:after:bg-emerald-400 after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-950/60 border border-white/10 peer-checked:border-emerald-500/30"></div>
              </label>
            </div>

            <div className="lg:col-span-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={seoSaving}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Check className="w-4 h-4" />
                {seoSaving ? t('admin.seo.saving') : t('admin.seo.save')}
              </button>
              <button
                type="button"
                onClick={resetSeo}
                disabled={seoSaving}
                className="px-4 py-2 rounded-xl bg-neutral-950/60 border border-white/10 hover:border-white/20 disabled:opacity-50 text-neutral-300 text-sm font-medium inline-flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                {seoResetArmed ? t('admin.seo.confirmReset') : t('admin.seo.reset')}
              </button>
              <a
                href="/?cb=preview"
                target="_blank"
                rel="noreferrer"
                className="text-xs text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t('admin.seo.openSite')}
              </a>
            </div>
          </form>
          </Dialog>
          )}
        </div>
)}

{mountedSections.has('workout_plans_section') && (
        <div id="workout_plans_section" className="w-full bg-neutral-900/60 border border-red-500/20 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-red-500/35 scroll-mt-24">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2.5 bg-red-500/15 border border-red-500/25 rounded-2xl text-red-400 shadow-inner">
              <Dumbbell className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.plans')}</h2>
              <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.sub.plans')}</p>
            </div>
          </div>
          <AdminWorkoutManager userAccounts={userAccounts} currentAdmin={adminUsername} />
        </div>
)}

        {/* USER MANAGEMENT CARD */}
{/* The extra bottom padding on a phone is for the floating «الأقسام» button: it sits over
    the bottom-right corner of the viewport, which is exactly where the last member row's
    actions are. The space lets that row be scrolled clear of it. */}
{mountedSections.has('users_section') && (
        <div id="users_section" className="bg-neutral-900/60 border border-white/10 rounded-3xl p-6 pb-28 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24">
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2.5 bg-indigo-500/15 border border-indigo-500/25 rounded-2xl text-indigo-400 shadow-inner">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.users')}</h2>
                <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.sub.users')}</p>
              </div>
            </div>

            {/* Error & Success Feedback */}
            <AnimatePresence>
              {userSuccessMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-300 flex items-center gap-2"
                >
                  <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <span>{userSuccessMsg}</span>
                </motion.div>
              )}
              {userErrorMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <span>{userErrorMsg}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Create / Edit Form: a dialog, so the account list stays the whole section. */}
            <div className="mb-8 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="open-user-form"
                onClick={() => {
                  setEditingUser(null);
                  setUserFormOpen(true);
                }}
                className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs py-2 px-4 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-md"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {t('usr.createUser')}
              </button>
            </div>

            {userFormOpen && (
              <Dialog
                size="lg"
                title={editingUser ? `${t('adm.editDetailsFor')} ${editingUser.username}` : t('usr.createUser')}
                onClose={closeUserForm}
              >
              {editingUser ? (
                <form onSubmit={handleUpdateUserPassword} className="space-y-4">
                  <div className="flex justify-end items-center">
                    <button
                      type="button"
                      onClick={closeUserForm}
                      className="text-xs text-neutral-400 hover:text-white transition-all"
                    >
                      {t('adm.cancelEdit')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.username')}</label>
                      <input
                        type="text"
                        value={editingUsername}
                        onChange={(e) => setEditingUsername(e.target.value)}
                        placeholder={t('adm.phLoginUsername')}
                        className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-indigo-500/60"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.displayName')}</label>
                      <input
                        type="text"
                        value={editingDisplayName}
                        onChange={(e) => setEditingDisplayName(e.target.value)}
                        placeholder={t('adm.phFullName')}
                        className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/60"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.newPasswordOpt')}</label>
                      <div className="relative">
                        <input
                          type={showEditUserPassword ? "text" : "password"}
                          value={editingPassword}
                          onChange={(e) => setEditingPassword(e.target.value)}
                          placeholder={t('adm.phKeepCurrent')}
                          className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 pr-9 text-sm text-white focus:outline-none focus:border-indigo-500/60"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEditUserPassword(!showEditUserPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white transition-colors p-0.5"
                          title={showEditUserPassword ? t('adm.hidePassword') : t('adm.showPassword')}
                        >
                          {showEditUserPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.gender')}</label>
                      <select
                        value={editingUserGender}
                        onChange={(e) => setEditingUserGender(e.target.value)}
                        className="w-full bg-neutral-950/80 border border-indigo-500/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                      >
                        <option value="male">{t('usr.male')}</option>
                        <option value="female">{t('usr.female')}</option>
                        <option value="other">{t('usr.other')}</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.tgHandle')}</label>
                      <input
                        type="text"
                        value={editingUserTelegram}
                        onChange={(e) => setEditingUserTelegram(e.target.value)}
                        placeholder={t('adm.phAtUsername')}
                        className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-sky-300 font-mono focus:outline-none focus:border-indigo-500/60"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end rtl:justify-start pt-2">
                    <button
                      type="submit"
                      disabled={isSyncing}
                      className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs py-2 px-5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-md disabled:opacity-50 h-10"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      {t('adm.saveChanges')}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleCreateUser} noValidate className="space-y-4">
                  {/* noValidate: the browser's own bubble for an empty required field lives outside
                      the DOM, so an empty submit looked like a button that did nothing. The form's
                      own check runs instead and names the field that is missing. */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.username')}</label>
                      <input
                        type="text"
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value)}
                        placeholder={t('usr.phUsername')}
                        className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/60"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.displayName')}</label>
                      <input
                        type="text"
                        value={newDisplayName}
                        onChange={(e) => setNewDisplayName(e.target.value)}
                        placeholder={t('usr.phDisplay')}
                        className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/60"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.secretPassword')}</label>
                      <div className="relative">
                        <input
                          type={showNewUserPassword ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder={t('usr.phSecret')}
                          className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 pr-9 text-sm text-white focus:outline-none focus:border-indigo-500/60"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewUserPassword(!showNewUserPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white transition-colors p-0.5"
                          title={showNewUserPassword ? t('adm.hidePassword') : t('adm.showPassword')}
                        >
                          {showNewUserPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.gender')}</label>
                      <select
                        value={newUserGender}
                        onChange={(e) => setNewUserGender(e.target.value)}
                        className="w-full bg-neutral-950/80 border border-indigo-500/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                      >
                        <option value="male">{t('usr.male')}</option>
                        <option value="female">{t('usr.female')}</option>
                        <option value="other">{t('usr.other')}</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('usr.tgHandle')}</label>
                      <input
                        type="text"
                        value={newUserTelegram}
                        onChange={(e) => setNewUserTelegram(e.target.value)}
                        placeholder={t('usr.phTelegram')}
                        className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-sky-300 font-mono focus:outline-none focus:border-indigo-500/60"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end rtl:justify-start pt-2">
                    <button
                      type="submit"
                      disabled={isSyncing}
                      className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs py-2 px-5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-md disabled:opacity-50 h-10"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {t('usr.createAccount')}
                    </button>
                  </div>
                </form>
              )}
              </Dialog>
            )}

            {/* List of Accounts */}
            <div className="space-y-3">
              <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <h3 className="text-xs font-semibold text-neutral-400 uppercase tracking-widest font-mono">
                  {t('usr.activeAccounts')}
                </h3>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleSyncAllUsers}
                    disabled={isSyncing}
                    className="text-[11px] text-sky-400 hover:text-sky-300 font-mono flex items-center gap-1.5 bg-sky-500/10 px-2.5 py-1 rounded-lg border border-sky-500/20 transition-all cursor-pointer disabled:opacity-50"
                    title={t('adm.syncAccountsTip')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>{t('usr.syncAllUsers')}</span>
                  </button>

                </div>
              </div>

              <MemberAssignmentTable
                members={userAccounts as any}
                lang={lang}
                rosterLoaded={userAccounts.length > 0}
                renderAccountCell={(member) => {
                  /* There is nothing here to reveal, and the panel used to pretend otherwise: the
                     server deletes `password` from every account before it reaches the browser
                     (`/api/seo?action=account-list`), and what it deletes is a one-way hash
                     anyway - `scrypt$...` for current accounts, `sha256_v1:...` for older ones.
                     So the cell states whether a password exists and offers the reset that does
                     exist, the edit dialog's password field, instead of a button that flips to
                     "hide" over a value nobody can ever see. */
                  const hasPassword = Boolean((member as any).hasLegacyPassword);
                  const openReset = () => {
                    setUserFormOpen(true);
                    setEditingUser(member as any);
                    setEditingUsername(member.username || '');
                    setEditingDisplayName(member.displayName || member.username || '');
                    setEditingPassword('');
                    setEditingUserGender(member.gender || 'male');
                    setEditingUserTelegram(member.telegramUsername || '');
                    setUserErrorMsg(null);
                  };
                  return (
                    <span className="flex items-center gap-1 whitespace-nowrap text-[10px] font-mono text-neutral-500">
                      <span>{t('usr.password')}</span>
                      <span className={hasPassword ? 'text-indigo-300' : 'text-neutral-500'}>
                        {hasPassword ? t('usr.passwordSet') : t('usr.noPassword')}
                      </span>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openReset();
                        }}
                        className="rounded p-0.5 text-neutral-500 hover:text-white cursor-pointer"
                        title={t('usr.resetPasswordTip')}
                        data-testid={`reset-password-${(member as any).id || ''}`}
                      >
                        <KeyRound className="w-3 h-3" />
                      </button>
                      {member.telegramUsername && (
                        <span className="ms-1 rounded border border-sky-500/25 bg-sky-500/10 px-1 text-sky-300">
                          {member.telegramUsername}
                          {member.telegramChatId ? ' ✓' : ''}
                        </span>
                      )}
                    </span>
                  );
                }}
                accountActions={(member) => {
                  const user = member as any;
                  return [
                    {
                      key: '2fa',
                      label: user.twoFactorEnabled
                        ? t('admin.creds.manage2fa')
                        : t('admin.creds.setup2faUser'),
                      icon: <ShieldCheck className="w-3.5 h-3.5" />,
                      tone: user.twoFactorEnabled ? ('success' as const) : undefined,
                      onSelect: () => handleOpen2FAModalForUser(user),
                    },
                    {
                      key: 'sync',
                      label: lang === 'ar' ? 'زامن الحساب' : 'Sync this account',
                      icon: <RefreshCw className={`w-3.5 h-3.5 ${syncingUserId === user.id ? 'animate-spin' : ''}`} />,
                      disabled: isSyncing || syncingUserId === user.id,
                      onSelect: () => void handleSyncUser(user),
                    },
                    {
                      key: 'edit',
                      label: t('adm.editAccountTip'),
                      icon: <Edit3 className="w-3.5 h-3.5" />,
                      onSelect: () => {
                        setUserFormOpen(true);
                        setEditingUser(user);
                        setEditingUsername(user.username || '');
                        setEditingDisplayName(user.displayName || user.username || '');
                        setEditingPassword('');
                        setEditingUserGender(user.gender || 'male');
                        setEditingUserTelegram(user.telegramUsername || '');
                        setUserErrorMsg(null);
                      },
                    },
                    {
                      key: 'delete',
                      label: t('adm.deleteAccountTip'),
                      icon: <Trash2 className="w-3.5 h-3.5" />,
                      tone: 'danger' as const,
                      // The same confirm dialog the card used: the menu never deletes.
                      onSelect: () => setUserToDelete(user),
                    },
                  ];
                }}
              />
            </div>

          </div>
)}

          {/* USER ACTIVITY LOGS PANEL */}
{mountedSections.has('activity_logs_section') && (
          <div id="activity_logs_section" className="bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-500/15 border border-indigo-500/25 rounded-2xl text-indigo-400 shadow-inner">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.logs')}</h2>
                  <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.sub.logs')}</p>
                </div>
              </div>

              {/* Search input */}
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                <input
                  type="text"
                  placeholder={t('logs.phFilter')}
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  className="w-full bg-neutral-950/80 border border-white/10 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-indigo-500/60"
                />
              </div>
            </div>

            {/* Logs Table / List */}
            <div className="border border-white/10 rounded-2xl overflow-hidden bg-neutral-950/20">
              <div className="max-h-[450px] overflow-y-auto no-scrollbar divide-y divide-white/5">
                {(() => {
                  /* One predicate for the list and the count under it: it searches the user,
                     the stored code, the label the panel prints and the sentence beside it. */
                  const filteredLogs = logs.filter((l) => matchesActivityQuery(l, logSearchQuery, lang));

                  if (filteredLogs.length === 0) {
                    return (
                      <div className="p-12 text-center text-xs text-neutral-500 font-mono">
                        {logs.length === 0
                          ? (lang === 'ar' ? 'مفيش أي نشاط متسجل لسه. أي حركة على الموقع هتظهر هنا.' : 'No activity logs found. Try performing actions on the website!')
                          : (lang === 'ar' ? `مفيش صف مطابق لـ «${logSearchQuery.trim()}».` : 'No matching logs found.')}
                      </div>
                    );
                  }

                  return filteredLogs.map((log, index) => {
                    const formattedDate = rowTime(log.timestamp, lang);

                    return (
                      <div key={`log-${log.id || 'log'}-${index}`} className="p-3 sm:p-4 hover:bg-white/5 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 p-1.5 bg-white/5 rounded-lg border border-white/10 flex items-center justify-center shrink-0">
                            {getLogIcon(log.action)}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-white capitalize">{log.username}</span>
                              <span className="px-1.5 py-0.5 rounded bg-indigo-950/60 text-indigo-300 font-mono text-[9px] tracking-wider border border-indigo-900/30">
                                {actionLabel(log.action, lang)}
                              </span>
                            </div>
                            <p className="text-neutral-400 mt-1 leading-relaxed break-words font-sans" dir="auto">
                              {detailsText(log.action, log.details, lang)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 text-[10px] text-neutral-500 font-mono shrink-0">
                          <Clock className="w-3 h-3 text-neutral-600" />
                          <span>{formattedDate}</span>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
            
            <div className="mt-4 text-[10px] text-neutral-500 font-mono flex items-center justify-between gap-2 flex-wrap">
              <span data-testid="activity-log-count">
                {(() => {
                  const shown = logs.filter((l) => matchesActivityQuery(l, logSearchQuery, lang)).length;
                  return lang === 'ar'
                    ? `بيعرض ${shown} من ${logs.length} حدث`
                    : `Showing ${shown} of ${logs.length} events`;
                })()}
              </span>
              <span>{t('diag.auditTitle')}</span>
            </div>
          </div>
)}

          {/* SECURITY LOGS & THREAT INTELLIGENCE DASHBOARD */}
{mountedSections.has('security_threats_section') && (
          <div id="security_threats_section" className="bg-neutral-900/60 border border-white/10 rounded-3xl p-5 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-neutral-400">
              <span>
                {lang === 'ar'
                  ? 'صفوف الاختبار والصفوف اللي فيها عنوان مش عنوان بتتحسب هنا، ومش بتتمسح لوحدها.'
                  : 'Test rows and rows whose address field is not an address are counted here, and are never deleted on their own.'}
              </span>
              <span className="rounded-lg border border-white/10 bg-neutral-950/60 px-2 py-0.5 font-mono text-neutral-300" data-testid="cleanup-candidates">
                {testRowCandidates} {lang === 'ar' ? 'صف' : 'rows'}
              </span>
              {cleanupArmed ? (
                <span className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="cleanup-confirm"
                    onClick={() => void runCleanup()}
                    className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    {lang === 'ar' ? `أيوه، امسح ${testRowCandidates}` : `Yes, remove ${testRowCandidates}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCleanupArmed(false)}
                    className="rounded-lg bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-neutral-300 cursor-pointer"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="cleanup-arm"
                  disabled={testRowCandidates === 0}
                  onClick={() => setCleanupArmed(true)}
                  className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
                >
                  {lang === 'ar' ? 'نضّف صفوف الاختبار' : 'Clean up test rows'}
                </button>
              )}
              {cleanupNote && <span className="text-emerald-300">{cleanupNote}</span>}
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-neutral-400">
              <span>
                {lang === 'ar'
                  ? 'أو امسح كل السجلات خالص: كل صف في السجل، من المخزنين، عشان الشاشة تفضل فاضية بعد التحديث.'
                  : 'Or clear every row: the whole trail, in both stores, so the screen stays empty after a reload.'}
              </span>
              <span className="rounded-lg border border-white/10 bg-neutral-950/60 px-2 py-0.5 font-mono text-neutral-300" data-testid="clear-all-count">
                {logs.length} {lang === 'ar' ? 'صف' : 'rows'}
              </span>
              {clearAllArmed ? (
                <span className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="clear-all-confirm"
                    onClick={() => void runClearAll()}
                    className="rounded-lg bg-rose-700 hover:bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    {lang === 'ar' ? `أيوه، امسح ${logs.length} كلهم` : `Yes, clear all ${logs.length}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setClearAllArmed(false)}
                    className="rounded-lg bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-neutral-300 cursor-pointer"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="clear-all-arm"
                  disabled={logs.length === 0}
                  onClick={() => setClearAllArmed(true)}
                  className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
                >
                  {lang === 'ar' ? 'امسح كل سجلات الأمان' : 'Clear all security logs'}
                </button>
              )}
              {clearAllNote && <span className="text-emerald-300">{clearAllNote}</span>}
            </div>
            <SecurityLogsDashboard
              activityLogs={logs}
              defaultCollapsed={true}
              onRefreshLogs={() => {
                getFirestoreActivityLogs().then(setLogs).catch(() => {});
              }}
              onSimulateTestAlert={handleSimulateTestAlert}
            />
          </div>
)}


          {/* DEFAULT MEMBER THEME */}

          {/* SECURITY SETTINGS & WEBSITE FAVICON (SIDE-BY-SIDE GRID) */}
{mountedSections.has('security_favicon_section') && (
          <div id="security_favicon_section" className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full scroll-mt-24">
            
            {/* SECURITY SETTINGS CARD */}
            <div className="bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2.5 bg-indigo-500/15 border border-indigo-500/25 rounded-2xl text-indigo-400 shadow-inner">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.security')}</h2>
                    <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.sub.security')}</p>
                  </div>
                </div>

                <p className="text-xs text-neutral-400 leading-relaxed mb-5">
                  {t('admin.security.help')}
                </p>

                <form onSubmit={handleSaveSecuritySettings} className="space-y-4">
                  {/* Toggle Enable */}
                  <div className="flex items-center justify-between p-4 bg-neutral-950/60 rounded-2xl border border-white/10 hover:border-white/15 transition-all">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-semibold text-white">{t('admin.security.autoLogout')}</span>
                      <span className="text-[10px] text-neutral-500 font-mono">{t('admin.security.autoLogoutHint')}</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={secLogoutEnabled}
                        onChange={(e) => setSecLogoutEnabled(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-neutral-800 rounded-full peer peer-focus:ring-2 peer-focus:ring-indigo-500/20 peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-neutral-400 peer-checked:after:bg-indigo-400 after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-950/60 border border-white/10 peer-checked:border-indigo-500/30"></div>
                    </label>
                  </div>

                  {/* Inactivity Minutes input */}
                  {secLogoutEnabled && (
                    <div className="space-y-2">
                      <label className="text-[11px] font-semibold text-neutral-400 tracking-wide uppercase block font-mono">
                        {t('admin.security.idleMinutes')}
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-neutral-500">
                          <Clock className="w-4 h-4" />
                        </div>
                        <input
                          type="number"
                          min="1"
                          max="1440"
                          value={secLogoutMinutes}
                          onChange={(e) => setSecLogoutMinutes(Math.max(1, parseInt(e.target.value) || 1))}
                          placeholder={t('admin.security.idlePlaceholder')}
                          className="w-full bg-neutral-950/80 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500/60 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <p className="text-[10px] text-neutral-500 font-mono">
                        {t('admin.security.locksAfter')} {secLogoutMinutes} {secLogoutMinutes === 1 ? t('admin.security.minute') : t('admin.security.minutes')} {t('admin.security.ofInactivity')}
                      </p>
                    </div>
                  )}

                  {/* Anti-Brute-Force Login Waiting Time & Lockout Controls */}
                  <div className="pt-2 border-t border-white/5 space-y-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-semibold text-white">{t('admin.security.cooldownTitle')}</span>
                      <span className="text-[10px] text-neutral-500 font-mono">{t('admin.security.cooldownHint')}</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-semibold text-neutral-400 tracking-wide uppercase block font-mono">
                          {t('admin.security.maxAttempts')}
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="20"
                          value={secMaxAttempts}
                          onChange={(e) => setSecMaxAttempts(Math.max(1, parseInt(e.target.value) || 1))}
                          placeholder="5"
                          className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/60 transition-all font-mono"
                        />
                        <p className="text-[10px] text-neutral-500 font-mono">{t('admin.security.lockoutAfter')} {secMaxAttempts} {t('admin.security.badPasswords')}</p>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[10px] font-semibold text-neutral-400 tracking-wide uppercase block font-mono">
                          {t('admin.security.lockoutSeconds')}
                        </label>
                        <input
                          type="number"
                          min="5"
                          max="3600"
                          value={secLockoutSeconds}
                          onChange={(e) => setSecLockoutSeconds(Math.max(5, parseInt(e.target.value) || 5))}
                          placeholder="900"
                          className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/60 transition-all font-mono"
                        />
                        <p className="text-[10px] text-neutral-500 font-mono">
                          {t('admin.security.cooldownLabel')} {secLockoutSeconds}s
                          {secLockoutSeconds >= 60 ? ` (${Math.round(secLockoutSeconds / 60)} min)` : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Two-Factor Authentication (TOTP / Google Authenticator) Section */}
                  <div className="pt-3 border-t border-white/5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-indigo-500/15 border border-indigo-500/25 rounded-lg text-indigo-400">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <span className="text-xs font-semibold text-white block">{t('admin.security.twoFaTitle')}</span>
                          <span className="text-[10px] text-neutral-400 font-mono">{t('admin.security.twoFaHint')}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const myAdmin = adminAccountsList.find(a => a.username.toLowerCase() === adminUsername.toLowerCase()) || adminAccountsList[0];
                          if (myAdmin) {
                            handleOpen2FAModalForAdmin(myAdmin);
                          }
                        }}
                        className="px-2.5 py-1.5 bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-200 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-indigo-300" />
                        <span>{t('admin.security.configure2fa')}</span>
                      </button>
                    </div>
                    <p className="text-[10px] text-neutral-500 font-mono leading-relaxed">
                      {t('admin.security.twoFaHelp')}
                    </p>
                  </div>

                  {/* Security feedback messages */}
                  {secSuccessMsg && (
                    <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-400 text-center font-medium">
                      {secSuccessMsg}
                    </div>
                  )}
                  {secErrorMsg && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 text-center font-medium">
                      {secErrorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSyncing}
                    className="w-full bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white font-semibold text-xs py-3 px-4 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-md shadow-indigo-500/15 active:scale-[0.99] disabled:opacity-50 mt-2"
                  >
                    {isSyncing ? (
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>{t('admin.save.security')}</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            </div>

            {/* WEBSITE FAVICON CONTROLS CARD */}
            <div className="bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2.5 bg-rose-500/15 border border-rose-500/25 rounded-2xl text-rose-400 shadow-inner">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.favicon')}</h2>
                    <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.sub.favicon')}</p>
                  </div>
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed mb-6">
                  {t('admin.favicon.help')}
                </p>

                <AnimatePresence>
                  {faviconSuccessMsg && (
                    <motion.div
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-300 flex items-center gap-2"
                    >
                      <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                      <span>{faviconSuccessMsg}</span>
                    </motion.div>
                  )}
                  {faviconErrorMsg && (
                    <motion.div
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300 flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                      <span>{faviconErrorMsg}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Current Favicon mock browser tab preview */}
                {(() => {
                  const faviconDoc = adminSettings.find(s => s.id === 'websiteFavicon');
                  const hasCustomFavicon = !!faviconDoc?.favicon;
                  return (
                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl bg-neutral-950/40 border border-white/5 space-y-3">
                        <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-mono">{t('admin.favicon.preview')}</span>
                        <div className="bg-neutral-900 border border-white/10 rounded-t-xl px-3 py-2 flex items-center gap-2">
                          <div className="flex gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500/60"></span>
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500/60"></span>
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/60"></span>
                          </div>
                          <div className="flex-1 max-w-[150px] bg-neutral-950 px-2.5 py-1 rounded-md border border-white/5 flex items-center gap-2 text-[10px] text-neutral-300 truncate">
                            {hasCustomFavicon ? (
                              <img 
                                src={faviconDoc.favicon} 
                                alt={t('adm.faviconAlt')} 
                                className="w-3.5 h-3.5 rounded object-contain"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <Dumbbell className="w-3.5 h-3.5 text-red-500" />
                            )}
                            <span className="truncate font-sans font-medium">Gym Workout 🏋️</span>
                          </div>
                        </div>
                      </div>

                      {/* Drag and Drop Zone */}
                      <label 
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragOverFavicon(true);
                        }}
                        onDragLeave={() => setIsDragOverFavicon(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDragOverFavicon(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) handleFaviconFile(file);
                        }}
                        className={`relative flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-6 transition-all cursor-pointer text-center group ${
                          isDragOverFavicon 
                            ? 'border-indigo-500 bg-indigo-500/5' 
                            : 'border-white/10 hover:border-white/20 bg-neutral-950/20 hover:bg-neutral-950/40'
                        }`}
                      >
                        <input 
                          type="file" 
                          accept="image/*" 
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleFaviconFile(file);
                          }} 
                          className="hidden" 
                          disabled={isUploadingFavicon}
                        />
                        
                        <div className="p-3 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 group-hover:scale-105 transition-transform mb-3">
                          {isUploadingFavicon ? (
                            <RefreshCw className="w-5 h-5 animate-spin" />
                          ) : (
                            <Upload className="w-5 h-5" />
                          )}
                        </div>

                        <p className="text-xs font-semibold text-white">
                          {isUploadingFavicon ? t('admin.favicon.uploading') : t('admin.favicon.upload')}
                        </p>
                        <p className="text-[10px] text-neutral-500 mt-1">
                          {t('admin.favicon.drop')}
                        </p>
                      </label>

                      {hasCustomFavicon && (
                        <button
                          onClick={handleResetFavicon}
                          disabled={isUploadingFavicon}
                          className="w-full bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-400 hover:text-white font-semibold text-xs py-2 px-4 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 mt-2"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {t('diag.resetDefault')}
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

          </div>
)}

          {/* TELEGRAM BOT & REAL-TIME ALERTS SECTION */}
          {/* ========================================================= */}
          {/* UNIFIED TELEGRAM & SECURITY HUB                            */}
          {/* ========================================================= */}
          {/* PACKAGES & ENTITLEMENTS */}
{mountedSections.has('exercise_mapping_section') && (
        <div id="exercise_mapping_section">
          <ExerciseMappingPanel decidedBy={adminUsername || 'admin'} />
        </div>
)}

        {mountedSections.has('catalogue_section') && (
        <div id="catalogue_section" className="w-full bg-neutral-900/60 border border-white/10 rounded-3xl p-4 sm:p-6 relative shadow-xl backdrop-blur-xl scroll-mt-24">
          <CatalogueAdmin
            exercises={SEED_CATALOG}
            repository={catalogueRepository}
            admin={adminUsername || 'admin'}
          />
        </div>
)}

{mountedSections.has('packages_section') && (
        <div id="packages_section">
          <AdminPackagesSection
            members={userAccounts.map((u) => ({ username: u.username, displayName: u.displayName }))}
          />
        </div>
)}

{mountedSections.has('telegram_alerts_section') && (
        <div id="telegram_alerts_section" className="bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24 space-y-6">
            
            {/* Header: Title, KPI Badges, Master Switch & Quick Diagnostic */}
            <div className="flex items-center justify-between flex-wrap gap-4 border-b border-white/5 pb-5">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-gradient-to-br from-sky-500/20 to-indigo-500/20 border border-sky-500/30 rounded-2xl text-sky-400 shadow-inner">
                  <Send className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-serif font-bold text-white tracking-wide">
                      {t('admin.tg.title')}
                    </h2>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${telegramConfig.enabled ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-neutral-800 text-neutral-400 border-white/10'}`}>
                      {telegramConfig.enabled ? t('admin.tg.active') : t('admin.tg.disabled')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-sky-500/15 text-sky-300 border border-sky-500/25">
                      {consolidatedTelegramUsers.length} {t('admin.tg.users')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-500/15 text-purple-300 border border-purple-500/25">
                      {consolidatedTelegramUsers.filter(u => u.confirmed && u.isActive).length} {t('admin.tg.verified')}
                    </span>
                    {consolidatedTelegramUsers.filter(u => !u.confirmed).length > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/25">
                        {consolidatedTelegramUsers.filter(u => !u.confirmed).length} {t('admin.tg.pending')}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-neutral-800 text-neutral-300 border border-white/10">
                      {detectedSenders.length} {t('admin.tg.inbound')}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-400 font-mono mt-0.5">
                    {t('admin.tg.subtitle')}
                  </p>
                </div>
              </div>

              {/* Header Right Actions: Quick Diagnostic & Master Broadcast Toggle */}
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleRunDiagnostics()}
                  disabled={isDiagnosingTelegram || !telegramConfig.botToken.trim()}
                  className="px-3.5 py-1.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 shadow-md shadow-sky-500/20"
                  title={t('admin.tg.diagTitle')}
                >
                  {isDiagnosingTelegram ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Bug className="w-3.5 h-3.5" />
                  )}
                  <span>{t('admin.tg.diagnostics')}</span>
                </button>

                <div className="flex items-center gap-2 bg-neutral-950/60 border border-white/10 px-3 py-1.5 rounded-xl">
                  <span className="text-xs font-mono text-neutral-300">{t('admin.tg.broadcast')}</span>
                  <button
                    type="button"
                    onClick={() => setTelegramConfig(prev => ({ ...prev, enabled: !prev.enabled }))}
                    className={`w-10 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${telegramConfig.enabled ? 'bg-sky-500' : 'bg-neutral-800'}`}
                  >
                    <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${telegramConfig.enabled ? 'translate-x-5' : 'translate-x-0'}`} />
                  </button>
                </div>
              </div>
            </div>

            {/* Step-by-Step Setup Guide Banner */}
            <div className="bg-gradient-to-r from-sky-950/30 via-indigo-950/20 to-neutral-950/40 border border-sky-500/20 rounded-2xl p-4 text-xs text-neutral-300 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-sky-300">
                  <Sparkles className="w-4 h-4 text-sky-400" />
                  <span>{t('admin.tg.guideTitle')}</span>
                </div>
                <span className="text-[10px] font-mono text-neutral-400">{t('admin.tg.guideSub')}</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-[11px] leading-relaxed">
                <div className="bg-black/30 p-2.5 rounded-xl border border-white/5 space-y-1">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-sky-500/20 text-sky-300 flex items-center justify-center text-[10px] font-mono font-bold">1</span>
                    <span>{t('admin.tg.step1')}</span>
                  </div>
                  <p className="text-neutral-400">
                    {t('admin.tg.step1a')} <code className="text-sky-300">@BotFather</code> {t('admin.tg.step1b')} <code className="text-sky-300">/newbot</code> {t('admin.tg.step1c')}
                  </p>
                </div>
                <div className="bg-black/30 p-2.5 rounded-xl border border-white/5 space-y-1">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-sky-500/20 text-sky-300 flex items-center justify-center text-[10px] font-mono font-bold">2</span>
                    <span>{t('admin.tg.step2')}</span>
                  </div>
                  <p className="text-neutral-400">
                    {t('admin.tg.step2a')} <code className="text-sky-300 font-mono">/start</code>{t('admin.tg.step2b')}
                  </p>
                </div>
                <div className="bg-black/30 p-2.5 rounded-xl border border-white/5 space-y-1">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-sky-500/20 text-sky-300 flex items-center justify-center text-[10px] font-mono font-bold">3</span>
                    <span>{t('admin.tg.step3')}</span>
                  </div>
                  <p className="text-neutral-400">
                    {t('admin.tg.step3Text')}
                  </p>
                </div>
              </div>
            </div>

            {/* Unified Hub Sub-Navigation Tabs */}
            <div className="flex items-center gap-2 p-1 bg-neutral-950/70 border border-white/10 rounded-2xl flex-wrap sm:flex-nowrap">
              <button
                type="button"
                onClick={() => setTelegramHubActiveTab('users')}
                className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  telegramHubActiveTab === 'users'
                    ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>{t('admin.tg.tabUsers')}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  telegramHubActiveTab === 'users' ? 'bg-white/20 text-white' : 'bg-neutral-800 text-neutral-300'
                }`}>
                  {consolidatedTelegramUsers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTelegramHubActiveTab('senders')}
                className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  telegramHubActiveTab === 'senders'
                    ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
                }`}
              >
                <Send className="w-4 h-4" />
                <span>{t('admin.tg.tabSenders')}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  telegramHubActiveTab === 'senders' ? 'bg-white/20 text-white' : 'bg-neutral-800 text-neutral-300'
                }`}>
                  {detectedSenders.length}
                </span>
              </button>

              <button
                type="button"
                data-testid="tg-tab-settings"
                onClick={() => setTelegramHubActiveTab('settings')}
                className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  telegramHubActiveTab === 'settings'
                    ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
                }`}
              >
                <Sliders className="w-4 h-4" />
                <span>{t('admin.tg.tabSettings')}</span>
              </button>
            </div>

            {/* ========================================================================= */}
            {/* SUB-VIEW 1: AUTHORIZED USERS & WHITELIST DIRECTORY                        */}
            {/* ========================================================================= */}
            {telegramHubActiveTab === 'users' && (
              <div className="space-y-4">
                {/* Directory Controls: Search, Status Filters & Action Buttons */}
                <div className="bg-neutral-950/70 border border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    {/* Search filter input */}
                    <div className="relative flex-1 min-w-[220px]">
                      <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={telegramUserSearch}
                        onChange={(e) => setTelegramUserSearch(e.target.value)}
                        placeholder={t('admin.tg.searchPlaceholder')}
                        className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-sky-500/60"
                      />
                      {telegramUserSearch && (
                        <button
                          type="button"
                          onClick={() => setTelegramUserSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* Filter Pills */}
                    <div className="flex items-center gap-1.5 bg-neutral-900 p-1 rounded-xl border border-white/5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setTelegramUserFilter('all')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium transition-all cursor-pointer ${
                          telegramUserFilter === 'all' ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {t('admin.tg.filterAll')} ({consolidatedTelegramUsers.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setTelegramUserFilter('verified')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium transition-all cursor-pointer ${
                          telegramUserFilter === 'verified' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {t('admin.tg.filterVerified')} ({consolidatedTelegramUsers.filter(u => u.confirmed && u.isActive).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setTelegramUserFilter('pending')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium transition-all cursor-pointer ${
                          telegramUserFilter === 'pending' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {t('admin.tg.filterPending')} ({consolidatedTelegramUsers.filter(u => !u.confirmed).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setTelegramUserFilter('paused')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium transition-all cursor-pointer ${
                          telegramUserFilter === 'paused' ? 'bg-neutral-800 text-neutral-300 border border-white/10' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {t('admin.tg.filterPaused')} ({consolidatedTelegramUsers.filter(u => !u.isActive).length})
                      </button>
                    </div>

                    {/* Toolbar Actions */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <label className="flex items-center gap-2 bg-neutral-900 px-3 py-1.5 rounded-xl border border-white/10 cursor-pointer" title={t('adm.tgAutoGrantTip')}>
                        <input
                          type="checkbox"
                          checked={telegramConfig.autoSyncProfiles === true}
                          onChange={(e) => setTelegramConfig(prev => ({ ...prev, autoSyncProfiles: e.target.checked }))}
                          className="rounded border-white/20 text-sky-500 focus:ring-0"
                        />
                        <span className="text-[11px] text-neutral-300 font-mono">
                          {t('admin.tg.autoSync')}
                        </span>
                      </label>

                      <button
                        type="button"
                        onClick={handleReleaseWebhookAndPull}
                        disabled={isRefreshingSenders || !telegramConfig.botToken.trim()}
                        className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-neutral-300 hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                        title={t('adm.tgWebhookResetTip')}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${isRefreshingSenders ? 'animate-spin' : ''}`} />
                        <span>{t('admin.tg.unlockPull')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAutoResolveChatIds}
                        disabled={isResolvingChatIds || !telegramConfig.botToken.trim()}
                        className="px-3.5 py-1.5 bg-gradient-to-r from-purple-600 to-sky-600 hover:from-purple-500 hover:to-sky-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 shadow-md shadow-purple-500/20"
                        title={t('adm.tgInspectTip')}
                      >
                        {isResolvingChatIds ? (
                          <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{t('admin.tg.autoDetectShort')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Auto-Resolve Status Notice */}
                  {autoResolveStatus && (
                    <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-xl text-xs text-purple-300 flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-purple-400 shrink-0" />
                      <span>{autoResolveStatus}</span>
                    </div>
                  )}

                  {/* Authorizing a user is a dialog, so the directory below is not pushed down. */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="open-telegram-authorize"
                      onClick={() => setTgAuthorizeOpen(true)}
                      className="px-3.5 py-1.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer shadow-sm"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('admin.tg.authorize')}</span>
                    </button>
                    <span className="text-[10px] text-neutral-400 font-mono">{t('admin.tg.strictNote')}</span>
                  </div>

                  {tgAuthorizeOpen && (
                  <Dialog
                    title={t('admin.tg.authorizeTitle')}
                    subtitle={t('admin.tg.strictNote')}
                    onClose={() => setTgAuthorizeOpen(false)}
                  >
                  <form onSubmit={handleAddTelegramAuthorizedUser} className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 text-sky-400" />
                        <span>{t('admin.tg.authorizeTitle')}</span>
                      </span>
                      <span className="text-[10px] text-neutral-400 font-mono">
                        {t('admin.tg.strictNote')}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {/* Telegram Username */}
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-400 block mb-1 font-mono uppercase">
                          {t('admin.tg.usernameLabel')}
                        </label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-neutral-500 font-mono text-xs">
                            @
                          </span>
                          <input
                            type="text"
                            placeholder={t('admin.tg.usernamePlaceholder')}
                            value={newAuthUsername}
                            onChange={(e) => setNewAuthUsername(e.target.value)}
                            className="w-full bg-neutral-950 border border-white/10 rounded-xl pl-7 pr-3 py-1.5 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-sky-500/60"
                          />
                        </div>
                      </div>

                      {/* Linked App Account */}
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-400 block mb-1 font-mono uppercase">
                          {t('admin.tg.linkedProfile')}
                        </label>
                        <select
                          value={newAuthAppUsername}
                          onChange={(e) => setNewAuthAppUsername(e.target.value)}
                          className="w-full bg-neutral-950 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500/60 font-mono"
                        >
                          <option value="">{t('admin.tg.chooseAccount')}</option>
                          {userAccounts.map(acc => (
                            <option key={`opt-acc-${acc.id}`} value={acc.username}>
                              {acc.username} {acc.gender ? `(${acc.gender})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Optional Chat ID */}
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-400 block mb-1 font-mono uppercase">
                          {t('admin.tg.chatIdLabel')}
                        </label>
                        <input
                          type="text"
                          placeholder={t('admin.tg.chatIdPlaceholder')}
                          value={newAuthChatId}
                          onChange={(e) => setNewAuthChatId(e.target.value)}
                          className="w-full bg-neutral-950 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-sky-500/60"
                        />
                      </div>

                      {/* Role & Submit */}
                      <div className="flex items-end gap-2">
                        <div className="flex-1">
                          <label className="text-[10px] font-semibold text-neutral-400 block mb-1 font-mono uppercase">
                            {t('admin.tg.accessRole')}
                          </label>
                          <select
                            value={newAuthRole}
                            onChange={(e) => setNewAuthRole(e.target.value as any)}
                            className="w-full bg-neutral-950 border border-white/10 rounded-xl px-2 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500/60 font-mono"
                          >
                            <option value="partner">{t('admin.tg.roleMember')}</option>
                            <option value="admin">{t('admin.tg.roleAdmin')}</option>
                            <option value="guest">{t('admin.tg.roleGuest')}</option>
                          </select>
                        </div>

                        <button
                          type="submit"
                          disabled={!newAuthUsername.trim()}
                          className="px-3.5 py-1.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50 shrink-0 h-[32px] shadow-sm"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{t('admin.tg.authorize')}</span>
                        </button>
                      </div>
                    </div>
                  </form>
                  </Dialog>
                  )}
                </div>

                {/* Unified User Directory List */}
                <div className="space-y-2">
                  {filteredConsolidatedUsers.map((user) => {
                    const noticeKey = user.id || user.telegramUsername;
                    const notice = userActionNotice[noticeKey];
                    const isTesting = testingUserId === noticeKey;

                    return (
                      <div
                        key={user.key}
                        className={`p-3.5 rounded-2xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-3.5 ${
                          user.isActive
                            ? 'bg-neutral-950/70 border-white/10 hover:border-sky-500/30'
                            : 'bg-neutral-950/40 border-white/5 opacity-60'
                        }`}
                      >
                        {/* User Identity & Badges */}
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          <div className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 sm:mt-0 ${
                            user.confirmed
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}>
                            {user.confirmed ? '✓' : '⏳'}
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <a
                                href={`https://t.me/${user.telegramUsername.replace(/^@/, '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono text-xs font-bold text-sky-300 hover:underline flex items-center gap-1"
                              >
                                <span>{user.telegramUsername}</span>
                                <ExternalLink className="w-3 h-3 opacity-60" />
                              </a>

                              <span className="text-[9px] font-mono px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/25 uppercase font-semibold">
                                {user.role === 'partner' ? 'member' : user.role}
                              </span>

                              {user.confirmed ? (
                                <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full flex items-center gap-1">
                                  <span>{t('admin.tg.verifiedActive')}</span>
                                </span>
                              ) : (
                                <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                                  Awaiting /confirm in bot ⏳
                                </span>
                              )}

                              {user.source === 'profile' && (
                                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/20">
                                  {t('admin.tg.profileLinked')}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-[11px] text-neutral-400 font-mono flex-wrap">
                              {user.appUsername && (
                                <span>{t('admin.tg.profileLabel')} <strong className="text-white">@{user.appUsername}</strong></span>
                              )}
                              <span>•</span>
                              <span>
                                {t('admin.tg.chatIdInline')} {user.chatId ? (
                                  <code className="text-sky-300 font-bold bg-neutral-900 px-1.5 py-0.5 rounded border border-white/5">
                                    {user.chatId}
                                  </code>
                                ) : (
                                  <span className="text-neutral-500 italic">{t('usr.pendingConfirm')}</span>
                                )}
                              </span>
                              {user.confirmedAt && (
                                <>
                                  <span>•</span>
                                  <span>{t('admin.tg.confirmedLabel')} {formatDateTime(lang, user.confirmedAt as string, false)}</span>
                                </>
                              )}
                            </div>

                            {notice && (
                              <p className="text-[10px] font-mono text-sky-400 animate-pulse">
                                {notice}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-2 self-end md:self-center shrink-0 flex-wrap">
                          {/* Manual Confirm / Promote Button */}
                          {!user.confirmed && (
                            <button
                              type="button"
                              onClick={() => {
                                if (user.id) {
                                  handleManualConfirmUser(user.id);
                                } else {
                                  handlePromoteWhitelistUser(user.telegramUsername, user.role);
                                }
                              }}
                              className="px-2.5 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 rounded-lg text-[10px] font-semibold transition-all cursor-pointer"
                              title={t('adm.tgVerifyTip')}
                            >
                              {t('usr.verifyAccess')}
                            </button>
                          )}

                          {/* Individual Diagnostic Ping Button */}
                          <button
                            type="button"
                            disabled={isTesting || !user.chatId}
                            onClick={() => handleTestIndividualUser(user)}
                            className="px-2.5 py-1 bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-neutral-200 rounded-lg text-[10px] font-semibold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-40"
                            title={user.chatId ? `Send a direct test alert to ${user.telegramUsername}` : "User has not messaged bot yet"}
                          >
                            {isTesting ? (
                              <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                              <Send className="w-3 h-3 text-sky-400" />
                            )}
                            <span>{t('admin.tg.testPing')}</span>
                          </button>

                          {/* Toggle Active Switch if user has id */}
                          {user.id && (
                            <button
                              type="button"
                              onClick={() => handleToggleAuthorizedUser(user.id!, user.isActive)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer ${
                                user.isActive
                                  ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                                  : 'bg-neutral-800 border-white/5 text-neutral-500'
                              }`}
                              title={user.isActive ? t('admin.tg.pauseTitle') : t('admin.tg.resumeTitle')}
                            >
                              {user.isActive ? t('admin.tg.userActive') : t('admin.tg.userPaused')}
                            </button>
                          )}

                          {/* Delete button (removes cleanly from both registry and whitelist) */}
                          <button
                            type="button"
                            onClick={() => handleRemoveConsolidatedUser(user)}
                            className="p-1.5 text-neutral-500 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition-colors cursor-pointer"
                            title={t('admin.tg.removeTitle')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {filteredConsolidatedUsers.length === 0 && (
                    <div className="p-6 rounded-2xl border border-dashed border-white/10 text-center space-y-2">
                      <p className="text-xs text-neutral-300 font-semibold">
                        {telegramUserSearch ? t('admin.tg.noMatch') : t('admin.tg.noUsers')}
                      </p>
                      <p className="text-[11px] text-neutral-400 max-w-md mx-auto">
                        Add a gym member&apos;s Telegram username above (or link a detected sender) to grant them isolated bot access!
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* SUB-VIEW 2: DETECTED TELEGRAM SENDERS & LIVE MESSAGES                     */}
            {/* ========================================================================= */}
            {telegramHubActiveTab === 'senders' && (
              <div className="space-y-4">
                <div className="bg-neutral-950/70 border border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                        {t('admin.tg.sendersTitle')} ({detectedSenders.length})
                      </h4>
                      <p className="text-[11px] text-neutral-400">
                        {t('admin.tg.sendersSubA')} <code className="text-sky-300 font-mono">/start</code>, <code className="text-sky-300 font-mono">/confirm</code>{t('admin.tg.sendersSubB')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRefreshDetectedSenders}
                        disabled={isRefreshingSenders || !telegramConfig.botToken.trim()}
                        className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-neutral-300 hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                        title={t('adm.tgFetchTip')}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${isRefreshingSenders ? 'animate-spin' : ''}`} />
                        <span>{t('admin.tg.refreshMessages')}</span>
                      </button>

                      {detectedSenders.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearDetectedSenders}
                          className="px-2.5 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-neutral-400 hover:text-rose-400 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer"
                          title={t('adm.tgClearTip')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('admin.tg.clearLog')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Senders Cards */}
                <div className="space-y-2.5">
                  {detectedSenders.map((sender, idx) => {
                    const isLinked = (telegramConfig.authorizedUsers || []).some(
                      u => u.chatId === sender.chatId && u.confirmed
                    );
                    const linkedUser = (telegramConfig.authorizedUsers || []).find(
                      u => u.chatId === sender.chatId
                    );
                    const isLinking = linkingSenderChatId === sender.chatId;
                    const isCopied = copiedChatId === sender.chatId;

                    return (
                      <div
                        key={`det-snd-${sender.chatId}-${idx}`}
                        className={`p-3.5 rounded-2xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-3.5 ${
                          isLinked 
                            ? 'bg-neutral-950/70 border-emerald-500/20' 
                            : 'bg-neutral-950/90 border-white/10 hover:border-sky-500/30'
                        }`}
                      >
                        {/* Sender info */}
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                            isLinked 
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
                              : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                          }`}>
                            {isLinked ? '✓' : (sender.firstName ? sender.firstName[0].toUpperCase() : 'TG')}
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-xs text-white">
                                {sender.firstName} {sender.lastName || ''}
                              </span>

                              {sender.username ? (
                                <a
                                  href={`https://t.me/${sender.username.replace(/^@/, '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs font-mono text-sky-400 hover:underline flex items-center gap-1"
                                >
                                  <span>{sender.username}</span>
                                  <ExternalLink className="w-3 h-3 opacity-70" />
                                </a>
                              ) : (
                                <span className="text-[10px] font-mono text-neutral-500 italic">
                                  {t('admin.tg.noUsername')}
                                </span>
                              )}

                              {isLinked ? (
                                <span className="text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold">
                                  {t('admin.tg.verifiedLinked')} {linkedUser ? `(${linkedUser.telegramUsername})` : ''} 🟢
                                </span>
                              ) : (
                                <span className="text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full font-bold">
                                  {t('admin.tg.unlinked')}
                                </span>
                              )}
                            </div>

                            {/* Message details & Chat ID */}
                            <div className="flex items-center gap-2 text-[11px] font-mono text-neutral-300 flex-wrap">
                              <div className="flex items-center gap-1.5 bg-neutral-900 px-2 py-0.5 rounded-md border border-white/5">
                                <span className="text-neutral-500">{t('admin.tg.chatIdInline')}</span>
                                <code className="text-sky-300 font-bold">{sender.chatId}</code>
                                <button
                                  type="button"
                                  onClick={() => handleCopyChatId(sender.chatId)}
                                  className="text-neutral-400 hover:text-white transition-colors cursor-pointer ml-0.5"
                                  title={t('adm.copyChatIdTip')}
                                >
                                  {isCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                </button>
                              </div>

                              {sender.text && (
                                <div className="bg-neutral-900 px-2 py-0.5 rounded-md border border-white/5 text-neutral-300 truncate max-w-[240px]">
                                  <span>{t('admin.tg.msgLabel')}</span>
                                  <strong className="text-white">"{sender.text}"</strong>
                                </div>
                              )}

                              {sender.timestamp && (
                                <span className="text-[10px] text-neutral-500">
                                  {formatDateTime(lang, sender.timestamp)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Quick Link Action Form */}
                        {!isLinked && (
                          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0 self-end md:self-center">
                            <select
                              value={
                                selectedLinkTargets[sender.chatId] ||
                                (sender.username && activeCombinedWhitelist.includes(sender.username.toLowerCase()) ? sender.username : '') ||
                                activeCombinedWhitelist[0] ||
                                (userAccounts[0] ? `account:${userAccounts[0].username}` : '') ||
                                sender.username ||
                                ''
                              }
                              onChange={(e) => setSelectedLinkTargets(prev => ({ ...prev, [sender.chatId]: e.target.value }))}
                              className="bg-neutral-900 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500/60 font-mono"
                            >
                              <optgroup label={t('adm.whitelistHandles')}>
                                {activeCombinedWhitelist.map(u => (
                                  <option key={`wh-tgt-${u}`} value={u}>{u}</option>
                                ))}
                              </optgroup>
                              <optgroup label={t('adm.appAccounts')}>
                                {userAccounts.map(acc => (
                                  <option key={`acc-tgt-${acc.id}`} value={`account:${acc.username}`}>
                                    {acc.username} {acc.telegramUsername ? `(${acc.telegramUsername})` : ''}
                                  </option>
                                ))}
                              </optgroup>
                              {sender.username && !activeCombinedWhitelist.includes(sender.username.toLowerCase()) && (
                                <option value={sender.username}>{t('admin.tg.thisSender')} {sender.username}</option>
                              )}
                            </select>

                            <button
                              type="button"
                              disabled={isLinking}
                              onClick={() => handleQuickLinkSender(sender)}
                              className="px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-sky-600 hover:from-emerald-500 hover:to-sky-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 shadow-md shadow-emerald-500/15 shrink-0"
                              title={t('adm.linkChatIdTip')}
                            >
                              {isLinking ? (
                                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>{t('admin.tg.linkVerify')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {detectedSenders.length === 0 && (
                    <div className="p-6 rounded-2xl border border-dashed border-white/10 text-center space-y-2">
                      <p className="text-xs text-neutral-300 font-semibold">{t('admin.tg.emptyTitle')}</p>
                      <p className="text-[11px] text-neutral-400 max-w-lg mx-auto">
                        {t('admin.tg.emptyA')} <code className="text-sky-300 font-mono font-bold">/start</code> {t('admin.tg.emptyB')} <code className="text-sky-300 font-mono font-bold">/confirm</code>{t('admin.tg.emptyC')}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* SUB-VIEW 3: BOT CREDENTIALS, WEBHOOK & EVENT TRIGGERS                     */}
            {/* ========================================================================= */}
            {telegramHubActiveTab === 'settings' && (
              <div className="space-y-6">
                {/* The bot settings are a dialog: this sub-tab keeps the status and one button. */}
                <div className="rounded-2xl border border-white/10 bg-neutral-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">{t('admin.tg.settingsTitle')}</p>
                    <p className="text-[11px] text-neutral-400 font-mono truncate">
                      {telegramConfig.botToken
                        ? `${t('admin.tg.botTokenLabel')}: ****${telegramConfig.botToken.slice(-4)}`
                        : t('admin.tg.noToken')}
                      {' / '}
                      {telegramConfig.webhookUrl ? t('admin.tg.webhookSet') : t('admin.tg.webhookNotSet')}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="open-telegram-settings"
                    onClick={() => setTgSettingsOpen(true)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-sky-500/20 border border-sky-500/40 text-sky-200 hover:bg-sky-500/30 cursor-pointer shrink-0"
                  >
                    {t('admin.tg.editSettings')}
                  </button>
                </div>

                {tgSettingsOpen && (
                <Dialog
                  size="lg"
                  title={t('admin.tg.settingsTitle')}
                  subtitle={t('admin.tg.settingsHint')}
                  onClose={() => setTgSettingsOpen(false)}
                  footer={
                    <button
                      type="button"
                      onClick={() => handleSaveTelegramConfig()}
                      disabled={isSavingTelegram}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      {t('admin.tg.saveSettings')}
                    </button>
                  }
                >
                <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Bot Token */}
                  <div className="bg-neutral-950/70 border border-white/10 rounded-2xl p-4 space-y-2">
                    <label className="text-xs font-semibold text-neutral-300 block">
                      {t('admin.tg.botTokenLabel')}
                    </label>
                    <div className="relative">
                      <input
                        type={showBotToken ? "text" : "password"}
                        value={telegramConfig.botToken}
                        onChange={(e) => setTelegramConfig(prev => ({ ...prev, botToken: e.target.value }))}
                        placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
                        className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white focus:outline-none focus:border-sky-500/60 transition-all font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBotToken(!showBotToken)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                      >
                        {showBotToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-[10px] text-neutral-500 font-mono">
                      {t('admin.tg.botTokenHint')}
                    </p>
                  </div>

                  {/* Primary Group Chat ID (Optional) */}
                  <div className="bg-neutral-950/70 border border-white/10 rounded-2xl p-4 space-y-2">
                    <label className="text-xs font-semibold text-neutral-300 block">
                      {t('admin.tg.groupChatLabel')} <span className="text-[10px] text-neutral-500 font-mono font-normal">{t('admin.tg.groupChatOptional')}</span>
                    </label>
                    <input
                      type="text"
                      value={telegramConfig.chatId}
                      onChange={(e) => setTelegramConfig(prev => ({ ...prev, chatId: e.target.value }))}
                      placeholder={t('admin.tg.groupChatPlaceholder')}
                      className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-sky-500/60 transition-all font-mono"
                    />
                    <p className="text-[10px] text-neutral-500 font-mono">
                      {t('admin.tg.groupChatHint')}
                    </p>
                  </div>
                </div>

                {/* Security & Water Alert Trigger Toggles */}
                <div className="bg-neutral-950/70 border border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                        {t('admin.tg.triggersTitle')}
                      </h4>
                      <p className="text-[11px] text-neutral-400">
                        {t('admin.tg.triggersSub')}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center gap-2.5 bg-neutral-900 border border-white/10 p-3 rounded-xl cursor-pointer hover:border-white/20 transition-all">
                      <input
                        type="checkbox"
                        checked={telegramConfig.notifySecurity}
                        onChange={(e) => setTelegramConfig(prev => ({ ...prev, notifySecurity: e.target.checked }))}
                        className="rounded border-white/20 text-sky-500 focus:ring-0"
                      />
                      <div>
                        <span className="text-xs font-semibold text-white block">{t('admin.tg.trigSecurity')}</span>
                        <span className="text-[10px] text-neutral-400 font-mono">{t('admin.tg.trigSecuritySub')}</span>
                      </div>
                    </label>

                    <label className="flex items-center gap-2.5 bg-neutral-900 border border-white/10 p-3 rounded-xl cursor-pointer hover:border-white/20 transition-all">
                      <input
                        type="checkbox"
                        checked={telegramConfig.notifyWater !== false}
                        onChange={(e) => setTelegramConfig(prev => ({ ...prev, notifyWater: e.target.checked }))}
                        className="rounded border-white/20 text-sky-500 focus:ring-0"
                      />
                      <div>
                        <span className="text-xs font-semibold text-white block">{t('admin.tg.trigWater')}</span>
                        <span className="text-[10px] text-neutral-400 font-mono">{t('admin.tg.trigWaterSub')}</span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Telegram Webhook Engine */}
                <div className="bg-neutral-950/70 border border-white/10 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                            {t('admin.tg.webhookTitle')}
                          </h4>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold border ${telegramConfig.webhookEnabled ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-sky-500/15 text-sky-300 border-sky-500/30'}`}>
                            {telegramConfig.webhookEnabled ? t('admin.tg.webhookOn') : t('admin.tg.pollingOn')}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-400">
                          {t('admin.tg.webhookSub')}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isSyncingCommands || !telegramConfig.botToken}
                        onClick={handleSyncBotCommands}
                        className="px-3 py-1.5 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                        title={t('adm.tgCommandsTip')}
                      >
                        {isSyncingCommands ? (
                          <div className="w-3 h-3 border-2 border-sky-300/30 border-t-sky-300 rounded-full animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{t('admin.tg.syncBot')}</span>
                      </button>
                    </div>

                    {/* Supported Commands Directory */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                      {TELEGRAM_COMMAND_DEFINITIONS.map((item) => (
                        <div
                          key={item.command}
                          className="bg-neutral-900/70 border border-white/5 rounded-xl px-2.5 py-1.5 flex items-start gap-2"
                        >
                          <code className="text-[11px] font-mono font-bold text-sky-300 shrink-0">
                            /{item.command}
                          </code>
                          <span className="text-[10px] text-neutral-400 leading-tight">
                            {lang === 'ar' ? item.descriptionAr : item.description}
                          </span>
                        </div>
                      ))}
                    </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-300 block">
                      {t('admin.tg.webhookUrlLabel')}
                    </label>
                    <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                      <input
                        type="text"
                        value={webhookInputUrl}
                        onChange={(e) => setWebhookInputUrl(e.target.value)}
                        placeholder="https://your-domain.app/api/telegram/webhook"
                        className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-indigo-500/60"
                      />

                      <button
                        type="button"
                        disabled={isManagingWebhook || !telegramConfig.botToken || !webhookInputUrl}
                        onClick={handleSetWebhook}
                        className="px-3.5 py-2 bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 shrink-0 shadow-sm"
                      >
                        {isManagingWebhook ? (
                          <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{t('admin.tg.activateWebhook')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isManagingWebhook || !telegramConfig.botToken}
                        onClick={handleCheckWebhookInfo}
                        className="px-3.5 py-2 bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-neutral-300 hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                      >
                        <span>{t('admin.tg.inspectInfo')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isManagingWebhook || !telegramConfig.botToken}
                        onClick={handleDeleteWebhook}
                        className="px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 rounded-xl text-xs font-semibold transition-all cursor-pointer shrink-0"
                        title={t('admin.tg.removeWebhookTitle')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {webhookStatusNotice && (
                    <div className={`p-3 rounded-xl text-xs flex items-center gap-2 ${webhookStatusNotice.success ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300' : 'bg-rose-500/10 border border-rose-500/20 text-rose-300'}`}>
                      {webhookStatusNotice.success ? <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                      <span>{webhookStatusNotice.message}</span>
                    </div>
                  )}

                  {webhookInfoData && (
                    <div className="bg-black/50 p-3 rounded-xl border border-white/5 text-[11px] font-mono space-y-1 text-neutral-300">
                      <div><b>{t('admin.tg.activeUrl')}</b> <span className="text-sky-300">{webhookInfoData.url || t('admin.tg.none')}</span></div>
                      <div><b>{t('admin.tg.pendingUpdates')}</b> {webhookInfoData.pending_update_count || 0}</div>
                      {webhookInfoData.last_error_message && (
                        <div className="text-rose-400"><b>{t('admin.tg.lastError')}</b> {webhookInfoData.last_error_message}</div>
                      )}
                    </div>
                  )}
                </div>
                </div>
                </Dialog>
                )}
              </div>
            )}

            {/* Status Feedback */}
            {telegramTestStatus && (
              <div className={`p-3.5 rounded-2xl text-xs flex items-center gap-2.5 ${telegramTestStatus.success ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300' : 'bg-rose-500/10 border border-rose-500/20 text-rose-300'}`}>
                {telegramTestStatus.success ? <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                <span className="leading-relaxed">{telegramTestStatus.message}</span>
              </div>
            )}

            {telegramSaveStatus && (
              <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl text-xs text-emerald-300 flex items-center gap-2.5">
                <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{telegramSaveStatus}</span>
              </div>
            )}

            {/* Bottom Primary Actions Bar */}
            <div className="flex items-center gap-3 pt-3 flex-wrap border-t border-white/5">
              {/* DIAGNOSTIC BUTTON: Sends test message & audits connection */}
              <button
                type="button"
                disabled={isDiagnosingTelegram || !telegramConfig.botToken.trim()}
                onClick={() => handleRunDiagnostics()}
                className="px-4 py-2.5 bg-gradient-to-r from-sky-600 via-indigo-600 to-purple-600 hover:from-sky-500 hover:to-purple-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 shadow-md shadow-sky-500/20"
                title={t('adm.tgDiagTip')}
              >
                {isDiagnosingTelegram ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Bug className="w-3.5 h-3.5" />
                )}
                <span>{t('admin.tg.diagPing')}</span>
              </button>

              <button
                type="button"
                disabled={isTestingTelegram || !telegramConfig.botToken.trim()}
                onClick={handleTestTelegramConnection}
                className="px-4 py-2.5 bg-neutral-800 hover:bg-neutral-700 border border-white/10 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                title={t('adm.tgAlertAllTip')}
              >
                {isTestingTelegram ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-sky-400" />
                )}
                <span>{t('admin.tg.broadcastAll')}</span>
              </button>

              <button
                type="button"
                disabled={isResolvingChatIds || !telegramConfig.botToken.trim()}
                onClick={handleAutoResolveChatIds}
                className="px-4 py-2.5 bg-purple-950/60 hover:bg-purple-900/60 border border-purple-500/30 text-purple-200 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                title={t('adm.tgAutoDetectTip')}
              >
                {isResolvingChatIds ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                )}
                <span>{t('admin.tg.autoDetect')}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveTelegramConfig()}
                disabled={isSavingTelegram}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer shadow-md shadow-emerald-500/15 ml-auto"
              >
                {isSavingTelegram ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{t('admin.tg.saveSettings')}</span>
              </button>
            </div>

            {/* ========================================================================= */}
            {/* COMPREHENSIVE BOT DIAGNOSTIC & API TEST MODAL                             */}
            {/* ========================================================================= */}
            {showDiagnosticModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
                <div className="bg-neutral-900 border border-white/15 rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl relative">
                  
                  {/* Modal Header */}
                  <div className="flex items-center justify-between border-b border-white/10 pb-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-sky-500/20 text-sky-400 rounded-2xl border border-sky-500/30">
                        <Bug className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-white font-serif">
                          {t('admin.tg.diagModalTitle')}
                        </h3>
                        <p className="text-xs text-neutral-400 font-mono">
                          {t('admin.tg.diagModalSub')}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowDiagnosticModal(false)}
                      className="p-2 text-neutral-400 hover:text-white rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Execution Spinner if running */}
                  {isDiagnosingTelegram && (
                    <div className="py-12 text-center space-y-3">
                      <div className="w-10 h-10 border-3 border-sky-500/30 border-t-sky-400 rounded-full animate-spin mx-auto" />
                      <p className="text-xs font-mono text-sky-300">
                        {t('admin.tg.diagRunning')}
                      </p>
                    </div>
                  )}

                  {/* Diagnostic Results Report */}
                  {!isDiagnosingTelegram && diagnosticReport && (
                    <div className="space-y-4">
                      {/* Overall Health Summary Banner */}
                      <div className={`p-4 rounded-2xl border flex items-center justify-between flex-wrap gap-3 ${
                        diagnosticReport.success
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                      }`}>
                        <div className="flex items-center gap-3">
                          {diagnosticReport.success ? (
                            <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                          ) : (
                            <XCircle className="w-6 h-6 text-rose-400 shrink-0" />
                          )}
                          <div>
                            <h4 className="text-sm font-bold">
                              {diagnosticReport.success ? t('admin.tg.diagOkTitle') : t('admin.tg.diagBadTitle')}
                            </h4>
                            <p className="text-xs opacity-90 font-mono mt-0.5">
                              {diagnosticReport.success 
                                ? t('admin.tg.diagOkBody').replace('{u}', '@' + (diagnosticReport.bot?.username || 'bot')) 
                                : diagnosticReport.error || t('admin.tg.diagFailBody')}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="px-3 py-1 bg-black/40 rounded-xl text-xs font-mono font-bold border border-white/10 text-white">
                            ⚡ {diagnosticReport.latencyMs} {t('admin.tg.latencyLabel')}
                          </span>
                        </div>
                      </div>

                      {/* Custom Chat ID or Username Input to Re-Test with specific recipient */}
                      <div className="bg-neutral-950 p-3.5 rounded-2xl border border-white/10 space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-neutral-300 block">
                            {t('admin.tg.testDestLabel')}
                          </label>
                          <span className="text-[10px] text-sky-400 font-mono">{t('admin.tg.supportsChatId')}</span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                          <input
                            type="text"
                            value={diagnosticCustomChatId}
                            onChange={(e) => setDiagnosticCustomChatId(e.target.value)}
                            placeholder={t('admin.tg.chatIdInputPlaceholder')}
                            className="flex-1 bg-neutral-900 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-sky-500/60"
                          />
                          <button
                            type="button"
                            onClick={() => handleRunDiagnostics(diagnosticCustomChatId)}
                            className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{t('admin.tg.dispatchPing')}</span>
                          </button>
                        </div>
                        <p className="text-[10px] text-neutral-400 font-mono">
                          {t('admin.tg.customChatHint')}
                        </p>
                      </div>

                      {/* Diagnostic Checklist */}
                      <div className="bg-neutral-950 p-4 rounded-2xl border border-white/10 space-y-2.5">
                        <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider font-mono">
                          {t('admin.tg.verifyChecklist')}
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                          <div className="flex items-center gap-2 p-2 bg-neutral-900/60 rounded-xl border border-white/5">
                            {diagnosticReport.checks.tokenProvided ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                            )}
                            <span className="text-neutral-300">{t('admin.tg.checkToken')}</span>
                          </div>

                          <div className="flex items-center gap-2 p-2 bg-neutral-900/60 rounded-xl border border-white/5">
                            {diagnosticReport.checks.apiReachable ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                            )}
                            <span className="text-neutral-300">{t('admin.tg.checkCloud')}</span>
                          </div>

                          <div className="flex items-center gap-2 p-2 bg-neutral-900/60 rounded-xl border border-white/5">
                            {diagnosticReport.checks.botAuthenticated ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                            )}
                            <span className="text-neutral-300">
                              {t('admin.tg.checkAuth')} @{diagnosticReport.bot?.username || t('admin.tg.unknown')}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 p-2 bg-neutral-900/60 rounded-xl border border-white/5">
                            {diagnosticReport.checks.webhookHealthy ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                            )}
                            <span className="text-neutral-300">
                              {t('admin.tg.checkWebhook')} {diagnosticReport.webhook?.url ? t('admin.tg.webhookStateOn') : t('admin.tg.pollingMode')}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 p-2 bg-neutral-900/60 rounded-xl border border-white/5 sm:col-span-2">
                            {diagnosticReport.testMessageSent ? (
                              diagnosticReport.testMessageDelivered ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                              )
                            ) : (
                              <div className="w-4 h-4 rounded-full border border-neutral-600 flex items-center justify-center text-[10px] text-neutral-400">⚪</div>
                            )}
                            <span className="text-neutral-300">
                              {diagnosticReport.testMessageSent 
                                ? (diagnosticReport.testMessageDelivered ? t('admin.tg.testDelivered') : `${t('admin.tg.deliveryFailed')} ${diagnosticReport.testMessageError || t('admin.tg.chatNotFound')}`)
                                : t('admin.tg.noDestChat')}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Bot Details Card */}
                      {diagnosticReport.bot && (
                        <div className="bg-neutral-950 p-4 rounded-2xl border border-white/10 space-y-2 text-xs font-mono">
                          <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider font-mono">
                            {t('admin.tg.botIdentityTitle')}
                          </h4>
                          <div className="grid grid-cols-2 gap-2 text-neutral-400">
                            <div><b>{t('admin.tg.botId')}</b> <span className="text-white">{diagnosticReport.bot.id}</span></div>
                            <div><b>{t('admin.tg.username')}</b> <span className="text-sky-300">@{diagnosticReport.bot.username}</span></div>
                            <div><b>{t('admin.tg.displayName')}</b> <span className="text-white">{diagnosticReport.bot.firstName}</span></div>
                            <div><b>{t('admin.tg.joinGroups')}</b> <span className={diagnosticReport.bot.canJoinGroups ? 'text-emerald-400' : 'text-neutral-500'}>{diagnosticReport.bot.canJoinGroups ? t('admin.tg.joinGroupsAllowed') : t('admin.tg.joinGroupsOff')}</span></div>
                          </div>
                        </div>
                      )}

                      {/* Raw Telegram API Response Payload */}
                      {diagnosticReport.rawTelegramResponse && (
                        <div className="bg-neutral-950 p-4 rounded-2xl border border-white/10 space-y-2 text-xs font-mono">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-bold text-neutral-300 uppercase tracking-wider font-mono flex items-center gap-1.5">
                              <Terminal className="w-3.5 h-3.5 text-sky-400" />
                              <span>{t('admin.tg.rawPayload')}</span>
                            </h4>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(JSON.stringify(diagnosticReport.rawTelegramResponse, null, 2));
                                setCopyDiagnosticJsonSuccess(true);
                                setTimeout(() => setCopyDiagnosticJsonSuccess(false), 2000);
                              }}
                              className="text-neutral-400 hover:text-white flex items-center gap-1 cursor-pointer"
                            >
                              {copyDiagnosticJsonSuccess ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span className="text-emerald-400 text-[10px]">{t('admin.tg.copied')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span className="text-[10px]">{t('admin.tg.copyJson')}</span>
                                </>
                              )}
                            </button>
                          </div>
                          <pre className="bg-black/60 p-3 rounded-xl border border-white/5 text-[10px] text-sky-300 overflow-x-auto max-h-48 leading-relaxed">
                            {JSON.stringify(diagnosticReport.rawTelegramResponse, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Modal Footer */}
                  <div className="flex items-center justify-between pt-3 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => handleRunDiagnostics()}
                      disabled={isDiagnosingTelegram}
                      className="px-3.5 py-2 bg-neutral-800 hover:bg-neutral-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isDiagnosingTelegram ? 'animate-spin' : ''}`} />
                      <span>{t('admin.tg.rerunAudit')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowDiagnosticModal(false)}
                      className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-semibold transition-all cursor-pointer"
                    >
                      {t('admin.tg.closeDiagnostics')}
                    </button>
                  </div>
                </div>
              </div>
            )}

          </div>
)}

          {/* ALL ADMIN CREDENTIALS & ACCESS CONTROL CARD */}
{mountedSections.has('credentials_section') && (
          <div id="credentials_section" className="bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 scroll-mt-24">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-500/15 border border-indigo-500/25 rounded-2xl text-indigo-400 shadow-inner">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.credentials')}</h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                      {adminAccountsList.length} {t('admin.creds.active')}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.creds.syncedAcross')}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleSyncAllAdmins}
                  disabled={isSyncing}
                  className="text-xs text-sky-300 hover:text-white font-mono flex items-center gap-1.5 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-2 rounded-xl border border-sky-500/25 transition-all cursor-pointer disabled:opacity-50 shadow-sm"
                  title={t('admin.creds.syncAllTitle')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{t('admin.creds.syncAll')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminErrorMsg(null);
                    setNewAdminUser('');
                    setNewAdminPass('');
                    setNewAdminRole('Super Admin');
                    setNewAdminNotes('');
                    setIsAddingAdmin(true);
                  }}
                  className="text-xs text-white font-mono font-medium flex items-center gap-1.5 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 px-3.5 py-2 rounded-xl transition-all cursor-pointer shadow-md shadow-indigo-500/20 active:scale-[0.98]"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t('admin.creds.addAdmin')}</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-neutral-400 leading-relaxed mb-5">
              {t('admin.creds.desc')}
            </p>

            <AnimatePresence>
              {adminSuccessMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mb-4 p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl text-xs text-emerald-300 flex items-center gap-2.5 shadow-sm"
                >
                  <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <span className="font-medium">{adminSuccessMsg}</span>
                </motion.div>
              )}
              {adminErrorMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mb-4 p-3.5 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-xs text-rose-300 flex items-center gap-2.5 shadow-sm"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <span className="font-medium">{adminErrorMsg}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* List of Admin Accounts */}
            <div className="space-y-3.5">
              <div className="flex items-center justify-between pb-1">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest font-mono flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                  {t('admin.creds.registered')} ({adminAccountsList.length})
                </span>
                
              </div>

              {adminAccountsList.length === 0 ? (
                <div className="p-5 rounded-2xl bg-neutral-950/50 border border-white/5 text-center text-xs text-neutral-500 font-mono">
                  {t('adm.noCustomAdmins')}
                </div>
              ) : (
                adminAccountsList.map((acc, index) => {
                  const isPasswordShown = showAllAdminPasswords || !!showAdminPasswordIds[acc.id];
                  const displayPass = acc.password ? (isPasswordShown ? (acc.password.startsWith('sha256_v1:') ? '🔒 [SHA-256 Hashed]' : acc.password) : '••••••••') : '(No password set)';

                  return (
                    <div
                      key={`acc-${acc.id}-${index}`}
                      className="p-4 rounded-2xl bg-neutral-950/70 border border-white/10 hover:border-indigo-500/35 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 text-xs shadow-sm hover:shadow-md hover:bg-neutral-950/90 group"
                    >
                      <div className="flex items-start gap-3.5">
                        <div className="p-2.5 bg-indigo-500/10 border border-indigo-500/20 rounded-xl text-indigo-400 shrink-0 mt-0.5 group-hover:border-indigo-500/40 transition-colors">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-white text-sm font-serif tracking-wide">{acc.username}</span>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                              {acc.role === 'Super Admin' ? t('admin.roles.superAdmin') : acc.role === 'Admin' ? t('admin.roles.admin') : acc.role || t('admin.roles.superAdmin')}
                            </span>
                            {index === 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-mono uppercase font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                {t('admin.creds.primary')}
                              </span>
                            )}
                            {acc.twoFactorEnabled ? (
                              <button
                                type="button"
                                onClick={() => handleOpen2FAModalForAdmin(acc)}
                                className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 hover:bg-emerald-500/30 transition-colors cursor-pointer"
                                title={t('admin.creds.twoFaActiveTitle')}
                              >
                                <ShieldCheck className="w-2.5 h-2.5 text-emerald-400" />
                                <span>{t('admin.creds.twoFaActive')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpen2FAModalForAdmin(acc)}
                                className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-amber-500/10 text-amber-300 border border-amber-500/20 flex items-center gap-1 hover:bg-amber-500/20 transition-colors cursor-pointer"
                                title={t('admin.creds.setup2faTitle')}
                              >
                                <KeyRound className="w-2.5 h-2.5 text-amber-400" />
                                <span>{t('admin.creds.setup2fa')}</span>
                              </button>
                            )}
                          </div>
                          
                          <div className="flex items-center gap-2 text-[11px] text-neutral-400 font-mono mt-1.5">
                            <Lock className="w-3 h-3 text-neutral-500" />
                            <span className="tracking-wider">{displayPass}</span>
                            <button
                              type="button"
                              onClick={() => setShowAdminPasswordIds(prev => ({ ...prev, [acc.id]: !prev[acc.id] }))}
                              className="text-neutral-500 hover:text-neutral-200 transition-colors ml-1 p-0.5 rounded cursor-pointer"
                              title={isPasswordShown ? t('adm.hidePassword') : t('adm.showPassword')}
                            >
                              {isPasswordShown ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            </button>
                          </div>

                          {acc.notes && (
                            <p className="text-[11px] text-neutral-500 mt-1 italic">{acc.notes}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpen2FAModalForAdmin(acc)}
                          className={`p-2 rounded-xl border transition-all cursor-pointer ${
                            acc.twoFactorEnabled 
                              ? 'border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300' 
                              : 'border-white/10 hover:bg-white/10 text-neutral-400 hover:text-white'
                          }`}
                          title={acc.twoFactorEnabled ? t('adm.manage2fa') : t('adm.enable2fa')}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleSyncAdminAccount(acc)}
                          disabled={isSyncing || syncingAdminId === acc.id}
                          className="p-2 rounded-xl border border-sky-500/20 hover:bg-sky-500/15 text-sky-400 hover:text-sky-300 transition-all cursor-pointer disabled:opacity-50"
                          title={`${t('adm.syncCredential')} ${acc.username}`}
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${syncingAdminId === acc.id ? 'animate-spin text-sky-300' : ''}`} />
                        </button>
                        <button
                          onClick={() => {
                            setAdminErrorMsg(null);
                            setEditingAdmin(acc);
                            setEditAdminUser(acc.username);
                            setEditAdminPass('');
                            setEditAdminRole(acc.role || 'Super Admin');
                            setEditAdminNotes(acc.notes || '');
                          }}
                          className="p-2 rounded-xl border border-indigo-500/20 hover:bg-indigo-500/15 text-indigo-400 hover:text-indigo-300 transition-all cursor-pointer"
                          title={`${t('adm.editAccount')} ${acc.username}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setAdminToDelete(acc)}
                          disabled={adminAccountsList.length <= 1}
                          className="p-2 rounded-xl border border-rose-500/20 hover:bg-rose-500/15 text-rose-400 hover:text-rose-300 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          title={adminAccountsList.length <= 1 ? t('adm.cannotDeleteLast') : `${t('adm.deleteAccount')} ${acc.username}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-white/5 flex items-start gap-2.5 text-[11px] text-neutral-500 leading-relaxed font-mono">
              <ShieldAlert className="w-4 h-4 text-neutral-500 flex-shrink-0 mt-0.5" />
              <span>
                {t('admin.creds.allGrant')}
              </span>
            </div>

          </div>
)}

          {/* SUPABASE SCHEMA & TABLE DIAGNOSTICS CARD */}
{mountedSections.has('db_diagnostics_section') && (
          <div id="db_diagnostics_section" className="w-full bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-7 relative shadow-xl backdrop-blur-xl transition-all hover:border-white/15 overflow-hidden scroll-mt-24">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-sky-500/15 border border-sky-500/25 rounded-2xl text-sky-400 shrink-0 shadow-inner">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-serif font-bold text-white tracking-wide">{t('admin.h.diagnostics')}</h2>
                  <p className="text-[11px] text-neutral-400 font-mono mt-0.5">{t('admin.sub.diagnostics')}</p>
                </div>
              </div>
              <button
                onClick={() => refreshTableDiagnostics()}
                disabled={isCheckingTables}
                className="p-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs text-neutral-300 transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                title={t('adm.recheckTablesTip')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isCheckingTables ? 'animate-spin text-sky-400' : ''}`} />
                <span className="hidden sm:inline">{t('admin.db.checkTables')}</span>
              </button>
            </div>

            {/* FIRESTORE COLLECTIONS: every collection the app uses, counted on the server */}
            <div className="mb-4 p-4 bg-neutral-950/50 border border-white/10 rounded-2xl">
              <div className="flex items-start justify-between gap-2 flex-wrap mb-3">
                <div>
                  <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                    <Database className="w-4 h-4 text-emerald-400" />
                    {t('admin.db.fsTitle')}
                  </h3>
                  <p className="text-[11px] text-neutral-400 mt-0.5 max-w-3xl">{t('admin.db.fsDesc')}</p>
                </div>
                <button
                  onClick={() => refreshFirestoreHealth()}
                  disabled={isCheckingFirestore}
                  className="p-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs text-neutral-300 transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCheckingFirestore ? 'animate-spin text-emerald-400' : ''}`} />
                  <span className="hidden sm:inline">{t('admin.db.fsCheck')}</span>
                </button>
              </div>

              {firestoreHealth?.error && (
                <div className="p-2.5 rounded-xl text-xs font-mono bg-amber-500/10 border border-amber-500/20 text-amber-300 mb-2">
                  {firestoreHealth.collections.length === 0 ? t('admin.db.fsUnconfigured') : firestoreHealth.error}
                </div>
              )}

              {firestoreHealth && firestoreHealth.collections.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                  {firestoreHealth.collections.map((row) => {
                    const empty = row.count === 0;
                    const broken = row.status !== 'active';
                    return (
                      <div
                        key={`fs-coll-${row.collection}`}
                        className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${
                          broken
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                            : empty
                            ? 'bg-neutral-900/60 border-white/5 text-neutral-400'
                            : 'bg-neutral-950/40 border-white/5'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-white truncate block">{t(row.labelKey)}</span>
                          <span className="text-[10px] font-mono text-neutral-500 block truncate">
                            {row.collection} · {t(`admin.db.access.${row.access}`)}
                          </span>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="text-sm font-bold text-white block">
                            {broken ? '—' : row.count}
                          </span>
                          <span className="text-[9px] font-mono text-neutral-500 block">
                            {broken ? t('admin.db.fsError') : empty ? t('admin.db.fsEmpty') : t('admin.db.fsDocs')}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {firestoreHealth && (
                <p className="text-[10px] font-mono text-neutral-500 mt-2">
                  {t('admin.db.fsChecked')} {rowTime(firestoreHealth.checkedAt, lang)}
                </p>
              )}
            </div>

            <p className="text-xs text-neutral-400 leading-relaxed mb-4">
              {t('admin.db.checkDesc')}
            </p>

            {/* Overall Status Banner */}
            {tableDiagnostics && (
              <div className={`p-3 rounded-2xl border mb-4 flex items-center justify-between gap-3 text-xs ${
                tableDiagnostics.allCriticalTablesExist
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                  : tableDiagnostics.configured
                  ? 'bg-amber-500/10 border-amber-500/20 text-amber-300'
                  : 'bg-neutral-800/80 border-neutral-700 text-neutral-300'
              }`}>
                <div className="flex items-center gap-2">
                  {tableDiagnostics.allCriticalTablesExist ? (
                    <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : tableDiagnostics.configured ? (
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : (
                    <Database className="w-4 h-4 text-neutral-400 shrink-0" />
                  )}
                  <span className="font-semibold">
                    {tableDiagnostics.allCriticalTablesExist
                      ? t('admin.db.allActive')
                      : tableDiagnostics.configured
                      ? t('admin.db.someMissing')
                      : t('admin.db.unconfigured')}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                  {t('admin.db.checked')} {rowTime(tableDiagnostics.checkedAt, lang)}
                </span>
              </div>
            )}

            {/* Table Indicators Grid */}
            {tableDiagnostics && (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 mb-4 w-full">
                {tableDiagnostics.tables.map((tbl, idx) => {
                  const isActive = tbl.status === 'active';
                  const isMissing = tbl.status === 'missing';
                  const isError = tbl.status === 'error';

                  return (
                    <div
                      key={`diag-table-${tbl.tableName}-${idx}`}
                      className={`p-2.5 rounded-2xl border flex items-center justify-between transition-all ${
                        isActive
                          ? 'bg-neutral-950/40 border-white/5 hover:border-emerald-500/30'
                          : isMissing
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                          : isError
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                          : 'bg-neutral-950/20 border-white/5 text-neutral-400'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-white truncate block">
                            {t('sync.tbl.' + tbl.tableName).startsWith('sync.tbl.') ? tbl.displayName : t('sync.tbl.' + tbl.tableName)}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-neutral-400 block truncate">
                          public.{tbl.tableName}
                        </span>
                      </div>

                      <div className="shrink-0 flex items-center gap-1.5">
                        {isActive && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> {t('admin.db.chipActive')}
                          </span>
                        )}
                        {isMissing && (
                          <div className="flex items-center gap-1">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse"></span> {t('admin.db.chipMissing')}
                            </span>
                            <button
                              onClick={() => setShowSqlSetupModal(true)}
                              className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-rose-600/80 hover:bg-rose-500 text-white border border-rose-400/40 shadow-sm transition-all cursor-pointer flex items-center gap-1"
                              title={t('adm.fixSchemaTip')}
                            >
                              <Wrench className="w-3 h-3" /> {t('admin.db.fixShort')}
                            </button>
                          </div>
                        )}
                        {isError && (
                          <div className="flex items-center gap-1">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span> {t('admin.db.chipError')}
                            </span>
                            <button
                              onClick={() => setShowSqlSetupModal(true)}
                              className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-amber-600/80 hover:bg-amber-500 text-white border border-amber-400/40 shadow-sm transition-all cursor-pointer flex items-center gap-1"
                              title={t('adm.fixDbErrorTip')}
                            >
                              <Wrench className="w-3 h-3" /> {t('admin.db.fixShort')}
                            </button>
                          </div>
                        )}
                        {tbl.status === 'unconfigured' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-neutral-800 text-neutral-400 border border-neutral-700">
                            {t('db.offline')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Database Schema Repair & SQL Setup Action Banner */}
            <div className="p-4 bg-indigo-950/40 border border-indigo-500/30 rounded-2xl text-xs space-y-3 shadow-lg relative overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-indigo-200 font-bold text-sm">
                  <Wrench className="w-5 h-5 text-indigo-400 shrink-0" />
                  <span>{t('admin.db.schemaTools')}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={handleAutoFixDatabase}
                    disabled={isFixingDb}
                    className="px-3.5 py-1.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-semibold rounded-xl shadow transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                    title={t('adm.repairRunTip')}
                  >
                    <Wrench className={`w-3.5 h-3.5 ${isFixingDb ? 'animate-spin' : ''}`} />
                    <span>{isFixingDb ? t('admin.db.repairing') : t('admin.db.fixDb')}</span>
                  </button>
                  <button
                    onClick={() => setShowSqlSetupModal(true)}
                    className="px-3.5 py-1.5 bg-indigo-500/30 hover:bg-indigo-500/40 border border-indigo-400/40 text-indigo-100 text-xs font-semibold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                  >
                    <Code className="w-3.5 h-3.5 text-indigo-300" />
                    <span>{t('admin.db.viewSql')}</span>
                  </button>
                </div>
              </div>
              <p className="text-xs text-indigo-200/90 leading-relaxed">
                {t('admin.db.schemaToolsDesc')}
              </p>
              {autoFixMessage && (
                <div className={`p-2.5 rounded-xl text-xs font-mono flex items-center gap-2 ${
                  autoFixMessage.type === 'success' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                }`}>
                  {autoFixMessage.type === 'success' ? <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                  <span>{autoFixMessage.text}</span>
                </div>
              )}
            </div>
            {/* DATABASE MAINTENANCE & DEDUPLICATION MIGRATION ROUTINE CARD */}
            <div className="bg-neutral-900/50 border border-white/10 rounded-3xl p-6 relative overflow-hidden">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl text-indigo-400 shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-serif font-bold text-white">{t('admin.h.maintenance')}</h2>
                    <p className="text-[10px] text-neutral-400 font-mono uppercase tracking-wider">{t('admin.sub.maintenance')}</p>
                  </div>
                </div>
                <button
                  onClick={() => refreshDbStatus()}
                  disabled={isCheckingDb}
                  className="p-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs text-neutral-300 transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                  title={t('adm.pingTip')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCheckingDb ? 'animate-spin text-indigo-400' : ''}`} />
                  <span className="hidden sm:inline">{t('adm.ping')}</span>
                </button>
              </div>

              <p className="text-xs text-neutral-400 leading-relaxed mb-3">
                {t('diag.healthDesc')}
              </p>

              {/* Connection latency details in compact row */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="p-2.5 bg-neutral-950/50 border border-white/5 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[9px] text-neutral-500 uppercase tracking-widest font-mono block">{t('usr.firebaseDb')}</span>
                    <span className={`text-xs font-semibold ${dbStatus.firebase.online ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {dbStatus.firebase.online ? t('db.connected') : t('db.offline')}
                    </span>
                  </div>
                  <span className="text-[10px] text-neutral-400 font-mono px-1.5 py-0.5 bg-white/5 rounded-md">{dbStatus.firebase.latencyMs}ms</span>
                </div>

                <div className="p-2.5 bg-neutral-950/50 border border-white/5 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[9px] text-neutral-500 uppercase tracking-widest font-mono block">{t('usr.supabaseDb')}</span>
                    <span className={`text-xs font-semibold ${dbStatus.supabase.online ? 'text-emerald-400' : dbStatus.supabase.configured ? 'text-rose-400' : 'text-amber-400'}`}>
                      {dbStatus.supabase.online ? t('db.connected') : dbStatus.supabase.configured ? t('db.unreachable') : t('db.notConfigured')}
                    </span>
                  </div>
                  <span className="text-[10px] text-neutral-400 font-mono px-1.5 py-0.5 bg-white/5 rounded-md">{dbStatus.supabase.latencyMs}ms</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <button
                  data-testid="migration-run"
                  onClick={() => armOrRun('migration', handleRunMigration)}
                  disabled={isMigrating || !canUseSupabase}
                  className="w-full bg-gradient-to-r from-indigo-600 to-rose-600 hover:from-indigo-500 hover:to-rose-500 text-white font-semibold text-xs py-2.5 px-4 rounded-2xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
                  title={!canUseSupabase ? 'Requires private SUPABASE_URL & SUPABASE_ANON_KEY (or SUPABASE_SERVICE_ROLE_KEY) in server environment' : 'Migrate & deduplicate activity logs to Supabase'}
                >
                  <RefreshCw className={`w-4 h-4 ${isMigrating ? 'animate-spin' : ''}`} />
                  {isMigrating
                    ? t('sync.migrationRunning')
                    : armedBulk === 'migration'
                      ? (lang === 'ar' ? 'متأكد؟ اضغط تاني' : 'Sure? click again')
                      : t('sync.migrationRun')}
                </button>
              </div>

              {/* BULK & TABLE-BY-TABLE BIDIRECTIONAL SYNC SECTION */}
              <div className="mt-4 pt-4 border-t border-white/10 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                      <Database className="w-4 h-4 text-teal-400" />
                      {t('diag.syncTitle')}
                    </h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      {canUseSupabase
                        ? t('sync.gridDesc')
                        : t('sync.gridDescNoSupabase')}
                    </p>
                  </div>

                  {/* Bulk Actions */}
                  <div className="flex items-center gap-2">
                    <button
                      data-testid="bulk-sync-supabase"
                      onClick={() => armOrRun('to_supabase', () => handleBulkSyncTables('firestore_to_supabase'))}
                      disabled={isSyncingAllData || !canUseSupabase}
                      className="px-3 py-1.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-medium text-[11px] rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow disabled:opacity-40"
                      title={t('adm.syncFsToSbTip')}
                    >
                      <Upload className={`w-3.5 h-3.5 ${bulkSyncDirection === 'to_supabase' ? 'animate-spin' : ''}`} />
                      <span>{armedBulk === 'to_supabase' ? (lang === 'ar' ? 'متأكد؟ اضغط تاني' : 'Sure? click again') : t('sync.syncAllSupa')}</span>
                    </button>

                    <button
                      data-testid="bulk-sync-firestore"
                      onClick={() => armOrRun('to_firestore', () => handleBulkSyncTables('supabase_to_firestore'))}
                      disabled={isSyncingAllData || !canUseSupabase}
                      className="px-3 py-1.5 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white font-medium text-[11px] rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow disabled:opacity-40"
                      title={t('adm.syncSbToFsTip')}
                    >
                      <Download className={`w-3.5 h-3.5 ${bulkSyncDirection === 'to_firestore' ? 'animate-spin' : ''}`} />
                      <span>{armedBulk === 'to_firestore' ? (lang === 'ar' ? 'متأكد؟ اضغط تاني' : 'Sure? click again') : t('sync.syncAllFs')}</span>
                    </button>
                  </div>
                </div>

                {/* INDIVIDUAL TABLE CARDS GRID */}
                <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-2.5 w-full min-w-0">
                  {SYNC_TABLES_LIST.map((table, idx) => {
                    const isSyncingToSupa = syncingTableState[table.key] === 'to_supabase';
                    const isSyncingToFire = syncingTableState[table.key] === 'to_firestore';
                    const isBusy = isSyncingToSupa || isSyncingToFire || isSyncingAllData || !canUseSupabase;
                    const lastResult = tableSyncResults[table.key];
                    const diagStatus = tableDiagnostics?.tables?.find(t => t.tableName === table.supabaseTable);

                    return (
                      <div 
                        key={`sync-table-box-${table.key}-${idx}`}
                        className="p-3 bg-neutral-950/60 border border-white/5 rounded-2xl flex flex-col justify-between gap-2.5 hover:border-white/10 transition-all"
                      >
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                              <span className="text-xs font-semibold text-neutral-200">{t('sync.tbl.' + table.key)}</span>
                              <span className="text-[9px] font-mono text-neutral-500 bg-white/5 px-1.5 py-0.5 rounded truncate max-w-full">
                                {table.supabaseTable}
                              </span>
                            </div>
                            <p className="text-[10px] text-neutral-400 mt-0.5 leading-tight break-words">
                              {t('sync.desc.' + table.key)}
                            </p>
                          </div>

                          {diagStatus && (
                            <div className="flex items-center gap-1 text-[10px] shrink-0">
                              {diagStatus.status === 'active' ? (
                                <span className="px-1.5 py-0.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-mono rounded-md">
                                  {t('sync.active')}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 bg-rose-500/10 border border-rose-500/20 text-rose-400 font-mono rounded-md">
                                  {SYNC_STATUS_KEY[diagStatus.status] ? t(SYNC_STATUS_KEY[diagStatus.status]) : diagStatus.status}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Sync Result Banner for Table */}
                        {lastResult && (
                          <div className={`p-1.5 rounded-lg text-[10px] font-mono flex items-center justify-between gap-2 ${
                            lastResult.errors.length > 0
                              ? 'bg-amber-500/10 border border-amber-500/20 text-amber-300'
                              : 'bg-teal-500/10 border border-teal-500/20 text-teal-300'
                          }`}>
                            <div className="flex items-center gap-1.5 truncate">
                              <CheckCircle className="w-3 h-3 shrink-0 text-teal-400" />
                              <span className="truncate">
                                {lastResult.direction === 'firestore_to_supabase' ? 'FS ➔ Supa' : 'Supa ➔ FS'}: {lastResult.syncedCount} synced / {lastResult.processedCount} processed
                              </span>
                            </div>
                            {lastResult.errors.length > 0 && (
                              <span className="text-amber-400 font-bold shrink-0">({lastResult.errors.length} notices)</span>
                            )}
                          </div>
                        )}

                        {/* Directional Action Buttons */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            onClick={() => handleSyncSingleTable(table.key, 'firestore_to_supabase')}
                            disabled={isBusy}
                            className="w-full bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/30 text-teal-300 hover:text-teal-100 text-[11px] font-medium py-1.5 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40"
                            title={`Sync Firestore ${t('sync.tbl.' + table.key)} to Supabase`}
                          >
                            <Upload className={`w-3 h-3 ${isSyncingToSupa ? 'animate-spin' : ''}`} />
                            <span>{isSyncingToSupa ? 'Uploading...' : 'FS ➔ Supabase'}</span>
                          </button>

                          <button
                            onClick={() => handleSyncSingleTable(table.key, 'supabase_to_firestore')}
                            disabled={isBusy}
                            className="w-full bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 hover:text-sky-100 text-[11px] font-medium py-1.5 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40"
                            title={`Sync Supabase ${t('sync.tbl.' + table.key)} to Firestore`}
                          >
                            <Download className={`w-3.5 h-3.5 ${isSyncingToFire ? 'animate-spin' : ''}`} />
                            <span>{isSyncingToFire ? 'Downloading...' : 'Supabase ➔ FS'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <AnimatePresence>
                {syncDataSummary && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className={`mt-3 p-3 rounded-2xl text-xs space-y-2 overflow-hidden border ${
                      syncHasErrors
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                        : 'bg-teal-500/10 border-teal-500/20 text-teal-200'
                    }`}
                  >
                    <div className={`flex items-center justify-between pb-2 border-b gap-2 ${syncHasErrors ? 'border-amber-500/30' : 'border-teal-500/20'}`}>
                      <div className={`flex items-center gap-1.5 font-bold truncate ${syncHasErrors ? 'text-amber-300' : 'text-teal-300'}`}>
                        {syncHasErrors
                          ? <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                          : <CheckCircle className="w-4 h-4 text-teal-400 shrink-0" />}
                        <span className="truncate">
                          {syncHasErrors
                            ? `Sync finished with ${syncDataSummary.errors.length} notice${syncDataSummary.errors.length === 1 ? '' : 's'}`
                            : syncDataSummary.mode === 'firestore_and_supabase'
                              ? 'Firestore + Supabase Data Sync Completed'
                              : 'Firestore Cloud Sync Verified'}
                        </span>
                      </div>
                      <button 
                        onClick={() => setSyncDataSummary(null)}
                        className="p-1 hover:bg-teal-500/20 rounded-md transition-all cursor-pointer text-neutral-400 hover:text-white shrink-0"
                        title={t('adm.dismissSummary')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-teal-500/10 flex justify-between">
                        <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('diag.userAccounts')}</span>
                        <strong className="text-teal-300">{syncDataSummary?.userAccountsSynced ?? 0}</strong>
                      </div>
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-teal-500/10 flex justify-between">
                        <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('diag.adminSettings')}</span>
                        <strong className="text-teal-300">{syncDataSummary?.adminSettingsSynced ?? 0}</strong>
                      </div>
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-teal-500/10 flex justify-between">
                        <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('diag.workoutPlans')}</span>
                        <strong className="text-teal-300">{syncDataSummary?.workoutPlansSynced ?? 0}</strong>
                      </div>
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-teal-500/10 flex justify-between">
                        <span className="text-neutral-400">{syncHasErrors ? 'Attempted · ' : ''}{t('diag.activityLogs')}</span>
                        <strong className="text-teal-300">{syncDataSummary?.activityLogsSynced ?? 0}</strong>
                      </div>
                    </div>

                    {syncDataSummary?.errors && syncDataSummary.errors.length > 0 && (
                      <div className="mt-1 pt-1 border-t border-teal-500/20 text-[9px] text-rose-300 space-y-0.5 max-h-16 overflow-y-auto">
                        <span className="font-semibold text-rose-400 block">{t('diag.notices')}</span>
                        {syncDataSummary.errors.map((err, idx) => (
                          <p key={`sync-data-err-${idx}`} className="truncate">• {err}</p>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {migrationError && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mt-2 p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300 flex items-center justify-between gap-2 overflow-hidden"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                      <span className="truncate">{migrationError}</span>
                    </div>
                    <button onClick={() => setMigrationError(null)} className="p-1 hover:bg-white/10 rounded cursor-pointer shrink-0">
                      <X className="w-3.5 h-3.5 text-neutral-400" />
                    </button>
                  </motion.div>
                )}

                {migrationResult && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mt-3 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl text-xs space-y-2 text-emerald-200 overflow-hidden"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-emerald-500/20 gap-2">
                      <div className="flex items-center gap-1.5 text-emerald-300 font-bold truncate">
                        <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="truncate">{t('diag.maintenanceDone')}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={handleDownloadReport}
                          className="px-2 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 rounded-lg text-[10px] font-semibold text-emerald-200 transition-all cursor-pointer flex items-center gap-1 shadow-sm"
                          title={t('adm.downloadTxtTip')}
                        >
                          <Download className="w-3 h-3 text-emerald-300" />
                          <span>{t('adm.reportTxt')}</span>
                        </button>
                        <button 
                          onClick={() => setMigrationResult(null)}
                          className="p-1 hover:bg-emerald-500/20 rounded-md transition-all cursor-pointer text-neutral-400 hover:text-white"
                          title={t('adm.dismissSummary')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Compact stats pill strip */}
                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-emerald-500/10 flex justify-between">
                        <span className="text-neutral-400">{t('diag.logsMigrated')}</span>
                        <strong className="text-emerald-300">{migrationResult?.logsMigrated ?? 0}</strong>
                      </div>
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-emerald-500/10 flex justify-between">
                        <span className="text-neutral-400">{t('diag.logsPurged')}</span>
                        <strong className="text-rose-300">{migrationResult?.logsPurgedFromFirestore ?? 0}</strong>
                      </div>
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-emerald-500/10 flex justify-between">
                        <span className="text-neutral-400">{t('diag.settingsMigrated')}</span>
                        <strong className="text-emerald-300">{migrationResult?.settingsMigrated ?? 0}</strong>
                      </div>
                      <div className="bg-neutral-950/40 p-1.5 rounded-lg border border-emerald-500/10 flex justify-between">
                        <span className="text-neutral-400">{t('diag.settingsPurged')}</span>
                        <strong className="text-rose-300">{migrationResult?.settingsPurgedFromFirestore ?? 0}</strong>
                      </div>
                    </div>

                    {migrationResult?.errors && migrationResult.errors.length > 0 && (
                      <div className="mt-1 pt-1 border-t border-emerald-500/20 text-[9px] text-rose-300 space-y-0.5 max-h-16 overflow-y-auto">
                        <span className="font-semibold text-rose-400 block">{t('diag.notices')}</span>
                        {migrationResult.errors.map((err, idx) => (
                          <p key={`mig-res-err-${idx}`} className="truncate">• {err}</p>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
)}


        {/* AUTOMATED WEBSITE TEST REPORT SECTION */}
{mountedSections.has('test_report_section') && (
        <div id="test_report_section" className="w-full bg-neutral-900/60 border border-white/10 rounded-3xl p-6 sm:p-8 relative shadow-2xl backdrop-blur-xl transition-all hover:border-white/15 overflow-hidden scroll-mt-24">
          
          {/* BACKGROUND AMBIENT GLOW */}
          <div className="absolute top-0 right-0 w-96 h-96 bg-purple-600/10 rounded-full blur-3xl pointer-events-none"></div>

          {/* CARD HEADER & CONTROLS */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 relative z-10 pb-6 border-b border-white/10">
            <div className="flex items-center gap-3.5">
              <div className="p-3 bg-purple-500/15 border border-purple-500/30 rounded-2xl text-purple-400 shadow-inner shrink-0">
                <Activity className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-serif font-bold text-white tracking-wide">{t('admin.h.tests')}</h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] uppercase font-mono tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/30">
                    {t('diag.suiteTitle')}
                  </span>
                </div>
                <p className="text-xs text-neutral-400 mt-1 font-mono">
                  {t('diag.suiteSub')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {testReport && (testReport.warningCount > 0 || testReport.failedCount > 0) && (
                <button
                  onClick={handleCopyErrors}
                  className="px-3 py-2 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 rounded-xl text-xs font-semibold text-rose-300 transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                  title={t('adm.copyErrorsTip')}
                >
                  {copiedErrors ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-rose-400" />}
                  <span>{copiedErrors ? (lang === 'ar' ? 'اتنسخ' : 'Copied!') : (lang === 'ar' ? 'انسخ الأخطاء' : 'Copy Errors')}</span>
                </button>
              )}

              {testReport && (
                <button
                  onClick={handleDownloadTestReport}
                  className="px-3.5 py-2 bg-neutral-800 hover:bg-neutral-700 border border-white/10 rounded-xl text-xs font-semibold text-neutral-200 transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                  title={t('adm.downloadReportTip')}
                >
                  <Download className="w-3.5 h-3.5 text-purple-400" />
                  <span>{t('adm.reportTxt')}</span>
                </button>
              )}

              <button
                onClick={handleRunAutoTests}
                disabled={isRunningAutoTests}
                className="px-4 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-semibold text-xs rounded-xl shadow-lg transition-all duration-200 flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isRunningAutoTests ? 'animate-spin' : ''}`} />
                <span>{isRunningAutoTests ? (lang === 'ar' ? 'بيشغّل الاختبارات…' : 'Running Auto-Tests...') : (lang === 'ar' ? 'شغّل الاختبارات' : 'Run Auto-Test Suite')}</span>
              </button>
            </div>
          </div>

          {/* TEST REPORT RESULTS BODY */}
          {isRunningAutoTests && !testReport ? (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
              <div className="relative">
                <div className="w-12 h-12 rounded-full border-2 border-purple-500/20 border-t-purple-500 animate-spin"></div>
                <Bug className="w-5 h-5 text-purple-400 absolute inset-0 m-auto" />
              </div>
              <p className="text-sm text-neutral-300 font-medium font-serif">{t('diag.runningTitle')}</p>
              <p className="text-xs text-neutral-500 font-mono">{t('diag.runningSub')}</p>
            </div>
          ) : testReport ? (
            <div className="space-y-6 relative z-10">
              
              {/* SUMMARY STATS BANNER */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                
                {/* OVERALL STATUS */}
                <div className={`col-span-2 sm:col-span-3 lg:col-span-2 p-4 rounded-2xl border flex items-center gap-3.5 ${
                  testReport.overallStatus === 'passed'
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                    : testReport.overallStatus === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                    : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                }`}>
                  <div className={`p-2.5 rounded-xl border shrink-0 ${
                    testReport.overallStatus === 'passed' ? 'bg-emerald-500/20 border-emerald-500/30' : testReport.overallStatus === 'warning' ? 'bg-amber-500/20 border-amber-500/30' : 'bg-rose-500/20 border-rose-500/30'
                  }`}>
                    {testReport.overallStatus === 'passed' ? (
                      <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                    ) : testReport.overallStatus === 'warning' ? (
                      <AlertTriangle className="w-6 h-6 text-amber-400" />
                    ) : (
                      <XCircle className="w-6 h-6 text-rose-400" />
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider font-mono opacity-80">{t('diag.overallHealth')}</span>
                    <h3 className="text-base font-bold font-serif uppercase tracking-wide">
                      {testReport.overallStatus === 'passed'
                        ? (lang === 'ar' ? 'كله سليم' : 'System Healthy')
                        : testReport.overallStatus === 'warning'
                          ? (lang === 'ar' ? 'نجح مع تحذيرات' : 'Passed with Warnings')
                          : (lang === 'ar' ? 'فيه أخطاء' : 'Critical Errors Detected')}
                    </h3>
                    <p className="text-[10px] font-mono mt-0.5 opacity-80">
                      {lang === 'ar' ? 'خلص في' : 'Completed in'} {testReport.durationMs}ms
                      {' · '}
                      {rowTime(testReport.timestamp, lang)}
                    </p>
                  </div>
                </div>

                {/* STAT: PASSED */}
                <div className="p-3.5 bg-neutral-950/50 border border-emerald-500/20 rounded-2xl flex flex-col justify-between">
                  <span className="text-[10px] text-neutral-400 uppercase font-mono">{t('diag.passed')}</span>
                  <div className="flex items-baseline justify-between mt-1">
                    <span className="text-xl font-bold text-emerald-400">{testReport.passedCount}</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500/60" />
                  </div>
                </div>

                {/* STAT: WARNINGS */}
                <div className="p-3.5 bg-neutral-950/50 border border-amber-500/20 rounded-2xl flex flex-col justify-between">
                  <span className="text-[10px] text-neutral-400 uppercase font-mono">{t('diag.warnings')}</span>
                  <div className="flex items-baseline justify-between mt-1">
                    <span className="text-xl font-bold text-amber-400">{testReport.warningCount}</span>
                    <AlertTriangle className="w-4 h-4 text-amber-500/60" />
                  </div>
                </div>

                {/* STAT: FAILURES */}
                <div className="p-3.5 bg-neutral-950/50 border border-rose-500/20 rounded-2xl flex flex-col justify-between">
                  <span className="text-[10px] text-neutral-400 uppercase font-mono">{t('diag.failures')}</span>
                  <div className="flex items-baseline justify-between mt-1">
                    <span className="text-xl font-bold text-rose-400">{testReport.failedCount}</span>
                    <XCircle className="w-4 h-4 text-rose-500/60" />
                  </div>
                </div>

                {/* STAT: TOTAL TESTS */}
                <div className="p-3.5 bg-neutral-950/50 border border-white/10 rounded-2xl flex flex-col justify-between">
                  <span className="text-[10px] text-neutral-400 uppercase font-mono">{t('diag.totalCases')}</span>
                  <div className="flex items-baseline justify-between mt-1">
                    <span className="text-xl font-bold text-purple-300">{testReport.totalTests}</span>
                    <FileCheck className="w-4 h-4 text-purple-400/60" />
                  </div>
                </div>

              </div>

              {/* SEARCH & FILTERS ROW */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-neutral-950/40 p-3 rounded-2xl border border-white/5">
                
                {/* Search Bar */}
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={testSearchQuery}
                    onChange={(e) => setTestSearchQuery(e.target.value)}
                    placeholder={t('diag.phSearch')}
                    className="w-full pl-9 pr-3 py-1.5 bg-neutral-900 border border-white/10 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-purple-500/50 font-mono"
                  />
                  {testSearchQuery && (
                    <button onClick={() => setTestSearchQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-white">
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Status Filter */}
                <div className="flex items-center gap-1 bg-neutral-900 p-1 rounded-xl border border-white/10 overflow-x-auto">
                  {(['all', 'passed', 'warning', 'failed'] as const).map((status, idx) => (
                    <button
                      key={`test-status-${status}-${idx}`}
                      onClick={() => setTestStatusFilter(status)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                        testStatusFilter === status
                          ? status === 'passed' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : status === 'warning' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : status === 'failed' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            : 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                          : 'text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      {lang === 'ar' ? (TEST_STATUS_AR[status] || status) : status}
                    </button>
                  ))}
                </div>

              </div>

              {/* CATEGORY FILTER STRIP */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[10px]">
                <span className="text-neutral-500 font-mono uppercase text-[9px] mr-1">{t('diag.category')}</span>
                {[
                  'all',
                  'Database & Cloud Services',
                  'Data Schema & Integrity',
                  'Workout & Telegram Engine',
                  'Browser & Runtime APIs',
                  'Component & Navigation',
                  'Responsiveness & Layout'
                ].map((cat, idx) => (
                  <button
                    key={`test-cat-${cat}-${idx}`}
                    onClick={() => setTestCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-xl border font-mono transition-all cursor-pointer whitespace-nowrap ${
                      testCategoryFilter === cat
                        ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 font-semibold shadow-sm'
                        : 'bg-neutral-950/60 text-neutral-400 border-white/5 hover:border-white/15'
                    }`}
                  >
                    {cat === 'all' ? (lang === 'ar' ? 'كل الأقسام' : 'All Categories') : (lang === 'ar' ? (CATEGORY_AR[cat] || cat) : cat)}
                  </button>
                ))}
              </div>

              {/* DETAILED TEST RESULTS LIST */}
              <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1 custom-scrollbar">
                {(() => {
                  const filtered = testReport.results.filter(test => {
                    const matchesSearch = 
                      test.name.toLowerCase().includes(testSearchQuery.toLowerCase()) ||
                      test.message.toLowerCase().includes(testSearchQuery.toLowerCase()) ||
                      test.category.toLowerCase().includes(testSearchQuery.toLowerCase()) ||
                      (test.details && test.details.toLowerCase().includes(testSearchQuery.toLowerCase()));
                    
                    const matchesStatus = testStatusFilter === 'all' || test.status === testStatusFilter;
                    const matchesCategory = testCategoryFilter === 'all' || test.category === testCategoryFilter;

                    return matchesSearch && matchesStatus && matchesCategory;
                  });

                  if (filtered.length === 0) {
                    return (
                      <div className="py-8 text-center bg-neutral-950/40 rounded-2xl border border-white/5 text-neutral-500 text-xs font-mono">
                        {t('diag.noResults')}
                      </div>
                    );
                  }

                  return filtered.map((test, idx) => {
                    const isExpanded = expandedTestId === test.id;
                    const isPassed = test.status === 'passed';
                    const isWarning = test.status === 'warning';

                    return (
                      <div 
                        key={`auto-test-row-${test.id}-${idx}`} 
                        className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
                          isPassed 
                            ? 'bg-neutral-950/40 border-white/5 hover:border-emerald-500/30'
                            : isWarning 
                            ? 'bg-amber-500/5 border-amber-500/20 hover:border-amber-500/40'
                            : 'bg-rose-500/5 border-rose-500/20 hover:border-rose-500/40'
                        }`}
                      >
                        {/* MAIN TEST ROW */}
                        <div 
                          onClick={() => setExpandedTestId(isExpanded ? null : test.id)}
                          className="p-3.5 flex items-center justify-between gap-3 cursor-pointer select-none"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Status Icon */}
                            <div className="shrink-0">
                              {isPassed ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              ) : isWarning ? (
                                <AlertTriangle className="w-4 h-4 text-amber-400" />
                              ) : (
                                <XCircle className="w-4 h-4 text-rose-400" />
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-xs text-white truncate font-sans">
                                  {test.name}
                                </span>
                                <span className="px-2 py-0.2 rounded-md text-[9px] font-mono bg-white/5 text-neutral-400 border border-white/5">
                                  {lang === 'ar' ? (CATEGORY_AR[test.category] || test.category) : test.category}
                                </span>
                              </div>
                              <p className={`text-[11px] mt-0.5 font-mono truncate ${
                                isPassed ? 'text-neutral-400' : isWarning ? 'text-amber-300' : 'text-rose-300'
                              }`}>
                                {test.message}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-[10px] font-mono text-neutral-500">
                              {test.durationMs}ms
                            </span>

                            <span className={`px-2 py-0.5 rounded-full text-[9px] uppercase font-mono font-bold tracking-wider ${
                              isPassed 
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                                : isWarning
                                ? 'bg-amber-500/15 text-amber-400 border border-amber-500/25'
                                : 'bg-rose-500/15 text-rose-400 border border-rose-500/25'
                            }`}>
                              {lang === 'ar' ? (TEST_STATUS_AR[test.status] || test.status) : test.status}
                            </span>

                            {(test.details || test.remedy) && (
                              <div className="text-neutral-500 hover:text-white transition-colors">
                                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* EXPANDED ACCORDION DETAILS */}
                        <AnimatePresence>
                          {isExpanded && (test.details || test.remedy) && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              className="px-3.5 pb-3.5 pt-1 border-t border-white/5 bg-black/40 text-xs space-y-2 overflow-hidden"
                            >
                              {test.details && (
                                <div>
                                  <span className="text-[10px] uppercase font-mono font-semibold text-neutral-400 block mb-0.5">
                                    {t('diag.techLogs')}
                                  </span>
                                  <pre className="p-2 bg-neutral-950 rounded-xl border border-white/5 text-[10px] font-mono text-purple-200 whitespace-pre-wrap overflow-x-auto">
                                    {test.details}
                                  </pre>
                                </div>
                              )}

                              {test.remedy && (
                                <div className="p-2.5 bg-indigo-500/10 border border-indigo-500/20 rounded-xl text-indigo-300 flex items-start gap-2 text-[11px]">
                                  <Bug className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                                  <div>
                                    <strong className="block font-semibold text-indigo-200">{t('diag.suggestedFix')}</strong>
                                    <span>{test.remedy}</span>
                                  </div>
                                </div>
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  });
                })()}
              </div>

            </div>
          ) : null}
        </div>
)}

      </main>

      {/* MOBILE FLOATING ACTION BUTTON (Section Index for Mobile Views) */}
      <div className="lg:hidden fixed bottom-6 right-6 z-50">
        <motion.button
          data-testid="open-section-drawer"
          whileTap={{ scale: 0.95 }}
          onClick={() => setIsMobileNavOpen(true)}
          className="flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-4 py-3 rounded-full shadow-2xl border border-white/20 backdrop-blur-xl cursor-pointer text-xs font-bold"
        >
          <Compass className="w-4 h-4 text-white" />
          <span>{t('adm.sections')}</span>
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
        </motion.button>
      </div>

      {/* MOBILE FLOATING SECTION INDEX DRAWER MODAL */}
      <AnimatePresence>
        {isMobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="w-full sm:max-w-md bg-neutral-900 border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-indigo-500/15 border border-indigo-500/30 rounded-xl text-indigo-400">
                    <Compass className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-serif font-bold text-white">{t('admin.h.indexNav')}</h3>
                    <p className="text-[10px] text-neutral-400 font-mono">{t('admin.sub.indexNav')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileNavOpen(false)}
                  className="p-2 rounded-xl bg-white/5 text-neutral-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1.5 overflow-y-auto flex-1 pr-1" data-nav-surface="drawer">
                {/* The same order as the column, with the same control to undo it: at 390 the
                    drawer is the whole nav, so restore has to live here too. */}
                <div className="flex items-center justify-between gap-2 pb-1">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-500">
                    {t('admin.nav.order')}
                  </span>
                  <button
                    type="button"
                    data-testid="mobile-nav-restore-order"
                    onClick={restoreNavOrder}
                    title={t('admin.nav.restoreTip')}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold text-neutral-300 hover:border-indigo-400/40 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3 shrink-0" />
                    <span>{t('admin.nav.restoreOrder')}</span>
                  </button>
                </div>
                {orderedSectionList.map((sec, idx) => {
                  const SecIcon = sec.icon;
                  const isActive = activeSectionId === sec.id;
                  const dragging = draggingSectionId === sec.id;
                  return (
                    <div
                      key={`mobile-drawer-sec-${sec.id}-${idx}`}
                      data-nav-section-id={sec.id}
                      onPointerDown={(event) => onNavPointerDown(event, sec.id)}
                      onPointerMove={onNavPointerMove}
                      onPointerUp={endNavDrag}
                      onPointerCancel={endNavDrag}
                      className={`flex items-center gap-1 rounded-2xl border transition-all ${
                        dragging ? 'border-indigo-400/60 bg-indigo-500/15' : 'border-transparent'
                      }`}
                    >
                    <button
                      type="button"
                      data-testid={`mobile-nav-${sec.id}`}
                      onClick={() => {
                        // A drag that ended here must not also open a section.
                        if (navDragJustEndedRef.current) {
                          navDragJustEndedRef.current = false;
                          return;
                        }
                        setIsMobileNavOpen(false);
                        setActiveSectionId(sec.id);
                      }}
                      className={`flex-1 flex items-center justify-between p-3 rounded-2xl text-xs transition-all text-left cursor-pointer ${
                        isActive
                          ? 'bg-gradient-to-r from-indigo-600/30 to-purple-600/20 border border-indigo-500/50 text-white font-bold'
                          : 'bg-neutral-950/40 text-neutral-300 hover:text-white border border-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-xl border ${
                          isActive ? 'bg-indigo-500 text-white border-indigo-400' : 'bg-neutral-900 border-white/10 text-indigo-400'
                        }`}>
                          <SecIcon className="w-4 h-4" />
                        </div>
                        <span className="font-medium text-xs">{sec.label}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {isActive && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            {t('sync.active')}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-neutral-500" />
                      </div>
                    </button>
                    <button
                      type="button"
                      data-nav-grip
                      data-testid={`mobile-nav-handle-${sec.id}`}
                      aria-label={`${t('admin.nav.reorder')} ${sec.label}`}
                      title={t('admin.nav.reorderTip')}
                      onKeyDown={(event) => {
                        const at = navOrder.indexOf(sec.id);
                        if (event.key === 'ArrowUp' && at > 0) {
                          event.preventDefault();
                          moveSectionTo(sec.id, at - 1);
                        } else if (event.key === 'ArrowDown' && at >= 0 && at < navOrder.length - 1) {
                          event.preventDefault();
                          moveSectionTo(sec.id, at + 1);
                        }
                      }}
                      className="touch-none shrink-0 cursor-grab rounded-xl p-2.5 text-neutral-500 hover:bg-white/10 hover:text-white active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-400"
                    >
                      <GripVertical className="w-4 h-4" />
                    </button>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* FOOTER */}
      <footer className="relative z-10 border-t border-white/5 bg-neutral-950/40 py-4 px-4">
        <p className="text-center text-xs text-neutral-500 font-mono">
          &copy; {new Date().getFullYear()} Gym Workout 🏋️. Admin Panel Console.
        </p>
      </footer>

      {/* CUSTOM CONFIRM DELETE MODAL */}
      <AnimatePresence>
        {userToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className="bg-neutral-900 border border-white/10 rounded-3xl p-6 max-w-md w-full shadow-2xl relative overflow-hidden"
            >
              {/* Decorative accent */}
              <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-rose-500 to-indigo-500"></div>

              <div className="flex items-center gap-3 mb-4">
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-serif font-bold text-white">{t('usr.deleteUserTitle')}</h3>
                  <p className="text-xs text-neutral-400 font-mono uppercase tracking-widest mt-0.5">{t('adm.irreversible')}</p>
                </div>
              </div>

              <p className="text-sm text-neutral-300 leading-relaxed mb-6">
                {t('adm.confirmDeleteUserA')} <span className="text-indigo-300 font-semibold capitalize">"{userToDelete.username}"</span>{t('adm.confirmDeleteUserB')}
              </p>

              <div className="flex gap-3 justify-end">
                <button
                  onClick={() => setUserToDelete(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 transition-all cursor-pointer border border-white/5"
                >
                  {t('adm.cancel')}
                </button>
                <button
                  onClick={() => handleDeleteUser(userToDelete)}
                  disabled={isSyncing}
                  className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider bg-rose-600 hover:bg-rose-500 text-white shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('adm.deletePermanently')}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* GENERIC IN-APP CONFIRMATION DIALOG MODAL */}
        {confirmActionDialog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className="bg-neutral-900 border border-white/10 rounded-3xl p-6 max-w-md w-full shadow-2xl relative overflow-hidden"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-rose-500 to-amber-500"></div>

              <div className="flex items-center gap-3 mb-4">
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-serif font-bold text-white">{confirmActionDialog.title}</h3>
                  <p className="text-xs text-neutral-400 font-mono uppercase tracking-widest mt-0.5">
                    {confirmActionDialog.subtitle}
                  </p>
                </div>
              </div>

              <p className="text-sm text-neutral-300 leading-relaxed mb-6">
                {confirmActionDialog.message}
              </p>

              <div className="flex gap-3 justify-end">
                <button
                  type="button"
                  disabled={isConfirmActionRunning}
                  onClick={() => setConfirmActionDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 transition-all cursor-pointer border border-white/5 disabled:opacity-50"
                >
                  {t('adm.cancel')}
                </button>
                <button
                  type="button"
                  disabled={isConfirmActionRunning}
                  onClick={async () => {
                    setIsConfirmActionRunning(true);
                    try {
                      await confirmActionDialog.onConfirm();
                      setConfirmActionDialog(null);
                    } finally {
                      setIsConfirmActionRunning(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider bg-rose-600 hover:bg-rose-500 text-white shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {confirmActionDialog.confirmLabel}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* ADD ADMIN MODAL */}
        {isAddingAdmin && (
          <Dialog
            title={t('adm.addCredential')}
            subtitle={t('adm.createLogin')}
            onClose={() => setIsAddingAdmin(false)}
          >
              <form onSubmit={handleAddAdminAccount} className="space-y-4">
                {adminErrorMsg && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{adminErrorMsg}</span>
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.username')}</label>
                  <input
                    type="text"
                    value={newAdminUser}
                    onChange={(e) => setNewAdminUser(e.target.value)}
                    placeholder={t('adm.phUsername')}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.password')}</label>
                  <input
                    type="password"
                    value={newAdminPass}
                    onChange={(e) => setNewAdminPass(e.target.value)}
                    placeholder={t('adm.phPassword')}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.roleTitle')}</label>
                  <select
                    value={newAdminRole}
                    onChange={(e) => setNewAdminRole(e.target.value)}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                  >
                    <option value="Super Admin">{t('adm.roleSuperAdmin')}</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.notesLabel')}</label>
                  <input
                    type="text"
                    value={newAdminNotes}
                    onChange={(e) => setNewAdminNotes(e.target.value)}
                    placeholder={t('adm.phNotes')}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                  />
                </div>

                <div className="flex gap-3 justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingAdmin(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 transition-all cursor-pointer border border-white/5"
                  >
                    {t('adm.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSyncing}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t('adm.saveCredential')}
                  </button>
                </div>
              </form>
          </Dialog>
        )}

        {/* EDIT ADMIN MODAL */}
        {editingAdmin && (
          <Dialog
            title={t('adm.editAdmin')}
            subtitle={t('adm.updateHint')}
            onClose={() => setEditingAdmin(null)}
          >
              <form onSubmit={handleUpdateAdminAccount} className="space-y-4">
                {adminErrorMsg && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{adminErrorMsg}</span>
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.username')}</label>
                  <input
                    type="text"
                    value={editAdminUser}
                    onChange={(e) => setEditAdminUser(e.target.value)}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.newPasswordKeep')}</label>
                  <input
                    type="password"
                    value={editAdminPass}
                    onChange={(e) => setEditAdminPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.roleTitle')}</label>
                  <select
                    value={editAdminRole}
                    onChange={(e) => setEditAdminRole(e.target.value)}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                  >
                    <option value="Super Admin">{t('adm.roleSuperAdmin')}</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] text-neutral-400 uppercase tracking-wider font-mono">{t('adm.notesLabelShort')}</label>
                  <input
                    type="text"
                    value={editAdminNotes}
                    onChange={(e) => setEditAdminNotes(e.target.value)}
                    placeholder={t('adm.phEditNotes')}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500/60"
                  />
                </div>

                <div className="flex gap-3 justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingAdmin(null)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 transition-all cursor-pointer border border-white/5"
                  >
                    {t('adm.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSyncing}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t('adm.updateAdmin')}
                  </button>
                </div>
              </form>
          </Dialog>
        )}

        {/* DELETE ADMIN CONFIRMATION MODAL */}
        {adminToDelete && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-neutral-900 border border-white/10 rounded-3xl p-6 max-w-md w-full shadow-2xl relative overflow-hidden"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-rose-500 to-indigo-500"></div>

              <div className="flex items-center gap-3 mb-4">
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-serif font-bold text-white">{t('adm.deleteCredentialTitle')}</h3>
                  <p className="text-xs text-neutral-400 font-mono uppercase tracking-widest mt-0.5">{t('usr.revokeAccess')}</p>
                </div>
              </div>

              <p className="text-sm text-neutral-300 leading-relaxed mb-6">
                {t('adm.confirmDeleteAdminA')} <span className="text-indigo-300 font-semibold">"{adminToDelete.username}"</span>{t('adm.confirmDeleteAdminB')}
              </p>

              <div className="flex gap-3 justify-end">
                <button
                  onClick={() => setAdminToDelete(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 transition-all cursor-pointer border border-white/5"
                >
                  {t('adm.cancel')}
                </button>
                <button
                  onClick={() => handleDeleteAdminAccount(adminToDelete)}
                  disabled={isSyncing}
                  className="px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider bg-rose-600 hover:bg-rose-500 text-white shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('adm.deleteAdminAccount')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* SUPABASE SCHEMA FIX SQL MODAL */}
      <AnimatePresence>
        {showSqlSetupModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-neutral-900 border border-white/10 rounded-3xl max-w-2xl w-full p-6 shadow-2xl space-y-4 my-8"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2 text-white">
                  <Database className="w-5 h-5 text-indigo-400" />
                  <h3 className="font-serif font-bold text-lg">{t('sql.title')}</h3>
                </div>
                <button
                  onClick={() => setShowSqlSetupModal(false)}
                  className="p-1 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-xs text-neutral-300 leading-relaxed">
                {t('sql.introA')} <strong className="text-indigo-300">Supabase Dashboard → SQL Editor</strong> {t('sql.introB')}<code className="text-indigo-200 bg-white/5 px-1 py-0.5 rounded font-mono">user_accounts</code>, <code className="text-indigo-200 bg-white/5 px-1 py-0.5 rounded font-mono">profiles</code>, <code className="text-indigo-200 bg-white/5 px-1 py-0.5 rounded font-mono">activity_logs</code>, <code className="text-indigo-200 bg-white/5 px-1 py-0.5 rounded font-mono">admin_settings</code>{lang === 'ar' ? ' و' : ', and '}<code className="text-indigo-200 bg-white/5 px-1 py-0.5 rounded font-mono">workout_plans</code>) {t('sql.introC')}
              </p>

              <div className="relative">
                <pre className="bg-neutral-950 p-4 rounded-2xl border border-white/10 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-80 leading-relaxed">
{SUPABASE_SCHEMA_FIX_SQL}
                </pre>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(SUPABASE_SCHEMA_FIX_SQL);
                    setCopiedSql(true);
                    setTimeout(() => setCopiedSql(false), 2000);
                  }}
                  className="absolute top-3 right-3 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-md"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      <span>{t('sql.copied')}</span>
                    </>
                  ) : (
                    <>
                      <FileText className="w-3.5 h-3.5" />
                      <span>{t('sql.copy')}</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex justify-end rtl:justify-start pt-2">
                <button
                  onClick={() => setShowSqlSetupModal(false)}
                  className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  {t('adm.close')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* TWO-FACTOR AUTHENTICATION (TOTP) SETUP MODAL */}
      <AnimatePresence>
        {twoFactorModalAccount && (
          <TwoFactorSetupModal
            isOpen={!!twoFactorModalAccount}
            onClose={() => setTwoFactorModalAccount(null)}
            username={twoFactorModalAccount.username}
            isAlreadyEnabled={twoFactorModalAccount.enabled}
            currentSecret={twoFactorModalAccount.secret}
            currentBackupCodes={twoFactorModalAccount.backupCodes}
            remainingBackupCodes={twoFactorModalAccount.remainingBackupCodes}
            onSave2FA={handleSave2FA}
            onDisable2FA={handleDisable2FA}
          />
        )}
      </AnimatePresence>

    </div>
    </EntitlementStoreProvider>
  );
};

export default AdminPanel;
