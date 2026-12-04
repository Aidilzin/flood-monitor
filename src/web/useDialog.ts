import { useEffect, type RefObject } from "react";

/** Non-modal sheet behaviour: focus moves in on open, Escape closes, focus returns to the opener on close. */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.querySelector<HTMLElement>("h2, [data-autofocus]")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && el?.contains(document.activeElement)) { e.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); if (opener && document.contains(opener)) opener.focus({ preventScroll: true }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}
