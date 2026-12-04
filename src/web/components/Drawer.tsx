import { AlertOctagon, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Camera, CheckCircle2, CircleHelp, ShieldCheck, ShieldQuestion, Siren, WifiOff, X, Wrench } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtMyt } from "../../shared/time";
import { fetchHistory } from "../api";
import { DEPTH_LABEL, type Lang } from "../i18n";
import { useDialog } from "../useDialog";
import type { ClusterProps, Selection, StationProps } from "../types";
import { DiffDeltaPill } from "../vault/diff-delta-pill";
import { Emergency } from "./Emergency";
import { InlineSparkline } from "../vault/inline-sparkline";

const STATUS: Record<string, { color: string; icon: ReactNode }> = {
  NORMAL: { color: "var(--st-normal)", icon: <CheckCircle2 size={13} aria-hidden /> },
  ALERT: { color: "var(--st-alert)", icon: <AlertTriangle size={13} aria-hidden /> },
  WARNING: { color: "var(--st-warning)", icon: <Siren size={13} aria-hidden /> },
  DANGER: { color: "var(--st-danger)", icon: <AlertOctagon size={13} aria-hidden /> },
  UNKNOWN: { color: "var(--fui-ink-muted)", icon: <CircleHelp size={13} aria-hidden /> },
};
const HEALTH: Record<string, { color: string; icon: ReactNode }> = {
  LIVE: { color: "var(--st-normal)", icon: <CheckCircle2 size={13} aria-hidden /> },
  STALE: { color: "var(--st-alert)", icon: <WifiOff size={13} aria-hidden /> },
  FAULTY: { color: "var(--st-danger)", icon: <Wrench size={13} aria-hidden /> },
};
const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const Chip = ({ s, label }: { s: { color: string; icon: ReactNode }; label: string }) => <span className="chip" style={{ color: s.color }}>{s.icon}{cap(label)}</span>;

export function Drawer({ sel, lang, onClose }: { sel: Selection | null; lang: Lang; onClose: () => void }) {
  const [dy, setDy] = useState(0);
  const y0 = useRef<number | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => setDy(0), [sel]);
  useDialog(box, onClose, sel !== null);
  if (!sel) return null;
  // Mobile bottom sheet: drag the handle down to dismiss.
  const down = (e: React.PointerEvent) => { y0.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => { if (y0.current != null) setDy(Math.max(0, e.clientY - y0.current)); };
  const up = () => { if (y0.current == null) return; y0.current = null; if (dy > 70) onClose(); else setDy(0); };
  return (
    <aside ref={box} role="dialog" aria-label={sel.kind === "station" ? "River gauge details" : "Flood report cluster details"}
      className="sheet glass r-sheet absolute inset-x-3 bottom-3 z-20 max-h-[54%] overflow-y-auto overscroll-contain px-5 pb-5 pt-2 md:inset-x-auto md:bottom-auto md:right-[4.75rem] md:top-3 md:max-h-[calc(100%-1.5rem)] md:w-[22rem] md:pt-4"
      style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: y0.current == null ? "transform .18s ease" : "none", paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))", background: "var(--glass-bg-solid)" }}>
      <div className="md:hidden touch-none py-2" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><div className="grab" /></div>
      <div className="flex items-center justify-between">
        <span className="lbl">{sel.kind === "station" ? "River gauge" : "Community report"}</span>
        <button type="button" onClick={onClose} aria-label="Close details" className="btn -mr-2 !px-0"><X size={20} aria-hidden /></button>
      </div>
      {sel.kind === "station" ? <StationPanel p={sel.props} /> : <ClusterPanel p={sel.props} lang={lang} />}
    </aside>
  );
}

