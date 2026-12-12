import { CloudFog, Info, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { fmtMyt } from "../../shared/time";
import { t, type Lang } from "../i18n";
import type { Bundle, EonetEventItem, Feature, RadarData, RainfallStationProps } from "../types";
import { firstVisible, setReturnFocus, useDismiss } from "../useDialog";
import {
  AlertsBellIcon,
  CategoryWarningIcon,
  FloodExtentIcon,
  MapLayersIcon,
  NormalGaugeIcon,
  RainRadarIcon,
  ReportFloodIcon,
  SatelliteIcon,
  SilentGaugeIcon,
  TimerDurationIcon,
  WeatherForecastIcon,
  WindVectorsIcon,
} from "./icons/BnjrIcons";
import { RadarBar } from "./RadarBar";

export type Severity = "DANGER" | "WARNING" | "ALERT";
export type DockPanel = "none" | "alerts" | "layers";

// Count numerals are 13px: pull the status hue 25% toward the theme ink (darker in light, lighter in dark) so
// orange/amber clear APCA Lc 75 on the glass dock as well as WCAG AA; the dot keeps the pure status colour.
const ink = (c: string) => `color-mix(in srgb, ${c} 75%, var(--fui-ink))`;
const SEV: { k: Severity; key: "danger" | "warningSev" | "alert"; dot: string; text: string }[] = [
  { k: "DANGER", key: "danger", dot: "var(--dot-danger)", text: ink("var(--st-danger)") },
  { k: "WARNING", key: "warningSev", dot: "var(--dot-warning)", text: ink("var(--st-warning)") },
  { k: "ALERT", key: "alert", dot: "var(--dot-alert)", text: ink("var(--st-alert)") },
];
export interface Attention { id: string; name: string; district: string | null; status: Severity; level: number | null; distKm?: number }

interface Props {
  bundle: Bundle | null;
  lang: Lang;
  error: string | null;
  activePanel: DockPanel;
  onPanel: (p: DockPanel) => void;
  forecastOpen: boolean;
  onToggleForecast: () => void;
  onOpenReport: () => void;
  radarOn: boolean;
  onRadar: (v: boolean) => void;
  radar: RadarData | null;
  frame: number;
  playing: boolean;
  radarLoaded: number[];
  onFrame: (i: number) => void;
  onPlaying: (p: boolean) => void;
  showBad: boolean;
  onShowBad: (v: boolean) => void;
  showNormal: boolean;
  onShowNormal: (v: boolean) => void;
  showRainfall: boolean;
  onShowRainfall: (v: boolean) => void;
  showWind: boolean;
  onShowWind: (v: boolean) => void;
  gibsPrecip: boolean;
  onGibsPrecip: (v: boolean) => void;
  gibsFlood: boolean;
  onGibsFlood: (v: boolean) => void;
  regionLabel: string;
  counts: Record<Severity, number>;
  national: Record<Severity, number>;
  attention: Attention[];
  heavyRain: Feature<RainfallStationProps>[];
  eonetEvents: EonetEventItem[];
  onPick: (id: string) => void;
  onPickRainfall: (f: Feature<RainfallStationProps>) => void;
  onPickEonet: (ev: EonetEventItem) => void;
  onJump: (s: Severity) => void;
}

export function dataAge(iso: string | null | undefined): { min: number; level: "fresh" | "late" | "stale" } {
  const min = iso ? Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000)) : Infinity;
  return { min, level: min > 60 ? "stale" : min > 20 ? "late" : "fresh" };
}
export function ageText(min: number, lang: Lang): string {
  if (!Number.isFinite(min)) return t(lang, "noData");
  if (min < 1) return t(lang, "justNow");
  if (min < 60) return `${min} ${t(lang, "minAgo")}`;
  return `${Math.floor(min / 60)} ${t(lang, "hrAgo")} ${min % 60} ${lang === "bm" ? "min lalu" : "min ago"}`;
}

