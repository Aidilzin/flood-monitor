import { useEffect, type RefObject } from "react";

/** Non-modal sheet behaviour: focus moves in on open, Escape always closes cleanly, focus returns to the opener on close. */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.querySelector<HTMLElement>("h2, [data-autofocus]")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

/** Close a popover on Escape or on a pointer press outside it. Elements of the popover (and its trigger) carry `data-popover="<name>"`. */
export function useDismiss(open: boolean, onClose: () => void, name: string) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const press = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest(`[data-popover="${name}"]`)) onClose(); };
    document.addEventListener("keydown", key); document.addEventListener("pointerdown", press);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, name]);
}
