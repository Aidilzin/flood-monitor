import { Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { REGIONS } from "../shared/constants";
import { fetchRadar, fetchSnapshot } from "./api";
import { TopBar } from "./components/AlertBar";
import { Drawer } from "./components/Drawer";
import { Footer } from "./components/Footer";
import { Hud } from "./components/Hud";
import { MapView, type MapHandle, type RegionKey } from "./components/MapView";
import { RadarControl } from "./components/RadarControl";
import { ReportModal } from "./components/ReportModal";
import { t, useLang } from "./i18n";
import type { Bundle, RadarData, Selection } from "./types";

export default function App() {
  const [lang, setLang] = useLang();
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [showBad, setShowBad] = useState(false);
  const [region, setRegion] = useState<RegionKey>("klang_valley");
  const [sel, setSel] = useState<Selection | null>(null);
  const [reporting, setReporting] = useState(false);
  const [inset, setInset] = useState(0);
  const [radarOn, setRadarOn] = useState(false);
  const [radar, setRadar] = useState<RadarData | null>(null);
  const [radarErr, setRadarErr] = useState<string | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const map = useRef<MapHandle>(null);

  const load = useCallback(async (bust = false) => {
    try { setBundle(await fetchSnapshot(bust)); setLoadErr(null); }
    catch (e) { setLoadErr((e as Error).message); }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    const vis = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [load]);

  useEffect(() => {
    if (!radarOn || radar) return;
    fetchRadar().then((r) => { setRadar(r); setFrame(r.frames.length - 1); setRadarErr(null); }).catch((e: Error) => { setRadarErr(e.message); setRadarOn(false); });
  }, [radarOn, radar]);

  useEffect(() => {
    if (!playing || !radar) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % radar.frames.length), 800);
    return () => clearInterval(id);
  }, [playing, radar]);

  const sheetOpen = sel !== null || reporting;
  const pill = (r: RegionKey) => (
    <button key={r} type="button" onClick={() => { setRegion(r); map.current?.flyToRegion(r); }} aria-pressed={region === r} className="btn mono shrink-0 !min-h-[44px] text-xs">
      {REGIONS[r].label}
    </button>
  );

  return (
    <div className="flex h-full flex-col">
      <TopBar warnings={bundle?.warnings ?? []} lang={lang} onLang={() => setLang(lang === "en" ? "bm" : "en")} />
      <nav aria-label="Region" className="flex gap-1.5 overflow-x-auto bg-[var(--fui-surface)] px-2 py-1">{(Object.keys(REGIONS) as RegionKey[]).map(pill)}</nav>

      <main className="relative min-h-0 flex-1 overflow-hidden">
        <MapView ref={map} bundle={bundle} showStaleFaulty={showBad} radar={radar} radarOn={radarOn} radarFrame={frame} onSelect={setSel} crosshair={reporting} inset={inset} />
        <Hud bundle={bundle} lang={lang} error={loadErr} radarOn={radarOn} onRadar={(v) => { setRadarOn(v); setPlaying(false); }} showBad={showBad} onShowBad={setShowBad} radarErr={radarErr} />

        {/* Bottom dock: radar sits above the FAB row, FAB bottom-right, attribution bottom-left. Both hide while a sheet is open. */}
        {radarOn && radar && !sheetOpen && (
          <div className="absolute inset-x-2 bottom-[4.5rem] z-10 md:bottom-3 md:left-1/2 md:right-auto md:w-96 md:-translate-x-1/2"><RadarControl radar={radar} frame={frame} playing={playing} onFrame={setFrame} onPlaying={setPlaying} /></div>
        )}
        {!sheetOpen && (
          <button type="button" onClick={() => setReporting(true)} className="btn btn-primary safe-bottom-fab absolute right-2 z-10 !min-h-[52px] gap-2 px-4 text-base shadow-xl">
            <Plus size={20} aria-hidden />{t(lang, "report")}
          </button>
        )}
        <Drawer sel={sel} lang={lang} onClose={() => setSel(null)} />
        {reporting && <ReportModal lang={lang} map={map} inset={inset} onInset={setInset} onClose={() => setReporting(false)} onDone={() => { setTimeout(() => void load(true), 800); }} />}
      </main>
      <Footer />
    </div>
  );
}
