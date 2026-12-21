/**
 * The activity trail, in words a person reads.
 *
 * The panel wrote rows like `entitlement.assign` with a JSON payload as the message, and
 * printed them as they were stored. The screen is Arabic, so every visible word here is
 * Arabic: the action becomes a label, the body becomes a sentence, and a row this file does
 * not recognise keeps its own words rather than getting an invented translation.
 *
 * The classification helpers live here too, because the security screen's counts and the
 * activity list have to agree about what a row is. Two rules came out of a real audit:
 *   - a row that says its reason was an expired session is a logout, not a tamper;
 *   - a row is a test row when the row itself says so, by action code or by its own words.
 */
import { readableDate } from '../components/admin/formatDate.js';

export type Lang = 'ar' | 'en';

/** The action codes the app writes, and what each one is in the panel's language. */
const ACTION_LABELS: Record<string, { en: string; ar: string }> = {
  login: { en: 'Sign-in', ar: 'تسجيل دخول' },
  logout: { en: 'Sign-out', ar: 'تسجيل خروج' },
  auto_logout: { en: 'Automatic sign-out', ar: 'خروج تلقائي' },
  security_failed_login: { en: 'Failed sign-in', ar: 'محاولة دخول فاشلة' },
  security_login_success: { en: 'Sign-in succeeded', ar: 'دخول ناجح' },
  security_tamper_attempt: { en: 'Blocked session bypass', ar: 'محاولة تخطي جلسة ممنوعة' },
  security_unusual_time_login: { en: 'Sign-in outside the usual hours', ar: 'دخول خارج الأوقات المعتادة' },
  security_simulated_event: { en: 'Test row (not an incident)', ar: 'صف اختبار (مش حادثة)' },
  security_2fa_success: { en: 'Two-factor check passed', ar: 'تحقق المصادقة الثنائية نجح' },
  security_2fa_failed: { en: 'Two-factor check failed', ar: 'تحقق المصادقة الثنائية فشل' },
  security_backup_code_used: { en: 'Recovery code used', ar: 'استخدام كود استرجاع' },
  security_password_changed: { en: 'Password changed', ar: 'تغيير كلمة المرور' },
  security_password_reset_request: { en: 'Password reset requested', ar: 'طلب إعادة تعيين كلمة المرور' },
  security_updated: { en: 'Security settings changed', ar: 'تغيير إعدادات الأمان' },
  admin_security_updated: { en: 'Security settings changed', ar: 'تغيير إعدادات الأمان' },
  admin_credentials_updated: { en: 'Admin credentials changed', ar: 'تغيير بيانات دخول الأدمن' },
  'entitlement.assign': { en: 'Package assigned', ar: 'تعيين باقة' },
  'entitlement.remove': { en: 'Package removed', ar: 'إزالة باقة' },
  'entitlement.packages': { en: 'Packages changed', ar: 'تغيير الباقات' },
  'entitlements.audit-line-removed': { en: 'A history line was removed', ar: 'مسح سطر من السجل' },
  Database_Sync: { en: 'Database sync', ar: 'مزامنة قاعدة البيانات' },
  'Database Sync': { en: 'Database sync', ar: 'مزامنة قاعدة البيانات' },
  'Supabase Data Sync': { en: 'Supabase data sync', ar: 'مزامنة بيانات Supabase' },
  all_users_synced: { en: 'All accounts synced', ar: 'مزامنة كل الحسابات' },
  user_synced: { en: 'Account synced', ar: 'مزامنة حساب' },
  telegram_profile_updated: { en: 'Telegram profile updated', ar: 'تحديث ملف تيليجرام' },
  password_reset_requested: { en: 'Password reset requested', ar: 'طلب إعادة تعيين كلمة المرور' },
  security_2fa_enabled: { en: 'Two-factor switched on', ar: 'تفعيل المصادقة الثنائية' },
  security_2fa_disabled: { en: 'Two-factor switched off', ar: 'إيقاف المصادقة الثنائية' },
  password_changed: { en: 'Password changed', ar: 'تغيير كلمة المرور' },
  username_updated: { en: 'Login name changed', ar: 'تغيير اسم الدخول' },
  admin_favicon_updated: { en: 'Site icon set', ar: 'تحديث أيقونة الموقع' },
  admin_favicon_reset: { en: 'Site icon reset', ar: 'إرجاع أيقونة الموقع' },
  'System Maintenance': { en: 'System maintenance', ar: 'صيانة النظام' },
  user_created: { en: 'Account created', ar: 'إنشاء حساب' },
  user_updated: { en: 'Account updated', ar: 'تعديل حساب' },
  user_deleted: { en: 'Account deleted', ar: 'حذف حساب' },
};

