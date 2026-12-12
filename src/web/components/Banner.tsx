import { Info, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { t, type Lang } from "../i18n";

/**
 * A recoverable system problem, stated concisely with a named retry. Neutral tone on purpose: amber/red are
 * reserved for flood status, so a sync notice must never read as a flood warning. The retry shows a busy state
 * and, if the problem is still there afterwards, says so with the time it checked (the banner stays mounted).
 */
export function Banner({ lang, message, retryLabel, onRetry }: { lang: Lang; message: string; retryLabel: string; onRetry: () => unknown }) {
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const retry = async () => {
    setBusy(true);
    try {
      await onRetry();
    } finally {
      setBusy(false);
      setCheckedAt(new Intl.DateTimeFormat(lang === "bm" ? "ms-MY" : "en-MY", { hour: "2-digit", minute: "2-digit" }).format(new Date()));
    }
  };
  return (
    <div
      role="alert"
      className="fade glass r-dock flex w-fit max-w-[min(25rem,calc(100vw-4.25rem))] items-center gap-2 py-1.5 pl-2.5 pr-1.5 text-xs font-medium leading-snug sm:pl-3"
      style={{ background: "var(--glass-bg-solid)" }}
    >
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--fui-elevated)] text-[var(--fui-ink-muted)]" aria-hidden>
        <Info size={14} strokeWidth={1.5} />
      </span>
      <span className="min-w-0 flex-1 text-[var(--fui-ink)]">
        {message}
        {checkedAt && !busy && (
          <span role="status" className="mt-0.5 block text-[var(--fui-ink-muted)]">{t(lang, "stillUnavailable")} {checkedAt}</span>
        )}
      </span>
      <button
        type="button"
        onClick={() => void retry()}
        disabled={busy}
        aria-busy={busy}
        className="tap-coarse inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--fui-border-strong)] bg-[var(--fui-surface)]/80 px-2.5 text-xs font-semibold text-[var(--fui-ink)] transition-colors hover:bg-[var(--fui-elevated)] active:bg-[var(--fui-border)] disabled:cursor-wait"
      >
        {busy ? <Loader2 size={13} strokeWidth={1.5} className="animate-spin" aria-hidden /> : <RefreshCw size={13} strokeWidth={1.5} aria-hidden />}
        <span>{busy ? t(lang, "retrying") : retryLabel}</span>
      </button>
    </div>
  );
}
