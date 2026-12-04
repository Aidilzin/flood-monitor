import { Clock, CloudRain, Pause, Play, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { fmtMyt } from "../../shared/time";
import { t, type Lang } from "../i18n";
import type { Bundle, RadarData } from "../types";
import { useDismiss } from "../useDialog";

export type Severity = "DANGER" | "WARNING" | "ALERT";
const SEV: { k: Severity; key: "danger" | "warningSev" | "alert"; dot: string; text: string }[] = [
  { k: "DANGER", key: "danger", dot: "var(--dot-danger)", text: "var(--st-danger)" },
  { k: "WARNING", key: "warningSev", dot: "var(--dot-warning)", text: "var(--st-warning)" },
  { k: "ALERT", key: "alert", dot: "var(--dot-alert)", text: "var(--st-alert)" },
];
export interface Attention { id: string; name: string; district: string | null; status: Severity; level: number | null; distKm?: number }

interface Props {
  bundle: Bundle | null; lang: Lang; error: string | null;
  radarOn: boolean; onRadar: (v: boolean) => void; radar: RadarData | null;
  frame: number; playing: boolean; onFrame: (i: number) => void; onPlaying: (p: boolean) => void;
  showBad: boolean; onShowBad: (v: boolean) => void; showNormal: boolean; onShowNormal: (v: boolean) => void;
  regionLabel: string; counts: Record<Severity, number>; national: Record<Severity, number>;
  attention: Attention[]; onPick: (id: string) => void; onJump: (s: Severity) => void;
}

/** Minutes since the last gauge sync, and how to treat the data: fresh under 20 min, late up to an hour, stale beyond. */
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

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className="relative h-6 w-10 shrink-0 rounded-full border border-[var(--fui-ink-faint)] bg-[var(--fui-elevated)] transition-colors duration-[180ms] peer-checked:border-transparent peer-checked:bg-[var(--fui-signal-active)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--fui-signal-active)] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-[var(--fui-ink-muted)] after:transition-transform after:duration-[180ms] peer-checked:after:translate-x-4 peer-checked:after:bg-white" />
    </label>
  );
}

