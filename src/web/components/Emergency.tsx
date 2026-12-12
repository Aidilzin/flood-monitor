import { Phone } from "lucide-react";
import { t, type Lang } from "../i18n";

/** One tappable line for a life-threatening situation; shown wherever the app says danger or warning. */
export function Emergency({ lang, className = "" }: { lang: Lang; className?: string }) {
  return (
    // .btn (unlayered, so it beats plain utilities) is nowrap with no vertical padding: this safety instruction must wrap at every width, never clip.
    <a href="tel:999" className={`btn !justify-start gap-2 !whitespace-normal rounded-lg border !border-[var(--fui-border-strong)] !py-2 text-left text-sm ${className}`}>
      <Phone size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
      <span className="min-w-0"><b>{t(lang, "sosTitle")}</b><span className="block text-xs font-normal opacity-80 [@media(max-height:700px)]:hidden">{t(lang, "sosBody")}</span></span>
    </a>
  );
}
