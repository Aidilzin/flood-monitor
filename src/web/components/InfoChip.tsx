import { Info, X } from "lucide-react";
import { useState } from "react";

const A = "underline underline-offset-2 hover:text-[var(--fui-signal-active)]";

/** Single unobtrusive credits chip; the required attributions are always in the DOM and one tap away. */
export function InfoChip() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" className="glass r-pill flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold" style={{ background: "var(--glass-bg-solid)" }} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="credits"><Info size={14} aria-hidden />Info</button>
      <div id="credits" hidden={!open} className="sheet glass r-sheet absolute bottom-full left-0 mb-2 max-h-[calc(100dvh-21rem)] w-[min(22rem,calc(100vw-2rem))] md:max-h-[70vh] overflow-y-auto p-4 text-xs leading-relaxed">
        <button type="button" className="btn absolute right-1 top-1 !px-0" onClick={() => setOpen(false)} aria-label="Close credits"><X size={16} aria-hidden /></button>
        <p className="pr-9 font-semibold">What the colours mean</p>
        <ul className="mt-1.5 space-y-1">
          {[["NORMAL", "var(--dot-normal)", "Normal", "Below the alert threshold."], ["ALERT", "var(--dot-alert)", "Alert", "Reached the alert threshold JPS sets for that gauge."], ["WARNING", "var(--dot-warning)", "Warning", "Above the warning threshold."], ["DANGER", "var(--dot-danger)", "Danger", "Above the danger threshold. Pulsing ring on the map."]].map(([k, c, n, d]) => (
            <li key={k} className="flex items-start gap-2"><span className="sev-dot mt-0.5" data-k={k} style={{ ["--dot" as string]: c }} aria-hidden /><span><b>{n}</b>: {d}</span></li>
          ))}
        </ul>
        <p className="mt-3 font-semibold">Data and credits</p>
        <p className="mt-1.5">Data: <a className={A} href="https://publicinfobanjir.water.gov.my/" target="_blank" rel="noopener">JPS Public InfoBanjir</a> · <a className={A} href="https://www.met.gov.my/" target="_blank" rel="noopener">MET Malaysia</a> via <a className={A} href="https://data.gov.my/" target="_blank" rel="noopener">data.gov.my</a> · <a className={A} href="https://www.rainviewer.com" target="_blank" rel="noopener">Weather data by RainViewer</a> · <a className={A} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · <a className={A} href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>.</p>
        <p className="mt-2 text-[var(--fui-ink-muted)]">Informational only. Not an official warning service: follow NADMA, JPS and MetMalaysia instructions.</p>
      </div>
    </div>
  );
}
