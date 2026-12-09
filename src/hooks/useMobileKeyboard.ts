import { useEffect } from 'react';

/**
 * Keeps the field you are typing in visible when a phone keyboard opens.
 *
 * A phone keyboard does not resize the page on iOS Safari: it only shrinks the
 * *visual* viewport. The field that was tapped stays where it was in the layout,
 * so it ends up behind the keyboard, and a screen that scrolls inside its own
 * container (`overflow-y-auto`) never moves to bring it back.
 *
 * This hook does two things, and nothing else:
 *
 *  1. Publishes the keyboard height as `--kb-inset` on <html>, so a screen can
 *     shorten itself by exactly that much (the app shell uses it, and the login
 *     page reserves it as bottom padding so the page can scroll).
 *  2. Scrolls the focused field into the part of the screen that is still
 *     visible, keeping clear of the sticky header and the bottom nav.
 *
 * It only ever scrolls. The browser's own scrolling, pinch-zoom and momentum are
 * left alone, and nothing is covered by an overlay.
 *
 * Android is handled partly by the browser itself (`interactive-widget=resizes-content`
 * in the viewport meta makes the layout viewport shrink with the keyboard, which
 * this hook then sees as a normal resize).
 */

/** Fields worth revealing. Taps on buttons, checkboxes and sliders open no keyboard. */
const FIELD_SELECTOR = [
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"])',
  'input:not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"])',
  'input:not([type="image"]):not([type="hidden"])',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[contenteditable=""]',
].join(', ');

/** Below this the change is a collapsing toolbar or a pinch, not a keyboard. */
const KEYBOARD_MIN_INSET = 120;
/** Breathing room between the field and the keyboard / header. */
const EDGE_MARGIN = 14;
/** Less room than this and there is nothing sensible to aim at. */
const MIN_USABLE_HEIGHT = 96;

function isField(el: Element | null): el is HTMLElement {
  return !!el && el instanceof HTMLElement && el.matches(FIELD_SELECTOR);
}

/** Height of the keyboard in CSS pixels, 0 when it is closed or unknown. */
export function readKeyboardInset(): number {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv) return 0;
  const raw = window.innerHeight - vv.height - vv.offsetTop;
  return raw >= KEYBOARD_MIN_INSET ? Math.round(raw) : 0;
}

/** The nearest ancestor that actually scrolls vertically, if any. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 2) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/**
 * How far a sticky header (edge "top") or a fixed bar (edge "bottom") reaches into
 * the visible region. Elements opt in with `data-kb-occluder="top" | "bottom"`, so
 * the hook never has to guess what is covering the field.
 *
 * `data-kb-occluder="bottom-keyboard"` counts only while the keyboard is open, for a
 * floating control that sits over the content once it has been lifted above the
 * keyboard but is out of the way when the keyboard is closed.
 */
function occluderOverlap(edge: 'top' | 'bottom', regionTop: number, regionBottom: number): number {
  const selectors = [`[data-kb-occluder="${edge}"]`];
  if (readKeyboardInset() > 0) selectors.push(`[data-kb-occluder="${edge}-keyboard"]`);
  let overlap = 0;
  document.querySelectorAll<HTMLElement>(selectors.join(', ')).forEach((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0 || rect.width <= 0) return;
    const reach = edge === 'top' ? rect.bottom - regionTop : regionBottom - rect.top;
    overlap = Math.max(overlap, Math.max(0, reach));
  });
  return overlap;
}

function scrollFocusedIntoView(behavior: ScrollBehavior, dy: number, dx: number) {
  if (Math.abs(dy) < 1 && Math.abs(dx) < 1) return;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return;
  const scroller = scrollParent(el);

  if (scroller) {
    const canMoveY = dy > 0
      ? scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1
      : scroller.scrollTop > 0;
    const canMoveX = dx > 0
      ? scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1
      : scroller.scrollLeft > 0;
    if (canMoveY || canMoveX) {
      scroller.scrollBy({ top: canMoveY ? dy : 0, left: canMoveX ? dx : 0, behavior });
      if (canMoveY) return;
    }
  }
  window.scrollBy({ top: dy, left: dx, behavior });
}

