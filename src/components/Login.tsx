import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { Heart, Lock, User, Sparkles, KeyRound, ShieldAlert, ShieldCheck, Dumbbell, Eye, EyeOff, Globe } from 'lucide-react';
import { UserAccount, AdminSetting } from '../types';
import { getClientIp, isUnusualAccessHour } from '../utils/crypto';
import { apiLogin, apiRequestPasswordReset, apiVerify2FA, LoginResponse } from '../lib/authClient';
import { logActivity } from '../lib/syncService';
import { TwoFactorAuthStep } from './TwoFactorAuthStep';
import { useLang } from '../lib/lang';
import { translateServerMessage } from '../lib/i18n';

interface LoginProps {
  onLoginSuccess: (username: string, session: LoginResponse) => void;
  userAccounts: UserAccount[];
  adminSettings: AdminSetting[];
  logoutMessage?: string | null;
}

interface TwoFactorPendingAccount {
  username: string;
  /** short-lived signed challenge from the server; contains no secret */
  challenge: string;
}

export const Login: React.FC<LoginProps> = ({ onLoginSuccess, userAccounts, adminSettings, logoutMessage }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [quoteIndex, setQuoteIndex] = useState(0);
  // Forgotten-password requests. Member accounts have no email on file, so this files a
  // request the gym owner resolves; it never says whether the username exists.
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotSending, setForgotSending] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);

  // 2FA pending state
  const [pending2FA, setPending2FA] = useState<TwoFactorPendingAccount | null>(null);

  // Anti-brute-force rate limiting state
  const [failedAttempts, setFailedAttempts] = useState<number>(() => {
    const stored = localStorage.getItem('love_login_failed_attempts');
    return stored ? parseInt(stored, 10) : 0;
  });
  const [lockoutUntil, setLockoutUntil] = useState<number>(() => {
    const stored = localStorage.getItem('love_login_lockout_until');
    return stored ? parseInt(stored, 10) : 0;
  });
  const [lockoutRemaining, setLockoutRemaining] = useState<number>(0);

  const loveQuotes = [
    "“The only bad workout is the one that didn’t happen.”",
    "“Discipline is choosing between what you want now and what you want most.”",
    "“Sweat is just fat crying. Show up and train.”",
    "“Strength doesn’t come from what you can do. It comes from overcoming what you couldn’t.”"
  ];

  const loveQuotesAr = [
    "التمرين السيئ الوحيد هو الذي لم تفعله.",
    "الالتزام إنك تختار بين اللي عايزه دلوقتي واللي عايزه أكتر.",
    "العرق مش تعب، ده شغل. انزل واتمرن.",
    "القوة مش بتيجي من اللي بتقدر تعمله، بتيجي من إنك تغلب اللي مش قدرت تعمله."
  ];

  const { t, lang, toggleLang } = useLang();

  useEffect(() => {
    const interval = setInterval(() => {
      setQuoteIndex((prev) => (prev + 1) % loveQuotes.length);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  // Update lockout countdown timer
  useEffect(() => {
    const checkLockout = () => {
      const now = Date.now();
      if (lockoutUntil > now) {
        setLockoutRemaining(Math.ceil((lockoutUntil - now) / 1000));
      } else {
        setLockoutRemaining(0);
      }
    };
    checkLockout();
    const interval = setInterval(checkLockout, 1000);
    return () => clearInterval(interval);
  }, [lockoutUntil]);

  const secDoc = adminSettings.find(s => s.id === 'securityConfig');
  const configuredMaxAttempts = Math.max(1, secDoc?.loginMaxAttempts ?? 5);
  const configuredLockoutSeconds = Math.max(5, secDoc?.loginLockoutSeconds ?? 60);

  const clearFailures = () => {
    setFailedAttempts(0);
    setLockoutUntil(0);
    localStorage.removeItem('love_login_failed_attempts');
    localStorage.removeItem('love_login_lockout_until');
  };

  /** Counts a rejected credential/code client-side (same lockout behaviour as before). Returns true when locked out. */
  const registerFailure = (who: string, action: string, detail: string, ip: string, timeLabel: string): boolean => {
    const nextFailed = failedAttempts + 1;
    setFailedAttempts(nextFailed);
    localStorage.setItem('love_login_failed_attempts', nextFailed.toString());

    if (nextFailed >= configuredMaxAttempts) {
      const lockoutTime = Date.now() + configuredLockoutSeconds * 1000;
      setLockoutUntil(lockoutTime);
      localStorage.setItem('love_login_lockout_until', lockoutTime.toString());
      logActivity(
        who || 'Unknown User',
        'security_lockout_triggered',
        `🚨 Account locked out for ${configuredLockoutSeconds}s after ${nextFailed} failed attempts. IP: ${ip} | ${timeLabel}`
      ).catch(() => {});
      return true;
    }
    logActivity(who || 'Unknown User', action, `${detail} (${nextFailed}/${configuredMaxAttempts}). IP: ${ip} | ${timeLabel}`).catch(() => {});
    return false;
  };

  const handleForgotRequest = async () => {
    const target = (forgotUsername.trim() || username.trim()).trim();
    if (!target) {
      setForgotError(t('login.errEnterUsername'));
      return;
    }
    setForgotSending(true);
    setForgotError(null);
    const res = await apiRequestPasswordReset(target);
    setForgotSending(false);
    if (res.success) setForgotSent(true);
    else setForgotError(translateServerMessage(lang, res.error || t('login.errSendRequest')));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (Date.now() < lockoutUntil) {
      setError(t('login.errLockedShort').replace('{s}', String(lockoutRemaining)));
      return;
    }
    if (!username.trim()) {
      setError(t('login.errUsernameRequired'));
      return;
    }
    if (!password) {
      setError(t('login.errPasswordRequired'));
      return;
    }

    setIsSubmitting(true);

    // The server checks the password (scrypt, with automatic upgrade of old hashes),
    // sends the security alerts, and issues the session token.
    const res = await apiLogin(username.trim(), password);
    const clientIp = await getClientIp();
    const unusualTime = isUnusualAccessHour();

    if (res.success && res.requires2FA && res.challenge) {
      setIsSubmitting(false);
      setPending2FA({ username: res.username || username.trim(), challenge: res.challenge });
      logActivity(
        res.username || username.trim(),
        'security_2fa_prompted',
        `Password verified. 2FA verification step prompted for "${res.username || username.trim()}". IP: ${clientIp}`
      ).catch(() => {});
      return;
    }

    if (res.success && res.token) {
      clearFailures();
      if (unusualTime.isUnusual) {
        logActivity(
          res.username || username.trim(),
          'security_unusual_time_login',
          `Login detected during unusual off-hours (${unusualTime.label}) from IP: ${clientIp}`
        ).catch(() => {});
      }
      onLoginSuccess(res.username || username.trim(), res);
      return;
    }

    // Server or network problem (not a wrong password): do not count it as a failed attempt.
    if (res.status !== 401 && res.status !== 400) {
      setError(translateServerMessage(lang, res.error || t('login.errUnavailable')));
      setIsSubmitting(false);
      return;
    }

    const locked = registerFailure(username.trim(), 'security_failed_login', 'Failed login password attempt', clientIp, unusualTime.label);
    if (locked) {
      setError(t('login.errLockedLong').replace('{s}', String(configuredLockoutSeconds)));
    } else {
      setError(t('login.errBadCredentials').replace('{n}', String(Math.max(0, configuredMaxAttempts - (failedAttempts + 1)))));
    }
    setIsSubmitting(false);
  };

  const verifySecondFactor = async (
    code: string,
    kind: 'totp' | 'backup'
  ): Promise<{ success: boolean; message?: string }> => {
    if (!pending2FA) return { success: false, message: t('login.errNo2fa') };
    const clientIp = await getClientIp();
    const unusualTime = isUnusualAccessHour();

    const res = await apiVerify2FA(pending2FA.challenge, code, kind);
    if (res.success && res.token) {
      clearFailures();
      const userToLogin = pending2FA.username;
      await logActivity(
        userToLogin,
        kind === 'backup' ? 'security_backup_code_used' : 'security_2fa_success',
        kind === 'backup'
          ? `🚨 Emergency single-use backup recovery code was used for "${userToLogin}". IP: ${clientIp} | ${unusualTime.label}`
          : `🔐 Two-factor authentication (TOTP) successful for "${userToLogin}". IP: ${clientIp} | ${unusualTime.label}`
      ).catch(() => {});
      setPending2FA(null);
      onLoginSuccess(userToLogin, res);
      return { success: true };
    }

    if (res.status !== 401 && res.status !== 400) {
      return { success: false, message: translateServerMessage(lang, res.error || t('login.errVerifyUnavailable')) };
    }
    if (/expired|sign in again/i.test(res.error || '')) {
      setPending2FA(null);
      setError(t('login.errVerifyExpired'));
      return { success: false, message: res.error };
    }

    const locked = registerFailure(
      pending2FA.username,
      'security_2fa_failed',
      kind === 'backup' ? '🚨 Failed recovery code attempt' : '🚨 Failed 2FA TOTP code attempt',
      clientIp,
      unusualTime.label
    );
    if (locked) {
      setPending2FA(null);
      setError(`Too many failed 2FA verification attempts. Locked out for ${configuredLockoutSeconds}s.`);
      return { success: false, message: `Account locked out for ${configuredLockoutSeconds} seconds.` };
    }
    const remaining = Math.max(0, configuredMaxAttempts - (failedAttempts + 1));
    return {
      success: false,
      message:
        kind === 'backup'
          ? `Invalid or already consumed emergency recovery code. (${remaining} attempts remaining)`
          : `Invalid 6-digit code. Please verify your authenticator app clock. (${remaining} attempts remaining)`,
    };
  };

  const handleVerifyTOTP = (code: string) => verifySecondFactor(code, 'totp');
  const handleVerifyBackupCode = (code: string) => verifySecondFactor(code, 'backup');

  return (
    <main
      id="login_container"
      className="min-h-screen min-h-[100dvh] w-full flex items-start sm:items-center justify-center bg-neutral-950 text-white relative px-4 py-6 overflow-x-hidden overflow-y-auto kb-safe-bottom"
    >
      
      {/* ATMOSPHERIC BACKGROUND BLOBS */}
      <div className="absolute top-[-200px] left-[-200px] w-[600px] h-[600px] bg-red-600/10 rounded-full blur-[150px] pointer-events-none z-0"></div>
      <div className="absolute bottom-[-200px] right-[-200px] w-[600px] h-[600px] bg-red-800/10 rounded-full blur-[150px] pointer-events-none z-0"></div>

      <div className="relative z-10 w-full max-w-md my-auto">
        
        {/* LOGO AND BRANDING */}
        <div className="text-center mb-8">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.5, type: "spring" }}
            className="inline-block p-4 bg-red-500/10 border border-red-500/20 rounded-2xl mb-4 text-red-500 shadow-xl shadow-red-950/20"
          >
            <Dumbbell className="w-10 h-10 text-red-500" />
          </motion.div>
          <motion.h1 
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.1, duration: 0.5 }}
            className="font-serif text-3xl font-extrabold tracking-tight text-white mb-2 bg-gradient-to-r from-white via-red-100 to-red-400 bg-clip-text text-transparent uppercase"
          >
            Gym Workout
          </motion.h1>
          <motion.p
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="text-xs text-red-200/60 font-mono tracking-widest uppercase"
          >
            {t('login.tagline')}
          </motion.p>
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.25, duration: 0.5 }}
            className="mt-3"
          >
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-xl border border-white/10 bg-white/5 text-xs font-semibold text-neutral-300 hover:border-red-500/40 hover:text-red-200 transition-colors cursor-pointer"
              aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
            >
              <Globe className="w-3.5 h-3.5" />
              {lang === 'ar' ? 'English' : 'العربية'}
            </button>
          </motion.div>
        </div>

        {/* LOGIN FORM / 2FA CARD */}
        <motion.div
          initial={{ y: 30, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.3, duration: 0.6 }}
          className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl rounded-3xl p-6 sm:p-8 shadow-2xl shadow-neutral-950/80 relative"
        >
          {/* Subtle sparkles decoration */}
          <div className="absolute top-4 end-4 text-red-500/30">
            <Sparkles className="w-5 h-5 animate-spin-slow" />
          </div>

          {pending2FA ? (
            /* TWO-FACTOR AUTHENTICATION STEP */
            <TwoFactorAuthStep
              username={pending2FA.username}
              onVerifyTOTP={handleVerifyTOTP}
              onVerifyBackupCode={handleVerifyBackupCode}
              onCancel={() => setPending2FA(null)}
              remainingAttempts={configuredMaxAttempts - failedAttempts}
            />
          ) : (
            /* STANDARD PASSWORD FORM */
            <form onSubmit={handleSubmit} className="space-y-6">

              {/* Logout/Security Warning Message */}
              {logoutMessage && !error && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-3.5 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-xs text-rose-300 text-center font-sans font-medium flex items-center justify-center gap-2"
                >
                  <Lock className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{logoutMessage}</span>
                </motion.div>
              )}
              
              {/* Username Input */}
              <div className="space-y-2">
                <label htmlFor="login-username" className="text-xs font-semibold text-red-200/80 tracking-wide uppercase block">
                  {t('login.username')}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-neutral-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    id="login-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="next"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-2xl ps-10 pe-4 py-3 text-white placeholder-neutral-500 focus:outline-none focus:border-red-500/60 focus:ring-2 focus:ring-red-500/20 transition-all font-sans"
                    placeholder={t('login.usernamePlaceholder')}
                    disabled={isSubmitting}
                  />
                </div>
              </div>

              {/* Password Input */}
              <div className="space-y-2">
                <label htmlFor="login-password" className="text-xs font-semibold text-red-200/80 tracking-wide uppercase block">
                  {t('login.password')}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-neutral-400">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="go"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-neutral-950/80 border border-white/10 rounded-2xl ps-10 pe-12 py-3 text-white placeholder-neutral-500 focus:outline-none focus:border-red-500/60 focus:ring-2 focus:ring-red-500/20 transition-all font-sans"
                    placeholder="••••••••"
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 end-0 px-3.5 flex items-center text-neutral-400 hover:text-red-300 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Error Message */}
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-300 text-center font-sans font-medium"
                >
                  {error}
                </motion.div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full relative group overflow-hidden bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400 text-white rounded-2xl py-3.5 px-4 font-semibold text-sm active:scale-[0.98] transition-all duration-200 shadow-lg shadow-red-950/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                ) : (
                  <>
                    <span>{t('login.submit')}</span>
                    <Dumbbell className="w-4 h-4" />
                  </>
                )}
              </button>

              {/* Forgotten password */}
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => { setForgotOpen(v => !v); setForgotError(null); }}
                  aria-expanded={forgotOpen}
                  className="min-h-11 px-3 text-xs text-neutral-400 hover:text-red-300 underline underline-offset-4 transition-colors"
                >
                  {t('login.forgot')}
                </button>
              </div>

              {forgotOpen && (
                <div className="rounded-xl border border-white/10 bg-neutral-950/60 p-3 space-y-2.5">
                  {forgotSent ? (
                    <p className="text-xs text-emerald-300 leading-relaxed">
                      {t('login.requestSent')}
                    </p>
                  ) : (
                    <>
                      <p className="text-xs text-neutral-400 leading-relaxed">
                        {t('login.forgotHelp')}
                      </p>
                      <input
                        type="text"
                        id="forgot-username"
                        name="forgot-username"
                        autoComplete="username"
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="send"
                        value={forgotUsername}
                        onChange={(e) => setForgotUsername(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleForgotRequest(); } }}
                        placeholder={t('login.forgotPlaceholder')}
                        aria-label={t('login.forgotAria')}
                        className="w-full min-h-11 px-3.5 rounded-xl bg-neutral-900 border border-white/15 focus:border-red-500/60 text-white text-sm outline-none placeholder:text-neutral-500"
                      />
                      {forgotError && <p className="text-xs text-red-300">{forgotError}</p>}
                      <button
                        type="button"
                        onClick={handleForgotRequest}
                        disabled={forgotSending}
                        className="w-full min-h-11 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-neutral-200 transition-colors disabled:opacity-50"
                      >
                        {forgotSending ? t('login.sending') : t('login.sendRequest')}
                      </button>
                    </>
                  )}
                </div>
              )}

            </form>
          )}
        </motion.div>

        {/* ROTATING MOTIVATION FOOTER */}
        <div className="mt-12 text-center h-12 flex items-center justify-center px-4">
          <motion.p
            key={`login-quote-${quoteIndex}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.5 }}
            className={`text-xs text-neutral-400 leading-relaxed max-w-sm ${lang === 'ar' ? 'not-italic font-sans leading-loose' : 'italic font-serif'}`}
          >
            {(lang === 'ar' ? loveQuotesAr : loveQuotes)[quoteIndex % loveQuotes.length]}
          </motion.p>
        </div>

      </div>
    </main>
  );
};
