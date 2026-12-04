import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { REGIONS } from "../shared/constants";
import { fetchRadar, fetchSnapshot } from "./api";
import { Banner } from "./components/Banner";
import { dataAge, Dock, type Attention, type Severity } from "./components/Dock";
import { Drawer } from "./components/Drawer";
import { InfoChip } from "./components/InfoChip";
import { MapView, type MapHandle } from "./components/MapView";
import { dist2, distKm, isRegional, REGION_I18N, REGION_KEYS, regionOf, type RegionKey } from "./regions";
import { ReportModal } from "./components/ReportModal";
import { BrandBar, WarningChip } from "./components/TopLeft";
import { UtilityRail } from "./components/UtilityRail";
import { useTheme } from "./theme";
import { t, useLang } from "./i18n";
import type { Bundle, RadarData, Selection } from "./types";

export default function App() {
  const [lang, setLang] = useLang();
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [theme, toggleTheme] = useTheme();
  // Region and layer choices are remembered between visits.
  const stored = (k: string) => localStorage.getItem(k);
  const [showBad, setShowBad] = useState(() => stored("showBad") === "1");
  const [showNormal, setShowNormal] = useState(() => stored("showNormal") !== "0");
  const [notice, setNotice] = useState<string | null>(null);
  const [userPos, setUserPos] = useState<{ lng: number; lat: number } | null>(null);
  const jump_ = useRef<{ key: string; ids: string[]; i: number } | null>(null);
  const [region, setRegion] = useState<RegionKey>(() => (REGION_KEYS.includes(stored("region") as RegionKey) ? (stored("region") as RegionKey) : "klang_valley"));
  const initialRegion = useRef(region).current;
  useEffect(() => { localStorage.setItem("region", region); localStorage.setItem("showBad", showBad ? "1" : "0"); localStorage.setItem("showNormal", showNormal ? "1" : "0"); }, [region, showBad, showNormal]);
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
    try { const next = await fetchSnapshot(bust); setBundle((cur) => (cur && cur.meta.generated_at_utc === next.meta.generated_at_utc && !bust ? cur : next)); setLoadErr(null); }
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
    fetchRadar().then((r) => { setRadar(r); setFrame(r.frames.length - 1); setRadarErr(null); }).catch((e: Error) => { console.error(e); setRadarErr(e.message); setRadarOn(false); });
  }, [radarOn, radar]);

  useEffect(() => {
    if (!playing || !radar) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % radar.frames.length), 800);
    return () => clearInterval(id);
  }, [playing, radar]);

  useEffect(() => { if (!notice) return; const id = setTimeout(() => setNotice(null), 5000); return () => clearTimeout(id); }, [notice]);

  // Live gauges at Alert or above, inside the region the user chose. The dock counts and the quick-jump use the same set.
  const scoped = useMemo(() => (bundle?.stations.features ?? []).filter((f) => f.properties.health === "LIVE" && f.properties.status !== "NORMAL" && f.properties.status !== "UNKNOWN" && isRegional(f, region)), [bundle, region]);
  const count = (list: typeof scoped): Record<Severity, number> => ({ DANGER: list.filter((f) => f.properties.status === "DANGER").length, WARNING: list.filter((f) => f.properties.status === "WARNING").length, ALERT: list.filter((f) => f.properties.status === "ALERT").length });
  const counts = useMemo(() => count(scoped), [scoped]);
  const national = useMemo(() => count((bundle?.stations.features ?? []).filter((f) => f.properties.health === "LIVE" && f.properties.status !== "NORMAL" && f.properties.status !== "UNKNOWN")), [bundle]);
  const rank = { DANGER: 0, WARNING: 1, ALERT: 2 } as Record<string, number>;
  // Gauges needing attention: worst first; once the user has shared a location, nearest first within the same severity, with the distance shown.
  const attention: Attention[] = useMemo(() => {
    const km = (f: (typeof scoped)[number]) => (userPos ? distKm(userPos.lng, userPos.lat, f.geometry.coordinates[0], f.geometry.coordinates[1]) : undefined);
    return [...scoped].map((f) => ({ f, d: km(f) })).sort((a, b) => rank[a.f.properties.status]! - rank[b.f.properties.status]! || (a.d != null && b.d != null ? a.d - b.d : (b.f.properties.level ?? 0) - (a.f.properties.level ?? 0))).slice(0, 8)
      .map(({ f, d }) => ({ id: f.properties.id, name: f.properties.name, district: f.properties.district, status: f.properties.status as Severity, level: f.properties.level, distKm: d }));
  }, [scoped, userPos]);

  function open(f: (typeof scoped)[number]) {
    // On a phone the details sheet covers the lower half of the map: centre the gauge in what is left above it.
    map.current?.flyToPoint(f.geometry.coordinates[0], f.geometry.coordinates[1], 12, innerWidth < 768 ? Math.round(innerHeight * 0.52) : undefined);
    setSel({ kind: "station", props: f.properties });
  }
  /** Quick-jump: nearest gauge of that severity inside the region in view, then the next nearest on each further tap. */
  function jump(s: Severity) {
    const key = `${region}:${s}`;
    const list = scoped.filter((f) => f.properties.status === s);
    if (!list.length) return;
    if (jump_.current?.key !== key) {
      const c = userPos ?? map.current?.center() ?? { lng: REGIONS[region].center[0], lat: REGIONS[region].center[1] };
      jump_.current = { key, ids: [...list].sort((a, b) => dist2(a.geometry.coordinates[0], a.geometry.coordinates[1], c.lng, c.lat) - dist2(b.geometry.coordinates[0], b.geometry.coordinates[1], c.lng, c.lat)).map((f) => f.properties.id), i: -1 };
    }
    const st = jump_.current;
    for (let k = 0; k < st.ids.length; k++) {
      st.i = (st.i + 1) % st.ids.length;
      const f = list.find((x) => x.properties.id === st.ids[st.i]);
      if (f) { open(f); return; }
    }
  }
  /** After a successful locate: remember where the user is and show the region they are in. */
  function located(p: { lng: number; lat: number }) { setUserPos(p); setRegion(regionOf(p.lng, p.lat)); jump_.current = null; }
  function pick(id: string) { const f = scoped.find((x) => x.properties.id === id); if (f) open(f); }

  const staleMin = bundle?.meta.jps_last_sync_utc ? (Date.now() - Date.parse(bundle.meta.jps_last_sync_utc)) / 60_000 : 0;
  const sheetOpen = sel !== null || reporting;
  const edge = { left: "max(12px, env(safe-area-inset-left))", right: "max(12px, env(safe-area-inset-right))" };
  const top = "max(12px, env(safe-area-inset-top))";
  const bottom = "max(12px, env(safe-area-inset-bottom))";

  return (
    <div className="relative h-full w-full overflow-hidden">
      <a href="#alerts" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById("alerts")?.focus(); }}>{t(lang, "skip")}</a>
      <MapView ref={map} bundle={bundle} showStaleFaulty={showBad} showNormal={showNormal} radar={radar} radarOn={radarOn} radarFrame={frame} theme={theme}
        selectedId={sel?.props.id ?? null} stale={staleMin > 60} onSelect={setSel} crosshair={reporting} initialRegion={initialRegion} inset={inset} />

      {/* Top-left: brand + region, then the MET warning chip (only while warnings are active) */}
      <div className="pointer-events-none absolute z-10 flex flex-col gap-2 [&>*]:pointer-events-auto" style={{ top, left: edge.left, width: "min(440px, calc(100% - 5.5rem))" }}>
        <BrandBar lang={lang} region={region} onRegion={(r) => { setRegion(r); map.current?.flyToRegion(r); }} />
        <WarningChip warnings={bundle?.warnings ?? []} lang={lang} />
        {loadErr && <Banner lang={lang} message={t(lang, "refreshError")} onRetry={() => void load(true)} />}
        {radarErr && <Banner lang={lang} message={t(lang, "radarError")} onRetry={() => { setRadarErr(null); setRadarOn(true); }} />}
        {notice && <p role="status" className="fade glass r-dock px-3 py-2 text-xs font-medium">{notice}</p>}
      </div>

      {/* Top-right: utility rail */}
      <div className="absolute z-10" style={{ top, right: edge.right }}>
        <UtilityRail map={map} lang={lang} onLang={() => setLang(lang === "en" ? "bm" : "en")} theme={theme} onTheme={toggleTheme} onError={setNotice} onLocated={located} />
      </div>

      {/* Bottom: status dock (left) and primary action (right). Mobile stacks them; sheets take over the bottom edge. */}
      <div className={`pointer-events-none absolute z-10 flex flex-col gap-2 md:flex-row md:items-end md:justify-between [&>*]:pointer-events-auto ${sheetOpen ? "max-md:hidden" : ""}`} style={{ left: edge.left, right: edge.right, bottom }}>
        {!reporting && <div className="md:w-auto md:max-w-[46rem] md:flex-1">
          <Dock bundle={bundle} lang={lang} error={loadErr} radarOn={radarOn} onRadar={(v) => { setRadarOn(v); setPlaying(false); if (v) setRadarErr(null); }} radar={radar}
            regionLabel={t(lang, REGION_I18N[region])} counts={counts} national={national} attention={attention} onPick={pick}
            frame={frame} playing={playing} onFrame={setFrame} onPlaying={setPlaying} showBad={showBad} onShowBad={setShowBad} showNormal={showNormal} onShowNormal={setShowNormal} onJump={jump} />
        </div>}
        {!sheetOpen && (
          <div className="flex items-center justify-between gap-2 md:ml-auto md:justify-end">
            <InfoChip lang={lang} />
            <button type="button" onClick={() => setReporting(true)} className="btn btn-primary r-pill !min-h-[52px] gap-2 px-5 text-[15px]"><Plus size={20} aria-hidden />{t(lang, "report")}</button>
          </div>
        )}
      </div>

      <Drawer sel={sel} lang={lang} ageLevel={dataAge(bundle?.meta.jps_last_sync_utc).level} onClose={() => setSel(null)} />
      {reporting && <ReportModal lang={lang} map={map} inset={inset} onInset={setInset} onClose={() => setReporting(false)} onDone={() => { setTimeout(() => void load(true), 800); }} />}
    </div>
  );
}
