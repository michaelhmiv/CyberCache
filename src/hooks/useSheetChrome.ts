/**
 * useSheetChrome — modal behavior for the sheet system (MWG fix
 * batch PR 2, item 9; guides `platform-controls-dismiss-dialog`,
 * `light-dismiss-a-dialog`, `prevent-page-scroll-under-modal-dialog`).
 *
 * PickerSheet and the bespoke overlays that hand-roll the same
 * chrome (ContextualPickerSheet, BossSelectModal, GearHub's filter /
 * compare sheets) already had backdrop light-dismiss and a visible
 * close button, but none of the platform-dismiss behaviors: Esc did
 * nothing, keyboard focus could tab into the page behind the sheet,
 * focus was never returned to the control that opened the sheet, and
 * nothing locked page scroll while a sheet was open (PR 1 added
 * `overscroll-behavior: contain` on the nested scrollers themselves;
 * this hook adds the document-level lock on top).
 *
 * Behavior while `active`:
 * - Escape closes (via the caller's onClose) — only for the TOPMOST
 *   active sheet, so one Esc never closes a whole stack of sheets.
 * - Tab / Shift+Tab cycle inside the sheet container (focus trap),
 *   again topmost-only.
 * - Focus moves into the sheet on open (the container itself, so no
 *   control paints a focus ring for pointer users) unless focus is
 *   already inside it (an autoFocus input keeps its focus), and is
 *   restored to the opening control on close/unmount.
 * - Document scroll is locked (body + documentElement overflow),
 *   refcounted across nested sheets, restored when the last sheet
 *   closes.
 *
 * Visuals are untouched: the hook sets no classes and changes no
 * layout — the only DOM writes are the container's tabindex (set to
 * -1 imperatively when it has none, so it can receive programmatic
 * focus) and the document overflow lock.
 */
import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Stack of active sheet instances; the last entry owns the keys. */
const sheetStack: object[] = [];

/** Refcounted document scroll lock (nested sheets share one lock). */
let scrollLockCount = 0;
let savedBodyOverflow: string | null = null;
let savedDocumentOverflow: string | null = null;

function acquireScrollLock(): void {
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    savedDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
  }
  scrollLockCount += 1;
}

function releaseScrollLock(): void {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow ?? '';
    document.documentElement.style.overflow = savedDocumentOverflow ?? '';
    savedBodyOverflow = null;
    savedDocumentOverflow = null;
  }
}

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

export function useSheetChrome(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  onClose: () => void,
): void {
  const instanceRef = useRef<object | null>(null);
  if (instanceRef.current === null) instanceRef.current = {};
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!active) return;
    const instance = instanceRef.current as object;
    const container = containerRef.current;
    sheetStack.push(instance);
    acquireScrollLock();

    // Record the opener BEFORE moving focus, and move focus into the
    // sheet unless it is already inside (autoFocus inputs win).
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (container && !(opener && container.contains(opener))) {
      if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
      container.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (sheetStack[sheetStack.length - 1] !== instance) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = containerRef.current;
      if (!panel) return;
      const focusables = focusableElements(panel);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement as HTMLElement | null;
      const insideList = current !== null && focusables.includes(current);
      if (event.shiftKey) {
        if (!insideList || current === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!insideList || current === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const idx = sheetStack.indexOf(instance);
      if (idx >= 0) sheetStack.splice(idx, 1);
      releaseScrollLock();
      // Return focus to the control that opened the sheet, when it
      // is still in the document (it may have unmounted with a tab
      // switch — then focus simply stays where it is).
      if (opener && opener.isConnected) opener.focus();
    };
  }, [active, containerRef]);
}
