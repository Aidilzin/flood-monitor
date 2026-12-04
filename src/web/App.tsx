import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchOutlines, fetchRadar, fetchSnapshot } from "./api";
import { Banner } from "./components/Banner";
import { dataAge, Dock, type Attention, type Severity } from "./components/Dock";
import { Drawer, type Cycle } from "./components/Drawer";
import { InfoChip } from "./components/InfoChip";
import { MapView, type MapHandle } from "./components/MapView";
import { ReportModal } from "./components/ReportModal";
import { AreaBar, WarningChip } from "./components/TopLeft";
import { UtilityRail } from "./components/UtilityRail";
import { t, useLang } from "./i18n";
import { areaBbox, areaOutline, areaKey, areaLabel, dist2, distKm, inArea, readArea, stateNear, ZONES, type Area, type Outlines, type StationFeature } from "./regions";
import { useTheme } from "./theme";
import type { Bundle, RadarData, Selection } from "./types";

const SEV_KEY = { DANGER: "danger", WARNING: "warningSev", ALERT: "alert" } as const;
const isSev = (s: string): s is Severity => s === "DANGER" || s === "WARNING" || s === "ALERT";

export default function App() {
  const [lang, setLang] = useLang();
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [theme, toggleTheme] = useTheme();
  // Area and layer choices are remembered between visits.
  const stored = (k: string) => localStorage.getItem(k);
  const [showBad, setShowBad] = useState(() => stored("showBad") === "1");
  const [showNormal, setShowNormal] = useState(() => stored("showNormal") !== "0");
  const [area, setArea] = useState<Area>(() => readArea(stored("area")));
  useEffect(() => { localStorage.setItem("area", JSON.stringify(area)); localStorage.setItem("showBad", showBad ? "1" : "0"); localStorage.setItem("showNormal", showNormal ? "1" : "0"); }, [area, showBad, showNormal]);
  useEffect(() => { document.title = t(lang, "title"); }, [lang]);
  const [notice, setNotice] = useState<string | null>(null);
  const [userPos, setUserPos] = useState<{ lng: number; lat: number } | null>(null);
  const order = useRef<{ key: string; ids: string[] } | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [reporting, setReporting] = useState(false);
  const [inset, setInset] = useState(0);
  const [radarOn, setRadarOn] = useState(false);
  const [radar, setRadar] = useState<RadarData | null>(null);
  const [radarErr, setRadarErr] = useState<string | null>(null);
  const [radarLoaded, setRadarLoaded] = useState<number[]>([]);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const map = useRef<MapHandle>(null);
  const topRef = useRef<HTMLDivElement>(null), bottomRef = useRef<HTMLDivElement>(null), railRef = useRef<HTMLDivElement>(null);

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

  const stations: StationFeature[] = useMemo(() => bundle?.stations.features ?? [], [bundle]);

  /** Fit the chosen area into the part of the map the HUD leaves visible (so "All" really shows all of Malaysia on a phone). */
  const fitTo = useCallback((a: Area, animate = true) => {
    const tb = topRef.current?.getBoundingClientRect(), bb = bottomRef.current?.getBoundingClientRect(), rb = railRef.current?.getBoundingClientRect();
    const h = innerHeight, w = innerWidth;
    const phone = w < 768;
    const padding = {
      top: Math.min(h * 0.35, (tb?.bottom ?? 80) + 8),
      bottom: Math.min(h * 0.35, bb ? h - bb.top + 8 : 120),
      left: 16,
      right: Math.min(w * 0.3, (rb ? w - rb.left : 60) + (phone ? 8 : 24)),
    };
    map.current?.fitArea(areaBbox(stations, a), padding, animate);
  }, [stations]);
  // First view: fit the remembered area as soon as the gauges are known.
  const fitted = useRef(false);
  useEffect(() => { if (!fitted.current && stations.length) { fitted.current = true; requestAnimationFrame(() => fitTo(area, false)); } }, [stations, area, fitTo]);
  // Region edges: the file is only fetched the first time a region (not All) is chosen.
  const [outlines, setOutlines] = useState<Outlines | null>(null);
  useEffect(() => { if (area.kind !== "all" && !outlines) fetchOutlines().then(setOutlines).catch(console.error); }, [area, outlines]);
  const outline = useMemo(() => areaOutline(outlines, area, theme), [outlines, area, theme]);
  function chooseArea(a: Area) { setArea(a); order.current = null; fitTo(a); }

  // ---- Radar: fetch once, preload every frame (MapView reports progress), then play from the oldest frame with a hold on the latest.
  useEffect(() => {
    if (!radarOn || radar) return;
    fetchRadar().then((r) => { setRadar(r); setFrame(r.frames.length - 1); setRadarErr(null); }).catch((e: Error) => { console.error(e); setRadarErr(e.message); setRadarOn(false); });
  }, [radarOn, radar]);
  const autoplayed = useRef(false);
  useEffect(() => {
    if (!radarOn || !radar) { autoplayed.current = false; return; }
    if (autoplayed.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = () => { if (autoplayed.current) return; autoplayed.current = true; setFrame(0); setPlaying(true); };
    if (radarLoaded.length >= radar.frames.length) { start(); return; }
    const id = setTimeout(() => { if (radarLoaded.length) start(); }, 8000); // play what has loaded rather than wait forever
    return () => clearTimeout(id);
  }, [radarOn, radar, radarLoaded]);
  // Playback pauses while the tab is hidden and resumes when it is visible again.
  const [visTick, setVisTick] = useState(0);
  useEffect(() => { const f = () => setVisTick((v) => v + 1); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  useEffect(() => {
    if (!playing || !radar || document.hidden) return;
    const n = radar.frames.length, last = n - 1;
    const id = setTimeout(() => {
      setFrame((f) => {
        for (let k = 1; k <= n; k++) { const nx = (f + k) % n; if (radarLoaded.includes(nx) || radarLoaded.length === 0) return nx; }
        return f;
      });
    }, frame === last ? 2000 : 600);
    return () => clearTimeout(id);
  }, [playing, radar, frame, radarLoaded, visTick]);
  function setRadarVisible(v: boolean) { setRadarOn(v); setPlaying(false); if (v) setRadarErr(null); else setRadarLoaded([]); }

  useEffect(() => { if (!notice) return; const id = setTimeout(() => setNotice(null), 5000); return () => clearTimeout(id); }, [notice]);

  // Live gauges at Alert or above inside the chosen area: the dock counts, the quick-jump and the stepper all use this set.
  const live = useMemo(() => stations.filter((f) => f.properties.health === "LIVE" && isSev(f.properties.status)), [stations]);
  const scoped = useMemo(() => live.filter((f) => inArea(f, area)), [live, area]);
  const count = (list: StationFeature[]): Record<Severity, number> => ({ DANGER: list.filter((f) => f.properties.status === "DANGER").length, WARNING: list.filter((f) => f.properties.status === "WARNING").length, ALERT: list.filter((f) => f.properties.status === "ALERT").length });
  const counts = useMemo(() => count(scoped), [scoped]);
  const national = useMemo(() => count(live), [live]);
  const stateCounts = useMemo(() => {
    const out: Record<string, Record<Severity, number>> = {};
    for (const f of stations) { const s = (f.properties.state ?? "").toUpperCase(); out[s] ??= { DANGER: 0, WARNING: 0, ALERT: 0 }; }
    for (const f of live) out[(f.properties.state ?? "").toUpperCase()]![f.properties.status as Severity]++;
    return out;
  }, [stations, live]);
  const areaStates = useMemo(() => (area.kind === "all" ? null : new Set<string>(area.kind === "state" ? [area.state] : ZONES[area.id])), [area]);
  const rank = { DANGER: 0, WARNING: 1, ALERT: 2 } as Record<string, number>;
  // Gauges needing attention: worst first; once the user has shared a location, nearest first within the same severity, with the distance shown.
  const attention: Attention[] = useMemo(() => {
    const km = (f: StationFeature) => (userPos ? distKm(userPos.lng, userPos.lat, f.geometry.coordinates[0], f.geometry.coordinates[1]) : undefined);
    return [...scoped].map((f) => ({ f, d: km(f) })).sort((a, b) => rank[a.f.properties.status]! - rank[b.f.properties.status]! || (a.d != null && b.d != null ? a.d - b.d : (b.f.properties.level ?? 0) - (a.f.properties.level ?? 0))).slice(0, 8)
      .map(({ f, d }) => ({ id: f.properties.id, name: f.properties.name, district: f.properties.district, status: f.properties.status as Severity, level: f.properties.level, distKm: d }));
  }, [scoped, userPos]);

  function open(f: StationFeature) {
    // On a portrait phone the details sheet covers the lower half of the map: centre the gauge in what is left above it.
    map.current?.flyToPoint(f.geometry.coordinates[0], f.geometry.coordinates[1], 12, innerWidth < 768 && innerHeight > 480 ? Math.round(innerHeight * 0.52) : undefined);
    setSel({ kind: "station", props: f.properties });
  }
  /** The gauges of one severity in the area, nearest first from the user (or the map centre when the list is first built). Kept stable while stepping. */
  function orderOf(s: Severity): string[] {
    const key = `${areaKey(area)}:${s}`;
    const list = scoped.filter((f) => f.properties.status === s);
    if (order.current?.key !== key || order.current.ids.length !== list.length) {
      const c = userPos ?? map.current?.center() ?? { lng: 109.5, lat: 4 };
      order.current = { key, ids: [...list].sort((a, b) => dist2(a.geometry.coordinates[0], a.geometry.coordinates[1], c.lng, c.lat) - dist2(b.geometry.coordinates[0], b.geometry.coordinates[1], c.lng, c.lat)).map((f) => f.properties.id) };
    }
    return order.current.ids;
  }
  function step(s: Severity, dir: 1 | -1) {
    const ids = orderOf(s); if (!ids.length) return;
    const cur = sel?.kind === "station" ? ids.indexOf(sel.props.id) : -1;
    const next = ids[cur < 0 ? (dir === 1 ? 0 : ids.length - 1) : (cur + dir + ids.length) % ids.length]!;
    const f = scoped.find((x) => x.properties.id === next); if (f) open(f);
  }
  /** Quick-jump from the dock: the nearest gauge of that severity, then the next one on each further tap. */
  const jump = (s: Severity) => step(s, 1);
  const cycle: Cycle | null = (() => {
    if (sel?.kind !== "station" || !isSev(sel.props.status) || sel.props.health !== "LIVE" || !inArea({ properties: sel.props } as StationFeature, area)) return null;
    const s = sel.props.status, ids = orderOf(s), i = ids.indexOf(sel.props.id);
    if (i < 0) return null;
    return { label: `${t(lang, SEV_KEY[s])} · ${areaLabel(area, lang)}`, index: i + 1, total: ids.length, onPrev: () => step(s, -1), onNext: () => step(s, 1) };
  })();
  /** After a successful locate: remember where the user is and switch to the state they are in. */
  function located(p: { lng: number; lat: number }) {
    setUserPos(p); order.current = null;
    const st = stateNear(stations, p.lng, p.lat);
    if (st) setArea({ kind: "state", state: st });
  }
  async function nearMe() { try { const p = await map.current?.locate(); if (p) located(p); } catch (e) { setNotice((e as Error).message); } }
  function pick(id: string) { const f = scoped.find((x) => x.properties.id === id); if (f) open(f); }

  const staleMin = bundle?.meta.jps_last_sync_utc ? (Date.now() - Date.parse(bundle.meta.jps_last_sync_utc)) / 60_000 : 0;
  const sheetOpen = sel !== null || reporting;
  const edge = { left: "max(12px, env(safe-area-inset-left))", right: "max(12px, env(safe-area-inset-right))" };
  const top = "max(12px, env(safe-area-inset-top))";
  const bottom = "max(12px, env(safe-area-inset-bottom))";

  return (
    <div className="relative h-full w-full overflow-hidden">
      <a href="#alerts" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById("alerts")?.focus(); }}>{t(lang, "skip")}</a>
      <MapView ref={map} outline={outline} bundle={bundle} showStaleFaulty={showBad} showNormal={showNormal} radar={radar} radarOn={radarOn} radarFrame={frame} theme={theme}
        selectedId={sel?.props.id ?? null} stale={staleMin > 60} onSelect={setSel} crosshair={reporting} onRadarLoaded={setRadarLoaded} onRadarError={() => { setRadarErr("busy"); setPlaying(false); }} inset={inset} />

      {/* Top-left: brand + area picker, then the MET warning chip (only while warnings are active) */}
      <div ref={topRef} className="pointer-events-none absolute z-10 flex flex-col items-start gap-2 [&>*]:pointer-events-auto" style={{ top, left: edge.left, maxWidth: "min(820px, calc(100% - 5.75rem))" }}>
        <AreaBar lang={lang} area={area} onArea={chooseArea} stateCounts={stateCounts} onNearMe={() => void nearMe()} />
        <WarningChip warnings={bundle?.warnings ?? []} lang={lang} area={area} areaStates={areaStates} />
        {loadErr && <Banner lang={lang} message={t(lang, "refreshError")} onRetry={() => void load(true)} />}
        {radarErr && <Banner lang={lang} message={t(lang, radarErr === "busy" ? "radarBusy" : "radarError")} onRetry={() => { setRadarErr(null); setRadarLoaded([]); setRadar(null); setRadarOn(true); }} />}
        {notice && <p role="status" className="fade glass r-dock px-3 py-2 text-xs font-medium">{notice}</p>}
      </div>

      {/* Top-right: utility rail */}
      <div ref={railRef} className="absolute z-10" style={{ top, right: edge.right }}>
        <UtilityRail map={map} lang={lang} onLang={() => setLang(lang === "en" ? "bm" : "en")} theme={theme} onTheme={toggleTheme} onError={setNotice} onLocated={located} />
      </div>

      {/* Bottom: status dock (left) and primary action (right). Mobile stacks them; sheets take over the bottom edge. */}
      <div ref={bottomRef} className={`hud-bottom pointer-events-none absolute z-10 flex flex-col gap-2 md:flex-row md:items-end md:justify-between [&>*]:pointer-events-auto ${sheetOpen ? "max-md:hidden" : ""}`} style={{ left: edge.left, right: edge.right, bottom }}>
        {!reporting && <div className="dock-wrap md:w-auto md:max-w-[46rem] md:flex-1">
          <Dock bundle={bundle} lang={lang} error={loadErr} radarOn={radarOn} onRadar={setRadarVisible} radar={radar} radarLoaded={radarLoaded}
            regionLabel={areaLabel(area, lang)} counts={counts} national={national} attention={attention} onPick={pick}
            frame={frame} playing={playing} onFrame={setFrame} onPlaying={setPlaying} showBad={showBad} onShowBad={setShowBad} showNormal={showNormal} onShowNormal={setShowNormal} onJump={jump} />
        </div>}
        {!sheetOpen && (
          <div className="dock-cta-row flex items-center justify-between gap-2 md:ml-auto md:justify-end">
            <InfoChip lang={lang} />
            <button type="button" onClick={() => setReporting(true)} className="btn btn-primary r-pill !min-h-[52px] gap-2 px-5 text-[15px]"><Plus size={20} aria-hidden />{t(lang, "report")}</button>
          </div>
        )}
      </div>

      <Drawer sel={sel} lang={lang} ageLevel={dataAge(bundle?.meta.jps_last_sync_utc).level} cycle={cycle} onClose={() => setSel(null)} />
      {reporting && <ReportModal lang={lang} map={map} inset={inset} onInset={setInset} onClose={() => setReporting(false)} onDone={() => { setTimeout(() => void load(true), 800); }} />}
    </div>
  );
}
