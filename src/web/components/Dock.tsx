import { CloudRain, Pause, Play, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { fmtMyt } from "../../shared/time";
import { t, type Lang } from "../i18n";
import type { Bundle, RadarData } from "../types";

export type Severity = "DANGER" | "WARNING" | "ALERT";
const SEV: { k: Severity; label: string; dot: string; text: string }[] = [
  { k: "DANGER", label: "Danger", dot: "var(--dot-danger)", text: "var(--st-danger)" },
  { k: "WARNING", label: "Warning", dot: "var(--dot-warning)", text: "var(--st-warning)" },
  { k: "ALERT", label: "Alert", dot: "var(--dot-alert)", text: "var(--st-alert)" },
];
export interface Attention { id: string; name: string; district: string | null; status: Severity; level: number | null }

interface Props {
  bundle: Bundle | null; lang: Lang; error: string | null; onRetry: () => void;
  radarOn: boolean; onRadar: (v: boolean) => void; radar: RadarData | null; radarErr: string | null;
  frame: number; playing: boolean; onFrame: (i: number) => void; onPlaying: (p: boolean) => void;
  showBad: boolean; onShowBad: (v: boolean) => void; showNormal: boolean; onShowNormal: (v: boolean) => void;
  regionLabel: string; counts: Record<Severity, number>; national: Record<Severity, number>;
  attention: Attention[]; onPick: (id: string) => void; onJump: (s: Severity) => void;
}

function ageText(iso: string | null | undefined): string {
  if (!iso) return "no data";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ${m % 60} min ago`;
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
  const m = p.bundle?.meta, c = m?.counts;
  const stale = m?.jps_last_sync_utc ? Date.now() - Date.parse(m.jps_last_sync_utc) > 20 * 60_000 : true;
  const f = p.radar?.frames[p.frame];
  const time = f ? fmtMyt(new Date(f.time * 1000).toISOString()) : "—";
  const natTotal = p.national.DANGER + p.national.WARNING + p.national.ALERT;
  const regTotal = p.counts.DANGER + p.counts.WARNING + p.counts.ALERT;
  return (
    <div className="relative flex w-full flex-col gap-1">
      {p.error && (
        <div role="alert" className="glass r-dock flex items-center justify-between gap-2 py-1 pl-3 pr-1 text-xs font-medium">
          <span>Couldn’t refresh the latest readings. Showing the last data we have.</span>
          <button type="button" className="btn shrink-0 text-xs" onClick={p.onRetry}><RefreshCw size={14} aria-hidden />Try again</button>
        </div>
      )}
      {p.radarErr && (
        <div role="alert" className="glass r-dock flex items-center justify-between gap-2 py-1 pl-3 pr-1 text-xs font-medium">
          <span>Rain radar isn’t available right now.</span>
          <button type="button" className="btn shrink-0 text-xs" onClick={() => p.onRadar(true)}><RefreshCw size={14} aria-hidden />Try again</button>
        </div>
      )}
      {filters && (
        <div className="sheet glass r-sheet absolute bottom-full left-0 mb-2 max-h-[calc(100dvh-24rem)] w-[min(22rem,calc(100vw-6.5rem))] md:max-h-[60vh] overflow-y-auto p-4" role="group" aria-label="Filters">
          <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Filters</h2>
            <button type="button" className="btn -mr-2 !px-0" onClick={() => setFilters(false)} aria-label="Close filters"><X size={16} aria-hidden /></button></div>
          <Switch checked={p.showNormal} onChange={p.onShowNormal} label="Show Normal Gauges" />
          <Switch checked={p.showBad} onChange={p.onShowBad} label={t(p.lang, "showStale")} />
          {c && (
            <dl className="num mt-2 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-[var(--fui-border)] pt-3 text-sm">
              <dt className="lbl">Live gauges</dt><dd className="text-right font-semibold">{c.live}</dd>
              <dt className="lbl">Stale</dt><dd className="text-right font-semibold">{c.stale}</dd>
              <dt className="lbl">Faulty</dt><dd className="text-right font-semibold">{c.faulty}</dd>
              <dt className="lbl">Report pins</dt><dd className="text-right font-semibold">{c.active_clusters}</dd>
              <dt className="lbl">Nationwide alerts</dt><dd className="text-right font-semibold">{natTotal}</dd>
            </dl>
          )}
          <h3 className="mt-3 border-t border-[var(--fui-border)] pt-3 text-sm font-semibold">Gauges needing attention · {p.regionLabel}</h3>
          {p.attention.length ? (
            <ul className="mt-1">
              {p.attention.map((a) => {
                const k = SEV.find((x) => x.k === a.status)!;
                return (
                  <li key={a.id}><button type="button" className="btn w-full !justify-start gap-2 text-left" onClick={() => { p.onPick(a.id); setFilters(false); }}>
                    <span className="sev-dot" data-k={a.status} style={{ ["--dot" as string]: k.dot }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{a.name}{a.district ? <span className="font-normal text-[var(--fui-ink-muted)]">, {a.district}</span> : null}</span>
                    <span className="mono shrink-0 text-xs" style={{ color: k.text }}>{k.label}{a.level != null ? ` ${a.level.toFixed(2)} m` : ""}</span>
                  </button></li>
                );
              })}
            </ul>
          ) : <p className="mt-1 text-sm text-[var(--fui-ink-muted)]">None right now{regTotal === 0 && natTotal > 0 ? ` (${natTotal} elsewhere in Malaysia)` : ""}.</p>}
        </div>
      )}
      <section aria-label="Status" className="glass r-dock flex flex-col p-1">
        <div className="flex flex-wrap items-center gap-x-0.5">
          {c && (
            <div className="order-1 grid w-full grid-cols-3 md:order-2 md:flex md:w-auto" role="group" aria-label={`Alerts in ${p.regionLabel}`}>
              {SEV.map((s) => {
                const n = p.counts[s.k];
                return (
                  <button key={s.k} type="button" className="sev justify-center" disabled={n === 0} onClick={() => p.onJump(s.k)}
                    aria-label={`${n} ${s.label} in ${p.regionLabel}${p.national[s.k] !== n ? `, ${p.national[s.k]} nationwide` : ""}${n ? ": jump to the nearest" : ""}`}>
                    <span className="sev-dot" data-k={s.k} style={{ ["--dot" as string]: s.dot }} aria-hidden /><span className="num" style={{ color: s.text }}>{n}</span><span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          )}
          {m ? (
            <div role="status" aria-live="polite" className="num order-2 flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-2 pr-1 md:order-1 md:flex-none" style={{ ["--live" as string]: stale ? "var(--st-alert)" : "var(--st-normal)" }}>
              <span className="live-dot" aria-hidden />
              <span className="flex flex-col leading-tight">
                <span className="text-[13px] font-semibold">{fmtMyt(m.jps_last_sync_utc)} MYT</span>
                <span className="text-xs font-medium" style={{ color: stale ? "var(--st-alert)" : "var(--fui-ink-muted)" }}>{stale ? "Stale · " : "Updated "}{ageText(m.jps_last_sync_utc)}</span>
              </span>
            </div>
          ) : <span className="lbl order-2 px-2 md:order-1">{p.error ? "Offline" : t(p.lang, "loading")}</span>}
          <span className="order-2 mx-0.5 hidden h-5 w-px bg-[var(--fui-border-strong)] md:order-3 md:block" aria-hidden />
          <div className="order-3 flex md:order-4">
            <button type="button" className="btn" aria-pressed={p.radarOn} onClick={() => p.onRadar(!p.radarOn)}><CloudRain size={16} aria-hidden />{t(p.lang, "radarShort")}</button>
            <button type="button" className="btn" aria-pressed={filters} aria-expanded={filters} onClick={() => setFilters(!filters)}><SlidersHorizontal size={16} aria-hidden />Filters</button>
          </div>
        </div>
        {p.radarOn && p.radar && (
          <div className="fade flex items-center gap-1 border-t border-[var(--fui-border)] pt-1" role="group" aria-label="Rain radar playback">
            <button type="button" className="btn shrink-0 !px-0" onClick={() => p.onPlaying(!p.playing)} aria-label={p.playing ? "Pause radar animation" : "Play radar animation"}>{p.playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}</button>
            <input type="range" min={0} max={p.radar.frames.length - 1} value={p.frame} onChange={(e) => { p.onPlaying(false); p.onFrame(Number(e.target.value)); }}
              aria-label="Radar time" aria-valuetext={`${time} MYT`} className="h-11 min-w-0 flex-1" style={{ accentColor: "var(--fui-signal-active)" }} />
            <span className="num w-[4.75rem] shrink-0 pr-2 text-right text-[13px] font-semibold">{time} <span className="text-xs font-medium text-[var(--fui-ink-muted)]">MYT</span></span>
          </div>
        )}
      </section>
    </div>
  );
}
