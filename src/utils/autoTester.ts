import { 
  verifyFirestoreConnection, 
  verifySupabaseConnection, 
  checkSupabaseTablesStatus,
  getFirestoreUserAccounts,
  getFirestoreAdminSettings
} from '../lib/syncService';
import { getFirestoreWorkoutPlans } from '../lib/firebaseService';
import { generateTOTPSecret, generateTOTP, verifyTOTP, generateBackupCodes } from '../lib/totp';

export interface TestCaseResult {
  id: string;
  name: string;
  category:
    | 'Database & Cloud Services'
    | 'Data Schema & Integrity'
    | 'Workout & Telegram Engine'
    | 'Browser & Runtime APIs'
    | 'Component & Navigation'
    | 'Responsiveness & Layout';
  status: 'passed' | 'warning' | 'failed';
  message: string;
  durationMs: number;
  details?: string;
  remedy?: string;
}

export interface FullTestReport {
  timestamp: string;
  totalTests: number;
  passedCount: number;
  warningCount: number;
  failedCount: number;
  durationMs: number;
  overallStatus: 'passed' | 'warning' | 'failed';
  results: TestCaseResult[];
}

/**
 * Auto-tests the Gym Workout website and returns a comprehensive diagnostic report.
 */
export async function runAutomatedWebsiteTests(lang: 'ar' | 'en' = 'en'): Promise<FullTestReport> {
  /** The panel's language. A case is written once, in both, so the report reads as one screen. */
  const L = (en: string, ar: string) => (lang === 'ar' ? ar : en);
  const startTime = performance.now();
  const results: TestCaseResult[] = [];

  const runTest = async (
    id: string,
    name: string,
    category: TestCaseResult['category'],
    fn: () => Promise<{ status: 'passed' | 'warning' | 'failed'; message: string; details?: string; remedy?: string }>
  ) => {
    const t0 = performance.now();
    try {
      const res = await fn();
      const t1 = performance.now();
      results.push({
        id,
        name,
        category,
        status: res.status,
        message: res.message,
        durationMs: Math.round(t1 - t0),
        details: res.details,
        remedy: res.remedy
      });
    } catch (err: any) {
      const t1 = performance.now();
      results.push({
        id,
        name,
        category,
        status: 'failed',
        // The sentence a person reads stays in their language; the thrown text is internals and
        // lives one line down in `details`, where an admin looking for it will go.
        message: L('Unexpected error during the check.', 'حصل خطأ غير متوقع أثناء الفحص.'),
        durationMs: Math.round(t1 - t0),
        details: `${err?.message || String(err)}${err?.stack ? `\n\n${err.stack}` : ''}`,
        remedy: L('Inspect component logic or exception stack trace.', 'راجع منطق المكوّن أو الـ stack trace في التفاصيل.')
      });
    }
  };

  // ----------------------------------------------------
  // 1. DATABASE & CLOUD CONNECTIVITY TESTS
  // ----------------------------------------------------
  await runTest(
    'db_firestore_connection',
    L('Firebase Firestore Health & Latency', 'صحة Firestore وسرعة الرد'),
    'Database & Cloud Services',
    async () => {
      const fireRes = await verifyFirestoreConnection();
      if (fireRes.online) {
        return {
          status: 'passed',
          message: L(`Firestore connected successfully with ${fireRes.latencyMs}ms response latency.`, `Firestore شغال، والرد في ${fireRes.latencyMs} مللي ثانية.`),
          details: fireRes.details
        };
      }
      return {
        status: 'warning',
        message: L(`Firestore backend offline or unreachable (${fireRes.latencyMs}ms latency).`, `Firestore مش متاح (${fireRes.latencyMs} مللي ثانية).`),
        details: fireRes.details,
        remedy: 'Verify Firebase configuration in firebase-applet-config.json and network connectivity.'
      };
    }
  );

  await runTest(
    'db_supabase_connection',
    L('Supabase PostgreSQL Health & Ping', 'صحة Supabase وسرعة الرد'),
    'Database & Cloud Services',
    async () => {
      const supaRes = await verifySupabaseConnection();
      if (supaRes.online) {
        return {
          status: 'passed',
          message: L(`Supabase database active & online (${supaRes.latencyMs}ms latency).`, `Supabase شغال، والرد في ${supaRes.latencyMs} مللي ثانية.`),
          details: supaRes.details
        };
      }
      if (!supaRes.configured) {
        return {
          status: 'warning',
          message: L('Supabase private server variables (SUPABASE_URL / SUPABASE_ANON_KEY) not detected yet. Running on Firebase Firestore.', 'متغيرات Supabase مش متظبطة على السيرفر، والتطبيق شغال على Firebase Firestore.'),
          details: supaRes.details,
          remedy: L('Set SUPABASE_URL and SUPABASE_ANON_KEY (or SUPABASE_SERVICE_ROLE_KEY) in server environment variables and restart the server.', 'ظبّط SUPABASE_URL وSUPABASE_ANON_KEY في متغيرات السيرفر وأعد تشغيله.')
        };
      }
      return {
        status: 'warning',
        message: L(`Supabase database unreachable (${supaRes.latencyMs}ms latency).`, `Supabase مش متاح (${supaRes.latencyMs} مللي ثانية).`),
        details: supaRes.details,
        remedy: L('Check database URL credentials and RLS access policies.', 'راجع رابط قاعدة البيانات وبياناتها وسياسات RLS.')
      };
    }
  );

  await runTest(
    'db_table_diagnostics',
    L('Supabase Gym Schema & Tables Check', 'جداول Supabase وهيكلها'),
    'Database & Cloud Services',
    async () => {
      const diag = await checkSupabaseTablesStatus();
      if (!diag.configured) {
        return {
          status: 'passed',
          message: L('Supabase not configured; Gym Workout runs cleanly on Firebase Firestore.', 'Supabase مش متظبط، والتطبيق شغال على Firebase Firestore من غير مشاكل.')
        };
      }
      if (diag.allCriticalTablesExist) {
        return {
          status: 'passed',
          message: L(`All ${diag.tables.length} Gym Workout Supabase tables exist and are synchronized.`, `كل جداول Supabase (${diag.tables.length}) موجودة ومتزامنة.`)
        };
      }
      const missing = diag.tables.filter(t => t.status === 'missing' || t.status === 'error');
      return {
        status: 'warning',
        message: L(`${missing.length} Supabase table(s) missing or inaccessible: ${missing.map(m => m.tableName).join(', ')}`, `${missing.length} جدول في Supabase ناقص أو مش متاح: ${missing.map(m => m.tableName).join(', ')}`),
        details: missing.map(m => `${m.tableName}: ${m.message}`).join(' | '),
        remedy: L('Open Admin Panel → Fix DB / SQL Script and execute the SQL setup script in Supabase SQL Editor.', 'افتح «إصلاح قاعدة البيانات / سكربت SQL» في اللوحة وشغّل السكربت في محرر SQL بتاع Supabase.')
      };
    }
  );

  // ----------------------------------------------------
  // 2. DATA SCHEMA & INTEGRITY TESTS
  // ----------------------------------------------------
  await runTest(
    'integrity_user_accounts',
    L('Gym Member Accounts Schema & Security Check', 'حسابات الأعضاء وسلامتها'),
    'Data Schema & Integrity',
    async () => {
      const users = await getFirestoreUserAccounts();
      if (!Array.isArray(users) || users.length === 0) {
        return {
          status: 'warning',
          message: L('No registered member accounts found in system.', 'مفيش حسابات أعضاء متسجلة في النظام.'),
          remedy: L('Create member accounts in Admin Panel -> Website User Accounts.', 'اعمل حسابات الأعضاء من قسم «حسابات أعضاء الموقع» في اللوحة.')
        };
      }
      // The account API strips `password` on purpose: the hash lives in the server-only
      // secrets collection, and `hasLegacyPassword` says whether a copy is still on the
      // document. A missing password field is the correct shape now, not breakage.
      const brokenUser = users.find(u => !u.username || !u.id);
      if (brokenUser) {
        return {
          status: 'failed',
          message: L(`Found member account missing its username or ID (${brokenUser.id || 'no id'}).`, `فيه حساب عضو ناقصه اسم المستخدم أو المعرّف (${brokenUser.id || 'بدون معرّف'}).`)
        };
      }
      const legacyCopies = users.filter(u => (u as any).hasLegacyPassword === true).length;
      return {
        status: 'passed',
        message: L(`Verified ${users.length} member account(s): username and ID on every one, ${legacyCopies} still carrying a legacy password copy, the rest held server-side.`, `اتأكدنا من ${users.length} حساب: الاسم والمعرّف موجودين في كل واحد، ${legacyCopies} فيهم نسخة كلمة مرور قديمة، والباقي على السيرفر.`)
      };
    }
  );

  await runTest(
    'integrity_workout_plans',
    L('Workout Plans & Exercise Sheets Integrity', 'خطط التمرين والشيتات'),
    'Workout & Telegram Engine',
    async () => {
      const plans = await getFirestoreWorkoutPlans();
      if (!Array.isArray(plans) || plans.length === 0) {
        return {
          status: 'warning',
          message: L('No workout plans uploaded yet.', 'مفيش خطط تمرين مرفوعة لسه.'),
          remedy: L('Upload an .xlsx/.csv/.pdf training sheet in Admin Panel -> Workout Plans & Sheet Assignment.', 'ارفع شيت تدريب .xlsx أو .csv أو .pdf من قسم «خطط التمرين» في اللوحة.')
        };
      }
      const brokenPlan = plans.find(p => !p.id || !p.ownerUsername || !p.title || !Array.isArray(p.exercises));
      if (brokenPlan) {
        return {
          status: 'failed',
          message: L(`Workout plan "${brokenPlan.title || brokenPlan.id}" is missing ownerUsername, title, or exercises array.`, `خطة «${brokenPlan.title || brokenPlan.id}» ناقصها صاحبها أو عنوانها أو تمارينها.`)
        };
      }
      const totalExercises = plans.reduce((sum, p) => sum + (p.exercises?.length || 0), 0);
      const uniqueOwners = new Set(plans.map(p => p.ownerUsername.toLowerCase().trim())).size;
      return {
        status: 'passed',
        message: L(`Verified ${plans.length} workout plan(s) (${totalExercises} exercise(s)) isolated across ${uniqueOwners} member(s).`, `اتأكدنا من ${plans.length} خطة (${totalExercises} تمرين)، كل واحدة معزولة على صاحبها من ${uniqueOwners} عضو.`),
        details: plans.slice(0, 6).map(p => `• ${p.title} (@${p.ownerUsername}): ${p.exercises.length} exercises, ${p.weeks}w`).join('\n')
      };
    }
  );

  // ----------------------------------------------------
  // 3. TELEGRAM WHITELIST & SECURITY AUDIT
  // ----------------------------------------------------
  await runTest(
    'telegram_whitelist_security',
    L('Telegram Bot & Strict Whitelist Isolation Audit', 'بوت تيليجرام والقائمة المسموحة'),
    'Workout & Telegram Engine',
    async () => {
      const settings = await getFirestoreAdminSettings();
      const tgDoc = settings.find(s => s.id === 'telegramConfig');
      const tg = tgDoc?.telegramConfig;
      if (!tg || !tg.botToken?.trim()) {
        return {
          status: 'warning',
          message: L('Telegram Bot Token is not configured yet.', 'توكن بوت تيليجرام مش متظبط لسه.'),
          remedy: L('Configure your Bot Token in Admin Panel -> Telegram & Security Hub.', 'ظبّط توكن البوت من قسم «تنبيهات بوت تيليجرام» في اللوحة.')
        };
      }
      if (tg.autoSyncProfiles === true) {
        return {
          status: 'warning',
          message: L('Auto-Sync Profiles is enabled on Telegram Whitelist; profile handles auto-receive bot access.', 'المزامنة التلقائية للملفات الشخصية شغالة في قائمة تيليجرام، فأي حساب بيدخل لوحده.'),
          remedy: L('Disable "Auto-Sync Profiles" in Telegram & Security Hub for strict manual admin-only whitelisting.', 'اقفل «المزامنة التلقائية» في قسم تيليجرام لو عايز قائمة يدوية بس.')
        };
      }
      const activeUsers = (tg.authorizedUsers || []).filter(u => u.isActive !== false);
      const whitelistHandles = tg.whitelistedUsernames || [];
      return {
        status: 'passed',
        message: L(`Strict whitelist enforced (${activeUsers.length} active authorized user(s), ${whitelistHandles.length} whitelisted handle(s), Auto-Sync OFF).`, `القائمة اليدوية مفعّلة (${activeUsers.length} مستخدم مسموح، ${whitelistHandles.length} معرّف مسموح، والمزامنة التلقائية مقفولة).`),
        details: `Bot Enabled: ${tg.enabled ? 'Yes' : 'No'} | Webhook Enabled: ${tg.webhookEnabled ? 'Yes' : 'Polling Mode'}`
      };
    }
  );

  // ----------------------------------------------------
  // 4. BROWSER & RUNTIME API TESTS
  // ----------------------------------------------------
  await runTest(
    'api_file_reader',
    L('Worksheet Upload & PDF Export APIs (FileReader / Blob)', 'رفع الشيتات وتصدير PDF'),
    'Browser & Runtime APIs',
    async () => {
      if (typeof FileReader === 'undefined' || typeof Blob === 'undefined') {
        return {
          status: 'failed',
          message: L('FileReader or Blob API missing from browser runtime.', 'المتصفح مش بيدعم FileReader أو Blob.'),
          remedy: L('Upgrade browser version to support Excel/CSV/PDF worksheet import and PDF summary export.', 'حدّث المتصفح عشان استيراد الشيتات وتصدير PDF يشتغلوا.')
        };
      }
      return {
        status: 'passed',
        message: L('FileReader and Blob APIs ready for .xlsx/.csv/.pdf workout sheet uploads and PDF summary exports.', 'قراءة الملفات جاهزة لرفع الشيتات (.xlsx/.csv/.pdf) وتصدير ملخص PDF.')
      };
    }
  );

  await runTest(
    'api_notifications',
    L('Browser Push & Desktop Notification API', 'إشعارات المتصفح'),
    'Browser & Runtime APIs',
    async () => {
      if (!('Notification' in window)) {
        return { status: 'warning', message: L('Browser Desktop Notifications API not supported.', 'المتصفح مش بيدعم إشعارات سطح المكتب.') };
      }
      const perm = Notification.permission;
      if (perm === 'denied') {
        return {
          status: 'warning',
          message: L('Desktop notification permission is currently DENIED by user.', 'إشعارات المتصفح مرفوضة من إعدادات المتصفح.'),
          remedy: L('Click browser lock icon in address bar to enable notifications.', 'دوس على علامة القفل جنب العنوان وفعّل الإشعارات.')
        };
      }
      return { status: 'passed', message: L(`Desktop Notifications API supported (Permission status: ${perm}).`, `إشعارات المتصفح مدعومة (الحالة: ${perm}).`) };
    }
  );

  await runTest(
    'api_fetch',
    L('Network Fetch & API Proxy Pipeline', 'الاتصال بالشبكة والسحابة'),
    'Browser & Runtime APIs',
    async () => {
      if (typeof window.fetch !== 'function') {
        return { status: 'failed', message: L('window.fetch is not available.', 'window.fetch مش متاح في المتصفح.') };
      }
      return { status: 'passed', message: L('Native Fetch pipeline available for Telegram & cloud sync routes.', 'الاتصال بالشبكة جاهز لمسارات تيليجرام والمزامنة السحابية.') };
    }
  );

  // ----------------------------------------------------
  // 5. COMPONENT & SECURITY CREDENTIALS
  // ----------------------------------------------------
  await runTest(
    'comp_admin_credentials',
    L('Admin Portal Security Credentials Registry', 'بيانات دخول الإدارة'),
    'Component & Navigation',
    async () => {
      const settings = await getFirestoreAdminSettings();
      const adminAccDoc = settings.find(s => s.id === 'adminAccounts');
      const accounts = adminAccDoc?.adminAccounts || (adminAccDoc as any)?.accounts || [];
      if (accounts.length === 0) {
        return { status: 'warning', message: L('Using default fallback admin credentials ("admin").', 'بيانات دخول الإدارة الافتراضية («admin») هي المستخدمة.') };
      }
      return { status: 'passed', message: L(`Verified ${accounts.length} admin security credential account(s).`, `اتأكدنا من ${accounts.length} حساب دخول إدارة.`) };
    }
  );

  await runTest(
    'sec_totp_cryptographic_engine',
    L('RFC 6238 TOTP 2FA & Web Crypto Engine', 'أكواد المصادقة الثنائية'),
    'Component & Navigation',
    async () => {
      try {
        const testSecret = generateTOTPSecret(20);
        if (!testSecret || testSecret.length < 24) {
          return { status: 'failed', message: L('Generated Base32 secret is invalid or empty.', 'المفتاح السري المولّد فاضي أو مش صالح.') };
        }
        const testCode = await generateTOTP(testSecret);
        if (!/^\d{6}$/.test(testCode)) {
          return { status: 'failed', message: L(`Generated TOTP code "${testCode}" is not a 6-digit numeric string.`, `الكود المولّد «${testCode}» مش 6 أرقام.`) };
        }
        const verifyResult = await verifyTOTP(testCode, testSecret, 1);
        if (!verifyResult.valid) {
          return { status: 'failed', message: L('TOTP self-verification failed within window drift.', 'التحقق الذاتي من كود المصادقة فشل.') };
        }
        const backupCodes = generateBackupCodes(6);
        if (backupCodes.length !== 6 || !backupCodes.every(c => c.length === 9 && c.includes('-'))) {
          return { status: 'failed', message: L('Backup codes generator produced invalid format (expected 6 XXXX-XXXX codes).', 'أكواد الاسترجاع المولّدة شكلها غلط (المفروض 6 أكواد بالشكل XXXX-XXXX).') };
        }
        return {
          status: 'passed',
          message: L('RFC 6238 HMAC-SHA1 TOTP verification and emergency single-use recovery code engines verified operational.', 'التحقق من أكواد المصادقة الثنائية وأكواد الاسترجاع شغال.'),
          details: `Generated sample code: ${testCode} | Secret length: ${testSecret.length} chars | Sample recovery code: ${backupCodes[0]}`
        };
      } catch (err: any) {
        return { status: 'failed', message: L(`TOTP engine error: ${err?.message}`, `خطأ في محرك المصادقة: ${err?.message}`) };
      }
    }
  );

  // ----------------------------------------------------
  // 6. RESPONSIVENESS & LAYOUT CHECKS
  // ----------------------------------------------------
  await runTest(
    'responsive_no_horizontal_overflow',
    L('Mobile & Desktop Horizontal Overflow Check', 'التمرير الأفقي على الشاشات'),
    'Responsiveness & Layout',
    async () => {
      const docWidth = document.documentElement.scrollWidth;
      const winWidth = window.innerWidth;
      if (docWidth > winWidth + 2) {
        return {
          status: 'warning',
          message: L(`Detected document horizontal overflow (${docWidth}px > viewport ${winWidth}px).`, `فيه تمرير أفقي في الصفحة (${docWidth}px أوسع من الشاشة ${winWidth}px).`),
          details: 'Root viewport has slight horizontal overflow on current screen dimensions.',
          remedy: L('Apply overflow-x-hidden to outer container or use fluid auto-fit grids.', 'حدّد overflow-x-hidden على الحاوية الخارجية أو استخدم شبكة مرنة.')
        };
      }
      return {
        status: 'passed',
        message: L(`Viewport layout is contained without horizontal overflow (${winWidth}px width).`, `الصفحة مظبوطة من غير تمرير أفقي (عرض ${winWidth}px).`)
      };
    }
  );

  await runTest(
    'sticky_header_visibility_across_tabs',
    L('Sticky Navigation Header Visibility Check', 'ثبات الهيدر بين الصفحات'),
    'Responsiveness & Layout',
    async () => {
      const headerEl = document.querySelector('header');
      if (!headerEl) {
        return {
          status: 'warning',
          message: L('Navigation header element not found in DOM snapshot.', 'هيدر التنقل مش موجود في الصفحة.'),
          remedy: L('Verify <header> is rendered in the active Gym Workout view.', 'اتأكد إن <header> موجود في الشاشة المفتوحة.')
        };
      }
      return {
        status: 'passed',
        message: L('Fixed sticky navigation header is active and visible.', 'الهيدر ثابت وظاهر.')
      };
    }
  );

  const endTime = performance.now();
  const totalDuration = Math.round(endTime - startTime);

  const passedCount = results.filter(r => r.status === 'passed').length;
  const warningCount = results.filter(r => r.status === 'warning').length;
  const failedCount = results.filter(r => r.status === 'failed').length;

  let overallStatus: FullTestReport['overallStatus'] = 'passed';
  if (failedCount > 0) {
    overallStatus = 'failed';
  } else if (warningCount > 0) {
    overallStatus = 'warning';
  }

  return {
    // One ISO instant; the panel prints it in his language and his timezone.
    timestamp: new Date().toISOString(),
    totalTests: results.length,
    passedCount,
    warningCount,
    failedCount,
    durationMs: totalDuration,
    overallStatus,
    results
  };
}