/** Bottom-left status + control dock: data age, severity quick-jumps for the region in view, radar (expands to a playback bar) and a filters popover. */
export function Dock(p: Props) {
  const [filters, setFilters] = useState(false);
  useDismiss(filters, () => setFilters(false), "filters");
  const m = p.bundle?.meta, c = m?.counts;
  const age = dataAge(m?.jps_last_sync_utc);
  const f = p.radar?.frames[p.frame];
  const clock = (sec: number) => fmtMyt(new Date(sec * 1000).toISOString());
  const time = f ? clock(f.time) : "—";
  const span = p.radar && p.radar.frames.length ? `${clock(p.radar.frames[0]!.time)}–${clock(p.radar.frames[p.radar.frames.length - 1]!.time)} MYT` : "";
  const natTotal = p.national.DANGER + p.national.WARNING + p.national.ALERT;
  const regTotal = p.counts.DANGER + p.counts.WARNING + p.counts.ALERT;
  const ageStr = ageText(age.min, p.lang);
  return (
    <div className="relative flex w-full flex-col gap-1">
      {age.level === "stale" && (
        <p role="status" className="glass r-dock flex items-start gap-2 px-3 py-2 text-[13px] font-medium leading-snug"><Clock size={16} className="mt-0.5 shrink-0" aria-hidden />{t(p.lang, "staleBanner").replace("{age}", ageStr)}</p>
      )}
      {filters && (
        <div data-popover="filters" className="sheet glass r-sheet absolute bottom-full left-0 mb-2 max-h-[calc(100dvh-24rem)] w-[min(22rem,calc(100vw-6.5rem))] overflow-y-auto p-4 md:max-h-[60vh]" role="group" aria-label={t(p.lang, "filters")}>
          <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{t(p.lang, "filters")}</h2>
            <button type="button" className="btn -mr-2 !px-0" onClick={() => setFilters(false)} aria-label={t(p.lang, "closeFilters")}><X size={16} aria-hidden /></button></div>
          <Switch checked={p.showNormal} onChange={p.onShowNormal} label={t(p.lang, "showNormal")} />
          <Switch checked={p.showBad} onChange={p.onShowBad} label={t(p.lang, "showStale")} />
          <p className="text-xs leading-snug text-[var(--fui-ink-muted)]">{t(p.lang, "lateHelp")}</p>
          {c && (
            <dl className="num mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-[var(--fui-border)] pt-3 text-sm">
              <dt className="lbl">{t(p.lang, "reportingNow")}</dt><dd className="text-right font-semibold">{c.live}</dd>
              <dt className="lbl">{t(p.lang, "late")}</dt><dd className="text-right font-semibold">{c.stale}</dd>
              <dt className="lbl">{t(p.lang, "silent")}</dt><dd className="text-right font-semibold">{c.faulty}</dd>
              <dt className="lbl">{t(p.lang, "reportPins")}</dt><dd className="text-right font-semibold">{c.active_clusters}</dd>
              <dt className="lbl">{t(p.lang, "alertsMalaysia")}</dt><dd className="text-right font-semibold">{natTotal}</dd>
            </dl>
          )}
          <h3 className="mt-3 border-t border-[var(--fui-border)] pt-3 text-sm font-semibold">{t(p.lang, "attention")} · {p.regionLabel}</h3>
          {p.attention.length ? (
            <ul className="mt-1">
              {p.attention.map((a) => {
                const k = SEV.find((x) => x.k === a.status)!;
                return (
                  <li key={a.id}><button type="button" className="btn w-full !items-start !justify-start gap-2 py-2 text-left" onClick={() => { p.onPick(a.id); setFilters(false); }}>
                    <span className="sev-dot mt-1" data-k={a.status} style={{ ["--dot" as string]: k.dot }} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm font-semibold">{a.name}</span>
                      <span className="mono block text-xs font-normal" style={{ color: k.text }}>{t(p.lang, k.key)}{a.level != null ? ` · ${a.level.toFixed(2)} m` : ""}{a.distKm != null ? ` · ${a.distKm < 10 ? a.distKm.toFixed(1) : Math.round(a.distKm)} km ${t(p.lang, "nearYou")}` : a.district ? ` · ${a.district}` : ""}</span>
                    </span>
                  </button></li>
                );
              })}
            </ul>
          ) : <p className="mt-1 text-sm text-[var(--fui-ink-muted)]">{t(p.lang, "noneNow")}{regTotal === 0 && natTotal > 0 ? ` (${natTotal} ${t(p.lang, "elsewhere")})` : ""}.</p>}
        </div>
      )}
      <section aria-label={t(p.lang, "alertsIn")} id="alerts" tabIndex={-1} className="glass r-dock flex flex-col p-1 outline-none">
        <div className="flex flex-wrap items-center gap-x-0.5">
          {c && (
            <div className="order-1 grid w-full grid-cols-3 md:order-2 md:flex md:w-auto" role="group" aria-label={`${t(p.lang, "alertsIn")} ${p.regionLabel}`}>
              {SEV.map((s) => {
                const n = p.counts[s.k], label = t(p.lang, s.key);
                return (
                  <button key={s.k} type="button" className="sev justify-center" disabled={n === 0} onClick={() => p.onJump(s.k)}
                    aria-label={`${n} ${label} · ${p.regionLabel}${p.national[s.k] !== n ? `, ${p.national[s.k]} ${t(p.lang, "nationwide")}` : ""}${n ? `: ${t(p.lang, "jumpNearest")}` : ""}`}>
                    <span className="sev-dot" data-k={s.k} style={{ ["--dot" as string]: s.dot }} aria-hidden /><span className="num" style={{ color: s.text }}>{n}</span><span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}
          {m ? (
            <div role="status" aria-live="polite" className="num order-2 flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-2 pr-1 md:order-1 md:flex-none" style={{ ["--live" as string]: age.level === "fresh" ? "var(--st-normal)" : "var(--fui-ink-faint)" }}>
              {age.level === "fresh" ? <span className="live-dot" aria-hidden /> : <Clock size={14} className="shrink-0 text-[var(--fui-ink-muted)]" aria-hidden />}
              <span className="flex flex-col leading-tight">
                <span className="text-[13px] font-semibold">{fmtMyt(m.jps_last_sync_utc)} MYT</span>
                <span className="text-xs font-medium text-[var(--fui-ink-muted)]">{age.level === "stale" ? `${t(p.lang, "staleWord")} · ` : `${t(p.lang, "updated")} `}{ageStr}</span>
              </span>
            </div>
          ) : <span className="lbl order-2 px-2 md:order-1">{p.error ? t(p.lang, "offline") : t(p.lang, "loading")}</span>}
          <span className="order-2 mx-0.5 hidden h-5 w-px bg-[var(--fui-border-strong)] md:order-3 md:block" aria-hidden />
          <div className="order-3 flex md:order-4">
            <button type="button" className="btn" aria-pressed={p.radarOn} onClick={() => p.onRadar(!p.radarOn)}><CloudRain size={16} aria-hidden />{t(p.lang, "radarShort")}</button>
            <button type="button" data-popover="filters" className="btn" aria-pressed={filters} aria-expanded={filters} onClick={() => setFilters(!filters)}><SlidersHorizontal size={16} aria-hidden />{t(p.lang, "filters")}</button>
          </div>
        </div>
        {p.radarOn && p.radar && (
          <div className="fade flex items-center gap-1 border-t border-[var(--fui-border)] pt-1" role="group" aria-label={t(p.lang, "radarPlayback")}>
            <button type="button" className="btn shrink-0 !px-0" onClick={() => p.onPlaying(!p.playing)} aria-label={p.playing ? t(p.lang, "radarPause") : t(p.lang, "radarPlay")}>{p.playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}</button>
            <input type="range" min={0} max={p.radar.frames.length - 1} value={p.frame} onChange={(e) => { p.onPlaying(false); p.onFrame(Number(e.target.value)); }}
              aria-label={t(p.lang, "radarTime")} aria-valuetext={`${time} MYT`} title={span} className="h-11 min-w-0 flex-1" style={{ accentColor: "var(--fui-signal-active)" }} />
            <span className="num w-[4.75rem] shrink-0 pr-2 text-right text-[13px] font-semibold">{time} <span className="text-xs font-medium text-[var(--fui-ink-muted)]">MYT</span></span>
          </div>
        )}
      </section>
    </div>
  );
}