/** Scrolls the focused field into the visible region. Safe to call at any time. */
export function revealFocusedField(behavior: ScrollBehavior = 'smooth') {
  if (typeof window === 'undefined') return;
  const el = document.activeElement;
  if (!isField(el)) return;

  const vv = window.visualViewport;
  const viewTop = vv ? vv.offsetTop : 0;
  const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;

  // The field can only be seen inside both the visible viewport and its own
  // scroll container. Rects are measured, never assumed, so this reads the same
  // in Arabic (RTL) as in English.
  const scroller = scrollParent(el);
  const scrollerRect = scroller ? scroller.getBoundingClientRect() : null;
  const regionTop0 = Math.max(viewTop, scrollerRect ? scrollerRect.top : 0);
  const regionBottom0 = Math.min(viewBottom, scrollerRect ? scrollerRect.bottom : window.innerHeight);
  const regionTop = regionTop0 + occluderOverlap('top', regionTop0, regionBottom0);
  const regionBottom = regionBottom0 - occluderOverlap('bottom', regionTop0, regionBottom0);

  const safeTop = regionTop + EDGE_MARGIN;
  const safeBottom = regionBottom - EDGE_MARGIN;
  if (safeBottom - safeTop < MIN_USABLE_HEIGHT) return;

  const rect = el.getBoundingClientRect();
  let dy = 0;
  if (rect.bottom > safeBottom) dy = rect.bottom - safeBottom;
  else if (rect.top < safeTop) dy = rect.top - safeTop;

  // Horizontal only when the field is actually cut off (long labels, RTL mirrors).
  const viewLeft = vv ? vv.offsetLeft : 0;
  const viewRight = vv ? vv.offsetLeft + vv.width : window.innerWidth;
  let dx = 0;
  if (rect.right > viewRight) dx = rect.right - viewRight + EDGE_MARGIN;
  else if (rect.left < viewLeft) dx = rect.left - viewLeft - EDGE_MARGIN;

  scrollFocusedIntoView(behavior, dy, dx);
}

export function useMobileKeyboard() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;
    const vv = window.visualViewport;

    let frame = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let insetTimer: ReturnType<typeof setTimeout> | null = null;

    const applyInset = () => {
      const inset = isField(document.activeElement) ? readKeyboardInset() : 0;
      if (inset > 0) root.style.setProperty('--kb-inset', `${inset}px`);
      else root.style.removeProperty('--kb-inset');
      return inset;
    };

    /** Runs now and once more after the keyboard has finished sliding in. */
    const revealSoon = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => revealFocusedField('smooth'));
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => revealFocusedField('smooth'), 320);
    };

    const onFocusIn = (event: FocusEvent) => {
      if (!isField(event.target as Element | null)) return;
      // Let the browser finish its own scroll-into-view first, then correct it.
      if (insetTimer) clearTimeout(insetTimer);
      insetTimer = setTimeout(applyInset, 60);
      revealSoon();
    };

    const onFocusOut = () => {
      if (insetTimer) clearTimeout(insetTimer);
      insetTimer = setTimeout(applyInset, 120);
    };

    const onViewportChange = () => {
      applyInset();
      if (!isField(document.activeElement)) return;
      revealSoon();
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    if (vv) {
      vv.addEventListener('resize', onViewportChange);
      vv.addEventListener('scroll', onViewportChange);
    }

    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('orientationchange', onViewportChange);
      if (vv) {
        vv.removeEventListener('resize', onViewportChange);
        vv.removeEventListener('scroll', onViewportChange);
      }
      if (frame) cancelAnimationFrame(frame);
      if (settleTimer) clearTimeout(settleTimer);
      if (insetTimer) clearTimeout(insetTimer);
      root.style.removeProperty('--kb-inset');
    };
  }, []);
}
