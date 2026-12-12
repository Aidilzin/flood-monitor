import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Camera,
  ChevronLeft, ChevronRight, CircleHelp, ExternalLink, ShieldCheck, ShieldQuestion,
  Siren, Wrench, X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtMyt } from "../../shared/time";
import { fetchHistory, fetchRainfallBaseline } from "../api";
import { DEPTH_LABEL, t, type Key, type Lang } from "../i18n";
import { stateLabel } from "../regions";
import type { ClusterProps, EonetEventItem, RainfallBaselineResult, RainfallStationProps, Selection, StationProps } from "../types";
import { useDialog } from "../useDialog";
import { DiffDeltaPill } from "../vault/diff-delta-pill";
import { InlineSparkline } from "../vault/inline-sparkline";
import { Emergency } from "./Emergency";
import { ForecastContent } from "./ForecastSheet";
import {
  CategoryWarningIcon, CommunityReportIcon, HazardLevelIcon, NormalGaugeIcon,
  RiverGaugeIcon, SatelliteIcon, SilentGaugeIcon, WeatherForecastIcon,
} from "./icons/BnjrIcons";

const STATUS: Record<string, { color: string; icon: ReactNode; key: Key }> = {
  NORMAL: { color: "var(--st-normal)", icon: <NormalGaugeIcon size={15} />, key: "normal" },
  ALERT: { color: "var(--st-alert)", icon: <CategoryWarningIcon size={15} />, key: "alert" },
  WARNING: { color: "var(--st-warning)", icon: <Siren size={15} strokeWidth={1.5} aria-hidden />, key: "warningSev" },
  DANGER: { color: "var(--st-danger)", icon: <HazardLevelIcon size={15} />, key: "danger" },
  UNKNOWN: { color: "var(--fui-ink-muted)", icon: <CircleHelp size={15} strokeWidth={1.5} aria-hidden />, key: "normal" },
};
const HEALTH: Record<string, { color: string; icon: ReactNode; key: Key }> = {
  LIVE: { color: "var(--st-normal)", icon: <NormalGaugeIcon size={14} />, key: "healthLive" },
  STALE: { color: "var(--fui-ink-muted)", icon: <SilentGaugeIcon size={14} />, key: "healthStale" },
  FAULTY: { color: "var(--fui-ink-muted)", icon: <Wrench size={14} strokeWidth={1.5} aria-hidden />, key: "healthFaulty" },
};

export interface Cycle { label: string; index: number; total: number; onPrev: () => void; onNext: () => void }

