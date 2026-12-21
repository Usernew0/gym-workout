import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLang } from '../lib/lang';
import { 
  ShieldAlert, ShieldCheck, AlertTriangle, Lock, Unlock, 
  Clock, Search, Filter, RefreshCw, Download, 
  Terminal, Globe, User, CheckCircle2, XCircle, Info, Sparkles,
  ChevronDown, ChevronUp
} from 'lucide-react';
import { UserActivityLog } from '../types';
import { getClientIp } from '../utils/crypto';
import { isAddressValue } from '../lib/activityText';
import { addressFrom, bandCaption, classifySecurityRow, detailsText, isSessionExpiry, isTestRow } from '../lib/activityText';

interface SecurityLogsDashboardProps {
  activityLogs: UserActivityLog[];
  onRefreshLogs?: () => void;
  onSimulateTestAlert?: () => void;
  defaultCollapsed?: boolean;
}

type ThreatSeverity = 'all' | 'critical' | 'warning' | 'unusual_time' | 'tamper' | 'two_factor' | 'test';

/** The time as the rest of the page prints it: Latin digits, 12-hour clock, and an Arabic
 *  marker in Arabic instead of a trailing "PM" that reverses inside an RTL line. */
const logTime = (date: Date, lang: 'ar' | 'en' = currentLang()): string => {
  const h24 = date.getHours();
  const suffix = lang === 'ar' ? (h24 < 12 ? 'ص' : 'م') : (h24 < 12 ? 'AM' : 'PM');
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${hour12}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${suffix}`;
};

/** The date under the time, in the same language and with the same digits. */
const logDate = (date: Date, lang: 'ar' | 'en'): string => {
  const month = date.toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', { month: 'long' });
  return lang === 'ar' ? `${date.getDate()} ${month} ${date.getFullYear()}` : `${month} ${date.getDate()}, ${date.getFullYear()}`;
};

const currentLang = (): 'ar' | 'en' => {
  try {
    return localStorage.getItem('love_app_lang') === 'en' ? 'en' : 'ar';
  } catch {
    return 'ar';
  }
};


/** The row bodies the app writes, in Arabic. An entry that is not one of these keeps its own
 *  words: the screen translates what it wrote itself and never invents a translation of a
 *  free-text note. */
const AR_DETAILS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^Member sign-in\. IP: (.+)$/i, (m) => `تسجيل دخول عضو · IP: ${m[1]}`],
  [/^Admin sign-in\. IP: (.+)$/i, (m) => `تسجيل دخول الأدمن · IP: ${m[1]}`],
  [/^Signed out$/i, () => 'تسجيل خروج'],
  [/^Failed login password attempt \((\d+\/\d+)\)\. IP: (.+)$/i, (m) => `محاولة دخول بكلمة مرور غلط (${m[1]}) · IP: ${m[2]}`],
  [/^SIMULATED test event \(not a real sign-in\)\. (.+)$/i, (m) => `حدث تجريبي محاكاة (مش دخول حقيقي). ${m[1]}`],
  [/^Failed login password attempt \((\d+\/\d+)\)\. IP: (.+) \| Late-night \/ Unusual Hour \((.+)\)$/i,
    (m) => `محاولة دخول بكلمة مرور غلط (${m[1]}) · IP: ${m[2]} · وقت غير معتاد (${m[3]})`],
];

/** A row whose origin field holds a hostname has no address: the body says where it came
 *  from and never calls that value an IP. */
const relabelOrigin = (text: string, lang: 'ar' | 'en'): string => {
  const at = text.lastIndexOf('IP: ');
  if (at < 0) return text;
  return `${text.slice(0, at)}${lang === 'ar' ? 'المصدر' : 'Source'}: ${text.slice(at + 4).trim()}`;
};

const localizeDetails = (details: string, lang: 'ar' | 'en'): string => {
  if (lang !== 'ar') return details;
  for (const [pattern, build] of AR_DETAILS) {
    const match = details.match(pattern);
    if (match) return build(match);
  }
  return details;
};

interface ParsedSecurityEvent {
  log: UserActivityLog;
  severity: 'critical' | 'warning' | 'suspicious' | 'info';
  extractedIp: string;
  /**
   * The row a "simulate test alert" writes. It is a real activity row, so it is marked
   * at the row itself and never counts towards a verdict or an incident total.
   */
  simulated: boolean;
  /** A value that is not an address is an unknown origin, never a foreign attacker. */
  hasAddress: boolean;
  isUnusualTime: boolean;
  timeHour: number;
  timeStr: string;
  dateStr: string;
  category: 'lockout' | 'failed_login' | 'unusual_time' | 'tamper' | 'auto_logout' | 'auth_change' | 'two_factor';
}

export const SecurityLogsDashboard: React.FC<SecurityLogsDashboardProps> = ({
  activityLogs,
  onRefreshLogs,
  onSimulateTestAlert,
  defaultCollapsed = true
}) => {
  const { t, lang } = useLang();
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('admin_security_dashboard_collapsed');
      if (saved !== null) return saved === 'true';
    } catch {}
    return defaultCollapsed;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<ThreatSeverity>('all');
  const [selectedLog, setSelectedLog] = useState<ParsedSecurityEvent | null>(null);
  /**
   * The hours he calls unusual. It used to be hard-coded 1am-5am, which is when he trains,
   * so his own sign-ins were flagged. Two small selects set it, and it is kept per device.
   */
  const [band, setBand] = useState<{ from: number; to: number }>(() => {
    try {
      const raw = localStorage.getItem('admin_unusual_hours');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.from === 'number' && typeof parsed?.to === 'number') return parsed;
      }
    } catch {}
    return { from: 1, to: 5 };
  });
  const setBandHours = (next: { from: number; to: number }) => {
    setBand(next);
    try {
      localStorage.setItem('admin_unusual_hours', JSON.stringify(next));
    } catch {}
  };

  const toggleCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('admin_security_dashboard_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  // Helper to extract IP and analyze event
  const parsedEvents: ParsedSecurityEvent[] = useMemo(() => {
    return activityLogs

      .filter(l => {
        const actionLower = (l.action || '').toLowerCase();
        const detailsLower = (l.details || '').toLowerCase();
        return (
          actionLower.startsWith('security_') ||
          actionLower.includes('login') ||
          actionLower.includes('logout') ||
          actionLower.includes('credentials') ||
          actionLower.includes('password') ||
          actionLower.includes('tamper') ||
          actionLower.includes('lockout') ||
          detailsLower.includes('lockout') ||
          detailsLower.includes('failed') ||
          detailsLower.includes('unusual') ||
          detailsLower.includes('bypass')
        );
      })
      .map(log => {
        const actionLower = log.action.toLowerCase();
        const detailsLower = (log.details || '').toLowerCase();

        // No address in the entry means no address: the panel says so rather than
        // printing a placeholder in a field that reads as an address. A hostname in that
        // field (the site's own domain, which older rows wrote) is not an address either.
        const origin = addressFrom(log.details || '');
        const extractedIp = origin.value;
        const looksLikeAddress = origin.isAddress;
        // A test row is recognised by its own marker, not by the word "simulated" appearing
        // somewhere: the oldest rows predate that word and were counted as real attacks.
        const simulated = isTestRow(log.action, log.details || '');

        // Parse date in Egypt timezone
        let dateObj = new Date(log.timestamp);
        if (isNaN(dateObj.getTime())) {
          dateObj = new Date();
        }
        const hour = dateObj.getHours();
        // The band is his, not a guess: it is set on the screen and kept on this device.
        const isUnusualTime = hour >= band.from && hour < band.to;
        // A row whose own reason is an expired session is a logout that happened on its own,
        // not someone tampering with storage. It used to be counted as an attack.
        const expiredSession = isSessionExpiry(log.details || '');
        void expiredSession;

        // One classifier, shared with the counts, so the list and the numbers cannot disagree.
        const classified = classifySecurityRow({
          action: log.action,
          details: log.details || '',
          hour,
          band,
        });
        const severity = classified.severity;
        const category = classified.category;

        const timeStr = logTime(dateObj, lang);
        const dateStr = logDate(dateObj, lang);

        return {
          log,
          severity,
          extractedIp,
          simulated,
          hasAddress: looksLikeAddress,
          isUnusualTime,
          timeHour: hour,
          timeStr,
          dateStr,
          category
        };
      });
  }, [activityLogs, lang, band]);

  // Pattern Detection Engine: Group suspicious activity by IP and by Username
  const patternAnalysis = useMemo(() => {
    const ipCounts: { [ip: string]: { count: number; users: Set<string>; lockouts: number } } = {};
    const userFailedCounts: { [username: string]: number } = {};

    parsedEvents.filter(e => !e.simulated).forEach(e => {
      const ip = e.extractedIp;
      if (!ipCounts[ip]) {
        ipCounts[ip] = { count: 0, users: new Set(), lockouts: 0 };
      }
      ipCounts[ip].count++;
      ipCounts[ip].users.add(e.log.username);

      if (e.category === 'lockout') {
        ipCounts[ip].lockouts++;
      }

      if (e.category === 'failed_login' || e.category === 'lockout') {
        const u = e.log.username.toLowerCase().trim();
        userFailedCounts[u] = (userFailedCounts[u] || 0) + 1;
      }
    });

    const suspiciousIps = Object.entries(ipCounts)
      .filter(([ip, data]) => ip !== '' && (data.count >= 3 || data.lockouts > 0))
      .map(([ip, data]) => ({
        ip,
        incidents: data.count,
        usersTargeted: Array.from(data.users),
        lockouts: data.lockouts
      }));

    const targetedUsers = Object.entries(userFailedCounts)
      .filter(([, count]) => count >= 2)
      .map(([username, count]) => ({ username, failedCount: count }));

    return {
      suspiciousIps,
      targetedUsers
    };
  }, [parsedEvents]);

  // The admin's own address: a mistyped password from the machine he is signed in on
  // is not a brute-force attack. Every event stays in the log; this only keeps a
  // recognised admin IP from driving the threat verdict.
  const [ownIp, setOwnIp] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getClientIp()
      .then(ip => { if (alive && ip) setOwnIp(ip); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const TRUSTED_IP_WINDOW_MS = 24 * 60 * 60 * 1000;

  // Aggregate Metrics
  const stats = useMemo(() => {
    const now = Date.now();
    const trustedIps = new Set<string>();
    // Only a real address can stand for his own machine. Anything else — a hostname, a
    // label, an unknown — is not an address and cannot make an attempt "his own".
    if (ownIp && isAddressValue(ownIp)) trustedIps.add(ownIp);

    // An address that completed a sign-in for an account in the last 24 hours counts
    // as recognised. A failed attempt from any other address still counts in full.
    parsedEvents.forEach(e => {
      const at = new Date(e.log.timestamp).getTime();
      if (isNaN(at) || now - at > TRUSTED_IP_WINDOW_MS) return;
      if (!e.extractedIp || !e.hasAddress) return;
      const actionLower = (e.log.action || '').toLowerCase();
      const detailsLower = (e.log.details || '').toLowerCase();
      const failedish = actionLower.includes('failed') || detailsLower.includes('failed') || detailsLower.includes('locked out');
      const successSignIn =
        !failedish &&
        (actionLower.includes('login') || actionLower.includes('2fa') || actionLower.includes('unusual_time')) &&
        (detailsLower.includes('verified') || detailsLower.includes('success') || detailsLower.includes('prompted'));
      if (successSignIn) trustedIps.add(e.extractedIp);
    });

    const fromTrustedIp = (e: { extractedIp: string }) => trustedIps.has(e.extractedIp);

    // A simulated row is not an event that happened, so it counts for nothing here.
    const real = parsedEvents.filter(e => !e.simulated);
    const simulatedCount = parsedEvents.length - real.length;
    // Rows that hold a value in the address field that is not an address (the site
    // hostname used to be written there). A row with no address field at all is not this.
    const malformedOrigin = real.filter(e => !!e.extractedIp && !e.hasAddress).length;

    const total = real.length;
    const lockouts = real.filter(e => e.category === 'lockout').length;
    const failedLogins = real.filter(e => e.category === 'failed_login').length;
    // An off-hours sign-in from an address that already signed in successfully is his own
    // routine, not a threat: it is listed, and it does not raise a number here.
    const unusualTimes = real.filter(e => e.isUnusualTime && (!e.hasAddress || !fromTrustedIp(e))).length;
    const tampers = real.filter(e => e.category === 'tamper').length;
    const twoFactorEvents = real.filter(e => e.category === 'two_factor').length;

    // "Foreign" needs an address to be foreign from. A hostname in that field is a row we
    // cannot place, and it is counted as unknown origin instead of as an attacker.
    const foreignLockouts = real.filter(e => e.category === 'lockout' && e.hasAddress && !fromTrustedIp(e)).length;
    const foreignFailed = real.filter(e => e.category === 'failed_login' && e.hasAddress && !fromTrustedIp(e)).length;
    const foreignUnusual = real.filter(e => e.isUnusualTime && e.hasAddress && !fromTrustedIp(e)).length;
    const trustedFailedLogins = real.filter(e => e.category === 'failed_login' && e.hasAddress && fromTrustedIp(e)).length;
    const unknownOriginFailed = real.filter(e => e.category === 'failed_login' && !e.hasAddress).length;

    // A level says what happened, not how it feels. A lockout or a tamper is HIGH; a run of
    // failed attempts from addresses we cannot place is ELEVATED; anything else is LOW, and
    // then the pattern card below is a list, not an alarm.
    let threatLevel: 'LOW' | 'ELEVATED' | 'HIGH' = 'LOW';
    if (lockouts > 0 || tampers > 0) {
      threatLevel = 'HIGH';
    } else if (foreignFailed >= 5) {
      threatLevel = 'ELEVATED';
    }

    // An incident is a lockout or a confirmed tamper. A failed password is an attempt,
    // counted on its own line; calling thirty attempts thirty-six incidents was wrong.
    const incidents = lockouts + tampers;

    return { total, lockouts, failedLogins, unusualTimes, tampers, twoFactorEvents, threatLevel, trustedFailedLogins, trustedIps: Array.from(trustedIps), simulatedCount, malformedOrigin, incidents, unknownOriginFailed };
  }, [parsedEvents, ownIp]);

  // Filtered Events
  const filteredEvents = useMemo(() => {
    return parsedEvents.filter(item => {
      // Filter tab
      // A simulated row is not an event: it is never inside an event count, and it is
      // listed only under its own chip.
      if (selectedFilter === 'test' ? !item.simulated : item.simulated) return false;
      if (selectedFilter === 'critical' && item.severity !== 'critical') return false;
      if (selectedFilter === 'warning' && item.category !== 'failed_login') return false;
      if (selectedFilter === 'unusual_time' && !item.isUnusualTime) return false;
      if (selectedFilter === 'tamper' && item.category !== 'tamper') return false;
      if (selectedFilter === 'two_factor' && item.category !== 'two_factor') return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchUser = item.log.username.toLowerCase().includes(q);
        const matchAction = item.log.action.toLowerCase().includes(q);
        const matchDetails = item.log.details.toLowerCase().includes(q);
        const matchIp = item.extractedIp.toLowerCase().includes(q);
        return matchUser || matchAction || matchDetails || matchIp;
      }
      return true;
    });
  }, [parsedEvents, selectedFilter, searchQuery]);

  // Export logs as forensic JSON
  const handleExportJson = () => {
    const exportData = {
      exportedAt: new Date().toISOString(),
      threatLevel: stats.threatLevel,
      summary: stats,
      suspiciousPatterns: patternAnalysis,
      incidents: parsedEvents.map(e => ({
        id: e.log.id,
        timestamp: e.log.timestamp,
        username: e.log.username,
        action: e.log.action,
        severity: e.severity,
        simulated: e.simulated,
        ipAddress: e.extractedIp,
        originKnown: e.hasAddress,
        details: e.log.details
      }))
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `security_audit_report_${new Date().toISOString().substring(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* HEADER TITLE */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-rose-500/15 border border-rose-500/30 rounded-2xl text-rose-400 shadow-inner">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-serif font-bold text-white tracking-wide">{t('sec.title')}</h2>
              {/* Counts read from the log, not a verdict about them. */}
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold tracking-wider border bg-neutral-800 text-neutral-300 border-white/10">
                {stats.failedLogins} {stats.failedLogins === 1 ? t('sec.failedSignInOne') : t('sec.failedSignIns')} · {stats.tampers} {t('sec.sessionGuard')}
              </span>

              {isCollapsed && (
                <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400 border border-white/10 text-[10px] font-mono">
                  {t('sec.collapsed')}
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-400 font-mono mt-0.5">
              {t('sec.desc')}
            </p>
            {stats.trustedFailedLogins > 0 && (
              <p className="text-[10px] text-neutral-500 font-mono mt-1">
                {lang === 'ar'
                  ? `${stats.trustedFailedLogins} محاولة فاشلة من عنوان معروف (${stats.trustedIps.join(', ') || '—'}) — مسجلة في السجل ومش محسوبة محاولات على الحساب`
                  : `${stats.trustedFailedLogins} failed attempt(s) from a recognised address (${stats.trustedIps.join(', ') || '—'}), kept in the log and not counted against the account`}
              </p>
            )}
            {stats.unknownOriginFailed > 0 && (
              <p className="text-[10px] text-neutral-500 font-mono mt-1">
                {stats.unknownOriginFailed} {t('sec.unknownOriginFailedLine')}
              </p>
            )}
          </div>
        </div>

        {/* TOP ACTIONS */}
        <div className="flex items-center gap-2 flex-wrap">
          {isCollapsed && stats.total > 0 && (
            <div className="hidden md:flex items-center gap-1.5 mr-1 font-mono text-[11px]">
              <span className="px-2 py-1 rounded-xl bg-neutral-950 border border-white/10 text-neutral-300">
                <strong className="text-white">{stats.total}</strong> {t('sec.events')}
              </span>
              {stats.failedLogins > 0 && (
                <span className="px-2 py-1 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300">
                  <strong>{stats.failedLogins}</strong> {t('sec.failed')}
                </span>
              )}
              {stats.lockouts > 0 && (
                <span className="px-2 py-1 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300">
                  <strong>{stats.lockouts}</strong> {t('sec.lockouts')}
                </span>
              )}
            </div>
          )}

          {onSimulateTestAlert && !isCollapsed && (
            <button
              onClick={onSimulateTestAlert}
              className="px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 hover:text-white transition-all text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm"
              title={t('sec.sampleAttempt')}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              <span>{t('sec.simulate')}</span>
            </button>
          )}

          {!isCollapsed && (
            <button
              onClick={handleExportJson}
              className="px-3 py-1.5 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white transition-all text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm"
              title={t('sec.downloadForensics')}
            >
              <Download className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t('sec.export')}</span>
            </button>
          )}

          {onRefreshLogs && (
            <button
              onClick={onRefreshLogs}
              className="p-2 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white transition-all cursor-pointer"
              title={t('sec.refreshLogs')}
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* COLLAPSE / EXPAND TOGGLE BUTTON */}
          <button
            type="button"
            onClick={toggleCollapse}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm transition-all ${
              isCollapsed
                ? 'border-rose-500/30 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 hover:text-white'
                : 'border-white/10 bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white'
            }`}
            title={isCollapsed ? "Expand security dashboard" : "Collapse dashboard to save screen space and data"}
          >
            {isCollapsed ? (
              <>
                <span>{t('sec.expand')}</span>
                <ChevronDown className="w-3.5 h-3.5 text-rose-400" />
              </>
            ) : (
              <>
                <span>{t('sec.collapse')}</span>
                <ChevronUp className="w-3.5 h-3.5 text-neutral-400" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* COLLAPSED BANNER OR EXPANDED CONTENT */}
      {isCollapsed ? (
        <div 
          onClick={toggleCollapse}
          className="p-4 rounded-2xl bg-neutral-950/70 border border-white/10 hover:border-rose-500/30 transition-all cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-3 shadow-inner group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 group-hover:bg-rose-500/20 transition-all">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white tracking-wide">
                  {t('sec.collapsedNote')}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-neutral-800 text-neutral-300 border border-white/10">
                  {stats.total} {t('sec.eventsAnalyzed')}
                </span>
              </div>
              <p className="text-[11px] text-neutral-400 font-mono mt-0.5">
                {t('sec.monA')} {stats.failedLogins} {t('sec.monB')} {stats.lockouts} {t('sec.monC')} {stats.tampers} {t('sec.monD')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <span className="text-xs text-rose-300 group-hover:text-rose-200 font-semibold font-mono flex items-center gap-1.5 bg-rose-500/10 px-3 py-1.5 rounded-xl border border-rose-500/20">
              <span>{t('sec.clickExpand')}</span>
              <ChevronDown className="w-3.5 h-3.5 text-rose-400 transition-transform group-hover:translate-y-0.5" />
            </span>
          </div>
        </div>
      ) : (
        <>


      {/* STATUS: says plainly whether anything happened, and on what evidence */}
      <div
        data-testid="security-status"
        data-incidents={stats.incidents}
        data-simulated={stats.simulatedCount}
        className={`p-4 rounded-2xl border shadow-sm ${
          stats.threatLevel === 'LOW'
            ? 'bg-emerald-950/20 border-emerald-500/25'
            : stats.threatLevel === 'HIGH'
            ? 'bg-rose-950/25 border-rose-500/30'
            : 'bg-amber-950/25 border-amber-500/30'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className={`p-2 rounded-xl shrink-0 ${
            stats.threatLevel === 'LOW'
              ? 'bg-emerald-500/15 text-emerald-300'
              : stats.threatLevel === 'HIGH'
                ? 'bg-rose-500/15 text-rose-300'
                : 'bg-amber-500/15 text-amber-300'
          }`}>
            {stats.threatLevel === 'LOW' ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="text-sm font-bold text-white">
              {stats.threatLevel === 'LOW'
                ? t('sec.noIncidents')
                : stats.threatLevel === 'HIGH'
                  ? t('sec.threatHigh')
                  : t('sec.threatElevated')}
            </div>
            {/* One sentence that stands on its own, carrying the same facts as the cards below. */}
            <p className="text-[11px] text-neutral-300 font-mono leading-relaxed">
              {stats.threatLevel === 'LOW'
                ? `${t('sec.noIncidentsBody')}${
                    stats.failedLogins > 0
                      ? ` ${t('sec.failedButNoIncident').replace('{n}', String(stats.failedLogins))}`
                      : ''
                  }`
                : stats.threatLevel === 'HIGH'
                  ? `${stats.incidents} ${t('sec.incidentsCount')}`
                  : (lang === 'ar'
                      ? `${stats.failedLogins} محاولة دخول فاشلة من عناوين مش معروفة. مفيش قفل حساب ومفيش محاولة تلاعب.`
                      : `${stats.failedLogins} failed sign-ins from addresses we cannot place. No lockout and no tamper.`)}
            </p>
          </div>
        </div>
      </div>

      {/* KPI METRIC TILES */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="p-4 rounded-2xl bg-neutral-950/70 border border-white/10 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-neutral-400 mb-1">
            <span className="text-[11px] font-mono uppercase tracking-wider">{t('sec.totalIncidents')}</span>
            <ShieldCheck className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-white">{stats.total}</div>
          <p className="text-[10px] text-neutral-500 font-mono mt-1">{t('sec.eventsSubLabel')}</p>
        </div>

        <div className="p-4 rounded-2xl bg-neutral-950/70 border border-white/10 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-neutral-400 mb-1">
            <span className="text-[11px] font-mono uppercase tracking-wider">{t('sec.failedLogins')}</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-amber-400">{stats.failedLogins}</div>
          <p className="text-[10px] text-neutral-500 font-mono mt-1">{t('sec.badPasswords')}</p>
        </div>

        <div className="p-4 rounded-2xl bg-neutral-950/70 border border-white/10 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-neutral-400 mb-1">
            <span className="text-[11px] font-mono uppercase tracking-wider">{t('sec.activeLockouts')}</span>
            <Lock className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-rose-400">{stats.lockouts}</div>
          <p className="text-[10px] text-neutral-500 font-mono mt-1">{t('sec.cooldowns')}</p>
        </div>

        <div className="p-4 rounded-2xl bg-neutral-950/70 border border-white/10 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-neutral-400 mb-1">
            <span className="text-[11px] font-mono uppercase tracking-wider">{t('sec.unusualTimes')}</span>
            <Clock className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-purple-400">{stats.unusualTimes}</div>
          <p className="text-[10px] text-neutral-500 font-mono mt-1" data-testid="unusual-band-caption">{bandCaption(band, lang)}</p>
        </div>

        <div className="p-4 rounded-2xl bg-neutral-950/70 border border-white/10 shadow-sm relative overflow-hidden col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-neutral-400 mb-1">
            <span className="text-[11px] font-mono uppercase tracking-wider">{t('sec.devTools')}</span>
            <Terminal className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-cyan-400">{stats.tampers}</div>
          <p className="text-[10px] text-neutral-500 font-mono mt-1">{t('sec.storageBypass')}</p>
        </div>
      </div>

      {/* THE OFF-HOURS BAND, SET BY HIM. It used to be hard-coded 1am-5am, which is when
          he trains, so his own sign-ins were flagged as suspicious. */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-neutral-950/60 px-3 py-2 text-[11px] text-neutral-400">
        <Clock className="w-3.5 h-3.5 text-purple-400" />
        <span>{lang === 'ar' ? 'الأوقات اللي بتتحسب غير معتادة:' : 'Hours counted as unusual:'}</span>
        <select
          data-testid="unusual-band-from"
          value={band.from}
          onChange={(e) => setBandHours({ ...band, from: Number(e.target.value) })}
          className="rounded-lg border border-white/10 bg-neutral-900 px-1.5 py-0.5 text-[11px] text-white"
        >
          {Array.from({ length: 24 }, (_, hour) => (
            <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>
          ))}
        </select>
        <span>{lang === 'ar' ? 'لحد' : 'to'}</span>
        <select
          data-testid="unusual-band-to"
          value={band.to}
          onChange={(e) => setBandHours({ ...band, to: Number(e.target.value) })}
          className="rounded-lg border border-white/10 bg-neutral-900 px-1.5 py-0.5 text-[11px] text-white"
        >
          {Array.from({ length: 25 }, (_, hour) => (
            <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>
          ))}
        </select>
        <span className="text-neutral-500">
          {lang === 'ar'
            ? 'دخول في الباند دي بيتعرض كملاحظة، ومش بيتحسب تهديد لو العنوان معروف'
            : 'A sign-in in this band is a note, and is not a threat when the address is recognised'}
        </span>
      </div>

      {/* PATTERN INTELLIGENCE ALERTS (AUTOMATIC DETECTION) */}
      {(patternAnalysis.suspiciousIps.length > 0 || patternAnalysis.targetedUsers.length > 0) && (
        <div className={`p-4 rounded-2xl border space-y-3 shadow-lg ${
          stats.threatLevel === 'HIGH'
            ? 'bg-gradient-to-r from-rose-950/40 via-amber-950/30 to-purple-950/40 border-rose-500/30'
            : stats.threatLevel === 'ELEVATED'
              ? 'bg-amber-950/20 border-amber-500/25'
              : 'bg-neutral-950/70 border-white/10'
        }`}>
          <div className={`flex items-center gap-2 font-bold text-sm ${
            stats.threatLevel === 'HIGH' ? 'text-rose-300' : stats.threatLevel === 'ELEVATED' ? 'text-amber-300' : 'text-neutral-300'
          }`}>
            <AlertTriangle className={`w-4 h-4 ${
              stats.threatLevel === 'HIGH' ? 'text-rose-400' : stats.threatLevel === 'ELEVATED' ? 'text-amber-400' : 'text-neutral-500'
            }`} />
            {/* One truth per page: this card only calls it suspicious when the status card
                above has already stopped reassuring him. */}
            <span>
              {stats.threatLevel === 'HIGH'
                ? t('sec.patternAlert')
                : stats.threatLevel === 'ELEVATED'
                  ? (lang === 'ar' ? 'محاولات دخول فاشلة متكررة على حسابين' : 'Repeated failed sign-ins on two accounts')
                  : (lang === 'ar' ? 'أكثر الحسابات عليها محاولات فاشلة' : 'Accounts with the most failed attempts')}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {patternAnalysis.suspiciousIps.map((item, idx) => (
              <div key={`suspicious-ip-${item.ip}-${idx}`} className="p-3 bg-black/40 border border-rose-500/20 rounded-xl space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-rose-300 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-rose-400" />
                    {/* A row written before the origin fix holds the site's own hostname where
                        an address belongs. It is one incident either way, so it is grouped and
                        counted exactly as before, but the value is never printed as an IP. */}
                    {isAddressValue(item.ip)
                      ? <>IP: {item.ip}</>
                      : <span title={item.ip}>{t('sec.unknownOrigin')}</span>}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-mono font-bold">
                    {item.incidents} {t('sec.logEntries')}
                  </span>
                </div>
                <p className="text-neutral-400 text-[11px]">
                  {t('sec.targetedUsers')} <strong className="text-white font-mono">{item.usersTargeted.join(', ')}</strong>
                </p>
                {item.lockouts > 0 && (
                  <p className="text-rose-400 text-[10px] font-mono flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Triggered {item.lockouts} account cooldown lockout(s)
                  </p>
                )}
              </div>
            ))}

            {patternAnalysis.targetedUsers.map((u, idx) => (
              <div key={`targeted-user-${u.username}-${idx}`} className="p-3 bg-black/40 border border-amber-500/20 rounded-xl space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-amber-300 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-amber-400" />
                    {lang === 'ar' ? 'الحساب' : 'Account'} <bdi>{u.username}</bdi>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-mono font-bold">
                    {u.failedCount} {t('sec.failedLogins')}
                  </span>
                </div>
                <p className="text-neutral-400 text-[11px]">
                  {t('sec.multiReject')}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FILTER BUTTONS & SEARCH BAR */}
      <div className="flex flex-col gap-2">
        {/* Category Pills */}
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <button
            onClick={() => setSelectedFilter('all')}
            className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              selectedFilter === 'all' 
                ? 'bg-white text-black shadow-sm' 
                : 'bg-white/5 text-neutral-400 hover:text-white hover:bg-white/10'
            }`}
          >
            {t('sec.allEvents')} ({stats.total})
          </button>

          <button
            onClick={() => setSelectedFilter('critical')}
            className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              selectedFilter === 'critical' 
                ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/30' 
                : 'bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
            }`}
          >
            <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3" /><bdi>{t('sec.lockouts')} ({stats.lockouts})</bdi></span>
          </button>

          <button
            onClick={() => setSelectedFilter('warning')}
            className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              selectedFilter === 'warning' 
                ? 'bg-amber-600 text-white shadow-sm shadow-amber-600/30' 
                : 'bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
            }`}
          >
            <span className="inline-flex items-center gap-1"><AlertTriangle className="w-3 h-3" /><bdi>{t('sec.failedLogins')} ({stats.failedLogins})</bdi></span>
          </button>

          <button
            onClick={() => setSelectedFilter('unusual_time')}
            className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              selectedFilter === 'unusual_time' 
                ? 'bg-purple-600 text-white shadow-sm shadow-purple-600/30' 
                : 'bg-purple-500/10 text-purple-300 hover:bg-purple-500/20'
            }`}
          >
            <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /><bdi>{t('sec.unusualHours')} ({stats.unusualTimes})</bdi></span>
          </button>

          <button
            onClick={() => setSelectedFilter('tamper')}
            className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              selectedFilter === 'tamper' 
                ? 'bg-cyan-600 text-white shadow-sm shadow-cyan-600/30' 
                : 'bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
            }`}
          >
            <span className="inline-flex items-center gap-1"><Terminal className="w-3 h-3" /><bdi>{t('sec.tamperAttempts')} ({stats.tampers})</bdi></span>
          </button>

          {stats.simulatedCount > 0 && (
            <button
              onClick={() => setSelectedFilter('test')}
              className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                selectedFilter === 'test'
                  ? 'bg-neutral-600 text-white'
                  : 'bg-white/5 text-neutral-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <bdi>{t('sec.testRows')} ({stats.simulatedCount})</bdi>
            </button>
          )}

          <button
            onClick={() => setSelectedFilter('two_factor')}
            className={`shrink-0 inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              selectedFilter === 'two_factor' 
                ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30' 
                : 'bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20'
            }`}
          >
            <span className="inline-flex items-center gap-1"><ShieldCheck className="w-3 h-3" /><bdi>{t('sec.twoFactor')} ({stats.twoFactorEvents})</bdi></span>
          </button>
        </div>

        {/* Search Input */}
        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('sec.searchPlaceholder')}
            className="w-full bg-neutral-950/80 border border-white/10 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500/60 transition-all font-mono placeholder:text-neutral-500"
          />
        </div>
      </div>

      {/* INCIDENTS TABLE / LIST */}
      <div className="bg-neutral-950/70 border border-white/10 rounded-2xl overflow-hidden shadow-lg">
        {filteredEvents.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-emerald-400 mx-auto" />
            <h4 className="text-sm font-semibold text-white">{t('sec.noIncidents')}</h4>
            <p className="text-xs text-neutral-400 font-mono max-w-md mx-auto">
              {searchQuery ? t('sec.noMatch') : t('sec.allNormal')}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {filteredEvents.map((event, idx) => {
              const isSelected = selectedLog?.log.id === event.log.id;

              return (
                <div
                  key={`sec-event-${event.log.id || 'log'}-${idx}`}
                  onClick={() => setSelectedLog(isSelected ? null : event)}
                  data-simulated={event.simulated ? 'true' : 'false'}
                  className={`p-4 transition-all cursor-pointer hover:bg-white/[0.03] ${
                    isSelected ? 'bg-indigo-950/20 border-l-4 border-indigo-500' : ''
                  } ${event.simulated ? 'opacity-70 border-dashed border-s border-white/10' : ''}`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    {/* Left info */}
                    <div className="flex items-start gap-3">
                      <div className={`p-2 rounded-xl shrink-0 mt-0.5 ${
                        event.severity === 'critical'
                          ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                          : event.severity === 'warning'
                          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                          : event.severity === 'suspicious'
                          ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                          : 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30'
                      }`}>
                        {event.severity === 'critical' ? (
                          <AlertTriangle className="w-4 h-4" />
                        ) : event.category === 'unusual_time' ? (
                          <Clock className="w-4 h-4" />
                        ) : event.category === 'tamper' ? (
                          <Terminal className="w-4 h-4" />
                        ) : (
                          <ShieldAlert className="w-4 h-4" />
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider ${
                            event.severity === 'critical'
                              ? 'bg-rose-500/20 text-rose-300'
                              : event.severity === 'warning'
                              ? 'bg-amber-500/20 text-amber-300'
                              : event.severity === 'suspicious'
                              ? 'bg-purple-500/20 text-purple-300'
                              : 'bg-indigo-500/20 text-indigo-300'
                          }`}>
                            {t(`sec.severity.${event.severity}`)}
                          </span>

                          {event.simulated && (
                            <span
                              data-testid="security-simulated-badge"
                              className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-neutral-800 text-neutral-300 border border-white/20"
                            >
                              {t('sec.simulatedRow')} · {t('sec.simulatedNote')}
                            </span>
                          )}

                          <span className="text-white text-xs font-semibold font-mono">
                            {t('sec.user')} <strong className="text-indigo-300">{event.log.username}</strong>
                          </span>

                          <span className="text-neutral-400 text-xs font-mono flex items-center gap-1">
                            <Globe className="w-3 h-3 text-neutral-500" />
                            {!event.extractedIp
                              ? t('sec.noAddress')
                              : event.hasAddress
                              ? event.extractedIp
                              : t('sec.unknownOrigin')}
                          </span>

                          {event.isUnusualTime && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {t('sec.offHoursBadge')} ({event.timeStr})
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-neutral-300 font-mono leading-relaxed">
                          {detailsText(event.log.action, event.log.details, lang)}
                        </p>
                      </div>
                    </div>

                    {/* Right timestamp */}
                    <div className="sm:text-right shrink-0">
                      <div className="text-[11px] text-neutral-400 font-mono">
                        {event.timeStr}
                      </div>
                      <div className="text-[10px] text-neutral-500 font-mono">
                        {event.dateStr}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Forensic Detail Box */}
                  <AnimatePresence>
                    {isSelected && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="mt-3 pt-3 border-t border-white/5 space-y-2 text-xs font-mono"
                      >
                        <div className="p-3 bg-black/60 rounded-xl border border-white/10 space-y-1.5 text-neutral-300">
                          <div className="text-indigo-300 font-bold flex items-center gap-1.5">
                            <Terminal className="w-3.5 h-3.5" />
                            <span>{t('sec.forensic')}</span>
                          </div>
                          <div><strong>{t('sec.eventId')}</strong> {event.log.id}</div>
                          <div><strong>{t('sec.actionCode')}</strong> {event.log.action}</div>
                          <div><strong>{t('sec.timestampIso')}</strong> {event.log.timestamp}</div>
                          <div>
                            <strong>{t('sec.ip')}</strong>{' '}
                            {event.extractedIp
                              ? event.hasAddress
                                ? event.extractedIp
                                : `${event.extractedIp} (${t('sec.unknownOrigin')})`
                              : t('sec.noAddress')}
                          </div>
                          <div><strong>{t('sec.cairoTime')}</strong> {event.timeStr} (Hour: {event.timeHour}:00)</div>
                          <div><strong>{t('sec.severity')}</strong> {event.severity.toUpperCase()}</div>
                          <div className="pt-1 text-[11px] text-neutral-400">
                            <strong>{t('sec.remediation')}</strong> {
                              event.category === 'lockout'
                                ? t('sec.remLockout')
                                : event.category === 'tamper'
                                ? t('sec.remTamper')
                                : event.category === 'failed_login'
                                ? t('sec.remFailedLogin')
                                : t('sec.remAccess')
                            }
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  )}
</div>

  );
};
