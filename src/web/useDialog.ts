import { useEffect, useRef, type RefObject } from "react";

/** Keep the latest callback without re-running effects when a parent passes a fresh inline closure. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/*
 * Return-focus target for the next dialog. Some openers cannot receive focus back: a search result
 * unmounts with its popover, an Alerts-list row with its panel, and MapLibre markers / canvas
 * features never take focus on click (MapLibre prevents it on mousedown). They name a stand-in here
 * just before opening; it expires quickly so a stale target never leaks into an unrelated dialog.
 */
let returnTarget: { el: HTMLElement; at: number } | null = null;
let restoring = false;
export function setReturnFocus(el: HTMLElement | null | undefined) { returnTarget = el ? { el, at: performance.now() } : null; }
/** True while a dialog is handing focus back, so onFocus handlers (e.g. search's open-on-focus) can ignore it. */
export const isRestoringFocus = () => restoring;
/** The first candidate that is attached and rendered (desktop and mobile variants of a control coexist in the DOM). */
export const firstVisible = (...els: (HTMLElement | null | undefined)[]) => els.find((e) => e && e.isConnected && e.getClientRects().length > 0) ?? null;
const usable = (el: HTMLElement | null | undefined): el is HTMLElement => !!el && el !== document.body && el.isConnected && el.getClientRects().length > 0;

/** Non-modal sheet behaviour: focus moves in on open, Escape always closes cleanly, focus returns to the opener on close. */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void, active = true) {
  const close = useLatest(onClose);
  useEffect(() => {
    if (!active) return;
    const named = returnTarget && performance.now() - returnTarget.at < 1500 ? returnTarget.el : null;
    returnTarget = null;
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.querySelector<HTMLElement>("h2, [data-autofocus]")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close.current();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      // An explicitly named target wins (it was set by the very click that opened us); otherwise the opener.
      const target = usable(named) ? named : usable(opener) && !el?.contains(opener) ? opener : null;
      if (!target) return;
      restoring = true;
      try { target.focus({ preventScroll: true }); } finally { restoring = false; }
    };
  }, [active, ref, close]);
}

/**
 * Popover dismissal. Elements of the popover (and its trigger) carry `data-popover="<name>"`.
 * Closes on Escape, on a pointer press outside, and when keyboard focus moves outside — so an open
 * popover can never sit on top of the control the user has tabbed to. Escape from inside the popover
 * returns focus to the element that opened it instead of dropping it to <body>.
 */
export function useDismiss(open: boolean, onClose: () => void, name: string) {
  const close = useLatest(onClose);
  useEffect(() => {
    if (!open) return;
    const sel = `[data-popover="${name}"]`;
    const inside = (n: EventTarget | null) => !!(n instanceof Element && n.closest(sel));
    const opener = document.activeElement instanceof HTMLElement && inside(document.activeElement) ? document.activeElement : null;
    const visibleTrigger = () =>
      [...document.querySelectorAll<HTMLElement>(`${sel}[aria-expanded]`)].find((n) => n.getClientRects().length > 0) ?? null;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const hadFocus = inside(document.activeElement);
      close.current();
      if (hadFocus) {
        const target = opener && document.contains(opener) ? opener : visibleTrigger();
        requestAnimationFrame(() => target?.focus({ preventScroll: true }));
      }
    };
    const press = (e: PointerEvent) => { if (!inside(e.target)) close.current(); };
    const focus = (e: FocusEvent) => { if (!inside(e.target)) close.current(); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press);
    document.addEventListener("focusin", focus);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("focusin", focus);
    };
  }, [open, name, close]);
}
