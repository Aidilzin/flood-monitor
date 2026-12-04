import { Info, X } from "lucide-react";
import { useState } from "react";

const A = "underline underline-offset-2 hover:text-[var(--fui-signal-active)]";

/** One slim line on mobile; the full credit list opens as a sheet. Required credits are always one tap away and always in the DOM. */
export function Footer() {
  const [open, setOpen] = useState(false);
  return (
    <footer className="relative z-20 border-t border-[var(--fui-border-strong)] bg-[var(--fui-surface)] text-[11px]">
      <div className="flex items-center gap-2 px-2">
        <p className="lbl min-w-0 flex-1 truncate normal-case tracking-normal">JPS InfoBanjir · MET Malaysia · RainViewer · OSM · informational only</p>
        <button type="button" className="btn text-[11px]" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="credits"><Info size={14} aria-hidden />Credits</button>
      </div>
      <div id="credits" hidden={!open} className="sheet absolute inset-x-0 bottom-full border-t border-[var(--fui-border-strong)] bg-[var(--fui-surface)] p-3 text-xs leading-relaxed shadow-2xl">
        <button type="button" className="btn absolute right-1 top-1 !px-0" onClick={() => setOpen(false)} aria-label="Close credits"><X size={16} aria-hidden /></button>
        <p className="pr-12">Data: <a className={A} href="https://publicinfobanjir.water.gov.my/" target="_blank" rel="noopener">JPS Public InfoBanjir</a> · <a className={A} href="https://www.met.gov.my/" target="_blank" rel="noopener">MET Malaysia</a> via <a className={A} href="https://data.gov.my/" target="_blank" rel="noopener">data.gov.my</a> · <a className={A} href="https://www.rainviewer.com" target="_blank" rel="noopener">Weather data by RainViewer</a> · <a className={A} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · <a className={A} href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>.</p>
        <p className="mt-1.5 text-[var(--fui-ink-muted)]">Not an official warning service. Follow NADMA, JPS and MetMalaysia instructions.</p>
      </div>
    </footer>
  );
}
