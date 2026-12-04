import { Locate, Loader2, Minus, Moon, Plus, Sun } from "lucide-react";
import { useState } from "react";
import { t, type Lang } from "../i18n";
import type { Theme } from "../theme";
import type { MapHandle } from "./MapView";

/** Vertical frosted rail: language, theme, zoom and recenter. Replaces MapLibre's default navigation and geolocate widgets. */
export function UtilityRail({ map, lang, onLang, theme, onTheme, onError, onLocated }: { map: React.RefObject<MapHandle | null>; lang: Lang; onLang: () => void; theme: Theme; onTheme: () => void; onError: (m: string) => void; onLocated: (p: { lng: number; lat: number }) => void }) {
  const [busy, setBusy] = useState(false);
  const locate = async () => {
    setBusy(true);
    try { const p = await map.current?.locate(); if (p) onLocated(p); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="utility-rail glass r-dock flex flex-col items-center gap-2 p-1" role="toolbar" aria-label={t(lang, "mapControls")} aria-orientation="vertical">
      <button type="button" onClick={onLang} className="btn rail-btn num flex-col !gap-0 text-xs leading-tight" title={t(lang, "langTitle")}>
        <span className={`rounded px-1 ${lang === "en" ? "bg-[var(--seg-active)] font-bold text-[var(--seg-active-ink)]" : "font-normal text-[var(--fui-ink-muted)]"}`}>EN</span>{" "}
        <span className={`rounded px-1 ${lang === "bm" ? "bg-[var(--seg-active)] font-bold text-[var(--seg-active-ink)]" : "font-normal text-[var(--fui-ink-muted)]"}`}>BM</span>
        <span className="sr-only"> — {lang === "en" ? "Tukar bahasa kepada Bahasa Malaysia" : "Switch language to English"}</span>
      </button>
      <button type="button" onClick={onTheme} className="btn rail-btn" aria-label={t(lang, theme === "light" ? "switchToDark" : "switchToLight")} title={t(lang, theme === "light" ? "toDark" : "toLight")}>{theme === "light" ? <Moon size={18} aria-hidden /> : <Sun size={18} aria-hidden />}</button>
      <div className="rail-sep w-8" />
      <button type="button" onClick={() => map.current?.zoomIn()} className="btn rail-btn" aria-label={t(lang, "zoomIn")} title={t(lang, "zoomIn")}><Plus size={18} aria-hidden /></button>
      <button type="button" onClick={() => map.current?.zoomOut()} className="btn rail-btn" aria-label={t(lang, "zoomOut")} title={t(lang, "zoomOut")}><Minus size={18} aria-hidden /></button>
      <button type="button" onClick={() => void locate()} disabled={busy} className="btn rail-btn" aria-label={t(lang, "centreOnMe")} title={t(lang, "myLocation")}>{busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Locate size={18} aria-hidden />}</button>
    </div>
  );
}
