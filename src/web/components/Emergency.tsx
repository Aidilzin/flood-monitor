import { Phone } from "lucide-react";
import { t, type Lang } from "../i18n";

/** One tappable line for a life-threatening situation; shown wherever the app says danger or warning. */
export function Emergency({ lang, className = "" }: { lang: Lang; className?: string }) {
  return (
    <a href="tel:999" className={`btn !justify-start gap-2 rounded-lg border !border-[var(--fui-border-strong)] text-sm ${className}`}>
      <Phone size={16} aria-hidden className="shrink-0" />
      <span><b>{t(lang, "sosTitle")}</b><span className="block text-xs font-normal opacity-80 [@media(max-height:700px)]:hidden">{t(lang, "sosBody")}</span></span>
    </a>
  );
}