export function Drawer({ sel, lang, ageLevel, cycle, onClose }: { sel: Selection | null; lang: Lang; ageLevel: "fresh" | "late" | "stale"; cycle: Cycle | null; onClose: () => void }) {
  const [dy, setDy] = useState(0);
  const y0 = useRef<number | null>(null);
  const x0 = useRef<number | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => setDy(0), [sel]);
  useDialog(box, onClose, sel !== null);
  if (!sel) return null;

  const down = (e: React.PointerEvent) => { y0.current = e.clientY; x0.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => { if (y0.current != null) setDy(Math.max(0, e.clientY - y0.current)); };
  const up = (e: React.PointerEvent) => {
    if (y0.current == null) return;
    const dx = x0.current == null ? 0 : e.clientX - x0.current;
    y0.current = null; x0.current = null;
    if (cycle && Math.abs(dx) > 60 && Math.abs(dx) > dy) { setDy(0); if (dx < 0) cycle.onNext(); else cycle.onPrev(); return; }
    if (dy > 70) onClose(); else setDy(0);
  };
  const urgent = sel.kind === "station" && (sel.props.status === "DANGER" || sel.props.status === "WARNING");
  const kindLabel =
    sel.kind === "station" ? t(lang, "riverGauge")
    : sel.kind === "rainfall" ? t(lang, "rainfallGauge")
    : sel.kind === "eonet" ? t(lang, "eonetHeading")
    : t(lang, "communityReport");

  return (
    <aside
      ref={box}
      role="dialog"
      aria-label={sel.kind === "station" ? t(lang, "gaugeDetails") : sel.kind === "eonet" ? t(lang, "eonetHeading") : t(lang, "clusterDetails")}
      className="drawer-sheet sheet glass r-sheet absolute inset-x-3 bottom-3 z-20 max-h-[min(74dvh,calc(100dvh-7rem))] overflow-y-auto overscroll-contain px-5 pb-0 pt-2 md:inset-x-auto md:bottom-auto md:right-[4.75rem] md:top-3 md:max-h-[calc(100%-1.5rem)] md:w-[23rem] md:pt-4"
      style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: y0.current == null ? "transform .18s ease" : "none", background: "var(--fui-surface)" }}
    >
      <div className="drawer-grab md:hidden touch-none py-2" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><div className="grab" /></div>
      <div className="flex items-center justify-between gap-1">
        {cycle && cycle.total > 1 ? (
          <div className="-ml-2 flex min-w-0 items-center" role="group" aria-label={cycle.label}>
            <button type="button" className="btn shrink-0 !px-0" onClick={cycle.onPrev} aria-label={`${t(lang, "prevGauge")}: ${cycle.label}`}><ChevronLeft size={20} strokeWidth={1.5} aria-hidden /></button>
            <span className="num truncate text-[13px] font-semibold" aria-live="polite">{cycle.index} {t(lang, "ofWord")} {cycle.total} · {cycle.label}</span>
            <button type="button" className="btn shrink-0 !px-0" onClick={cycle.onNext} aria-label={`${t(lang, "nextGauge")}: ${cycle.label}`}><ChevronRight size={20} strokeWidth={1.5} aria-hidden /></button>
          </div>
        ) : (
          <span className="lbl inline-flex items-center gap-1.5">
            {sel.kind === "station" ? <RiverGaugeIcon size={14} /> : sel.kind === "rainfall" ? <WeatherForecastIcon size={14} /> : sel.kind === "eonet" ? <SatelliteIcon size={14} /> : <CommunityReportIcon size={14} />}
            {kindLabel}
          </span>
        )}
        <button type="button" onClick={onClose} aria-label={t(lang, "closeDetails")} className="btn -mr-2 shrink-0 !px-0"><X size={20} strokeWidth={1.5} aria-hidden /></button>
      </div>

      {sel.kind === "station" && <StationPanel p={sel.props} coords={sel.coords} lang={lang} ageLevel={ageLevel} />}
      {sel.kind === "rainfall" && <RainfallPanel p={sel.props} coords={sel.coords} lang={lang} />}
      {sel.kind === "eonet" && <EonetPanel ev={sel.props} lang={lang} />}
      {sel.kind === "cluster" && <ClusterPanel p={sel.props} lang={lang} />}

      <div className="drawer-emergency sticky bottom-0 -mx-5 mt-4 border-t border-[var(--fui-border)] px-5 pt-3" style={{ background: "var(--fui-surface)", paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))", display: urgent ? undefined : "none" }}>
        {urgent && <Emergency lang={lang} className="w-full" />}
      </div>
      {!urgent && <div style={{ height: "max(1.25rem, env(safe-area-inset-bottom))" }} />}
    </aside>
  );
}

