import { Pause, Play } from "lucide-react";
import { fmtMyt } from "../../shared/time";
import { t, type Lang } from "../i18n";
import type { RadarData } from "../types";

// RainViewer colour scheme 2 ("Universal Blue") at 20/30/40/50/60 dBZ, from https://www.rainviewer.com/files/rainviewer_api_colors_table.csv
const SCALE = "linear-gradient(90deg, #00a3e0, #005588, #ffaa00, #c10000, #ff77ff)";

interface Props { lang: Lang; radar: RadarData; frame: number; playing: boolean; loaded: number[]; onFrame: (i: number) => void; onPlaying: (p: boolean) => void }

/** Radar playback: past 2 hours as ticks from "−2 h" to "Now", the frame's clock time plus how long ago it was, and a rain-intensity key. */
export function RadarBar({ lang, radar, frame, playing, loaded, onFrame, onPlaying }: Props) {
  const n = radar.frames.length, f = radar.frames[frame];
  const ready = loaded.length >= n;
  const ago = f ? Math.max(0, Math.round((Date.now() / 1000 - f.time) / 60)) : 0;
  const clock = f ? fmtMyt(new Date(f.time * 1000).toISOString()) : "—";
  const isLatest = frame === n - 1;
  const rel = ago < 1 ? t(lang, "justNow") : ago < 60 ? `${ago} ${t(lang, "minAgo")}` : `${Math.floor(ago / 60)} ${t(lang, "hrAgo")} ${ago % 60} ${lang === "bm" ? "min lalu" : "min ago"}`;
  const label = isLatest ? `${clock} · ${t(lang, "latest")} (${rel})` : `${clock} · ${rel}`;
  return (
    <div className="fade border-t border-[var(--fui-border)] px-1 pb-1 pt-2" role="group" aria-label={t(lang, "radarPlayback")}>
      <div className="flex items-center justify-between gap-2 px-1 text-xs">
        <span className="font-semibold">{t(lang, "past2h")}</span>
        <span className="flex items-center gap-1.5 text-[var(--fui-ink-muted)]">{t(lang, "light")}<span className="inline-block h-2 w-16 rounded-full" style={{ background: SCALE }} aria-hidden />{t(lang, "heavy")}</span>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className="btn shrink-0 !px-0" disabled={!loaded.length} onClick={() => onPlaying(!playing)} aria-label={playing ? t(lang, "radarPause") : t(lang, "radarPlay")}>{playing ? <Pause size={18} strokeWidth={1.5} aria-hidden /> : <Play size={18} strokeWidth={1.5} aria-hidden />}</button>
        <div className="min-w-0 flex-1">
          <input type="range" min={0} max={n - 1} value={frame} onChange={(e) => { onPlaying(false); onFrame(Number(e.target.value)); }}
            aria-label={t(lang, "radarTime")} aria-valuetext={label} className="h-11 w-full" style={{ accentColor: "var(--fui-signal-active)" }} />
          <div className="flex justify-between px-[7px]" aria-hidden>
            {radar.frames.map((_, k) => <span key={k} className="h-1.5 w-px" style={{ background: loaded.includes(k) ? "var(--fui-ink-muted)" : "var(--fui-border-strong)" }} />)}
          </div>
          <div className="num flex justify-between text-xs text-[var(--fui-ink-muted)]" aria-hidden><span>−2 {t(lang, "hrAgo")}</span><span>{t(lang, "nowWord")}</span></div>
        </div>
      </div>
      <p className="num mt-1 px-1 text-[13px] font-semibold" aria-live="off">{ready ? label : `${t(lang, "radarLoading")} ${loaded.length}/${n}`}</p>
      {!ready && <div className="mx-1 mt-1 h-1 overflow-hidden rounded-full bg-[var(--fui-elevated)]" aria-hidden><div className="h-full rounded-full bg-[var(--fui-signal-active)] transition-[width] duration-200" style={{ width: `${(loaded.length / n) * 100}%` }} /></div>}
    </div>
  );
}
