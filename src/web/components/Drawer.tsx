import { stateLabel } from "../regions";
import { ChevronLeft, ChevronRight, AlertOctagon, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Camera, CheckCircle2, CircleHelp, ShieldCheck, ShieldQuestion, Siren, WifiOff, X, Wrench } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtMyt } from "../../shared/time";
import { fetchHistory } from "../api";
import { DEPTH_LABEL, t, type Key, type Lang } from "../i18n";
import type { ClusterProps, Selection, StationProps } from "../types";
import { useDialog } from "../useDialog";
import { DiffDeltaPill } from "../vault/diff-delta-pill";
import { InlineSparkline } from "../vault/inline-sparkline";
import { Emergency } from "./Emergency";

const STATUS: Record<string, { color: string; icon: ReactNode; key: Key }> = {
  NORMAL: { color: "var(--st-normal)", icon: <CheckCircle2 size={13} aria-hidden />, key: "normal" },
  ALERT: { color: "var(--st-alert)", icon: <AlertTriangle size={13} aria-hidden />, key: "alert" },
  WARNING: { color: "var(--st-warning)", icon: <Siren size={13} aria-hidden />, key: "warningSev" },
  DANGER: { color: "var(--st-danger)", icon: <AlertOctagon size={13} aria-hidden />, key: "danger" },
  UNKNOWN: { color: "var(--fui-ink-muted)", icon: <CircleHelp size={13} aria-hidden />, key: "normal" },
};
const HEALTH: Record<string, { color: string; icon: ReactNode; key: Key }> = {
  LIVE: { color: "var(--st-normal)", icon: <CheckCircle2 size={13} aria-hidden />, key: "healthLive" },
  STALE: { color: "var(--fui-ink-muted)", icon: <WifiOff size={13} aria-hidden />, key: "healthStale" },
  FAULTY: { color: "var(--fui-ink-muted)", icon: <Wrench size={13} aria-hidden />, key: "healthFaulty" },
};
const Chip = ({ s, label }: { s: { color: string; icon: ReactNode }; label: string }) => <span className="chip" style={{ color: s.color }}>{s.icon}{label}</span>;

/** Step between the gauges of one severity in the chosen area without closing the sheet (the dock is hidden behind it on phones). */
export interface Cycle { label: string; index: number; total: number; onPrev: () => void; onNext: () => void }

export function Drawer({ sel, lang, ageLevel, cycle, onClose }: { sel: Selection | null; lang: Lang; ageLevel: "fresh" | "late" | "stale"; cycle: Cycle | null; onClose: () => void }) {
  const [dy, setDy] = useState(0);
  const y0 = useRef<number | null>(null);
  const x0 = useRef<number | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => setDy(0), [sel]);
  useDialog(box, onClose, sel !== null);
  if (!sel) return null;
  // Mobile bottom sheet: drag the handle down to dismiss, or swipe it sideways to step to the previous/next gauge.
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
  return (
    <aside ref={box} role="dialog" aria-label={t(lang, sel.kind === "station" ? "gaugeDetails" : "clusterDetails")}
      className="drawer-sheet sheet glass r-sheet absolute inset-x-3 bottom-3 z-20 max-h-[min(68%,calc(100dvh-9rem))] overflow-y-auto overscroll-contain px-5 pb-0 pt-2 md:inset-x-auto md:bottom-auto md:right-[4.75rem] md:top-3 md:max-h-[calc(100%-1.5rem)] md:w-[22rem] md:pt-4"
      style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: y0.current == null ? "transform .18s ease" : "none", background: "var(--fui-surface)" }}>
      <div className="drawer-grab md:hidden touch-none py-2" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><div className="grab" /></div>
      <div className="flex items-center justify-between gap-1">
        {cycle && cycle.total > 1 ? (
          <div className="-ml-2 flex min-w-0 items-center" role="group" aria-label={cycle.label}>
            <button type="button" className="btn shrink-0 !px-0" onClick={cycle.onPrev} aria-label={`${t(lang, "prevGauge")}: ${cycle.label}`}><ChevronLeft size={20} aria-hidden /></button>
            <span className="num truncate text-[13px] font-semibold" aria-live="polite">{cycle.index} {t(lang, "ofWord")} {cycle.total} · {cycle.label}</span>
            <button type="button" className="btn shrink-0 !px-0" onClick={cycle.onNext} aria-label={`${t(lang, "nextGauge")}: ${cycle.label}`}><ChevronRight size={20} aria-hidden /></button>
          </div>
        ) : <span className="lbl">{t(lang, sel.kind === "station" ? "riverGauge" : "communityReport")}</span>}
        <button type="button" onClick={onClose} aria-label={t(lang, "closeDetails")} className="btn -mr-2 shrink-0 !px-0"><X size={20} aria-hidden /></button>
      </div>
      {sel.kind === "station" ? <StationPanel p={sel.props} lang={lang} ageLevel={ageLevel} /> : <ClusterPanel p={sel.props} lang={lang} />}
      {/* The safe action stays on screen however far the sheet is scrolled. */}
      <div className="drawer-emergency sticky bottom-0 -mx-5 mt-4 border-t border-[var(--fui-border)] px-5 pt-3" style={{ background: "var(--fui-surface)", paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))", display: urgent ? undefined : "none" }}>
        {urgent && <Emergency lang={lang} className="w-full" />}
      </div>
      {!urgent && <div style={{ height: "max(1.25rem, env(safe-area-inset-bottom))" }} />}
    </aside>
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
    <div role="status" className="mt-3 flex items-start gap-2 rounded-xl p-3 text-sm font-semibold leading-snug" style={{ color: st.color, background: `color-mix(in srgb, ${st.color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${st.color} 35%, transparent)` }}>
      <span className="mt-0.5 shrink-0">{st.icon}</span><span>{text}{old && p.updated ? ` (${t(lang, "asOf")} ${fmtMyt(p.updated, true)} MYT)` : ""}</span>
    </div>
  );
}