function LevelBar({ p }: { p: StationProps }) {
  if (p.level == null) return null;
  const all: [string, number | null | undefined, string][] = [["Normal", p.normal, "var(--st-normal)"], ["Alert", p.alert, "var(--st-alert)"], ["Warning", p.warning, "var(--st-warning)"], ["Danger", p.danger, "var(--st-danger)"]];
  const marks = all.flatMap(([n, v, c]) => (v == null ? [] : [[n, v, c] as [string, number, string]]));
  const max = Math.max(p.level, ...marks.map((m) => m[1])) * 1.15 || 1;
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const fill = STATUS[p.status]?.color ?? "var(--fui-signal-active)";
  return (
    <div className="mt-3">
      <div className="relative mt-3 h-2 rounded-full bg-[var(--fui-elevated)] ring-1 ring-[var(--fui-border)]" role="meter" aria-valuenow={p.level} aria-valuemin={0} aria-valuemax={+max.toFixed(2)} aria-label="Water level against known thresholds">
        <div className="h-2 rounded-full transition-[width] duration-[180ms]" style={{ width: pct(Math.max(0, p.level)), background: fill }} />
        {marks.map(([name, v, color]) => <span key={name} title={`${name} ${v} m`} className="absolute top-[-4px] h-4 w-[3px] -translate-x-1/2 rounded-full ring-1 ring-[var(--glass-bg-solid)]" style={{ left: pct(v), background: color }} />)}
      </div>
      <ul className="mono mt-2.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
        {marks.length ? marks.map(([name, v, color]) => <li key={name} className="flex items-center gap-1" style={{ color }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />{name} level {v} m</li>) : <li className="text-[var(--fui-ink-muted)]">No thresholds known yet</li>}
      </ul>
      <details className="mt-1 text-xs text-[var(--fui-ink-muted)]">
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">How are these levels set?</summary>
        <p className="leading-snug">JPS publishes one threshold per gauge reading, so more levels appear here as this gauge moves between bands.</p>
      </details>
    </div>
  );
}

function StatusBand({ p }: { p: StationProps }) {
  const st = STATUS[p.status];
  if (!st || p.status === "UNKNOWN" || p.level == null) return null;
  const thr = p.status === "ALERT" ? p.alert : p.status === "WARNING" ? p.warning : p.status === "DANGER" ? p.danger : p.normal;
  const name = cap(p.status);
  const text = p.status === "NORMAL" ? "Normal. Below the alert level." : thr != null ? `${name}. ${p.level >= thr ? "At or above" : "Near"} the ${p.status.toLowerCase()} level of ${thr} m.` : `${name} level reached.`;
  return (
    <div role="status" className="mt-3 flex items-start gap-2 rounded-xl p-3 text-sm font-semibold leading-snug" style={{ color: st.color, background: `color-mix(in srgb, ${st.color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${st.color} 35%, transparent)` }}>
      <span className="mt-0.5 shrink-0">{st.icon}</span><span>{text}</span>
    </div>
  );
}

const plainTrend = (t: StationProps["trend"]) => (t === "RISING" ? "Rising" : t === "FALLING" ? "Falling" : t === "STEADY" ? "Steady" : null);

function StationPanel({ p }: { p: StationProps }) {
  const [hist, setHist] = useState<{ t: string; v: number }[] | null>(null);
  useEffect(() => {
    setHist(null);
    let live = true;
    fetchHistory(p.id).then((r) => live && setHist(r.points)).catch(() => live && setHist([]));
    return () => { live = false; };
  }, [p.id]);
  const TrendIcon = p.trend === "RISING" ? ArrowUpRight : p.trend === "FALLING" ? ArrowDownRight : ArrowRight;
  const rise = p.rise;
  const trend = plainTrend(p.trend);
  const urgent = p.status === "DANGER" || p.status === "WARNING";
  return (
    <div>
      <div className="mt-1">
        <h2 tabIndex={-1} className="text-xl font-semibold leading-tight tracking-tight outline-none">{p.name}</h2>
        <p className="mt-0.5 text-sm text-[var(--fui-ink-muted)]">{[p.district, p.state].filter(Boolean).join(", ")}</p>
      </div>
      <StatusBand p={p} />
      <div className="mt-3 flex flex-wrap gap-2"><Chip s={HEALTH[p.health]!} label={p.health} /><Chip s={STATUS[p.status]!} label={p.status} /></div>
      {p.reason && <p className="mt-3 rounded-lg bg-[var(--fui-elevated)] p-3 text-xs leading-snug">{p.reason}</p>}
      <p className="mono mt-4 text-4xl font-semibold tracking-tight">{p.level != null ? p.level.toFixed(2) : "—"}<span className="ml-1 text-base text-[var(--fui-ink-muted)]">m</span></p>
      <LevelBar p={p} />
      {urgent && <Emergency className="mt-3 w-full" />}
      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
        {trend && <div><dt className="lbl">Water level</dt><dd className="flex items-center gap-1 font-medium"><TrendIcon size={16} aria-hidden />{trend}</dd></div>}
        {rise != null && <div><dt className="lbl">Change per hour</dt><dd><DiffDeltaPill delta={`${rise > 0 ? "+" : ""}${rise.toFixed(2)} m/hr`} label="" polarity={rise > 0.02 ? "negative" : rise < -0.02 ? "positive" : "neutral"} direction={rise > 0.02 ? "up" : rise < -0.02 ? "down" : "flat"} /></dd></div>}
        {p.etaMin != null && <div className="col-span-2"><dt className="lbl">Estimated time to danger level</dt><dd className="mono">About {Math.floor(p.etaMin / 60)} h {p.etaMin % 60} min at the current rate</dd></div>}
        {p.rain1h != null && <div><dt className="lbl">Rain, last hour</dt><dd className="mono">{p.rain1h} mm</dd></div>}
        <div className="col-span-2"><dt className="lbl">Last reading</dt><dd className="mono">{fmtMyt(p.updated, true)} MYT</dd></div>
      </dl>
      <h3 className="lbl mt-5">Last 6 hours</h3>
      {hist === null ? <p className="text-xs text-[var(--fui-ink-muted)]">Loading…</p>
        : hist.length >= 2 ? <InlineSparkline data={hist.map((h) => h.v)} label="Level" unit=" m" height={80} />
        : <p className="text-xs leading-snug text-[var(--fui-ink-muted)]">{hist.length ? "Only one reading so far." : "History is kept for Selangor, Kuala Lumpur and Putrajaya only."}</p>}
    </div>
  );
}

const TIER: Record<string, { color: string; icon: ReactNode }> = {
  UNVERIFIED: { color: "var(--fui-ink-muted)", icon: <ShieldQuestion size={13} aria-hidden /> },
  LIKELY: { color: "var(--st-alert)", icon: <ShieldCheck size={13} aria-hidden /> },
  CONFIRMED: { color: "var(--st-danger)", icon: <ShieldCheck size={13} aria-hidden /> },
};

function ClusterPanel({ p, lang }: { p: ClusterProps; lang: Lang }) {
  const d = DEPTH_LABEL[p.maxDepth]!;
  return (
    <div>
      <div className="mt-1">
        <h2 tabIndex={-1} className="text-xl font-semibold leading-tight tracking-tight outline-none">{p.label ?? "Community flood reports"}</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Chip s={TIER[p.tier]!} label={p.tier} />
          <span className="text-sm">{p.count} report{p.count === 1 ? "" : "s"} · max <b>{lang === "bm" ? d.bm : d.en}</b></span>
        </div>
      </div>
      <p className="mt-2 text-sm">{p.summary}</p>
      <p className="mt-1 text-xs leading-snug text-[var(--fui-ink-muted)]">Pins expire after 4 hours. Community pins are informational estimates; follow NADMA, JPS and MetMalaysia.</p>
      <ul className="mt-4 space-y-2">
        {p.reports.map((r, i) => (
          <li key={i} className="rounded-xl border border-[var(--fui-border)] bg-[var(--fui-elevated)] p-3 text-sm">
            <div className="lbl flex justify-between"><span className="font-semibold text-[var(--fui-ink)]">{(DEPTH_LABEL[r.depth] ?? d).en}</span><span className="mono">{fmtMyt(r.created, true)} MYT</span></div>
            {r.note && <p className="mt-1 break-words">{r.note}</p>}
            {r.media ? <a href={r.media} target="_blank" rel="noopener"><img src={r.media} alt="Photo uploaded with this flood report" loading="lazy" className="mt-2 max-h-44 w-full rounded-lg object-cover" /></a>
              : <p className="mt-1 flex items-center gap-1 text-xs text-[var(--fui-ink-muted)]"><Camera size={12} aria-hidden /> no photo</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
