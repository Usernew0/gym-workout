import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ShieldCheck, ShieldAlert, QrCode, Copy, Check, Download, 
  RefreshCw, KeyRound, AlertTriangle, X, CheckCircle2, Lock, ArrowRight
} from 'lucide-react';
import QRCode from 'qrcode';
import { useLang } from '../lib/lang';
import { 
  generateTOTPSecret, 
  generateKeyUri, 
  generateBackupCodes, 
  formatSecretForDisplay, 
  verifyTOTP 
} from '../lib/totp';

interface TwoFactorSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  username: string;
  isAlreadyEnabled?: boolean;
  currentSecret?: string;
  currentBackupCodes?: string[];
  /**
   * How many recovery codes are left when the codes themselves are not on this device
   * (they live in the server-side secret store, not on the account document).
   */
  remainingBackupCodes?: number;
  onSave2FA: (secret: string, backupCodes: string[], code?: string) => Promise<void>;
  onDisable2FA: () => Promise<void>;
}

export const TwoFactorSetupModal: React.FC<TwoFactorSetupModalProps> = ({
  isOpen,
  onClose,
  username,
  isAlreadyEnabled = false,
  currentSecret = '',
  currentBackupCodes = [],
  remainingBackupCodes,
  onSave2FA,
  onDisable2FA
}) => {
  const { t } = useLang();
  const [step, setStep] = useState<'overview' | 'enroll' | 'backup_codes' | 'disable_confirm'>('overview');
  const [secret, setSecret] = useState<string>('');
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [testCode, setTestCode] = useState<string>('');
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Initialize secret and backup codes when modal opens or step changes
  useEffect(() => {
    if (!isOpen) return;

    if (isAlreadyEnabled) {
      setStep('overview');
      setSecret(currentSecret);
      setBackupCodes(currentBackupCodes);
    } else {
      startNewEnrollment();
    }
  }, [isOpen, isAlreadyEnabled]);

  const startNewEnrollment = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setTestCode('');
    const newSecret = generateTOTPSecret(20);
    const newCodes = generateBackupCodes(6);
    setSecret(newSecret);
    setBackupCodes(newCodes);

    const otpauthUri = generateKeyUri(username || 'User', 'Gym Workout', newSecret);
    try {
      const qrUrl = await QRCode.toDataURL(otpauthUri, {
        width: 240,
        margin: 2,
        color: {
          dark: '#0a0a0a',
          light: '#ffffff'
        }
      });
      setQrCodeDataUrl(qrUrl);
      setStep('enroll');
    } catch (err) {
      setErrorMsg(t('tfa.errQr'));
    }
  };

  const handleCopySecret = () => {
    navigator.clipboard.writeText(secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2500);
  };

  const handleCopyCodes = () => {
    const text = `Gym Workout — 2FA Emergency Backup Recovery Codes for ${username}:\n\n` +
      backupCodes.map((code, idx) => `${idx + 1}. ${code}`).join('\n') +
      `\n\nGenerated on: ${new Date().toISOString()}\nNote: Each code can only be used once.`;
    navigator.clipboard.writeText(text);
    setCopiedCodes(true);
    setTimeout(() => setCopiedCodes(false), 2500);
  };

  const handleDownloadCodes = () => {
    const text = `Gym Workout — 2FA Emergency Backup Recovery Codes\n` +
      `====================================================\n` +
      `Account: ${username}\n` +
      `Generated: ${new Date().toLocaleString()}\n\n` +
      `Single-Use Emergency Recovery Codes:\n` +
      backupCodes.map((code, idx) => `  [${idx + 1}]  ${code}`).join('\n') +
      `\n\nSECURITY WARNING:\n` +
      `- Keep these codes in a safe, secure place (e.g. password manager).\n` +
      `- Each code can only be used once to log in if you lose your phone.\n` +
      `- Once consumed, a backup code is permanently burned.\n`;

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GymWorkout_2FA_Backup_Codes_${username.toLowerCase().replace(/\s+/g, '_')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleVerifyAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!testCode.trim()) {
      setErrorMsg(t('tfa.errEnterCode'));
      return;
    }

    setIsSaving(true);
    try {
      const verifyResult = await verifyTOTP(testCode.trim(), secret, 1);
      if (!verifyResult.valid) {
        setErrorMsg(t('tfa.errInvalidCode'));
        setIsSaving(false);
        return;
      }

      await onSave2FA(secret, backupCodes, testCode.trim());
      setSuccessMsg(t('tfa.okEnabled'));
      setStep('backup_codes');
    } catch (err) {
      setErrorMsg(t('tfa.errSave'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisableConfirm = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onDisable2FA();
      onClose();
    } catch (err) {
      setErrorMsg(t('tfa.errDisable'));
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="w-full max-w-lg bg-neutral-900 border border-white/15 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-6 relative max-h-[92vh] flex flex-col my-auto"
      >
        {/* MODAL HEADER */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-500/15 border border-indigo-500/30 rounded-2xl text-indigo-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-serif font-bold text-white">
                {t('tfa.setupTitle')}
              </h3>
              <p className="text-[11px] text-neutral-400 font-mono">
                {t('tfa.protectionFor')} <strong className="text-rose-300">{username}</strong>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 text-neutral-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ERROR / SUCCESS ALERTS */}
        {errorMsg && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="space-y-5 overflow-y-auto flex-1 pr-1">
          {/* STEP: OVERVIEW (When already enabled) */}
          {step === 'overview' && isAlreadyEnabled && (
            <div className="space-y-4">
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/25 rounded-2xl flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-emerald-200">{t('tfa.active')}</h4>
                  <p className="text-[11px] text-emerald-300/80 leading-relaxed">
                    {t('tfa.activeDesc')}
                  </p>
                </div>
              </div>

              {/* BACKUP CODES SUMMARY */}
              <div className="p-4 bg-neutral-950/60 border border-white/10 rounded-2xl space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-neutral-300">{t('tfa.remainingCodes')}</span>
                  <span className="font-mono font-bold text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded">
                    {remainingBackupCodes ?? currentBackupCodes.length} available
                  </span>
                </div>
                {currentBackupCodes.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-xs text-neutral-300">
                    {currentBackupCodes.map((c, i) => (
                      <div key={`curr-backup-${c}-${i}`} className="p-1.5 bg-white/5 rounded-lg border border-white/5 text-center">
                        {c}
                      </div>
                    ))}
                  </div>
                ) : (remainingBackupCodes ?? 0) > 0 ? (
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    {t('tfa.codesStoredServer')}
                  </p>
                ) : (
                  <p className="text-xs text-rose-300 font-mono">
                    {t('tfa.allConsumed')}
                  </p>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                <button
                  type="button"
                  onClick={startNewEnrollment}
                  className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('tfa.reconfigure')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep('disable_confirm')}
                  className="py-2.5 px-4 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-500/30 text-rose-300 font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{t('tfa.disable')}</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP: ENROLL (Scan QR & Verify) */}
          {step === 'enroll' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wider font-mono block">
                  {t('tfa.step1')}
                </span>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {t('tfa.step1Desc')}
                </p>
              </div>

              {/* QR CODE CARD */}
              <div className="flex flex-col items-center justify-center p-4 bg-white rounded-2xl shadow-xl w-fit mx-auto border-4 border-indigo-500/20">
                {qrCodeDataUrl ? (
                  <img src={qrCodeDataUrl} alt={t('tfa.qrAlt')} className="w-48 h-48 block" />
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-neutral-400 font-mono text-xs">
                    {t('tfa.generatingQr')}
                  </div>
                )}
              </div>

              {/* MANUAL SECRET KEY */}
              <div className="space-y-1.5 p-3.5 bg-neutral-950/80 border border-white/10 rounded-2xl">
                <div className="flex items-center justify-between text-[11px] text-neutral-400">
                  <span>{t('tfa.cantScan')}</span>
                  <button
                    type="button"
                    onClick={handleCopySecret}
                    className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer font-mono"
                  >
                    {copiedSecret ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="font-mono text-xs font-bold text-indigo-200 tracking-wider break-all select-all">
                  {formatSecretForDisplay(secret)}
                </div>
              </div>

              {/* STEP 2: TEST VERIFICATION */}
              <form onSubmit={handleVerifyAndSave} className="space-y-3 pt-2 border-t border-white/10">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-indigo-300 uppercase tracking-wider font-mono block">
                    {t('tfa.step2')}
                  </label>
                  <p className="text-xs text-neutral-400">
                    {t('tfa.step2Desc')}
                  </p>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={testCode}
                    onChange={(e) => setTestCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="flex-1 bg-neutral-950/80 border border-white/15 rounded-xl px-4 py-2.5 text-center font-mono text-lg font-bold text-white tracking-widest focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    disabled={isSaving}
                  />
                  <button
                    type="submit"
                    disabled={testCode.length !== 6 || isSaving}
                    className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-rose-600 hover:opacity-95 text-white font-semibold text-xs rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow disabled:opacity-40"
                  >
                    {isSaving ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{t('tfa.activate')}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* STEP: BACKUP CODES DISPLAY */}
          {step === 'backup_codes' && (
            <div className="space-y-4">
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/25 rounded-2xl text-xs text-amber-300 space-y-1">
                <strong className="block font-bold">{t('tfa.saveCodes')}</strong>
                <p className="text-[11px] text-amber-200/80 leading-relaxed">
                  {t('tfa.saveCodesDesc')}
                </p>
              </div>

              <div className="p-4 bg-neutral-950/90 border border-white/10 rounded-2xl">
                <div className="grid grid-cols-2 gap-2 font-mono text-xs text-neutral-200">
                  {backupCodes.map((code, idx) => (
                    <div key={`setup-backup-${code}-${idx}`} className="p-2 bg-white/5 rounded-lg border border-white/5 text-center font-bold tracking-widest">
                      {code}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCodes}
                  className="flex-1 py-2.5 px-3 bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold rounded-xl border border-white/10 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedCodes ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCodes ? 'Copied Codes' : 'Copy Codes'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCodes}
                  className="flex-1 py-2.5 px-3 bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/40 text-indigo-200 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-300" />
                  <span>{t('tfa.downloadTxt')}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('tfa.savedCodes')}</span>
              </button>
            </div>
          )}

          {/* STEP: DISABLE CONFIRM */}
          {step === 'disable_confirm' && (
            <div className="space-y-4">
              <div className="p-4 bg-rose-500/10 border border-rose-500/25 rounded-2xl text-xs text-rose-300 space-y-1">
                <strong className="block font-bold">{t('tfa.disableTitle')}</strong>
                <p className="text-[11px] text-rose-200/80 leading-relaxed">
                  {t('tfa.disableDesc')}
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep('overview')}
                  className="flex-1 py-2.5 px-3 bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  {t('tfa.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleDisableConfirm}
                  disabled={isSaving}
                  className="flex-1 py-2.5 px-3 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isSaving ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <span>{t('tfa.confirmDisable')}</span>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