function StationPanel({ p, lang, ageLevel }: { p: StationProps; lang: Lang; ageLevel: "fresh" | "late" | "stale" }) {
  // A gauge is only as live as the snapshot it came from: a stalled sync must not leave a green "Live" chip.
  const health = p.health === "LIVE" && ageLevel !== "fresh" ? "STALE" : p.health;
  const [hist, setHist] = useState<{ t: string; v: number }[] | null | "error">(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    setHist(null);
    let live = true;
    fetchHistory(p.id).then((r) => live && setHist(r.points)).catch(() => live && setHist("error"));
    return () => { live = false; };
  }, [p.id, tries]);
  const TrendIcon = p.trend === "RISING" ? ArrowUpRight : p.trend === "FALLING" ? ArrowDownRight : ArrowRight;
  const rise = p.rise;
  const trend = p.trend === "RISING" ? t(lang, "rising") : p.trend === "FALLING" ? t(lang, "falling") : p.trend === "STEADY" ? t(lang, "steady") : null;
  return (
    <div>
      <div className="mt-1">
        <h2 tabIndex={-1} className="text-xl font-semibold leading-tight tracking-tight outline-none">{p.name}</h2>
        <p className="mt-0.5 text-sm text-[var(--fui-ink-muted)]">{[p.district, p.state ? stateLabel(p.state.toUpperCase(), lang) : null].filter(Boolean).join(", ")}</p>
      </div>
      <StatusBand p={p} lang={lang} old={ageLevel !== "fresh"} />
      <div className="mt-3 flex flex-wrap gap-2"><Chip s={HEALTH[health]!} label={t(lang, HEALTH[health]!.key)} /><Chip s={STATUS[p.status]!} label={t(lang, STATUS[p.status]!.key)} /></div>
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
        : hist === "error" ? <p className="flex items-center gap-2 text-xs text-[var(--fui-ink-muted)]">{t(lang, "historyError")}<button type="button" className="btn text-xs" onClick={() => setTries((n) => n + 1)}>{t(lang, "tryAgain")}</button></p>
        : hist.length >= 2 ? <InlineSparkline data={hist.map((h) => h.v)} label={t(lang, "waterLevel")} unit=" m" height={80} />
        : <p className="text-xs leading-snug text-[var(--fui-ink-muted)]">{hist.length ? t(lang, "oneReading") : ["SELANGOR", "KUALA LUMPUR", "PUTRAJAYA"].includes(p.state.toUpperCase()) ? t(lang, "noReadings6h") : t(lang, "historyScope")}</p>}
    </div>
  );
}

const TIER: Record<string, { color: string; icon: ReactNode; key: Key }> = {
  UNVERIFIED: { color: "var(--fui-ink-muted)", icon: <ShieldQuestion size={13} aria-hidden />, key: "tierUnverified" },
  LIKELY: { color: "var(--st-alert)", icon: <ShieldCheck size={13} aria-hidden />, key: "tierLikely" },
  CONFIRMED: { color: "var(--st-danger)", icon: <ShieldCheck size={13} aria-hidden />, key: "tierConfirmed" },
};

function ClusterPanel({ p, lang }: { p: ClusterProps; lang: Lang }) {
  const d = DEPTH_LABEL[p.maxDepth]!;
  return (
    <div>
      <div className="mt-1">
        <h2 tabIndex={-1} className="text-xl font-semibold leading-tight tracking-tight outline-none">{p.label ?? t(lang, "communityHeading")}</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Chip s={TIER[p.tier]!} label={t(lang, TIER[p.tier]!.key)} />
          <span className="text-sm">{p.count} {t(lang, p.count === 1 ? "reportWord" : "reportsWord")} · {t(lang, "maxWord")} <b>{lang === "bm" ? d.bm : d.en}</b></span>
        </div>
      </div>
      <p className="mt-2 text-sm">{p.summary}</p>
      <p className="mt-1 text-xs leading-snug text-[var(--fui-ink-muted)]">{t(lang, "pinsExpire")}</p>
      <ul className="mt-4 space-y-2">
        {p.reports.map((r, i) => (
          <li key={i} className="rounded-xl border border-[var(--fui-border)] bg-[var(--fui-elevated)] p-3 text-sm">
            <div className="lbl flex justify-between"><span className="font-semibold text-[var(--fui-ink)]">{lang === "bm" ? (DEPTH_LABEL[r.depth] ?? d).bm : (DEPTH_LABEL[r.depth] ?? d).en}</span><span className="mono">{fmtMyt(r.created, true)} MYT</span></div>
            {r.note && <p className="mt-1 break-words">{r.note}</p>}
            {r.media ? <a href={r.media} target="_blank" rel="noopener"><img src={r.media} alt={t(lang, "photoAlt")} loading="lazy" className="mt-2 max-h-44 w-full rounded-lg object-cover" /></a>
              : <p className="mt-1 flex items-center gap-1 text-xs text-[var(--fui-ink-muted)]"><Camera size={12} aria-hidden /> {t(lang, "noPhoto")}</p>}
          </li>
        ))}
      </ul>
      <div style={{ height: 8 }} />
    </div>
  );
}
