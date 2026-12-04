import { ChevronDown, ChevronUp, CloudLightning, Languages } from "lucide-react";
import { useState } from "react";
import { fmtMyt } from "../../shared/time";
import { t, type Lang } from "../i18n";
import type { WarningItem } from "../types";

/** One compact top row (title + MET warning chip + BM/EN). Details expand as an overlay, never push the map down. */
export function TopBar({ warnings, lang, onLang }: { warnings: WarningItem[]; lang: Lang; onLang: () => void }) {
  const [open, setOpen] = useState(false);
  const n = warnings.length;
  const head = n ? (lang === "bm" ? warnings[0]!.headingBm : warnings[0]!.headingEn) : t(lang, "noWarnings");
  return (
    <div className="relative z-30 border-b border-[var(--fui-border-strong)] bg-[var(--fui-surface)]">
      <div className="flex min-h-12 items-center gap-2 px-2">
        <h1 className="shrink-0 text-sm font-bold sm:text-base"><span aria-hidden>🌊</span> <span className="max-[400px]:hidden">{t(lang, "title")}</span><span className="min-[401px]:hidden">Flood</span></h1>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="warn-panel" disabled={!n}
          className={`btn min-w-0 flex-1 justify-start text-left disabled:opacity-100 ${n ? "border-[var(--fui-signal-warn)] text-[var(--st-alert)]" : "text-[var(--fui-ink-muted)]"}`}>
          <CloudLightning size={16} aria-hidden className="shrink-0" />
          <span className="mono shrink-0 text-xs">{n ? `${n} MET` : "MET"}</span>
          <span className="min-w-0 flex-1 truncate text-xs font-medium normal-case">{head}</span>
          {n > 0 && (open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />)}
        </button>
        <button type="button" onClick={onLang} className="btn mono shrink-0 text-xs" aria-label="Switch language between English and Bahasa Malaysia">
          <Languages size={15} aria-hidden />{lang === "en" ? "BM" : "EN"}
        </button>
      </div>
      {open && n > 0 && (
        <div id="warn-panel" className="sheet absolute inset-x-0 top-full max-h-[60vh] space-y-3 overflow-y-auto border-b border-[var(--fui-border-strong)] bg-[var(--fui-surface)] p-3 shadow-2xl">
          {warnings.map((w) => (
            <article key={w.id}>
              <h2 className="text-sm font-bold text-[var(--st-alert)]">{lang === "bm" ? w.headingBm : w.headingEn}</h2>
              <p className="lbl mt-0.5">{fmtMyt(w.validFrom, true)} – {fmtMyt(w.validTo, true)} MYT</p>
              <p className="mt-1 text-sm leading-snug">{lang === "bm" ? w.textBm : w.textEn}</p>
              {(lang === "bm" ? w.instructionBm : w.instructionEn) && (
                <p className="mt-1 text-sm font-semibold"><span className="lbl">{t(lang, "instruction")}: </span>{lang === "bm" ? w.instructionBm : w.instructionEn}</p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