/** The label for an action code. An unknown code is shown as it is stored, spaced out. */
export function actionLabel(action: string, lang: Lang): string {
  const key = String(action || '').trim();
  const known = ACTION_LABELS[key] || ACTION_LABELS[key.replace(/\s+/g, '_')];
  if (known) return lang === 'ar' ? known.ar : known.en;
  return key.replace(/[_.]/g, ' ');
}

/** A row written by the «simulate» control. It is never an event that happened. */
export function isTestRow(action: string, details: string): boolean {
  const a = String(action || '').toLowerCase();
  const d = String(details || '').toLowerCase();
  return (
    a.includes('simulat') ||
    a.includes('test_event') ||
    a.includes('threat_test') ||
    d.startsWith('simulated') ||
    d.includes('simulated test event') ||
    d.includes('حدث تجريبي')
  );
}

/** A row whose own text says the session had simply expired. */
export function isSessionExpiry(details: string): boolean {
  const d = String(details || '').toLowerCase();
  return d.includes('session expired') || d.includes('session expir') || d.includes('token expired');
}

/** A row whose address field holds something that is not an address (the site hostname). */
/** Whether a stored value is an address at all. One place decides, so no template re-derives it. */
export function isAddressValue(value: string): boolean {
  const v = String(value || '').trim();
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(v) || /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i.test(v);
}

/** «IP: 1.2.3.4» when it is an address, «المصدر: e-gymworkout.vercel.app» when it is not. */
function addressLabel(value: string, lang: Lang): string {
  const v = String(value || '').trim();
  if (!v) return '';
  if (isAddressValue(v)) return `IP: ${v}`;
  return `${lang === 'ar' ? 'المصدر' : 'source'}: ${v}`;
}

export function addressFrom(details: string): { value: string; isAddress: boolean } {
  const match = String(details || '').match(/IP:\s*([a-zA-Z0-9._:\-]+)/i);
  if (!match) return { value: '', isAddress: false };
  const value = match[1].trim();
  return { value, isAddress: isAddressValue(value) };
}

/** What a change row carries, read out of the JSON the server stores. */
function changesSentence(details: string, lang: Lang): string {
  let parsed: any = null;
  try {
    parsed = JSON.parse(details);
  } catch {
    return '';
  }
  if (!parsed || typeof parsed !== 'object') return '';
  const changes = Array.isArray(parsed.changes) ? parsed.changes : [];
  const member = typeof parsed.member === 'string' ? parsed.member : '';
  if (changes.length === 0) return '';
  const parts = changes
    .filter((change: any) => change && typeof change.field === 'string')
    .slice(0, 4)
    .map((change: any) => {
      const before = String(change.before ?? '').trim() || (lang === 'ar' ? 'فاضي' : 'empty');
      const after = String(change.after ?? '').trim() || (lang === 'ar' ? 'فاضي' : 'empty');
      return `${fieldWord(change.field, lang)}: ${before} ← ${after}`;
    });
  if (parts.length === 0) return '';
  const head = member ? `${lang === 'ar' ? 'العضو' : 'member'} ${member} · ` : '';
  return head + parts.join(' · ');
}

const FIELD_WORDS: Record<string, { en: string; ar: string }> = {
  package: { en: 'package', ar: 'الباقة' },
  packageId: { en: 'package', ar: 'الباقة' },
  expiresAt: { en: 'end date', ar: 'تاريخ النهاية' },
  startsAt: { en: 'start date', ar: 'تاريخ البداية' },
  overrideExpiresAt: { en: 'exception end', ar: 'نهاية الاستثناء' },
  overrides: { en: 'exceptions', ar: 'الاستثناءات' },
  globalDisabled: { en: 'closed for everyone', ar: 'مقفول للكل' },
  defaultPackageId: { en: 'fallback package', ar: 'الباقة الاحتياطية' },
};

