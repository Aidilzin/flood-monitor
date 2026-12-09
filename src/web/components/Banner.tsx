import { AlertTriangle, RefreshCw } from "lucide-react";
import { t, type Lang } from "../i18n";

/** A recoverable problem, stated concisely with a compact retry action. Sits under the region bar where it cannot be missed. */
export function Banner({ lang, message, onRetry }: { lang: Lang; message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="fade glass r-dock flex w-fit max-w-[min(25rem,calc(100vw-4.25rem))] items-center gap-2 py-1.5 pl-2.5 pr-1.5 text-xs font-medium leading-snug sm:pl-3"
      style={{
        background: "color-mix(in srgb, var(--glass-bg-solid) 82%, var(--warn-bg))",
        borderColor: "var(--warn-border)",
      }}
    >
      <span
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
        style={{
          background: "color-mix(in srgb, var(--fui-signal-warn) 14%, transparent)",
          color: "var(--fui-signal-warn)",
        }}
        aria-hidden
      >
        <AlertTriangle size={13} />
      </span>
      <span className="min-w-0 flex-1 text-[var(--fui-ink)]">{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--fui-border-strong)] bg-[var(--fui-surface)]/80 px-2.5 text-[11px] font-semibold text-[var(--fui-ink)] transition-colors hover:bg-[var(--fui-elevated)] active:bg-[var(--fui-border)]"
      >
        <RefreshCw size={12} aria-hidden />
        <span>{t(lang, "tryAgain")}</span>
      </button>
    </div>
  );
}