function Switch({ checked, onChange, label, hint, icon }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; icon?: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start justify-between gap-3 py-1.5 text-sm font-medium">
      <span className="flex min-w-0 flex-1 items-start gap-2">
        {icon && <span className="mt-0.5 shrink-0 text-[var(--fui-ink-muted)]">{icon}</span>}
        <span className="min-w-0 flex-1">
          <span className="block leading-snug">{label}</span>
          {hint && <span className="mt-0.5 block text-[11px] font-normal leading-snug text-[var(--fui-ink-muted)]">{hint}</span>}
        </span>
      </span>
      <input type="checkbox" role="switch" aria-checked={checked} checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className="relative mt-0.5 h-6 w-10 shrink-0 rounded-full border border-[var(--fui-ink-faint)] bg-[var(--fui-elevated)] transition-colors duration-[180ms] peer-checked:border-transparent peer-checked:bg-[var(--fui-signal-active)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--fui-signal-active)] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-[var(--fui-ink-muted)] after:transition-transform after:duration-[180ms] peer-checked:after:translate-x-4 peer-checked:after:bg-white" />
    </label>
  );
}

/** Bottom status & navigation dock: compact 4-button thumb bar on mobile; severity quick-jumps, dedicated Alerts feed, Forecast, Radar & unified Layers (including NASA GIBS) on desktop. */
export function Dock(p: Props) {
  useDismiss(p.activePanel !== "none", () => p.onPanel("none"), "dock-panel");
  // The panels are role="dialog": move focus into them on open (after useDismiss above has recorded the opener,
  // so Escape still hands focus back to the Alerts/Layers button).
  const panelHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (p.activePanel !== "none") panelHeading.current?.focus({ preventScroll: true }); }, [p.activePanel]);
  const alertsBtnMobile = useRef<HTMLButtonElement>(null), alertsBtnDesktop = useRef<HTMLButtonElement>(null);
  /** Rows inside the Alerts panel unmount with it, so the drawer they open returns focus to the Alerts button. */
  const fromAlerts = () => setReturnFocus(firstVisible(alertsBtnMobile.current, alertsBtnDesktop.current));
  const m = p.bundle?.meta, c = m?.counts;
  const age = dataAge(m?.jps_last_sync_utc);
  const natTotal = p.national.DANGER + p.national.WARNING + p.national.ALERT;
  const regTotal = p.counts.DANGER + p.counts.WARNING + p.counts.ALERT;
  const alertBadgeCount = regTotal + p.eonetEvents.length + (p.bundle?.warnings.length ?? 0);
  const ageStr = ageText(age.min, p.lang);
  /** A valid snapshot with zero gauges is an empty state, not an all-clear. */
  const noGauges = !!m && !p.bundle?.fallbackMode && (p.bundle?.stations.features.length ?? 0) === 0;
  const activeOverlays = (p.radarOn ? 1 : 0) + (p.gibsPrecip ? 1 : 0) + (p.gibsFlood ? 1 : 0) + (p.showWind ? 1 : 0) + (p.showRainfall ? 1 : 0);

  const togglePanel = (target: DockPanel) => {
    const next = p.activePanel === target ? "none" : target;
    p.onPanel(next);
  };

  return (
    <div className="relative flex w-full flex-col gap-1.5 md:w-fit md:max-w-full md:items-start">
      {/* Only a real, old sync timestamp is "stale"; no timestamp yet (loading) has no age to report. */}
      {age.level === "stale" && Number.isFinite(age.min) && !p.bundle?.fallbackMode && (
        <p role="status" className="dock-stale glass r-dock flex items-start gap-2 px-3 py-2 text-xs font-medium leading-snug">
          <TimerDurationIcon size={15} className="mt-0.5 shrink-0" />
          {t(p.lang, "staleBanner").replace("{age}", ageStr.replace(/\s*(ago|lalu)$/, ""))}
        </p>
      )}
      {noGauges && (
        <p role="status" className="dock-empty glass r-dock flex items-start gap-2 px-3 py-2 text-xs font-medium leading-snug">
          <Info size={15} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--fui-ink-muted)]" aria-hidden />
          {t(p.lang, "noGaugesReporting")}
        </p>
      )}

      {/* Dedicated Alerts Feed Popover */}
      {p.activePanel === "alerts" && (
        <div
          data-popover="dock-panel"
          role="dialog"
          aria-label={t(p.lang, "alertsBtn")}
          className="sheet glass r-sheet absolute bottom-full left-0 z-30 mb-2 max-h-[min(62dvh,calc(100dvh-11rem))] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain p-4"
          style={{ background: "var(--glass-bg-solid)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 ref={panelHeading} tabIndex={-1} className="text-sm font-semibold outline-none">{t(p.lang, "alertsBtn")} · {p.regionLabel}</h2>
            <button type="button" className="btn -mr-2 !px-0" onClick={() => p.onPanel("none")} aria-label={t(p.lang, "closeAlerts")}><X size={16} strokeWidth={1.5} aria-hidden /></button>
          </div>

          {/* Mobile severity quick-jump row inside Alerts */}
          <div className="mt-2 grid grid-cols-3 gap-1.5 md:hidden">
            {SEV.map((s) => (
              <button key={s.k} type="button" className="sev justify-center !min-h-10 !px-2 text-xs" disabled={p.counts[s.k] === 0} onClick={() => { fromAlerts(); p.onJump(s.k); p.onPanel("none"); }}>
                <span className="sev-dot" data-k={s.k} style={{ ["--dot" as string]: s.dot }} aria-hidden />
                <span className="num" style={{ color: s.text }}>{p.counts[s.k]}</span>
                <span>{t(p.lang, s.key)}</span>
              </button>
            ))}
          </div>

          <h3 className="lbl mt-3">{t(p.lang, "attention")}</h3>
          {p.attention.length > 0 ? (
            <ul className="mt-1 divide-y divide-[var(--fui-border)]">
              {p.attention.map((a) => {
                const k = SEV.find((x) => x.k === a.status)!;
                return (
                  <li key={a.id}>
                    <button type="button" className="btn w-full !items-start !justify-start gap-2.5 !px-1 py-2 text-left" onClick={() => { fromAlerts(); p.onPick(a.id); p.onPanel("none"); }}>
                      <span className="sev-dot mt-1" data-k={a.status} style={{ ["--dot" as string]: k.dot }} aria-hidden />
                      <span className="min-w-0 flex-1 whitespace-normal">
                        <span className="line-clamp-2 block text-sm font-semibold">{a.name}</span>
                        <span className="mono block text-xs font-normal" style={{ color: k.text }}>
                          {t(p.lang, k.key)}{a.level != null ? ` · ${a.level.toFixed(2)} m` : ""}{a.distKm != null ? ` · ${a.distKm < 10 ? a.distKm.toFixed(1) : Math.round(a.distKm)} km ${t(p.lang, "nearYou")}` : a.district ? ` · ${a.district}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-[var(--fui-ink-muted)]">{t(p.lang, "noneNow")}{regTotal === 0 && natTotal > 0 ? ` (${natTotal} ${t(p.lang, "elsewhere")})` : ""}.</p>
          )}

          {/* Heavy JPS Rainfall Hotspots */}
          {p.heavyRain.length > 0 && (
            <div className="mt-3 border-t border-[var(--fui-border)] pt-3">
              <h3 className="lbl">{t(p.lang, "heavyRainHotspots")}</h3>
              <ul className="mt-1 divide-y divide-[var(--fui-border)]">
                {p.heavyRain.map((rf) => (
                  <li key={rf.properties.id}>
                    <button type="button" className="btn w-full !justify-between gap-2 !px-1 py-2 text-left text-xs" onClick={() => { fromAlerts(); p.onPickRainfall(rf); p.onPanel("none"); }}>
                      <span className="min-w-0 truncate font-semibold">{rf.properties.name}</span>
                      <span className="mono shrink-0 text-[var(--fui-signal-active)]">{rf.properties.rain1h?.toFixed(1)} mm/h</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Active NASA EONET Regional Events */}
          {p.eonetEvents.length > 0 && (
            <div className="mt-3 border-t border-[var(--fui-border)] pt-3">
              <h3 className="lbl flex items-center gap-1.5"><SatelliteIcon size={14} />{t(p.lang, "eonetSectionTitle")}</h3>
              <ul className="mt-1 divide-y divide-[var(--fui-border)]">
                {p.eonetEvents.map((ev) => (
                  <li key={ev.id}>
                    <button type="button" className="btn w-full !items-start !justify-start gap-2 !px-1 py-2 text-left" onClick={() => { fromAlerts(); p.onPickEonet(ev); p.onPanel("none"); }}>
                      <span className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rotate-45 rounded-[2px]" style={{ background: ev.category === "severeStorms" ? "var(--wx)" : "var(--eonet)" }} aria-hidden />
                      <span className="min-w-0 flex-1 whitespace-normal">
                        <span className="block text-xs font-semibold">{ev.title}</span>
                        <span className="mono block text-[11px] font-normal text-[var(--fui-ink-muted)]">
                          {ev.category === "severeStorms" ? t(p.lang, "eonetStorm") : t(p.lang, "eonetFlood")}{ev.eventDate ? ` · ${fmtMyt(ev.eventDate, true)} MYT` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Unified Map Layers & NASA GIBS Satellite Overlays Popover */}
      {p.activePanel === "layers" && (
        <div
          data-popover="dock-panel"
          role="dialog"
          aria-label={t(p.lang, "layersBtn")}
          className="sheet glass r-sheet absolute bottom-full left-0 z-30 mb-2 max-h-[min(66dvh,calc(100dvh-11rem))] w-[min(23rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain p-4"
          style={{ background: "var(--glass-bg-solid)" }}
        >
          <div className="flex items-center justify-between">
            <h2 ref={panelHeading} tabIndex={-1} className="text-sm font-semibold outline-none">{t(p.lang, "layersBtn")}</h2>
            <button type="button" className="btn -mr-2 !px-0" onClick={() => p.onPanel("none")} aria-label={t(p.lang, "closeFilters")}><X size={16} strokeWidth={1.5} aria-hidden /></button>
          </div>

          {/* Live Weather & Ground Layers */}
          <div className="mt-1 divide-y divide-[var(--fui-border)]">
            <Switch checked={p.radarOn} onChange={p.onRadar} label={t(p.lang, "radar")} hint={t(p.lang, "past2h")} icon={<RainRadarIcon size={16} />} />
            <Switch checked={p.showWind} onChange={p.onShowWind} label={t(p.lang, "showWind")} icon={<WindVectorsIcon size={16} />} />
            <Switch checked={p.showRainfall} onChange={p.onShowRainfall} label={t(p.lang, "showRainfall")} icon={<WeatherForecastIcon size={16} />} />
          </div>

          {/* NASA GIBS Satellite Overlays (off by default) */}
          <div className="mt-3 border-t border-[var(--fui-border)] pt-3">
            <h3 className="lbl flex items-center gap-1.5"><SatelliteIcon size={14} />{t(p.lang, "satelliteHeading")}</h3>
            <div className="mt-1 divide-y divide-[var(--fui-border)]">
              <Switch checked={p.gibsPrecip} onChange={p.onGibsPrecip} label={t(p.lang, "gibsPrecipLabel")} hint={t(p.lang, "gibsPrecipHint")} icon={<SatelliteIcon size={16} />} />
              <div>
                <Switch checked={p.gibsFlood} onChange={p.onGibsFlood} label={t(p.lang, "gibsFloodLabel")} icon={<FloodExtentIcon size={16} />} />
                <p className="mb-1.5 flex items-start gap-1.5 rounded-lg bg-[var(--fui-elevated)] p-2 text-[11px] leading-snug text-[var(--fui-ink-muted)]">
                  <CloudFog size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden />
                  <span>{t(p.lang, "gibsFloodCloudCaveat")}</span>
                </p>
              </div>
            </div>
          </div>

          {/* River Gauge Visibility */}
          <div className="mt-3 border-t border-[var(--fui-border)] pt-3">
            <Switch checked={p.showNormal} onChange={p.onShowNormal} label={t(p.lang, "showNormal")} icon={<NormalGaugeIcon size={16} />} />
            <Switch checked={p.showBad} onChange={p.onShowBad} label={t(p.lang, "showStale")} hint={t(p.lang, "lateHelp")} icon={<SilentGaugeIcon size={16} />} />
          </div>

          {c && (
            <dl className="num mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-[var(--fui-border)] pt-3 text-xs">
              <dt className="lbl">{t(p.lang, "reportingNow")}</dt><dd className="text-right font-semibold">{c.live}</dd>
              <dt className="lbl">{t(p.lang, "late")}</dt><dd className="text-right font-semibold">{c.stale}</dd>
              <dt className="lbl">{t(p.lang, "silent")}</dt><dd className="text-right font-semibold">{c.faulty}</dd>
              <dt className="lbl">{t(p.lang, "rainfallCount")}</dt><dd className="text-right font-semibold">{c.rainfall_stations ?? 0}</dd>
              <dt className="lbl">{t(p.lang, "eonetCount")}</dt><dd className="text-right font-semibold">{p.eonetEvents.length}</dd>
              <dt className="lbl">{t(p.lang, "reportPins")}</dt><dd className="text-right font-semibold">{c.active_clusters}</dd>
            </dl>
          )}
        </div>
      )}

      {/* Slim Floating Radar Scrubber above bottom bar when Radar is on */}
      {p.radarOn && p.radar && (
        <div className="glass r-dock px-2.5 py-1.5">
          <RadarBar lang={p.lang} radar={p.radar} frame={p.frame} playing={p.playing} loaded={p.radarLoaded} onFrame={p.onFrame} onPlaying={p.onPlaying} />
        </div>
      )}

      {/* Main Bottom Dock: Compact 4-action thumb bar on mobile, expanded status + controls on desktop */}
      <section aria-label={t(p.lang, "alertsIn")} id="alerts" tabIndex={-1} className="glass r-dock outline-none">
        {/* Mobile compact bar (<=15% sticky height cap) */}
        <div className="grid grid-cols-4 gap-1 p-1 md:hidden">
          <button ref={alertsBtnMobile} type="button" data-popover="dock-panel" className="btn flex-col !gap-0.5 !px-1 text-[11px]" aria-pressed={p.activePanel === "alerts"} aria-expanded={p.activePanel === "alerts"} onClick={() => togglePanel("alerts")}>
            <span className="relative">
              {p.counts.DANGER > 0 ? <CategoryWarningIcon size={18} /> : <AlertsBellIcon size={18} />}
              {alertBadgeCount > 0 && <span className="mono absolute -right-2.5 -top-1 text-[10px] font-bold text-[var(--st-danger)]">{alertBadgeCount}</span>}
            </span>
            <span>{t(p.lang, "alertsBtn")}</span>
          </button>
          <button type="button" className="btn flex-col !gap-0.5 !px-1 text-[11px]" aria-pressed={p.forecastOpen} aria-expanded={p.forecastOpen} onClick={() => { p.onPanel("none"); p.onToggleForecast(); }}>
            <WeatherForecastIcon size={18} />
            <span>{t(p.lang, "forecastBtn")}</span>
          </button>
          <button type="button" data-popover="dock-panel" className="btn flex-col !gap-0.5 !px-1 text-[11px]" aria-pressed={p.activePanel === "layers"} aria-expanded={p.activePanel === "layers"} onClick={() => togglePanel("layers")}>
            <span className="relative">
              <MapLayersIcon size={18} />
              {activeOverlays > 0 && <span className="mono absolute -right-2 -top-1 text-[10px] font-bold text-[var(--fui-signal-active)]">{activeOverlays}</span>}
            </span>
            <span>{t(p.lang, "layersBtn")}</span>
          </button>
          <button type="button" className="btn btn-primary flex-col !gap-0.5 !px-1 text-[11px]" onClick={() => { p.onPanel("none"); p.onOpenReport(); }}>
            <ReportFloodIcon size={18} />
            <span>{t(p.lang, "reportShort")}</span>
          </button>
        </div>

        {/* Desktop full status & control dock */}
        <div className="hidden flex-wrap items-center gap-2 p-1.5 md:flex">
          {m ? (
            <div role="status" aria-live="polite" className="dock-age num flex min-h-11 items-center gap-2 pl-2 pr-1" style={{ ["--live" as string]: age.level === "fresh" ? "var(--st-normal)" : "var(--fui-ink-faint)" }}>
              {age.level === "fresh" ? <span className="live-dot" aria-hidden /> : <TimerDurationIcon size={15} className="shrink-0 text-[var(--fui-ink-muted)]" />}
              <span className="flex flex-col leading-tight">
                <span className="text-[13px] font-semibold">
                  {m.jps_last_sync_utc ? `${t(p.lang, "dataAsOf")} ${fmtMyt(m.jps_last_sync_utc)} MYT` : t(p.lang, "gaugesUnavailable")}
                </span>
                {m.jps_last_sync_utc && age.level !== "stale" && <span className="text-xs font-medium text-[var(--fui-ink-muted)]">{t(p.lang, "updated")} {ageStr}</span>}
              </span>
            </div>
          ) : <span className="dock-age lbl px-2">{p.error ? t(p.lang, "offline") : t(p.lang, "loading")}</span>}

          {/* No gauge data (fallback mode) → no counts at all: "0 Danger" would read as an all-clear. */}
          {c && !p.bundle?.fallbackMode && !noGauges && (
            <div className="dock-sev-grid flex items-center gap-1.5" role="group" aria-label={`${t(p.lang, "alertsIn")} ${p.regionLabel}`}>
              {SEV.map((s) => {
                const n = p.counts[s.k], label = t(p.lang, s.key);
                return (
                  <button key={s.k} type="button" className="sev justify-center" disabled={n === 0} onClick={() => p.onJump(s.k)}>
                    <span className="sev-dot" data-k={s.k} style={{ ["--dot" as string]: s.dot }} aria-hidden />
                    <span className="num" style={{ color: s.text }}>{n}</span>
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <span className="mx-0.5 h-5 w-px bg-[var(--fui-border-strong)]" aria-hidden />

          <div className="dock-actions flex items-center gap-1.5">
            <button ref={alertsBtnDesktop} type="button" data-popover="dock-panel" className="btn" aria-pressed={p.activePanel === "alerts"} aria-expanded={p.activePanel === "alerts"} onClick={() => togglePanel("alerts")}>
              <AlertsBellIcon size={16} />
              {t(p.lang, "alertsBtn")}
              {alertBadgeCount > 0 && <span className="mono text-xs text-[var(--fui-signal-active)]">({alertBadgeCount})</span>}
            </button>
            <button type="button" className="btn" aria-pressed={p.forecastOpen} aria-expanded={p.forecastOpen} onClick={() => { p.onPanel("none"); p.onToggleForecast(); }}>
              <WeatherForecastIcon size={16} />
              {t(p.lang, "forecastBtn")}
            </button>
            <button type="button" data-popover="dock-panel" className="btn" aria-pressed={p.activePanel === "layers"} aria-expanded={p.activePanel === "layers"} onClick={() => togglePanel("layers")}>
              <MapLayersIcon size={16} />
              {t(p.lang, "layersBtn")}
              {activeOverlays > 0 && <span className="mono text-xs text-[var(--fui-signal-active)]">({activeOverlays})</span>}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
