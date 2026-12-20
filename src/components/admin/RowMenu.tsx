/**
 * One ⋮ per row on a phone, opening everything that row can do.
 *
 * A member row can carry eight actions and a package row four; on a 390-wide screen they
 * were a strip of icons that ran off the card. This is the same list behind one button.
 *
 * The menu is rendered into `document.body` with fixed positioning: a table container
 * that scrolls would clip an absolutely positioned menu, and the last row's menu would be
 * cut off exactly where it is needed. It closes on an outside tap, on Escape, and when a
 * choice is made, and it hands focus back to the button it came from.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import type { EntitlementsLang } from './EntitlementPackagesPanel';

export interface RowMenuAction {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  /** `danger` is red: it deletes, stops or otherwise cannot be undone. */
  tone?: 'default' | 'danger' | 'success';
  disabled?: boolean;
}

const TONE: Record<'default' | 'danger' | 'success', string> = {
  default: 'text-neutral-200 hover:bg-white/10',
  danger: 'text-rose-200 hover:bg-rose-500/15',
  success: 'text-emerald-200 hover:bg-emerald-500/15',
};

export const RowMenu: React.FC<{
  actions: RowMenuAction[];
  lang: EntitlementsLang;
  testId?: string;
}> = ({ actions, lang, testId }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 200 });
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  // Place the menu under the button, and flip it above when there is no room below.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const width = 208;
    const height = Math.min(320, actions.length * 38 + 12);
    const below = window.innerHeight - rect.bottom;
    const top = below < height + 12 ? Math.max(8, rect.top - height - 6) : rect.bottom + 6;
    // Keep it inside the viewport on both sides, in either direction.
    const rtl = lang === 'ar';
    const left = Math.min(Math.max(8, rtl ? rect.left : rect.right - width), window.innerWidth - width - 8);
    setPos({ top, left, width });
  }, [open, actions.length, lang]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, close]);

  // Focus the first choice so a keyboard can walk the list without a mouse.
  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    first?.focus();
  }, [open]);

  const onListKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') || []
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        data-testid={testId}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={lang === 'ar' ? 'إجراءات الصف' : 'Row actions'}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-neutral-300 hover:text-white hover:bg-white/10 cursor-pointer"
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-testid={testId ? `${testId}-menu` : undefined}
            onKeyDown={onListKeyDown}
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }}
            className="z-[70] rounded-xl border border-white/15 bg-neutral-900 p-1 shadow-2xl shadow-black/60"
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
          >
            {actions.map((action) => (
              <button
                key={action.key}
                type="button"
                role="menuitem"
                disabled={action.disabled}
                data-testid={testId ? `${testId}-item-${action.key}` : undefined}
                onClick={(event) => {
                  event.stopPropagation();
                  close(false);
                  action.onSelect();
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-[12px] font-semibold disabled:opacity-40 cursor-pointer ${TONE[action.tone || 'default']}`}
              >
                {action.icon}
                <span className="flex-1">{action.label}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};

export default RowMenu;