function fieldWord(field: string, lang: Lang): string {
  const known = FIELD_WORDS[field];
  if (known) return lang === 'ar' ? known.ar : known.en;
  return field;
}

/**
 * The body of one row in the panel's language.
 *
 * Known shapes are translated; anything else is returned untouched, because a sentence the
 * app did not write is not one this file can translate honestly.
 */
/** «Firestore and Supabase» → «Firestore وSupabase»: the names stay Latin, the joining word does not. */
function joinTargets(target: string): string {
  return target.replace(/\s*&\s*/g, ' و').replace(/\s+and\s+/gi, ' و');
}

/** «حساب واحد», «حسابين», «3 حسابات», «11 حساب» — the count decides the word. */
function accountCount(n: number): string {
  if (n === 1) return 'حساب واحد';
  if (n === 2) return 'حسابين';
  if (n >= 3 && n <= 10) return `${n} حسابات`;
  return `${n} حساب`;
}

export function detailsText(action: string, details: string, lang: Lang): string {
  const raw = String(details || '').trim();
  if (!raw) return '';
  if (raw.startsWith('{')) {
    const sentence = changesSentence(raw, lang);
    if (sentence) return sentence;
  }
  if (lang !== 'ar') return raw;

  const address = addressFrom(raw);
  const where = address.value ? `${address.isAddress ? 'IP' : 'المصدر'}: ${address.value}` : '';

  const patterns: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    [/^Signed in successfully \(2FA\)\. IP: (.+)$/i, (m) => `دخول ناجح بالمصادقة الثنائية · ${addressLabel(m[1], lang)}`],
    [/^Signed in successfully\. IP: (.+)$/i, (m) => `دخول ناجح · ${addressLabel(m[1], lang)}`],
    [/^Signed in successfully\.?$/i, () => 'دخول ناجح'],
    [/^Signed out\.?$/i, () => 'تسجيل خروج'],
    [/^Member sign-in\. IP: (.+)$/i, (m) => `تسجيل دخول عضو · ${addressLabel(m[1], lang)}`],
    [/^Admin sign-in\. IP: (.+)$/i, (m) => `تسجيل دخول الأدمن · ${addressLabel(m[1], lang)}`],
    [/^Failed login password attempt \((\d+\/\d+)\)\. IP: (.+?)( \| .*)?$/i, (m) => `محاولة دخول بكلمة مرور غلط (${m[1]}) · ${addressLabel(m[2], lang)}`],
    [/^Failed login password attempt\. IP: (.+)$/i, (m) => `محاولة دخول بكلمة مرور غلط · ${addressLabel(m[1], lang)}`],
    [/^Failed login password attempt\.?$/i, () => 'محاولة دخول بكلمة مرور غلط'],
    [/^Failed 2FA TOTP code attempt\.?$/i, () => 'كود مصادقة ثنائية غلط'],
    [/^2FA verification succeeded\.?$/i, () => 'تحقق المصادقة الثنائية نجح'],
    [/^A single-use recovery code was used\.?$/i, () => 'اتستخدم كود استرجاع لمرة واحدة'],
    [/^Password changed by the account holder\.?$/i, () => 'العضو غيّر كلمة المرور'],
    [/^Password reset requested\.?$/i, () => 'اتطلب إعادة تعيين كلمة المرور'],
    [/^Updated admin portal credential "(.+)"\.?$/i, (m) => `بيانات دخول الأدمن اتحدثت (${m[1]})`],
    [/^Synchronized all (\d+) user accounts? to (.+?)\.?$/i, (m) => `مزامنة ${accountCount(Number(m[1]))} على ${joinTargets(m[2])}`],
    [/^Synchronized account "(.+)" to Firestore and Supabase\.?$/i, (m) => `مزامنة حساب «${m[1]}» بين Firestore وSupabase`],
    [/^Attempted unauthorized session bypass via modified browser storage\. IP: (.+?) \| Reason: Session expir/i,
      (m) => `الجلسة كانت منتهية، فاتقفلت (مش محاولة تلاعب بالجلسة) · ${addressLabel(m[1], lang)}`],
    [/^Attempted unauthorized session bypass via modified browser storage\. IP: (.+?)( \| Reason: (.+))?$/i,
      (m) => `محاولة تخطي جلسة اتقفلت · ${addressLabel(m[1], lang)}${m[3] ? ` · السبب: ${m[3]}` : ''}`],
    [/^Login detected during unusual off-hours \(Late-night \/ Unusual Hour \((\d{2}:\d{2})\)\) from IP: (.+)$/i,
      (m) => `دخول في وقت غير معتاد (${m[1]}) · ${addressLabel(m[2], lang)}`],
    // The same event, written with a different parenthetical: the hour is what the sentence needs.
    [/^Login detected during unusual off-hours \([^)]*?(\d{2}:\d{2})[^)]*\) from IP: (.+)$/i,
      (m) => `دخول في وقت غير معتاد (${m[1]}) · ${addressLabel(m[2], lang)}`],
    [/^Signed out automatically after the idle timeout\.?$/i, () => 'تسجيل خروج تلقائي بعد مدة الخمول'],
    [/^Logged into the gym website successfully\.?$/i, () => 'دخول ناجح للموقع'],
    [/^Logged out of the gym website\.?$/i, () => 'تسجيل خروج'],
    [/^Updated admin credentials in (.+?)\.?$/i, (m) => `بيانات دخول الأدمن اتحدثت على ${m[1].replace(/\s*&\s*/g, ' و')}`],
    [/^Uploaded and set a new website favicon\.?$/i, () => 'اترفعت أيقونة جديدة للموقع واتظبطت'],
    [/^Reset website favicon to default\.?$/i, () => 'أيقونة الموقع رجعت للافتراضي'],
    [/^Activated Two-Factor Authentication \(TOTP RFC 6238\)\.?$/i, () => 'المصادقة الثنائية اتفعّلت (TOTP RFC 6238)'],
    [/^Disabled Two-Factor Authentication for user "(.+)"\.?$/i, (m) => `المصادقة الثنائية اتقفلت للمستخدم «${m[1]}»`],
    [/^Member "(.+)" changed their account password\.?$/i, (m) => `العضو «${m[1]}» غيّر كلمة المرور`],
    [/^Updated Telegram settings \((.+)\)\.?$/i, (m) => `إعدادات تيليجرام اتحدثت (${m[1]})`],
    [/^Changed login username from "(.+)" to "(.+)"\.?$/i, (m) => `اسم الدخول اتغيّر من «${m[1]}» لـ«${m[2]}»`],
    [/^Ran Firestore to Supabase deduplication & purge migration routine\.?$/i, () => 'اتشغّلت إزالة التكرار وتنظيف البيانات من Firestore لـSupabase'],
    [/^Synced (.+) \((.+)\)\.?$/i, (m) => `مزامنة ${m[1]} (${m[2]})`],
    [/^Bulk Sync \((.+)\)\.?$/i, (m) => `مزامنة الكل (${m[1]})`],
    [/^SIMULATED test event \(not a real sign-in\)\. (.+)$/i, (m) => `حدث تجريبي محاكاة (مش دخول حقيقي). ${m[1]}`],
    [/^Removed one line from the packages history \((.+)\)\.?$/i, (m) => `اتمسح سطر من سجل الباقات (${m[1]})`],
  ];
  for (const [pattern, build] of patterns) {
    const match = raw.match(pattern);
    if (match) return build(match);
  }
  // A sentence the app wrote with an address in it keeps its words and gets a readable address.
  return where ? raw.replace(/IP:\s*[a-zA-Z0-9._:\-]+/i, where) : raw;
}

