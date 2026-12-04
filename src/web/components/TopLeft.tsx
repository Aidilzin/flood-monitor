import { Check, ChevronDown, CloudLightning, LocateFixed, Waves, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { fmtMyt } from "../../shared/time";
import { t, type Lang } from "../i18n";
import { metStateKey, parseMetText } from "../metText";
import { areaLabel, stateLabel, ZONE_IDS, ZONE_LABEL, ZONES, type Area, type ZoneId } from "../regions";
import type { WarningItem } from "../types";
import { useDismiss } from "../useDialog";
import type { Severity } from "./Dock";
import { Emergency } from "./Emergency";

type Counts = Record<Severity, number>;
const DOTS: [Severity, string][] = [["DANGER", "var(--dot-danger)"], ["WARNING", "var(--dot-warning)"], ["ALERT", "var(--dot-alert)"]];

/** Brand + area picker: zone chips for quick switching (scrolls sideways on phones), and a "States" chip that opens the full state list. */
export function AreaBar({ lang, area, onArea, stateCounts, onNearMe }: { lang: Lang; area: Area; onArea: (a: Area) => void; stateCounts: Record<string, Counts>; onNearMe: () => void }) {
  const [open, setOpen] = useState(false);
  useDismiss(open, () => setOpen(false), "states");
  const active = area.kind === "all" ? "all" : area.kind === "zone" ? area.id : "states";
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ x: 0, w: 0 });
  const [fade, setFade] = useState({ l: false, r: false });
  useLayoutEffect(() => {
    const place = () => {
      const b = refs.current[active]; if (b) setThumb({ x: b.offsetLeft, w: b.offsetWidth });
      const s = scroller.current; if (s) setFade({ l: s.scrollLeft > 2, r: s.scrollLeft + s.clientWidth < s.scrollWidth - 2 });
    };
    place();
    // Scroll only the chip row (scrollIntoView also moved ancestors and left the active chip hidden); "All" is the first chip, so it rests at 0.
    const sc = scroller.current, ab = refs.current[active];
    if (sc && ab) sc.scrollTo({ left: active === "all" ? 0 : Math.max(0, ab.offsetLeft - (sc.clientWidth - ab.offsetWidth) / 2), behavior: "auto" });
    const ro = new ResizeObserver(place);
    Object.values(refs.current).forEach((b) => b && ro.observe(b));
    if (scroller.current) ro.observe(scroller.current);
    void document.fonts?.ready.then(() => { place(); if (active === "all") scroller.current?.scrollTo({ left: 0 }); });
    const s = scroller.current; s?.addEventListener("scroll", place, { passive: true });
    return () => { ro.disconnect(); s?.removeEventListener("scroll", place); };
  }, [active, lang, area]);
  const chip = (key: string, label: string, onClick: () => void, extra?: Partial<React.ButtonHTMLAttributes<HTMLButtonElement>>) => (
    <button key={key} ref={(el) => { refs.current[key] = el; }} type="button" aria-pressed={active === key} onClick={onClick} className="seg-btn" {...extra}>{label}</button>
  );
  const mask = `linear-gradient(90deg, ${fade.l ? "transparent 0, #000 16px" : "#000 0"}, ${fade.r ? "#000 calc(100% - 16px), transparent 100%" : "#000 100%"})`;
  return (
    <div className="relative max-w-full">
      <div className="glass r-dock flex w-fit max-w-full items-center gap-1.5 p-1.5">
        <h1 className="flex shrink-0 items-center gap-2 pl-1 pr-1">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: "var(--cta-bg)", color: "var(--cta-ink)" }} aria-hidden><Waves size={16} /></span>
          <span className="flex flex-col leading-tight">
            <span className="text-sm font-bold tracking-wide">{t(lang, "brand")}</span>
            <span className="landscape-hide text-xs font-medium text-[var(--fui-ink-muted)] max-sm:sr-only">{t(lang, "tagline")}</span>
          </span>
        </h1>
        <div ref={scroller} className="seg-scroll min-w-0" style={{ WebkitMaskImage: mask, maskImage: mask }}>
          <nav aria-label={t(lang, "region")} className="seg">
            <span className="seg-thumb" style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} aria-hidden />
            {chip("all", t(lang, "areaAll"), () => onArea({ kind: "all" }))}
            {ZONE_IDS.map((z) => chip(z, ZONE_LABEL[z][lang], () => onArea({ kind: "zone", id: z })))}
            <button ref={(el) => { refs.current.states = el; }} type="button" data-popover="states" aria-pressed={active === "states"} aria-expanded={open} onClick={() => setOpen(!open)} className="seg-btn inline-flex items-center gap-1">
              {area.kind === "state" ? stateLabel(area.state, lang) : t(lang, "statesBtn")}<ChevronDown size={14} aria-hidden />
            </button>
          </nav>
        </div>
      </div>
      {open && (
        <div data-popover="states" role="group" aria-label={t(lang, "chooseState")} className="sheet glass r-sheet absolute left-0 top-full z-30 mt-2 max-h-[min(32rem,calc(100dvh-9rem))] w-[min(22rem,calc(100vw-7rem))] overflow-y-auto p-2" style={{ background: "var(--glass-bg-solid)" }}>
          <button type="button" className="btn w-full !justify-start gap-2" onClick={() => { setOpen(false); onNearMe(); }}><LocateFixed size={16} aria-hidden />{t(lang, "nearMe")}</button>
          {ZONE_IDS.map((z: ZoneId) => (
            <div key={z} className="mt-1">
              <p className="lbl px-3 pb-0.5 pt-2">{ZONE_LABEL[z][lang]}</p>
              {(ZONES[z] as readonly string[]).filter((s) => stateCounts[s]).map((s) => {
                const c = stateCounts[s]!, on = area.kind === "state" && area.state === s;
                return (
                  <button key={s} type="button" aria-pressed={on} className="btn w-full !justify-between gap-2" onClick={() => { setOpen(false); onArea({ kind: "state", state: s }); }}>
                    <span className="flex items-center gap-2">{on ? <Check size={14} aria-hidden /> : <span className="w-3.5" aria-hidden />}{stateLabel(s, lang)}</span>
                    <span className="num flex items-center gap-2 text-xs" aria-label={DOTS.map(([k]) => `${c[k]} ${t(lang, k === "DANGER" ? "danger" : k === "WARNING" ? "warningSev" : "alert")}`).join(", ")}>
                      {DOTS.map(([k, col]) => c[k] > 0 && <span key={k} className="flex items-center gap-1"><span className="sev-dot" data-k={k} style={{ ["--dot" as string]: col }} aria-hidden />{c[k]}</span>)}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <span className="sr-only" aria-live="polite">{areaLabel(area, lang)}</span>
    </div>
  );
}

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** One line for the rolling tape: heading, affected states and how long it lasts. */
function warningLine(w: WarningItem, p: ReturnType<typeof parseMetText>, lang: Lang): string {
  const heading = sentenceCase((lang === "bm" ? w.headingBm : w.headingEn) ?? w.title ?? "");
  const states = p?.areas.map((a) => a.state).join(", ");
  const end = w.validTo ? Date.parse(w.validTo) : NaN;
  const left = Math.round((end - Date.now()) / 60_000);
  const when = Number.isNaN(end) ? "" : left <= 0 ? t(lang, "ended") : `${t(lang, "until")} ${fmtMyt(w.validTo)} MYT`;
  return [heading, states, when].filter(Boolean).join(" · ");
}

/** Weather-warning tape (violet: never a gauge severity). The card lays the MET text out as a list of states, the user's area first. */
export function WarningChip({ warnings, lang, area, areaStates }: { warnings: WarningItem[]; lang: Lang; area: Area; areaStates: Set<string> | null }) {
  const [open, setOpen] = useState(false);
  useDismiss(open, () => setOpen(false), "warning");
  const n = warnings.length;
  if (!n) return null;
  const parsed = warnings.map((w) => parseMetText(lang === "bm" ? w.textBm : w.textEn));
  const hits = areaStates ? parsed.some((p) => p?.areas.some((a) => areaStates.has(metStateKey(a.state)))) : false;
  const label = `${n} ${t(lang, n === 1 ? "metWarning" : "metWarnings")}${hits && area.kind !== "all" ? ` · ${areaLabel(area, lang)}` : ""}`;
  const tape = warnings.map((w, i) => warningLine(w, parsed[i] ?? null, lang)).join("   •   ") + "   •   ";
  return (
    <div className="fade flex flex-col items-start gap-2">
      <button type="button" data-popover="warning" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="warn-panel" data-open={open}
        className="tape glass r-pill flex min-h-11 w-[min(26rem,calc(100vw-5.75rem))] items-center gap-2 pl-3.5 pr-2.5 text-[13px] font-semibold" style={{ borderColor: "color-mix(in srgb, var(--wx) 45%, transparent)" }}>
        <CloudLightning size={16} aria-hidden className="shrink-0" style={{ color: "var(--wx)" }} />
        <span className="sr-only">{label}: </span>
        <span className="tape-view min-w-0 flex-1">
          <span className="tape-track" style={{ ["--dur" as string]: `${Math.max(14, Math.round(tape.length * 0.2))}s` }}><span>{tape}</span><span aria-hidden="true">{tape}</span></span>
        </span>
        <ChevronDown size={16} aria-hidden className={`shrink-0 transition-transform duration-[180ms] ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id="warn-panel" data-popover="warning" className="warn-panel sheet r-sheet glass relative z-30 max-h-[min(50dvh,calc(100dvh-16rem))] w-[min(26rem,calc(100vw-5.75rem))] overflow-y-auto overscroll-contain border-l-4 p-4 text-sm leading-relaxed" style={{ borderLeftColor: "var(--wx)", background: "var(--glass-bg-solid)" }}>
          <button type="button" className="btn absolute right-1 top-1 !px-0" onClick={() => setOpen(false)} aria-label={t(lang, "closeWarning")}><X size={16} aria-hidden /></button>
          {warnings.map((w, i) => <WarningBody key={w.id} w={w} p={parsed[i] ?? null} lang={lang} areaStates={areaStates} />)}
          <Emergency lang={lang} className="mt-3 w-full" />
        </div>
      )}
    </div>
  );
}

function WarningBody({ w, p, lang, areaStates }: { w: WarningItem; p: ReturnType<typeof parseMetText>; lang: Lang; areaStates: Set<string> | null }) {
  const [more, setMore] = useState(false);
  const heading = sentenceCase((lang === "bm" ? w.headingBm : w.headingEn) ?? w.title ?? "");
  const end = w.validTo ? Date.parse(w.validTo) : NaN;
  const left = Math.round((end - Date.now()) / 60_000);
  const day = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10) : "");
  const sameDay = day(w.validFrom) === day(new Date().toISOString());
  const span = `${sameDay ? `${t(lang, "today")} ` : ""}${fmtMyt(w.validFrom, !sameDay)}–${fmtMyt(w.validTo)} MYT`;
  const remain = Number.isNaN(end) ? "" : left <= 0 ? t(lang, "ended") : `${t(lang, "endsIn")} ${left >= 60 ? `${Math.floor(left / 60)} ${t(lang, "hrAgo")} ${left % 60} min` : `${left} min`}`;
  const instruction = lang === "bm" ? w.instructionBm : w.instructionEn;
  const mine = p && areaStates ? p.areas.filter((a) => areaStates.has(metStateKey(a.state))) : [];
  const others = p ? p.areas.filter((a) => !mine.includes(a)) : [];
  const row = (a: { state: string; districts: string[] }) => (
    <li key={a.state} className="py-1.5"><span className="font-semibold">{a.state}</span>{a.districts.length > 0 && <span className="block text-[13px] text-[var(--fui-ink-muted)]">{a.districts.join(", ")}</span>}</li>
  );
  return (
    <article className="pr-8 [&+article]:mt-4 [&+article]:border-t [&+article]:border-[var(--fui-border)] [&+article]:pt-4">
      <h2 className="text-base font-semibold leading-snug">{heading}</h2>
      <p className="num mt-1.5 flex flex-wrap gap-x-2 gap-y-1 text-[13px]">
        <span className="r-pill px-2 py-0.5 font-semibold" style={{ background: "color-mix(in srgb, var(--wx) 14%, transparent)", color: "var(--wx)" }}>{span}{remain ? ` · ${remain}` : ""}</span>
        {w.issued && <span className="text-[var(--fui-ink-muted)]">{t(lang, "issued")} {fmtMyt(w.issued)}</span>}
      </p>
      {p ? (
        <>
          <p className="mt-2 text-[var(--fui-ink-muted)]">{p.intro.replace(/\s*(over the states of|di negeri)$/i, "")}.</p>
          {mine.length > 0 && <><h3 className="lbl mt-3">{t(lang, "inYourArea")}</h3><ul className="divide-y divide-[var(--fui-border)]">{mine.map(row)}</ul></>}
          <h3 className="lbl mt-3">{mine.length ? `${t(lang, "otherStates")} (${others.length})` : `${t(lang, "affected")} (${others.length})`}</h3>
          {mine.length > 0 && !more
            ? <button type="button" className="btn mt-1 text-sm" onClick={() => setMore(true)}>{t(lang, "showMore")} {others.length}</button>
            : <ul className="divide-y divide-[var(--fui-border)]">{others.map(row)}</ul>}
        </>
      ) : (
        <p className="mt-2 whitespace-pre-line">{((lang === "bm" ? w.textBm : w.textEn) ?? "").replace(/\s+•\s+/g, "\n")}</p>
      )}
      {instruction && <p className="mt-3 font-semibold">{t(lang, "instruction")}: <span className="font-normal">{instruction}</span></p>}
    </article>
  );
}
