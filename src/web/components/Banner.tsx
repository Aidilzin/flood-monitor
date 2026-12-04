import { RefreshCw } from "lucide-react";
import { t, type Lang } from "../i18n";

/** A recoverable problem, stated in a sentence with a full-size retry button. Sits under the region bar where it cannot be missed. */
export function Banner({ lang, message, onRetry }: { lang: Lang; message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="fade glass r-dock flex items-center justify-between gap-2 py-1 pl-3 pr-1 text-[13px] font-medium leading-snug">
      <span>{message}</span>
      <button type="button" className="btn shrink-0 text-[13px]" onClick={onRetry}><RefreshCw size={14} aria-hidden />{t(lang, "tryAgain")}</button>
    </div>
  );
}
