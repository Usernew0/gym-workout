/**
 * One dialog for every admin action that writes.
 *
 * The panel used to edit in place: a package was a wall of switches, a member's
 * assignment was a row that grew under the table. A change that writes is now a
 * decision with a beginning and an end, so it happens in a dialog with the subject in
 * its title and the buttons where the eye ends.
 *
 * Behaviour worth knowing: the backdrop and Escape close it, the page behind it cannot
 * scroll while it is open, and the first focusable control takes focus so a keyboard
 * user is inside the dialog rather than behind it. It renders into document.body, because
 * a dialog opened inside a section would otherwise paint under the sections below it.
 */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useLang } from '../../lib/lang';

export interface DialogProps {
  title: string;
  /** One line under the title naming the thing being changed. */
  subtitle?: string;
  onClose: () => void;
  /** The actions, usually Cancel plus the one that writes. */
  footer?: React.ReactNode;
  /** Wide dialogs are for the long editors, e.g. a whole package. */
  size?: 'md' | 'lg';
  children: React.ReactNode;
}

export const Dialog: React.FC<DialogProps> = ({ title, subtitle, onClose, footer, size = 'md', children }) => {
  const { lang } = useLang();
  const panel = useRef<HTMLDivElement | null>(null);
  /**
   * The close handler, read through a ref.
   *
   * It used to be the effect's dependency, and every caller passes an inline arrow, so the
   * effect re-ran on every render: each keystroke in a field re-focused the first control in
   * the dialog, which is the close button. The panel's settings form was unusable because of
   * it. The effect now runs once, when the dialog opens, and Escape still closes the current
   * handler because it reads it from here.
   */
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // The first field, not the first button: a dialog opens with the cursor where the work is.
    const first =
      panel.current?.querySelector<HTMLElement>('input, select, textarea') ||
      panel.current?.querySelector<HTMLElement>('button, [tabindex]:not([tabindex="-1"])');
    first?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overlay = (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <button
        type="button"
        aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm cursor-default"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="admin-dialog"
        className={`relative w-full ${size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-xl'} max-h-[92vh] sm:max-h-[86vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-white/10 bg-neutral-900 shadow-2xl`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white truncate">{title}</h2>
            {subtitle && <p className="text-[11px] text-neutral-400 truncate mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="shrink-0 p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>
        <div className="overflow-y-auto px-4 py-3 space-y-3">{children}</div>
        {footer && (
          <footer className="flex items-center justify-end rtl:justify-start gap-2 border-t border-white/10 px-4 py-3">{footer}</footer>
        )}
      </div>
    </div>
  );

  return typeof document === 'undefined' ? overlay : createPortal(overlay, document.body);
};

export default Dialog;
