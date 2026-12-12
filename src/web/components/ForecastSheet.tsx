import { Compass, Droplets, Navigation, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchLocationForecast } from "../api";
import { t, type Lang } from "../i18n";
import type { LocationForecastResult } from "../types";
import { useDialog } from "../useDialog";
import { WeatherForecastIcon, WindSpeedIcon } from "./icons/BnjrIcons";

function compassDir(deg: number): string {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8] ?? "N";
}

function fmtShortDay(isoDate: string, lang: Lang): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat(lang === "bm" ? "ms-MY" : "en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}

/** Compact SVG hourly precipitation + wind gusts strip for the next 24h. */
function HourlyRainChart({ hourly, lang }: { hourly: LocationForecastResult["hourly"]; lang: Lang }) {
  if (!hourly.length) return null;
  const maxRain = Math.max(2, ...hourly.map((h) => h.rainMm));
  const peakRain = Math.max(...hourly.map((h) => h.rainMm));
  const peakGust = Math.max(...hourly.map((h) => h.windGustsKmh));
  const vw = 280;
  const vh = 64;
  const barW = vw / hourly.length;

  return (
    <div className="mt-2">
      <div className="mono flex items-center justify-between text-xs text-[var(--fui-ink-muted)]">
        <span>{t(lang, "peakRain")}: <b className="text-[var(--fui-ink)]">{peakRain.toFixed(1)} mm/h</b></span>
        <span>{t(lang, "peakGust")}: <b className="text-[var(--fui-ink)]">{Math.round(peakGust)} km/h</b></span>
      </div>
      <svg viewBox={`0 0 ${vw} ${vh}`} className="mt-2 block h-16 w-full" role="img" aria-label={t(lang, "next24hTitle")}>
        <line x1="0" y1={vh - 1} x2={vw} y2={vh - 1} stroke="var(--fui-border-strong)" strokeWidth="1" />
        {hourly.map((h, i) => {
          const barH = Math.max(h.rainMm > 0 ? 3 : 0, (h.rainMm / maxRain) * (vh - 12));
          const x = i * barW + 1.5;
          const fill = h.rainMm >= 10 ? "var(--st-warning)" : h.rainMm >= 3 ? "var(--fui-signal-active)" : "var(--rain-light)";
          return (
            <rect
              key={h.time}
              x={x}
              y={vh - 1 - barH}
              width={Math.max(3, barW - 3)}
              height={barH}
              rx={2}
              fill={fill}
              opacity={0.9}
            >
              <title>{`${h.time.slice(11, 16)} · ${h.rainMm.toFixed(1)} mm (${h.rainProb ?? 0}%) · ${Math.round(h.windSpeedKmh)} km/h`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="mono mt-1 flex justify-between text-[11px] text-[var(--fui-ink-muted)]">
        <span>{hourly[0]?.time.slice(11, 16) ?? "Now"}</span>
        <span>{hourly[Math.floor(hourly.length / 2)]?.time.slice(11, 16) ?? "+12h"}</span>
        <span>{hourly[hourly.length - 1]?.time.slice(11, 16) ?? "+24h"}</span>
      </div>
    </div>
  );
}

/** Compact SVG GloFAS 7-day discharge envelope (ensemble mean line + max spread). */
function GlofasChart({ days, lang }: { days: NonNullable<LocationForecastResult["floodOutlook"]>["days"]; lang: Lang }) {
  const vals = days.flatMap((d) => [d.mean, d.max]).filter((v): v is number => v !== null);
  if (vals.length < 2) return null;
  const maxVal = Math.max(1, ...vals);
  const vw = 280;
  const vh = 60;
  const padX = 4;
  const padY = 6;
  const plotW = vw - padX * 2;
  const plotH = vh - padY * 2;
  const xAt = (i: number) => padX + (i / Math.max(1, days.length - 1)) * plotW;
  const yAt = (v: number) => padY + plotH - (v / maxVal) * plotH;

  const meanPts = days.map((d, i) => (d.mean != null ? `${xAt(i).toFixed(1)},${yAt(d.mean).toFixed(1)}` : null)).filter(Boolean);
  const maxPts = days.map((d, i) => (d.max != null ? `${xAt(i).toFixed(1)},${yAt(d.max).toFixed(1)}` : null)).filter(Boolean);
  const todayIdx = days.findIndex((d) => !d.isPast);

  return (
    <div className="mt-2">
      <svg viewBox={`0 0 ${vw} ${vh}`} className="block h-16 w-full" role="img" aria-label={t(lang, "glofasTitle")}>
        {todayIdx > 0 && (
          <line
            x1={xAt(todayIdx)}
            y1={padY}
            x2={xAt(todayIdx)}
            y2={vh - 2}
            stroke="var(--fui-border-strong)"
            strokeDasharray="3 2"
            strokeWidth="1"
          />
        )}
        {maxPts.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--st-warning)"
            strokeWidth="1.4"
            strokeDasharray="3 2"
            opacity="0.75"
            points={maxPts.join(" ")}
          />
        )}
        {meanPts.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--fui-signal-active)"
            strokeWidth="2"
            strokeLinejoin="round"
            points={meanPts.join(" ")}
          />
        )}
      </svg>
      <div className="mono flex justify-between text-[11px] text-[var(--fui-ink-muted)]">
        <span>{days[0]?.date.slice(5)}</span>
        <span>{t(lang, "today")}</span>
        <span>{days[days.length - 1]?.date.slice(5)}</span>
      </div>
    </div>
  );
}

/** Reusable content block for Wind, 24h Rain, Copernicus GloFAS 7-day flood outlook, and MET 7-day district forecast. */
export function ForecastContent({
  lat,
  lng,
  district,
  state,
  lang,
}: {
  lat: number;
  lng: number;
  district?: string | null;
  state?: string | null;
  lang: Lang;
}) {
  const [data, setData] = useState<LocationForecastResult | null | "error">(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setData(null);
    fetchLocationForecast(lat, lng, district, state)
      .then((res) => { if (live) setData(res); })
      .catch(() => { if (live) setData("error"); });
    return () => { live = false; };
  }, [lat, lng, district, state, tries]);

  if (data === null) {
    return <p className="mt-4 text-xs text-[var(--fui-ink-muted)]">{t(lang, "loading")}</p>;
  }
  if (data === "error") {
    return (
      <div className="mt-4 flex items-center justify-between gap-2 text-xs text-[var(--fui-ink-muted)]">
        <span>{t(lang, "forecastError")}</span>
        <button type="button" className="btn text-xs" onClick={() => setTries((n) => n + 1)}>{t(lang, "retryForecast")}</button>
      </div>
    );
  }

  const cur = data.current;
  const fl = data.floodOutlook;
  const flTone = fl?.level === "HIGH" ? "var(--st-danger)" : fl?.level === "ELEVATED" ? "var(--st-warning)" : "var(--st-normal)";
  const flLabel = fl?.level === "HIGH" ? t(lang, "glofasHigh") : fl?.level === "ELEVATED" ? t(lang, "glofasElevated") : t(lang, "glofasNormal");

  return (
    <div className="space-y-4">
      {/* Current Wind & Weather */}
      {cur && (
        <section className="border-t border-[var(--fui-border)] pt-3">
          <h3 className="lbl flex items-center gap-1.5"><WindSpeedIcon size={15} />{t(lang, "currentConditions")}</h3>
          <div className="mono mt-2 grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg bg-[var(--fui-elevated)] p-2.5">
              <span className="block text-[11px] text-[var(--fui-ink-muted)]">{t(lang, "windSpeed")}</span>
              <span className="mt-0.5 flex items-center gap-1 text-sm font-semibold">
                {cur.windDirDeg != null && (
                  <Navigation
                    size={12}
                    strokeWidth={1.5}
                    aria-hidden
                    style={{ transform: `rotate(${(cur.windDirDeg + 180) % 360}deg)`, color: "var(--fui-signal-active)" }}
                  />
                )}
                {cur.windSpeedKmh != null ? `${Math.round(cur.windSpeedKmh)} km/h` : "—"}
              </span>
              {cur.windDirDeg != null && <span className="text-[11px] text-[var(--fui-ink-muted)]">{compassDir(cur.windDirDeg)} ({Math.round(cur.windDirDeg)}°)</span>}
            </div>
            <div className="rounded-lg bg-[var(--fui-elevated)] p-2.5">
              <span className="block text-[11px] text-[var(--fui-ink-muted)]">{t(lang, "windGusts")}</span>
              <span className="mt-0.5 block text-sm font-semibold">{cur.windGustsKmh != null ? `${Math.round(cur.windGustsKmh)} km/h` : "—"}</span>
              {cur.tempC != null && <span className="text-[11px] text-[var(--fui-ink-muted)]">{cur.tempC.toFixed(1)} °C</span>}
            </div>
            <div className="rounded-lg bg-[var(--fui-elevated)] p-2.5">
              <span className="block text-[11px] text-[var(--fui-ink-muted)]">{t(lang, "radarShort")}</span>
              <span className="mt-0.5 block text-sm font-semibold">{cur.rainMm != null ? `${cur.rainMm.toFixed(1)} mm` : "—"}</span>
              <span className="text-[11px] text-[var(--fui-ink-muted)]">Open-Meteo</span>
            </div>
          </div>
        </section>
      )}

      {/* Next 24h Rain & Wind */}
      {data.hourly.length > 0 && (
        <section className="border-t border-[var(--fui-border)] pt-3">
          <h3 className="lbl flex items-center gap-1.5"><WeatherForecastIcon size={15} />{t(lang, "next24hTitle")}</h3>
          <HourlyRainChart hourly={data.hourly} lang={lang} />
        </section>
      )}

      {/* Copernicus GloFAS 7-Day River Discharge Flood Outlook */}
      {fl && (
        <section className="border-t border-[var(--fui-border)] pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="lbl flex items-center gap-1.5"><Droplets size={14} strokeWidth={1.5} aria-hidden />{t(lang, "glofasTitle")}</h3>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: flTone }}>
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: flTone }} aria-hidden />
              {flLabel}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-[var(--fui-ink-muted)]">{t(lang, "glofasNote")}</p>
          <div className="mono mt-2 flex items-center justify-between text-xs">
            <span>{t(lang, "baselineFlow")}: <b>{fl.baselineMean != null ? `${fl.baselineMean} m³/s` : "—"}</b></span>
            <span>{t(lang, "peakForecastFlow")}: <b>{fl.peakMean != null ? `${fl.peakMean} m³/s` : "—"}</b></span>
          </div>
          <GlofasChart days={fl.days} lang={lang} />
        </section>
      )}

      {/* Official MET Malaysia 7-Day Forecast */}
      {data.metForecast && data.metForecast.days.length > 0 && (
        <section className="border-t border-[var(--fui-border)] pt-3">
          <h3 className="lbl flex items-center gap-1.5"><Compass size={14} strokeWidth={1.5} aria-hidden />{t(lang, "met7DayTitle")} · {data.metForecast.locationName}</h3>
          <ul className="mt-2 divide-y divide-[var(--fui-border)] text-xs">
            {data.metForecast.days.slice(0, 5).map((d) => (
              <li key={d.date} className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{fmtShortDay(d.date, lang)}</span>
                  {d.minTemp != null && d.maxTemp != null && (
                    <span className="mono text-[11px] text-[var(--fui-ink-muted)]">{d.minTemp}–{d.maxTemp}°C</span>
                  )}
                </div>
                <p className="mt-0.5 leading-snug text-[var(--fui-ink-muted)]">
                  <span>{t(lang, "morning")}: {d.morning}</span> · <span>{t(lang, "afternoon")}: {d.afternoon}</span> · <span>{t(lang, "night")}: {d.night}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Standalone regional Forecast & Wind drawer/sheet. */
export function ForecastSheet({
  open,
  title,
  lat,
  lng,
  district,
  state,
  lang,
  onClose,
}: {
  open: boolean;
  title: string;
  lat: number;
  lng: number;
  district?: string | null;
  state?: string | null;
  lang: Lang;
  onClose: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useDialog(ref, onClose, open);
  if (!open) return null;
  return (
    <aside
      ref={ref}
      role="dialog"
      aria-label={t(lang, "forecastBtn")}
      className="drawer-sheet sheet glass r-sheet absolute inset-x-3 bottom-3 z-20 max-h-[min(74dvh,calc(100dvh-7rem))] overflow-y-auto overscroll-contain px-5 pb-5 pt-3 md:inset-x-auto md:bottom-auto md:right-[4.75rem] md:top-3 md:max-h-[calc(100%-1.5rem)] md:w-[23rem] md:pt-4"
      style={{ background: "var(--fui-surface)" }}
    >
      <div className="drawer-grab md:hidden"><div className="grab" /></div>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="lbl">{t(lang, "tabForecast")}</span>
          <h2 tabIndex={-1} className="truncate text-lg font-semibold leading-tight outline-none">{title}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label={t(lang, "closeForecast")} className="btn -mr-2 shrink-0 !px-0"><X size={20} strokeWidth={1.5} aria-hidden /></button>
      </div>
      <div className="mt-3">
        <ForecastContent lat={lat} lng={lng} district={district} state={state} lang={lang} />
      </div>
    </aside>
  );
}
