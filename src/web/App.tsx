import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchOutlines, fetchRadar, fetchSnapshot, fetchWindGrid } from "./api";
import { Banner } from "./components/Banner";
import { dataAge, Dock, type Attention, type DockPanel, type Severity } from "./components/Dock";
import { Drawer, type Cycle } from "./components/Drawer";
import { ForecastSheet } from "./components/ForecastSheet";
import { ReportFloodIcon } from "./components/icons/BnjrIcons";
import { InfoChip } from "./components/InfoChip";
import { MapView, type MapHandle } from "./components/MapView";
import { ReportModal } from "./components/ReportModal";
import { AreaBar, WarningChip } from "./components/TopLeft";
import { UtilityRail } from "./components/UtilityRail";
import { t, useLang } from "./i18n";
import { areaBbox, areaOutline, areaKey, areaLabel, dist2, distKm, inArea, initialAllBbox, readArea, stateNear, ZONES, type Area, type Outlines, type StationFeature } from "./regions";
import { useTheme } from "./theme";
import type { Bundle, EonetEventItem, Feature, RadarData, RainfallStationProps, Selection, WindGridResult, WindPoint } from "./types";

const SEV_KEY = { DANGER: "danger", WARNING: "warningSev", ALERT: "alert" } as const;
const isSev = (s: string): s is Severity => s === "DANGER" || s === "WARNING" || s === "ALERT";