/** The date under a row: «19 ديسمبر 2026 · 9:35 م». */
export function rowTime(timestamp: string, lang: Lang): string {
  const at = new Date(timestamp);
  if (Number.isNaN(at.getTime())) return '';
  const hour24 = at.getHours();
  const suffix = lang === 'ar' ? (hour24 < 12 ? 'ص' : 'م') : hour24 < 12 ? 'AM' : 'PM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minutes = String(at.getMinutes()).padStart(2, '0');
  return `${readableDate(timestamp, lang)} · ${hour12}:${minutes} ${suffix}`;
}

/**
 * The band in words, for the card that counts it.
 *
 * The card under «أوقات غير معتادة» printed a fixed "1:00 AM – 5:00 AM off-hours" string, so
 * moving the selects changed the count and nothing else: the sentence beside it kept naming
 * the old window. The band the screen holds is the only source for both.
 */
export function bandCaption(band: { from: number; to: number }, lang: Lang): string {
  const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
  return lang === 'ar'
    ? `من ${clock(band.from)} إلى ${clock(band.to)} خارج ساعات العمل`
    : `${clock(band.from)} to ${clock(band.to)} off-hours`;
}

/**
 * Searching the trail, in the words the panel shows.
 *
 * The filter compared the query with the stored action code, so «مزامنة» and «دخول» found
 * nothing while those rows sat on screen under those exact labels. One predicate, used by
 * both the list and the count under it, searches what a reader can see: the user, the code,
 * the label and the sentence.
 */
