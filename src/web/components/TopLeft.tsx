import { ChevronDown, CloudLightning, Waves, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { REGION_KEYS as KEYS } from "../regions";
import { fmtMyt } from "../../shared/time";
import { t, type Key, type Lang } from "../i18n";
import { Emergency } from "./Emergency";
import type { WarningItem } from "../types";
import type { RegionKey } from "./MapView";

const SHORT: Record<RegionKey, Key> = { klang_valley: "regionKlangValley", peninsular: "regionPeninsular", borneo: "regionBorneo", all: "regionAll" };

/** Brand mark + a segmented region control whose thumb slides between options. */
export function BrandBar({ lang, region, onRegion }: { lang: Lang; region: RegionKey; onRegion: (r: RegionKey) => void }) {
  const refs = useRef<Partial<Record<RegionKey, HTMLButtonElement | null>>>({});
  const [thumb, setThumb] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const place = () => { const b = refs.current[region]; if (b) setThumb({ x: b.offsetLeft, w: b.offsetWidth }); };
    place();
    // Labels change width when the web font loads and between breakpoints, so track the buttons themselves.
    const ro = new ResizeObserver(place);
    Object.values(refs.current).forEach((b) => b && ro.observe(b));
    void document.fonts?.ready.then(place);
    return () => ro.disconnect();
  }, [region, lang]);
  return (
    <div className="glass r-dock flex w-fit max-w-full items-center gap-1.5 p-1.5">
      <h1 className="flex shrink-0 items-center gap-2 pl-1 pr-1 max-[419px]:sr-only text-sm font-semibold tracking-tight">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg max-[419px]:hidden" style={{ background: "var(--cta-bg)", color: "var(--cta-ink)" }} aria-hidden><Waves size={16} /></span>
        <span className="max-sm:sr-only" aria-label={t(lang, "title")}>{t(lang, "brand")}</span>
      </h1>
      <nav aria-label={t(lang, "region")} className="seg min-w-0">
        <span className="seg-thumb" style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} aria-hidden />
        {KEYS.map((k) => (
          <button key={k} ref={(el) => { refs.current[k] = el; }} type="button" aria-pressed={region === k} onClick={() => onRegion(k)} className="seg-btn">{k === "klang_valley" ? <><span className="sm:hidden">{t(lang, "regionKlangValleyShort")}</span><span className="max-sm:hidden">{t(lang, SHORT[k])}</span></> : t(lang, SHORT[k])}</button>
        ))}
      </nav>
    </div>
  );
}

/** Weather-warning chip (violet, so it never reads as a gauge severity), only rendered while MET warnings are active; the card expands below it. */
export function WarningChip({ warnings, lang }: { warnings: WarningItem[]; lang: Lang }) {
  const [open, setOpen] = useState(false);
  const n = warnings.length;
  if (!n) return null;
  const h = (w: WarningItem) => (lang === "bm" ? w.headingBm : w.headingEn);
  const label = `${n} ${t(lang, n === 1 ? "metWarning" : "metWarnings")}`;
  return (
    <div className="fade flex flex-col items-start gap-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="warn-panel" aria-label={label}
        className="glass r-pill flex min-h-11 max-w-full items-center gap-2 px-3.5 text-[13px] font-semibold"
        style={{ borderColor: "color-mix(in srgb, var(--wx) 45%, transparent)" }}>
        <CloudLightning size={16} aria-hidden className="shrink-0" style={{ color: "var(--wx)" }} />
        <span className="num shrink-0 max-[419px]:hidden">{label}</span>
        <span className="num hidden shrink-0 max-[419px]:inline" aria-hidden>{n} MET</span>
        <ChevronDown size={16} aria-hidden className={`shrink-0 transition-transform duration-[180ms] ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id="warn-panel" className="sheet r-sheet glass relative max-h-[50vh] w-full space-y-3 overflow-y-auto border-l-4 p-4" style={{ borderLeftColor: "var(--wx)", background: "var(--glass-bg-solid)" }}>
          <button type="button" className="btn absolute right-1 top-1 !px-0" onClick={() => setOpen(false)} aria-label={t(lang, "closeWarning")}><X size={16} aria-hidden /></button>
          {warnings.map((w) => (
            <article key={w.id}>
              <h2 className="pr-8 text-sm font-semibold leading-snug">{h(w)}</h2>
              <p className="num mt-0.5 text-xs text-[var(--fui-ink-muted)]">{fmtMyt(w.validFrom, true)} – {fmtMyt(w.validTo, true)} MYT</p>
              <p className="mt-1.5 text-sm leading-snug">{lang === "bm" ? w.textBm : w.textEn}</p>
              {(lang === "bm" ? w.instructionBm : w.instructionEn) && (
                <p className="mt-1.5 text-sm font-semibold">{t(lang, "instruction")}: <span className="font-normal">{lang === "bm" ? w.instructionBm : w.instructionEn}</span></p>
              )}
            </article>
          ))}
          <Emergency lang={lang} />
        </div>
      )}
    </div>
  );
}
