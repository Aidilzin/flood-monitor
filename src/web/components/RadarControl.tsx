import { Pause, Play } from "lucide-react";
import { fmtMyt } from "../../shared/time";
import type { RadarData } from "../types";

interface Props { radar: RadarData; frame: number; playing: boolean; onFrame: (i: number) => void; onPlaying: (p: boolean) => void }

export function RadarControl({ radar, frame, playing, onFrame, onPlaying }: Props) {
  const f = radar.frames[frame];
  const time = f ? fmtMyt(new Date(f.time * 1000).toISOString()) : "—";
  return (
    <div className="hud flex items-center gap-2 p-1.5" role="group" aria-label="Rain radar playback">
      <button type="button" className="btn shrink-0 !px-0" onClick={() => onPlaying(!playing)} aria-label={playing ? "Pause radar animation" : "Play radar animation"}>
        {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
      </button>
      <input type="range" min={0} max={radar.frames.length - 1} value={frame} onChange={(e) => { onPlaying(false); onFrame(Number(e.target.value)); }}
        aria-label="Radar time" aria-valuetext={`${time} MYT`} className="h-11 min-w-0 flex-1 accent-sky-400" />
      <span className="mono w-[4.5rem] shrink-0 text-right text-sm font-semibold">{time}<span className="lbl ml-0.5 text-[9px]">MYT</span></span>
    </div>
  );
}