const fold = (value: string): string =>
  value
    .toLowerCase()
    // Arabic is written with and without these, and a member types what he reads.
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0640/g, '');

export function matchesActivityQuery(
  row: { username?: string; action: string; details?: string },
  query: string,
  lang: Lang,
): boolean {
  const needle = fold(query.trim());
  if (!needle) return true;
  const haystack = fold([
    row.username || '',
    row.action || '',
    actionLabel(row.action || '', lang),
    detailsText(row.action || '', row.details || '', lang),
    row.details || '',
  ].join(' '));
  return haystack.includes(needle);
}

/** What one row is, from its action code, its own words, and the hour it happened. */
export interface SecurityClass {
  category: 'lockout' | 'failed_login' | 'unusual_time' | 'tamper' | 'auto_logout' | 'auth_change' | 'two_factor';
  severity: 'critical' | 'warning' | 'suspicious' | 'info';
  isTest: boolean;
  hasAddress: boolean;
}

/**
 * The one place a row is classified, so the counts and the list cannot disagree.
 *
 * Three rules came out of the audit: a test row is never an event; a row whose own reason is
 * an expired session is a logout and not a tamper; and an off-hours sign-in is a note, not a
 * threat, because the band belongs to him and he trains in it.
 */
export function classifySecurityRow(input: {
  action: string;
  details: string;
  hour: number;
  band: { from: number; to: number };
}): SecurityClass {
  const action = String(input.action || '').toLowerCase();
  const details = String(input.details || '').toLowerCase();
  const origin = addressFrom(input.details || '');
  const isTest = isTestRow(input.action, input.details || '');
  const inBand = input.hour >= input.band.from && input.hour < input.band.to;

  if (action.includes('lockout') || details.includes('locked out')) {
    return { category: 'lockout', severity: 'critical', isTest, hasAddress: origin.isAddress };
  }
  if (isSessionExpiry(input.details || '')) {
    return { category: 'auto_logout', severity: 'info', isTest, hasAddress: origin.isAddress };
  }
  if (action.includes('tamper') || details.includes('tamper') || details.includes('bypass')) {
    return { category: 'tamper', severity: 'critical', isTest, hasAddress: origin.isAddress };
  }
  if (action.includes('backup_code') || details.includes('backup code') || details.includes('recovery code')) {
    return { category: 'two_factor', severity: 'warning', isTest, hasAddress: origin.isAddress };
  }
  if (action.includes('2fa') || details.includes('two-factor') || details.includes('totp') || details.includes('authenticator')) {
    return {
      category: 'two_factor',
      severity: action.includes('failed') ? 'warning' : 'info',
      isTest,
      hasAddress: origin.isAddress,
    };
  }
  if (action.includes('failed_login') || details.includes('failed login')) {
    return { category: 'failed_login', severity: 'warning', isTest, hasAddress: origin.isAddress };
  }
  if (action.includes('auto_logout')) {
    return { category: 'auto_logout', severity: 'info', isTest, hasAddress: origin.isAddress };
  }
  // The band is the one he sets today: an old row that says "unusual" at 09:00 is not
  // unusual any more once he says so, and the count follows the band rather than the label.
  if (inBand) {
    return { category: 'unusual_time', severity: 'info', isTest, hasAddress: origin.isAddress };
  }
  return { category: 'auth_change', severity: 'info', isTest, hasAddress: origin.isAddress };
}
