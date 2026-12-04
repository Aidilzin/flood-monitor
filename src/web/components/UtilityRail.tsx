import { Locate, Loader2, Minus, Moon, Plus, Sun } from "lucide-react";
import { useState } from "react";
import type { Lang } from "../i18n";
import type { Theme } from "../theme";
import type { MapHandle } from "./MapView";

/** Vertical frosted rail: language, theme, zoom and recenter. Replaces MapLibre's default navigation and geolocate widgets. */
export function UtilityRail({ map, lang, onLang, theme, onTheme, onError }: { map: React.RefObject<MapHandle | null>; lang: Lang; onLang: () => void; theme: Theme; onTheme: () => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const locate = async () => {
    setBusy(true);
    try { await map.current?.locate(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="glass r-dock flex flex-col items-center p-0.5" role="toolbar" aria-label="Map controls" aria-orientation="vertical">
      <button type="button" onClick={onLang} className="btn rail-btn num flex-col !gap-0 text-xs leading-tight" aria-label={lang === "en" ? "Switch language to Bahasa Malaysia" : "Switch language to English"} title="Language / Bahasa">
        <span className={lang === "en" ? "font-bold" : "font-normal text-[var(--fui-ink-muted)]"}>EN</span><span className={lang === "bm" ? "font-bold" : "font-normal text-[var(--fui-ink-muted)]"}>BM</span>
      </button>
      <button type="button" onClick={onTheme} className="btn rail-btn" aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"} title={theme === "light" ? "Dark mode" : "Light mode"}>{theme === "light" ? <Moon size={18} aria-hidden /> : <Sun size={18} aria-hidden />}</button>
      <div className="rail-sep w-8" />
      <button type="button" onClick={() => map.current?.zoomIn()} className="btn rail-btn" aria-label="Zoom in" title="Zoom in"><Plus size={18} aria-hidden /></button>
      <button type="button" onClick={() => map.current?.zoomOut()} className="btn rail-btn" aria-label="Zoom out" title="Zoom out"><Minus size={18} aria-hidden /></button>
      <button type="button" onClick={() => void locate()} disabled={busy} className="btn rail-btn" aria-label="Centre map on my location" title="My location">{busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Locate size={18} aria-hidden />}</button>
    </div>
  );
}