/** Lazy-loaded NASA POWER 7-day catchment rainfall baseline block (explicitly lagged, not live). */
function NasaPowerBlock({ lat, lng, lang }: { lat: number; lng: number; lang: Lang }) {
  const [baseline, setBaseline] = useState<RainfallBaselineResult | null | "error">(null);

  useEffect(() => {
    let live = true;
    setBaseline(null);
    fetchRainfallBaseline(lat, lng)
      .then((res) => { if (live) setBaseline(res); })
      .catch(() => { if (live) setBaseline("error"); });
    return () => { live = false; };
  }, [lat, lng]);

  const fmtDate = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat(lang === "bm" ? "ms-MY" : "en-MY", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
  };

  return (
    <section className="mt-5 border-t border-[var(--fui-border)] pt-4">
      <h3 className="lbl flex items-center gap-1.5"><SatelliteIcon size={14} />{t(lang, "powerHeading")}</h3>
      {baseline === null ? (
        <p className="mt-1.5 text-xs text-[var(--fui-ink-muted)]">{t(lang, "loadingShort")}</p>
      ) : baseline === "error" ? (
        <p className="mt-1.5 text-xs text-[var(--fui-ink-muted)]">{t(lang, "powerUnavailable")}</p>
      ) : baseline.daysCount === 0 ? (
        <p className="mt-1.5 text-xs text-[var(--fui-ink-muted)]">{t(lang, "powerNoDays")}</p>
      ) : (
        <div className="mt-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="mono text-2xl font-semibold tracking-tight">
              {baseline.totalMm.toFixed(1)}<span className="ml-1 text-xs font-normal text-[var(--fui-ink-muted)]">mm</span>
            </span>
            <span className="mono text-xs text-[var(--fui-ink-muted)]">
              {baseline.startDate && baseline.endDate ? `${fmtDate(baseline.startDate)} – ${fmtDate(baseline.endDate)} UTC` : `${baseline.daysCount}d`}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-[var(--fui-ink-muted)]">{t(lang, "powerLagNote")}</p>
          {baseline.daily.length >= 2 && (
            <div className="mt-2">
              <InlineSparkline
                data={baseline.daily.map((d) => d.mm)}
                label={t(lang, "powerDailyLabel")}
                unit=" mm"
                height={62}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function LevelBar({ p, lang }: { p: StationProps; lang: Lang }) {
  if (p.level == null) return null;
  const all: [string, number | null | undefined, string][] = [["normal", p.normal, "var(--st-normal)"], ["alert", p.alert, "var(--st-alert)"], ["warningSev", p.warning, "var(--st-warning)"], ["danger", p.danger, "var(--st-danger)"]];
  const marks = all.flatMap(([n, v, c]) => (v == null ? [] : [[t(lang, n as Key), v, c] as [string, number, string]]));
  const max = Math.max(p.level, ...marks.map((m) => m[1])) * 1.15 || 1;
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const fill = STATUS[p.status]?.color ?? "var(--fui-signal-active)";
  return (
    <div className="mt-3">
      <div className="relative mt-3 h-2 rounded-full bg-[var(--fui-elevated)] ring-1 ring-[var(--fui-border)]" role="meter" aria-valuenow={p.level} aria-valuemin={0} aria-valuemax={+max.toFixed(2)} aria-label={t(lang, "levelMeter")}>
        <div className="h-2 rounded-full transition-[width] duration-[180ms]" style={{ width: pct(Math.max(0, p.level)), background: fill }} />
        {marks.map(([name, v, color]) => <span key={name} title={`${name} ${v} m`} className="absolute top-[-4px] h-4 w-[3px] -translate-x-1/2 rounded-full ring-1 ring-[var(--glass-bg-solid)]" style={{ left: pct(v), background: color }} />)}
      </div>
      <ul className="mono mt-2.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
        {marks.length ? marks.map(([name, v, color]) => <li key={name} className="flex items-center gap-1" style={{ color }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />{name} {t(lang, "levelWord")} {v} m</li>) : <li className="text-[var(--fui-ink-muted)]">{t(lang, "noThresholds")}</li>}
      </ul>
      <details className="group mt-1 text-xs text-[var(--fui-ink-muted)]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 font-medium"><ChevronRight size={14} aria-hidden className="transition-transform group-open:rotate-90" />{t(lang, "howLevels")}</summary>
        <p className="leading-snug">{t(lang, "howLevelsBody")}</p>
      </details>
    </div>
  );
}

function StatusBand({ p, lang, old }: { p: StationProps; lang: Lang; old: boolean }) {
  const st = STATUS[p.status];
  if (!st || p.status === "UNKNOWN" || p.level == null) return null;
  const thr = p.status === "ALERT" ? p.alert : p.status === "WARNING" ? p.warning : p.status === "DANGER" ? p.danger : p.normal;
  const name = t(lang, st.key);
  const lvl = name.toLowerCase();
  const text = p.status === "NORMAL" ? t(lang, "bandNormal")
    : thr != null ? (lang === "bm" ? `${name}. ${p.level >= thr ? "Pada atau melebihi" : "Hampir"} ${t(lang, "levelWord")} ${lvl} ${thr} m.` : `${name}. ${p.level >= thr ? "At or above" : "Near"} the ${lvl} level of ${thr} m.`)
    : lang === "bm" ? `${name}: ${t(lang, "levelWord")} dicapai.` : `${name} level reached.`;
  return (
    <div role="status" className="mt-3 flex items-start gap-2 rounded-xl p-3 text-sm font-semibold leading-snug" style={{ color: st.color, background: `color-mix(in srgb, ${st.color} 11%, transparent)`, border: `1px solid color-mix(in srgb, ${st.color} 32%, transparent)` }}>
      <span className="mt-0.5 shrink-0">{st.icon}</span><span>{text}{old && p.updated ? ` (${t(lang, "asOf")} ${fmtMyt(p.updated, true)} MYT)` : ""}</span>
    </div>
  );
}

function StationPanel({ p, coords, lang, ageLevel }: { p: StationProps; coords: [number, number]; lang: Lang; ageLevel: "fresh" | "late" | "stale" }) {
  const [tab, setTab] = useState<"live" | "forecast">("live");
  const health = p.health === "LIVE" && ageLevel !== "fresh" ? "STALE" : p.health;
  const [hist, setHist] = useState<{ t: string; v: number }[] | null | "error">(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    setTab("live");
    setHist(null);
    let live = true;
    fetchHistory(p.id).then((r) => live && setHist(r.points)).catch(() => live && setHist("error"));
    return () => { live = false; };
  }, [p.id, tries]);

  const TrendIcon = p.trend === "RISING" ? ArrowUpRight : p.trend === "FALLING" ? ArrowDownRight : ArrowRight;
  const rise = p.rise;
  const trend = p.trend === "RISING" ? t(lang, "rising") : p.trend === "FALLING" ? t(lang, "falling") : p.trend === "STEADY" ? t(lang, "steady") : null;
  const hMeta = HEALTH[health]!;
  const sMeta = STATUS[p.status]!;

  return (
    <div>
      <div className="mt-1">
        <h2 tabIndex={-1} className="text-xl font-semibold leading-tight tracking-tight outline-none">{p.name}</h2>
        <p className="mt-0.5 text-xs text-[var(--fui-ink-muted)]">
          {[p.district, p.state ? stateLabel(p.state.toUpperCase(), lang) : null].filter(Boolean).join(", ")}
          {" · "}
          <span className="font-semibold" style={{ color: hMeta.color }}>{t(lang, hMeta.key)}</span>
          {" · "}
          <span className="font-semibold" style={{ color: sMeta.color }}>{t(lang, sMeta.key)}</span>
        </p>
      </div>

      {/* Live vs Forecast & Wind tabs */}
      <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-[var(--fui-elevated)] p-1" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "live"}
          onClick={() => setTab("live")}
          className={`min-h-10 rounded-md px-3 text-xs font-semibold transition-colors ${tab === "live" ? "bg-[var(--seg-active)] text-[var(--seg-active-ink)]" : "text-[var(--fui-ink-muted)] hover:text-[var(--fui-ink)]"}`}
        >
          {t(lang, "tabLive")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "forecast"}
          onClick={() => setTab("forecast")}
          className={`min-h-10 rounded-md px-3 text-xs font-semibold transition-colors ${tab === "forecast" ? "bg-[var(--seg-active)] text-[var(--seg-active-ink)]" : "text-[var(--fui-ink-muted)] hover:text-[var(--fui-ink)]"}`}
        >
          {t(lang, "tabForecast")}
        </button>
      </div>

      {tab === "forecast" ? (
        <div className="mt-3">
          <ForecastContent lat={coords[1]} lng={coords[0]} district={p.district} state={p.state} lang={lang} />
        </div>
      ) : (
        <>
          <StatusBand p={p} lang={lang} old={ageLevel !== "fresh"} />
          {p.reason && <p className="mt-3 rounded-lg bg-[var(--fui-elevated)] p-3 text-xs leading-snug">{p.reason}</p>}
          <p className="mono mt-4 text-4xl font-semibold tracking-tight">{p.level != null ? p.level.toFixed(2) : "—"}<span className="ml-1 text-base text-[var(--fui-ink-muted)]">m</span></p>
          <LevelBar p={p} lang={lang} />
          <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
            {trend && <div><dt className="lbl">{t(lang, "waterLevel")}</dt><dd className="flex items-center gap-1 font-medium"><TrendIcon size={16} aria-hidden />{trend}</dd></div>}
            {rise != null && Math.abs(rise) >= 0.005 && <div><dt className="lbl">{t(lang, "changePerHour")}</dt><dd><DiffDeltaPill delta={`${rise > 0 ? "+" : ""}${rise.toFixed(2)} m/hr`} label="" polarity={rise > 0.02 ? "negative" : rise < -0.02 ? "positive" : "neutral"} direction={rise > 0.02 ? "up" : rise < -0.02 ? "down" : "flat"} /></dd></div>}
            {p.etaMin != null && <div className="col-span-2"><dt className="lbl">{t(lang, "etaTitle")}</dt><dd className="mono">{t(lang, "etaAbout")} {Math.floor(p.etaMin / 60)} {t(lang, "hrAgo")} {p.etaMin % 60} min {t(lang, "etaRate")}</dd></div>}
            {p.rain1h != null && <div><dt className="lbl">{t(lang, "rainHour")}</dt><dd className="mono">{p.rain1h} mm</dd></div>}
            <div className="col-span-2"><dt className="lbl">{t(lang, "lastReading")}</dt><dd className="mono">{fmtMyt(p.updated, true)} MYT</dd></div>
          </dl>
          <h3 className="lbl mt-5">{t(lang, "last6h")}</h3>
          {hist === null ? <p className="text-xs text-[var(--fui-ink-muted)]">{t(lang, "loadingShort")}</p>
            : hist === "error" ? <p className="flex items-center gap-2 text-xs text-[var(--fui-ink-muted)]">{t(lang, "historyError")}<button type="button" className="btn text-xs" onClick={() => setTries((n) => n + 1)}>{t(lang, "retryHistory")}</button></p>
            : hist.length >= 2 ? <InlineSparkline data={hist.map((h) => h.v)} label={t(lang, "waterLevel")} unit=" m" height={76} />
            : <p className="text-xs leading-snug text-[var(--fui-ink-muted)]">{hist.length ? t(lang, "oneReading") : ["SELANGOR", "KUALA LUMPUR", "PUTRAJAYA"].includes(p.state.toUpperCase()) ? t(lang, "noReadings6h") : t(lang, "historyScope")}</p>}

          {/* Lazy-loaded NASA POWER 7-day catchment rainfall baseline */}
          <NasaPowerBlock lat={coords[1]} lng={coords[0]} lang={lang} />
        </>
      )}
    </div>
  );
}

function RainfallPanel({ p, coords, lang }: { p: RainfallStationProps; coords: [number, number]; lang: Lang }) {
  const [tab, setTab] = useState<"live" | "forecast">("live");
  useEffect(() => setTab("live"), [p.id]);
  return (
    <div>
      <div className="mt-1">
        <h2 tabIndex={-1} className="text-xl font-semibold leading-tight tracking-tight outline-none">{p.name}</h2>
        <p className="mt-0.5 text-xs text-[var(--fui-ink-muted)]">{[p.district, p.state ? stateLabel(p.state.toUpperCase(), lang) : null].filter(Boolean).join(", ")}</p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-[var(--fui-elevated)] p-1" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "live"} onClick={() => setTab("live")} className={`min-h-10 rounded-md px-3 text-xs font-semibold ${tab === "live" ? "bg-[var(--seg-active)] text-[var(--seg-active-ink)]" : "text-[var(--fui-ink-muted)]"}`}>{t(lang, "tabLive")}</button>
        <button type="button" role="tab" aria-selected={tab === "forecast"} onClick={() => setTab("forecast")} className={`min-h-10 rounded-md px-3 text-xs font-semibold ${tab === "forecast" ? "bg-[var(--seg-active)] text-[var(--seg-active-ink)]" : "text-[var(--fui-ink-muted)]"}`}>{t(lang, "tabForecast")}</button>
      </div>
      {tab === "forecast" ? (
        <div className="mt-3"><ForecastContent lat={coords[1]} lng={coords[0]} district={p.district} state={p.state} lang={lang} /></div>
      ) : (
        <>
          <p className="mono mt-4 flex items-baseline gap-1 text-4xl font-semibold tracking-tight text-[var(--fui-signal-active)]">
            <WeatherForecastIcon size={24} className="mr-1 self-center" />
            {p.rain1h != null ? p.rain1h.toFixed(1) : "—"}
            <span className="text-base font-normal text-[var(--fui-ink-muted)]">mm/h</span>
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            {p.rainStatus && <div><dt className="lbl">{t(lang, "rainIntensity")}</dt><dd className="font-medium">{p.rainStatus}</dd></div>}
            <div className="col-span-2"><dt className="lbl">{t(lang, "lastReading")}</dt><dd className="mono">{fmtMyt(p.updated, true)} MYT</dd></div>
          </dl>
          <NasaPowerBlock lat={coords[1]} lng={coords[0]} lang={lang} />
        </>
      )}
    </div>
  );
}

function EonetPanel({ ev, lang }: { ev: EonetEventItem; lang: Lang }) {
  const isStorm = ev.category === "severeStorms";
  const tone = isStorm ? "var(--wx)" : "var(--eonet)";
  return (
    <div>
      <div className="mt-1">
        <p className="text-xs font-semibold" style={{ color: tone }}>
          {isStorm ? t(lang, "eonetStorm") : t(lang, "eonetFlood")}
        </p>
        <h2 tabIndex={-1} className="mt-1 text-xl font-semibold leading-tight tracking-tight outline-none">{ev.title}</h2>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        {ev.eventDate && (
          <div className="col-span-2">
            <dt className="lbl">{t(lang, "eonetUpdated")}</dt>
            <dd className="mono">{fmtMyt(ev.eventDate, true)} MYT</dd>
          </div>
        )}
        <div>
          <dt className="lbl">{t(lang, "eonetCoordinates")}</dt>
          <dd className="mono text-xs">{ev.lat.toFixed(3)}, {ev.lng.toFixed(3)}</dd>
        </div>
        {ev.magnitudeValue != null && (
          <div>
            <dt className="lbl">Magnitude</dt>
            <dd className="mono">{ev.magnitudeValue} {ev.magnitudeUnit ?? ""}</dd>
          </div>
        )}
      </dl>
      <p className="mt-4 rounded-lg bg-[var(--fui-elevated)] p-3 text-xs leading-snug text-[var(--fui-ink-muted)]">
        {t(lang, "eonetContextNote")}
      </p>
      {(ev.sources.length > 0 || ev.link) && (
        <div className="mt-4 border-t border-[var(--fui-border)] pt-3">
          <h3 className="lbl">{t(lang, "eonetSources")}</h3>
          <ul className="mt-1.5 space-y-1.5">
            {ev.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-[var(--fui-signal-active)] underline underline-offset-2">
                  <ExternalLink size={13} aria-hidden />{s.id}
                </a>
              </li>
            ))}
            {ev.link && (
              <li>
                <a href={ev.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-[var(--fui-ink-muted)] underline underline-offset-2 hover:text-[var(--fui-signal-active)]">
                  <ExternalLink size={13} aria-hidden />NASA EONET JSON
                </a>
              </li>
            )}
          </ul>
        </div>
      )}
      <NasaPowerBlock lat={ev.lat} lng={ev.lng} lang={lang} />
    </div>
  );
}

const TIER: Record<string, { color: string; icon: ReactNode; key: Key }> = {
  UNVERIFIED: { color: "var(--fui-ink-muted)", icon: <ShieldQuestion size={14} strokeWidth={1.5} aria-hidden />, key: "tierUnverified" },
  LIKELY: { color: "var(--st-alert)", icon: <ShieldCheck size={14} strokeWidth={1.5} aria-hidden />, key: "tierLikely" },
  CONFIRMED: { color: "var(--st-danger)", icon: <ShieldCheck size={14} strokeWidth={1.5} aria-hidden />, key: "tierConfirmed" },
};

function ClusterPanel({ p, lang }: { p: ClusterProps; lang: Lang }) {
  const d = DEPTH_LABEL[p.maxDepth]!;
  const tier = TIER[p.tier]!;
  return (
    <div>
      <div className="mt-1">
        <h2 tabIndex={-1} className="text-xl font-semibold leading-tight tracking-tight outline-none">{p.label ?? t(lang, "communityHeading")}</h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--fui-ink-muted)]">
          <span className="inline-flex items-center gap-1 font-semibold" style={{ color: tier.color }}>{tier.icon}{t(lang, tier.key)}</span>
          <span>·</span>
          <span>{p.count} {t(lang, p.count === 1 ? "reportWord" : "reportsWord")}</span>
          <span>·</span>
          <span>{t(lang, "maxWord")} <b className="text-[var(--fui-ink)]">{lang === "bm" ? d.bm : d.en}</b></span>
        </p>
      </div>
      {p.summary && <p className="mt-2 text-sm">{p.summary}</p>}
      <p className="mt-1 text-xs leading-snug text-[var(--fui-ink-muted)]">{t(lang, "pinsExpire")}</p>
      <ul className="mt-4 space-y-2">
        {p.reports.map((r, i) => (
          <li key={i} className="rounded-xl border border-[var(--fui-border)] bg-[var(--fui-elevated)] p-3 text-sm">
            <div className="lbl flex justify-between"><span className="font-semibold text-[var(--fui-ink)]">{lang === "bm" ? (DEPTH_LABEL[r.depth] ?? d).bm : (DEPTH_LABEL[r.depth] ?? d).en}</span><span className="mono">{fmtMyt(r.created, true)} MYT</span></div>
            {r.note && <p className="mt-1 break-words">{r.note}</p>}
            {r.media ? <a href={r.media} target="_blank" rel="noopener noreferrer"><img src={r.media} alt={t(lang, "photoAlt")} loading="lazy" className="mt-2 max-h-44 w-full rounded-lg object-cover" /></a>
              : <p className="mt-1 flex items-center gap-1 text-xs text-[var(--fui-ink-muted)]"><Camera size={12} aria-hidden /> {t(lang, "noPhoto")}</p>}
          </li>
        ))}
      </ul>
      <div style={{ height: 8 }} />
    </div>
  );
}
