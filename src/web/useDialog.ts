import { useEffect, useRef, type RefObject } from "react";

/** Keep the latest callback without re-running effects when a parent passes a fresh inline closure. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Non-modal sheet behaviour: focus moves in on open, Escape always closes cleanly, focus returns to the opener on close. */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void, active = true) {
  const close = useLatest(onClose);
  useEffect(() => {
    if (!active) return;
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
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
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