export default function App() {
  const [lang, setLang] = useLang();
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [theme, toggleTheme] = useTheme();
  const stored = (k: string) => localStorage.getItem(k);
  const [showBad, setShowBad] = useState(() => stored("showBad") === "1");
  const [showNormal, setShowNormal] = useState(() => stored("showNormal") !== "0");
  const [showRainfall, setShowRainfall] = useState(() => stored("showRainfall") === "1");
  const [showWind, setShowWind] = useState(false);
  const [wind, setWind] = useState<WindGridResult | null>(null);
  // NASA GIBS satellite overlays: toggleable and strictly OFF by default.
  const [gibsPrecip, setGibsPrecip] = useState(false);
  const [gibsFlood, setGibsFlood] = useState(false);
  const [area, setArea] = useState<Area>(() => readArea(stored("area")));

  useEffect(() => {
    localStorage.setItem("area", JSON.stringify(area));
    localStorage.setItem("showBad", showBad ? "1" : "0");
    localStorage.setItem("showNormal", showNormal ? "1" : "0");
    localStorage.setItem("showRainfall", showRainfall ? "1" : "0");
  }, [area, showBad, showNormal, showRainfall]);
  useEffect(() => { document.title = t(lang, "title"); }, [lang]);

  const [notice, setNotice] = useState<string | null>(null);
  const [userPos, setUserPos] = useState<{ lng: number; lat: number } | null>(null);
  const order = useRef<{ key: string; ids: string[] } | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [reporting, setReporting] = useState(false);
  const [dockPanel, setDockPanel] = useState<DockPanel>("none");
  const [forecastTarget, setForecastTarget] = useState<{ title: string; lat: number; lng: number; state?: string | null; district?: string | null } | null>(null);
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
    try {
      const next = await fetchSnapshot(bust);
      setBundle((cur) => (cur && cur.meta.generated_at_utc === next.meta.generated_at_utc && !bust ? cur : next));
      setLoadErr(null);
    } catch (e) {
      setLoadErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    const vis = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [load]);

  // Lazy-fetch live wind grid when user enables Live Wind Vectors overlay.
  useEffect(() => {
    if (!showWind || wind) return;
    fetchWindGrid().then(setWind).catch((e: Error) => { console.error(e); setNotice(e.message); setShowWind(false); });
  }, [showWind, wind]);

  const stations: StationFeature[] = useMemo(() => bundle?.stations.features ?? [], [bundle]);
  const rainfallStations: Feature<RainfallStationProps>[] = useMemo(() => bundle?.rainfallStations?.features ?? [], [bundle]);
  const eonetEvents: EonetEventItem[] = useMemo(() => bundle?.eonetEvents ?? [], [bundle]);

  const fitTo = useCallback((a: Area, animate = true) => {
    const tb = topRef.current?.getBoundingClientRect(), bb = bottomRef.current?.getBoundingClientRect(), rb = railRef.current?.getBoundingClientRect();
    const h = innerHeight, w = innerWidth;
    const phone = w < 768;
    const padding = {
      top: Math.min(h * 0.35, (tb?.bottom ?? 80) + 8),
      bottom: Math.min(h * 0.35, bb ? h - bb.top + 8 : 110),
      left: 16,
      right: Math.min(w * 0.3, (rb ? w - rb.left : 60) + (phone ? 8 : 24)),
    };
    map.current?.fitArea(a.kind === "all" ? initialAllBbox(w, h) : areaBbox(stations, a), padding, animate);
  }, [stations]);

  const fitted = useRef(false);
  useEffect(() => { if (!fitted.current && stations.length) { fitted.current = true; requestAnimationFrame(() => fitTo(area, false)); } }, [stations, area, fitTo]);

  const [outlines, setOutlines] = useState<Outlines | null>(null);
  useEffect(() => { if (area.kind !== "all" && !outlines) fetchOutlines().then(setOutlines).catch(console.error); }, [area, outlines]);
  const outline = useMemo(() => areaOutline(outlines, area, theme), [outlines, area, theme]);
  /*
   * Rapid region cycling (All → North → Central …) used to start a fresh 900 ms fitBounds on every click,
   * interrupting the previous flight mid-air, so MapLibre re-placed every basemap label and fetched tiles
   * for a zoom that kept changing: ≈85% of main-thread time while cycling (React work was the other ≈15%
   * and dropped no frames on its own). A click that lands while a flight is still running, or within 400 ms
   * of the previous one, now jumps straight to the new region (one render at the target, no interpolated
   * zooms); a single, unhurried click still flies there.
   */
  const lastAreaAt = useRef(0);
  function chooseArea(a: Area) {
    setArea(a); order.current = null;
    const now = performance.now();
    const rapid = now - lastAreaAt.current < 400 || (map.current?.isMoving() ?? false);
    lastAreaAt.current = now;
    if (rapid) map.current?.stop();
    fitTo(a, !rapid);
  }

  // Radar lifecycle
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
    const id = setTimeout(() => { if (radarLoaded.length) start(); }, 8000);
    return () => clearTimeout(id);
  }, [radarOn, radar, radarLoaded]);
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

  const live = useMemo(() => stations.filter((f) => f.properties.health === "LIVE" && isSev(f.properties.status)), [stations]);
  const scoped = useMemo(() => live.filter((f) => inArea(f, area)), [live, area]);
  const count = (list: StationFeature[]): Record<Severity, number> => ({
    DANGER: list.filter((f) => f.properties.status === "DANGER").length,
    WARNING: list.filter((f) => f.properties.status === "WARNING").length,
    ALERT: list.filter((f) => f.properties.status === "ALERT").length,
  });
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

  const attention: Attention[] = useMemo(() => {
    const km = (f: StationFeature) => (userPos ? distKm(userPos.lng, userPos.lat, f.geometry.coordinates[0], f.geometry.coordinates[1]) : undefined);
    return [...scoped]
      .map((f) => ({ f, d: km(f) }))
      .sort((a, b) => rank[a.f.properties.status]! - rank[b.f.properties.status]! || (a.d != null && b.d != null ? a.d - b.d : (b.f.properties.level ?? 0) - (a.f.properties.level ?? 0)))
      .slice(0, 10)
      .map(({ f, d }) => ({ id: f.properties.id, name: f.properties.name, district: f.properties.district, status: f.properties.status as Severity, level: f.properties.level, distKm: d }));
  }, [scoped, userPos]);

  const heavyRain = useMemo(() => {
    return rainfallStations
      .filter((f) => (f.properties.rain1h ?? 0) >= 10 && (!areaStates || areaStates.has((f.properties.state ?? "").toUpperCase())))
      .sort((a, b) => (b.properties.rain1h ?? 0) - (a.properties.rain1h ?? 0))
      .slice(0, 6);
  }, [rainfallStations, areaStates]);

  function openStation(f: StationFeature) {
    setForecastTarget(null);
    setDockPanel("none");
    map.current?.flyToPoint(f.geometry.coordinates[0], f.geometry.coordinates[1], 12, innerWidth < 768 && innerHeight > 480 ? Math.round(innerHeight * 0.52) : undefined);
    setSel({ kind: "station", props: f.properties, coords: f.geometry.coordinates });
  }

  function openRainfall(f: Feature<RainfallStationProps>) {
    setForecastTarget(null);
    setDockPanel("none");
    setShowRainfall(true);
    map.current?.flyToPoint(f.geometry.coordinates[0], f.geometry.coordinates[1], 12, innerWidth < 768 && innerHeight > 480 ? Math.round(innerHeight * 0.52) : undefined);
    setSel({ kind: "rainfall", props: f.properties, coords: f.geometry.coordinates });
  }

  function openEonet(ev: EonetEventItem) {
    setForecastTarget(null);
    setDockPanel("none");
    map.current?.flyToPoint(ev.lng, ev.lat, 8, innerWidth < 768 && innerHeight > 480 ? Math.round(innerHeight * 0.52) : undefined);
    setSel({ kind: "eonet", props: ev });
  }

  function openWindForecast(pt: WindPoint) {
    setSel(null);
    setDockPanel("none");
    map.current?.flyToPoint(pt.lng, pt.lat, 9);
    setForecastTarget({ title: pt.name, lat: pt.lat, lng: pt.lng, state: pt.state });
  }

  function toggleAreaForecast() {
    setSel(null);
    setDockPanel("none");
    if (forecastTarget !== null) {
      setForecastTarget(null);
      return;
    }
    const bbox = areaBbox(stations, area);
    const lat = userPos?.lat ?? (bbox[1] + bbox[3]) / 2;
    const lng = userPos?.lng ?? (bbox[0] + bbox[2]) / 2;
    setForecastTarget({
      title: areaLabel(area, lang),
      lat: Number.isFinite(lat) ? lat : 3.14,
      lng: Number.isFinite(lng) ? lng : 101.69,
      state: area.kind === "state" ? area.state : area.kind === "zone" ? ZONES[area.id][0] : "KUALA LUMPUR",
    });
  }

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
    const f = scoped.find((x) => x.properties.id === next); if (f) openStation(f);
  }
  const jump = (s: Severity) => step(s, 1);
  const cycle: Cycle | null = (() => {
    if (sel?.kind !== "station" || !isSev(sel.props.status) || sel.props.health !== "LIVE" || !inArea({ properties: sel.props } as StationFeature, area)) return null;
    const s = sel.props.status, ids = orderOf(s), i = ids.indexOf(sel.props.id);
    if (i < 0) return null;
    return { label: `${t(lang, SEV_KEY[s])} · ${areaLabel(area, lang)}`, index: i + 1, total: ids.length, onPrev: () => step(s, -1), onNext: () => step(s, 1) };
  })();

  function located(p: { lng: number; lat: number }) {
    setUserPos(p); order.current = null;
    const st = stateNear(stations, p.lng, p.lat);
    if (st) setArea({ kind: "state", state: st });
  }
  async function nearMe() { try { const p = await map.current?.locate(); if (p) located(p); } catch (e) { setNotice((e as Error).message); } }
  function pick(id: string) { const f = scoped.find((x) => x.properties.id === id); if (f) openStation(f); }

  const staleMin = bundle?.meta.jps_last_sync_utc ? (Date.now() - Date.parse(bundle.meta.jps_last_sync_utc)) / 60_000 : 0;
  const sheetOpen = sel !== null || reporting || forecastTarget !== null;
  const edge = { left: "max(12px, env(safe-area-inset-left))", right: "max(12px, env(safe-area-inset-right))" };
  const top = "max(12px, env(safe-area-inset-top))";
  const bottom = "max(12px, env(safe-area-inset-bottom))";

  return (
    <div className="relative h-full w-full overflow-hidden">
      <a href="#alerts" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById("alerts")?.focus(); }}>{t(lang, "skip")}</a>
      <MapView
        ref={map}
        outline={outline}
        bundle={bundle}
        showStaleFaulty={showBad}
        showNormal={showNormal}
        showRainfall={showRainfall}
        showWind={showWind}
        wind={wind}
        onSelectWind={openWindForecast}
        gibsPrecip={gibsPrecip}
        gibsFlood={gibsFlood}
        radar={radar}
        radarOn={radarOn}
        radarFrame={frame}
        theme={theme}
        selectedId={sel?.props.id ?? null}
        stale={Boolean(bundle?.meta.jps_last_sync_utc) && staleMin > 60}
        onSelect={(s) => { if (s) { setForecastTarget(null); setDockPanel("none"); } setSel(s); }}
        crosshair={reporting}
        onRadarLoaded={setRadarLoaded}
        onRadarError={() => { setRadarErr("busy"); setPlaying(false); }}
        inset={inset}
      />

      {/* Top-left: brand + search + area picker, then static MET warning bar */}
      <div ref={topRef} className="pointer-events-none absolute z-10 flex flex-col items-start gap-2 [&>*]:pointer-events-auto" style={{ top, left: edge.left, maxWidth: "min(960px, calc(100% - 4.25rem))" }}>
        <AreaBar
          lang={lang}
          area={area}
          onArea={chooseArea}
          stateCounts={stateCounts}
          onNearMe={() => void nearMe()}
          stations={stations}
          rainfallStations={rainfallStations}
          eonetEvents={eonetEvents}
          onPickStation={openStation}
          onPickRainfall={openRainfall}
          onPickEonet={openEonet}
        />
        <WarningChip
          warnings={bundle?.warnings ?? []}
          lang={lang}
          area={area}
          areaStates={areaStates}
          onSelectState={(state) => chooseArea({ kind: "state", state })}
        />
        {bundle?.fallbackMode && <Banner lang={lang} message={t(lang, "fallbackNotice")} retryLabel={t(lang, "retryGauges")} onRetry={() => load(true)} />}
        {loadErr && <Banner lang={lang} message={t(lang, "refreshError")} retryLabel={t(lang, "retryReadings")} onRetry={() => load(true)} />}
        {radarErr && <Banner lang={lang} message={t(lang, radarErr === "busy" ? "radarBusy" : "radarError")} retryLabel={t(lang, "retryRadar")} onRetry={() => { setRadarErr(null); setRadarLoaded([]); setRadar(null); setRadarOn(true); }} />}
        {notice && <p role="status" className="fade glass r-dock px-3 py-2 text-xs font-medium">{notice}</p>}
      </div>

      {/* Top-right: utility rail */}
      <div ref={railRef} className="absolute z-10" style={{ top, right: edge.right }}>
        <UtilityRail map={map} lang={lang} onLang={() => setLang(lang === "en" ? "bm" : "en")} theme={theme} onTheme={toggleTheme} onError={setNotice} onLocated={located} />
      </div>

      {/* Bottom HUD: compact 4-button dock on mobile; full status dock + Info/Report CTA on desktop */}
      <div ref={bottomRef} className={`hud-bottom pointer-events-none absolute z-10 flex flex-col gap-2 md:flex-row md:items-end md:justify-between [&>*]:pointer-events-auto ${sheetOpen ? "max-md:hidden" : ""}`} style={{ left: edge.left, right: edge.right, bottom }}>
        {!reporting && (
          // Shrink-wraps its visible controls: with the severity pills hidden (fallback/empty), flex-1 left a long blank bar.
          <div className="dock-wrap min-w-0 md:w-fit md:max-w-[min(64rem,calc(100vw-16rem))]">
            <Dock
              bundle={bundle}
              lang={lang}
              error={loadErr}
              activePanel={dockPanel}
              onPanel={setDockPanel}
              forecastOpen={forecastTarget !== null}
              onToggleForecast={toggleAreaForecast}
              onOpenReport={() => { setSel(null); setForecastTarget(null); setReporting(true); }}
              radarOn={radarOn}
              onRadar={setRadarVisible}
              radar={radar}
              radarLoaded={radarLoaded}
              regionLabel={areaLabel(area, lang)}
              counts={counts}
              national={national}
              attention={attention}
              heavyRain={heavyRain}
              eonetEvents={eonetEvents}
              onPick={pick}
              onPickRainfall={openRainfall}
              onPickEonet={openEonet}
              frame={frame}
              playing={playing}
              onFrame={setFrame}
              onPlaying={setPlaying}
              showBad={showBad}
              onShowBad={setShowBad}
              showNormal={showNormal}
              onShowNormal={setShowNormal}
              showRainfall={showRainfall}
              onShowRainfall={setShowRainfall}
              showWind={showWind}
              onShowWind={setShowWind}
              gibsPrecip={gibsPrecip}
              onGibsPrecip={setGibsPrecip}
              gibsFlood={gibsFlood}
              onGibsFlood={setGibsFlood}
              onJump={jump}
            />
          </div>
        )}
        {!sheetOpen && (
          <div className="dock-cta-row hidden items-center justify-end gap-2 md:ml-auto md:flex">
            <InfoChip lang={lang} />
            <button type="button" onClick={() => { setDockPanel("none"); setReporting(true); }} className="btn btn-primary r-dock !min-h-[48px] gap-2 px-4 text-sm">
              <ReportFloodIcon size={18} />{t(lang, "report")}
            </button>
          </div>
        )}
      </div>

      {/* Floating mobile Info button tucked cleanly above bottom dock on the right */}
      {!sheetOpen && (
        <div className="absolute z-10 md:hidden" style={{ right: edge.right, bottom: "calc(max(12px, env(safe-area-inset-bottom)) + 68px)" }}>
          <InfoChip lang={lang} />
        </div>
      )}

      <Drawer sel={sel} lang={lang} ageLevel={dataAge(bundle?.meta.jps_last_sync_utc).level} cycle={cycle} onClose={() => setSel(null)} />
      <ForecastSheet
        open={forecastTarget !== null}
        title={forecastTarget?.title ?? areaLabel(area, lang)}
        lat={forecastTarget?.lat ?? 3.14}
        lng={forecastTarget?.lng ?? 101.69}
        district={forecastTarget?.district}
        state={forecastTarget?.state}
        lang={lang}
        onClose={() => setForecastTarget(null)}
      />
      {reporting && <ReportModal lang={lang} map={map} inset={inset} onInset={setInset} onClose={() => setReporting(false)} onDone={() => { setTimeout(() => void load(true), 800); }} />}
    </div>
  );
}
