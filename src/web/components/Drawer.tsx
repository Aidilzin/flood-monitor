import { AlertOctagon, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Camera, CheckCircle2, CircleHelp, ShieldCheck, ShieldQuestion, Siren, WifiOff, X, Wrench } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { fmtMyt } from "../../shared/time";
import { fetchHistory } from "../api";
import { DEPTH_LABEL, type Lang } from "../i18n";
import type { ClusterProps, Selection, StationProps } from "../types";
import { DiffDeltaPill } from "../vault/diff-delta-pill";
import { HudCornerBrackets } from "../vault/hud-corner-brackets";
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
const Chip = ({ s, label }: { s: { color: string; icon: ReactNode }; label: string }) => <span className="chip" style={{ color: s.color }}>{s.icon}{label}</span>;

export function Drawer({ sel, lang, onClose }: { sel: Selection | null; lang: Lang; onClose: () => void }) {
  if (!sel) return null;
  return (
    <aside role="dialog" aria-label={sel.kind === "station" ? "River gauge details" : "Flood report cluster details"}
      className="hud hud-solid sheet absolute inset-x-0 bottom-0 z-20 max-h-[58%] overflow-y-auto overscroll-contain rounded-b-none px-4 pb-3 pt-3 safe-bottom md:inset-y-2 md:bottom-2 md:left-auto md:right-[3.75rem] md:max-h-none md:w-[22rem] md:rounded-b">
      <div className="sticky top-0 z-10 -mx-4 -mt-3 flex items-center justify-between bg-[var(--fui-surface)] px-4 pb-1 pt-2">
        <span className="lbl">{sel.kind === "station" ? "Gauge" : "Community report"}</span>
        <button type="button" onClick={onClose} aria-label="Close details" className="btn !px-0"><X size={20} aria-hidden /></button>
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
  return (
    <div className="mt-2">
      <div className="relative h-3 rounded-sm bg-[var(--fui-elevated)] ring-1 ring-[var(--fui-border-strong)]" role="meter" aria-valuenow={p.level} aria-valuemin={0} aria-valuemax={+max.toFixed(2)} aria-label="Water level against known thresholds">
        <div className="h-3 rounded-sm bg-[var(--fui-signal-active)]" style={{ width: pct(Math.max(0, p.level)) }} />
        {marks.map(([name, v, color]) => <span key={name} title={`${name} ${v} m`} className="absolute top-[-3px] h-[18px] w-[3px]" style={{ left: pct(v), background: color }} />)}
      </div>
      <ul className="mono mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
        {marks.length ? marks.map(([name, v, color]) => <li key={name} style={{ color }}>▎{name} {v} m</li>) : <li className="text-[var(--fui-ink-muted)]">No thresholds known yet</li>}
      </ul>
      <p className="mt-1 text-[11px] leading-snug text-[var(--fui-ink-muted)]">JPS gives one threshold per reading; more appear as this gauge changes band.</p>
    </div>
  );
}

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
  return (
    <div>
      <HudCornerBrackets size={8} className="p-2">
        <h2 className="pr-1 text-lg font-bold leading-tight">{p.name}</h2>
        <p className="text-sm text-[var(--fui-ink-muted)]">{[p.district, p.state].filter(Boolean).join(", ")}</p>
        <div className="mt-2 flex flex-wrap gap-2"><Chip s={HEALTH[p.health]!} label={p.health} /><Chip s={STATUS[p.status]!} label={p.status} /></div>
      </HudCornerBrackets>
      {p.reason && <p className="mt-2 border-l-2 border-[var(--st-alert)] bg-[var(--fui-elevated)] p-2 text-xs">{p.reason}</p>}
      <p className="mono mt-3 text-3xl font-bold">{p.level != null ? p.level.toFixed(2) : "—"}<span className="ml-1 text-base text-[var(--fui-ink-muted)]">m</span></p>
      <LevelBar p={p} />
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <div><dt className="lbl">Trend</dt><dd className="flex items-center gap-1"><TrendIcon size={16} aria-hidden />{p.trend ?? "—"}</dd></div>
        <div><dt className="lbl">Rise velocity</dt><dd>{rise != null ? <DiffDeltaPill delta={`${rise > 0 ? "+" : ""}${rise.toFixed(2)} m/hr`} label="RISE" polarity={rise > 0.02 ? "negative" : rise < -0.02 ? "positive" : "neutral"} direction={rise > 0.02 ? "up" : rise < -0.02 ? "down" : "flat"} /> : <span className="mono">n/a</span>}</dd></div>
        <div><dt className="lbl">Est. to danger</dt><dd className="mono">{p.etaMin != null ? `~${Math.floor(p.etaMin / 60)}h ${p.etaMin % 60}m` : "not rising / unknown"}</dd></div>
        <div><dt className="lbl">Rain, last hour</dt><dd className="mono">{p.rain1h != null ? `${p.rain1h} mm` : "—"}</dd></div>
        <div className="col-span-2"><dt className="lbl">Last reading</dt><dd className="mono">{fmtMyt(p.updated, true)} MYT</dd></div>
      </dl>
      <h3 className="lbl mt-3">Last 6 hours</h3>
      {hist === null ? <p className="text-xs text-[var(--fui-ink-muted)]">Loading…</p>
        : hist.length >= 2 ? <InlineSparkline data={hist.map((h) => h.v)} label="LEVEL" unit=" m" height={72} />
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
      <HudCornerBrackets size={8} className="p-2">
        <h2 className="text-lg font-bold leading-tight">{p.label ?? "Community flood reports"}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Chip s={TIER[p.tier]!} label={p.tier} />
          <span className="text-sm">{p.count} report{p.count === 1 ? "" : "s"} · max <b>{lang === "bm" ? d.bm : d.en}</b></span>
        </div>
      </HudCornerBrackets>
      <p className="mt-2 text-sm">{p.summary}</p>
      <p className="mt-1 text-[11px] leading-snug text-[var(--fui-ink-muted)]">Pins expire after 4 hours. Community pins are informational estimates; follow NADMA, JPS and MetMalaysia.</p>
      <ul className="mt-3 space-y-2">
        {p.reports.map((r, i) => (
          <li key={i} className="border border-[var(--fui-border-strong)] bg-[var(--fui-elevated)] p-2 text-sm">
            <div className="lbl flex justify-between"><span>{(DEPTH_LABEL[r.depth] ?? d).en}</span><span className="mono">{fmtMyt(r.created, true)} MYT</span></div>
            {r.note && <p className="mt-1 break-words">{r.note}</p>}
            {r.media ? <a href={r.media} target="_blank" rel="noopener"><img src={r.media} alt="Photo uploaded with this flood report" loading="lazy" className="mt-2 max-h-44 w-full rounded-sm object-cover" /></a>
              : <p className="mt-1 flex items-center gap-1 text-xs text-[var(--fui-ink-muted)]"><Camera size={12} aria-hidden /> no photo</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
