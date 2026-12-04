import { Info, X } from "lucide-react";
import { useState } from "react";
import { t, type Key, type Lang } from "../i18n";
import { useDismiss } from "../useDialog";

const A = "underline underline-offset-2 hover:text-[var(--fui-signal-active)]";
const LEGEND: [string, string, Key, Key][] = [
  ["NORMAL", "var(--dot-normal)", "normal", "legendNormal"], ["ALERT", "var(--dot-alert)", "alert", "legendAlert"],
  ["WARNING", "var(--dot-warning)", "warningSev", "legendWarning"], ["DANGER", "var(--dot-danger)", "danger", "legendDanger"],
];

/** Single unobtrusive credits chip; the legend and the required attributions are always in the DOM and one tap away. */
export function InfoChip({ lang }: { lang: Lang }) {
  const [open, setOpen] = useState(false);
  useDismiss(open, () => setOpen(false), "credits");
  return (
    <div className="relative">
      <button type="button" data-popover="credits" className="glass r-pill flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold" style={{ background: "var(--glass-bg-solid)" }} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="credits"><Info size={14} aria-hidden />{t(lang, "info")}</button>
      <div id="credits" data-popover="credits" hidden={!open} className="sheet glass r-sheet absolute bottom-full left-0 mb-2 md:left-auto md:right-0 max-h-[calc(100dvh-21rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto p-4 text-xs leading-relaxed md:max-h-[70vh]">
        <button type="button" className="btn absolute right-1 top-1 !px-0" onClick={() => setOpen(false)} aria-label={t(lang, "closeInfo")}><X size={16} aria-hidden /></button>
        <p className="pr-9 font-semibold">{t(lang, "legendTitle")}</p>
        <ul className="mt-1.5 space-y-1">
          {LEGEND.map(([k, c, n, d]) => (
            <li key={k} className="flex items-start gap-2"><span className="sev-dot mt-0.5" data-k={k} style={{ ["--dot" as string]: c }} aria-hidden /><span><b>{t(lang, n)}</b>: {t(lang, d)}</span></li>
          ))}
          <li className="flex items-start gap-2"><span className="mt-1 inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-slate-400" aria-hidden /><span>{t(lang, "legendGrey")}</span></li>
          <li className="flex items-start gap-2"><span className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--fui-ink-muted)] text-[9px] font-bold" aria-hidden>U</span><span>{t(lang, "legendPin")}</span></li>
          <li className="flex items-start gap-2"><span className="mt-1 inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: "var(--fui-signal-active)", opacity: 0.6 }} aria-hidden /><span>{t(lang, "legendRadar")}</span></li>
        </ul>
        <p className="mt-3 font-semibold">{t(lang, "credits")}</p>
        <p className="mt-1.5">{t(lang, "dataLabel")}: <a className={A} href="https://publicinfobanjir.water.gov.my/" target="_blank" rel="noopener">JPS Public InfoBanjir</a> · <a className={A} href="https://www.met.gov.my/" target="_blank" rel="noopener">MET Malaysia</a> {t(lang, "via")} <a className={A} href="https://data.gov.my/" target="_blank" rel="noopener">data.gov.my</a> · <a className={A} href="https://www.rainviewer.com" target="_blank" rel="noopener">{t(lang, "weatherBy")}</a> · <a className={A} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · <a className={A} href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · <a className={A} href="https://www.geoboundaries.org" target="_blank" rel="noopener">geoBoundaries (ODbL)</a>.</p>
        <p className="mt-2 text-[var(--fui-ink-muted)]">{t(lang, "informational")}</p>
      </div>
    </div>
  );
}
