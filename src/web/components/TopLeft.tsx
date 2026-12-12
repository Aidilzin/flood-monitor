import { Check, ChevronDown, LocateFixed, Search, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { fmtMyt } from "../../shared/time";
import { t, type Lang } from "../i18n";
import { metStateKey, parseMetFallback, parseMetText, type MetArea, type MetCondition, type MetFallbackSection, type MetSection } from "../metText";
import { areaLabel, stateLabel, ZONE_IDS, ZONE_LABEL, ZONES, zoneOf, type Area, type StationFeature, type ZoneId } from "../regions";
import type { EonetEventItem, Feature, RainfallStationProps, WarningItem } from "../types";
import { firstVisible, isRestoringFocus, setReturnFocus, useDismiss } from "../useDialog";
import type { Severity } from "./Dock";
import { Emergency } from "./Emergency";
import {
  CategoryWarningIcon,
  HazardLevelIcon,
  MapPinIcon,
  MaritimeVesselIcon,
  NauticalAnchorIcon,
  TimerDurationIcon,
  WaveHeightIcon,
  WeatherForecastIcon,
  WindSpeedIcon,
} from "./icons/BnjrIcons";

type Counts = Record<Severity, number>;
const DOTS: [Severity, string][] = [["DANGER", "var(--dot-danger)"], ["WARNING", "var(--dot-warning)"], ["ALERT", "var(--dot-alert)"]];

export type SearchResult =
  | { kind: "state"; state: string; label: string }
  | { kind: "zone"; zone: ZoneId; label: string }
  | { kind: "station"; feature: StationFeature }
  | { kind: "rainfall"; feature: Feature<RainfallStationProps> }
  | { kind: "eonet"; event: EonetEventItem };

/** "District, State" for a gauge (JPS names repeat the river prefix, so the place is what tells same-river gauges apart). */
const placeOf = (district: string | null | undefined, state: string | null | undefined, lang: Lang) =>
  [district, state ? stateLabel(state, lang) : null].filter(Boolean).join(", ");

/** Two-line name (full name in the accessible label) with the place underneath. */
function ResultName({ name, place }: { name: string; place: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="line-clamp-2 font-semibold" title={name}>{name}</span>
      {place && <span className="block truncate text-[11px] font-normal text-[var(--fui-ink-muted)]">{place}</span>}
    </span>
  );
}

/** Brand + instant Search + area picker (zones & full state dropdown). */
export function AreaBar({
  lang,
  area,
  onArea,
  stateCounts,
  onNearMe,
  stations,
  rainfallStations,
  eonetEvents,
  onPickStation,
  onPickRainfall,
  onPickEonet,
}: {
  lang: Lang;
  area: Area;
  onArea: (a: Area) => void;
  stateCounts: Record<string, Counts>;
  onNearMe: () => void;
  stations: StationFeature[];
  rainfallStations: Feature<RainfallStationProps>[];
  eonetEvents: EonetEventItem[];
  onPickStation: (f: StationFeature) => void;
  onPickRainfall: (f: Feature<RainfallStationProps>) => void;
  onPickEonet: (ev: EonetEventItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  useDismiss(open, () => setOpen(false), "states");
  // useDismiss returns focus to the search input on Escape; that programmatic focus must not re-open the popover.
  const searchDismissedAt = useRef(0);
  useDismiss(searchOpen, () => { searchDismissedAt.current = performance.now(); setSearchOpen(false); }, "search");
  // Focus handed back by a closing drawer must not re-open the popover either.
  const openSearchOnFocus = () => { if (!isRestoringFocus() && performance.now() - searchDismissedAt.current > 250) setSearchOpen(true); };

  const active = area.kind === "all" ? "all" : area.kind === "zone" ? area.id : "states";
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null), desktopInput = useRef<HTMLInputElement>(null);
  const [thumb, setThumb] = useState({ x: 0, w: 0 });
  const [fade, setFade] = useState({ l: false, r: false });

  useLayoutEffect(() => {
    const place = () => {
      const b = refs.current[active]; if (b) setThumb({ x: b.offsetLeft, w: b.offsetWidth });
      const s = scroller.current; if (s) setFade({ l: s.scrollLeft > 2, r: s.scrollLeft + s.clientWidth < s.scrollWidth - 2 });
    };
    place();
    const sc = scroller.current, ab = refs.current[active];
    if (sc && ab) sc.scrollTo({ left: active === "all" ? 0 : Math.max(0, ab.offsetLeft - (sc.clientWidth - ab.offsetWidth) / 2), behavior: "auto" });
    const ro = new ResizeObserver(place);
    Object.values(refs.current).forEach((b) => b && ro.observe(b));
    if (scroller.current) ro.observe(scroller.current);
    void document.fonts?.ready.then(() => { place(); if (active === "all") scroller.current?.scrollTo({ left: 0 }); });
    const s = scroller.current; s?.addEventListener("scroll", place, { passive: true });
    return () => { ro.disconnect(); s?.removeEventListener("scroll", place); };
  }, [active, lang, area]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return null;
    const matchedZones: SearchResult[] = ZONE_IDS
      .filter((z) => ZONE_LABEL[z][lang].toLowerCase().includes(q) || ZONE_LABEL[z].en.toLowerCase().includes(q))
      .map((z) => ({ kind: "zone", zone: z, label: ZONE_LABEL[z][lang] }));
    const allStates = ZONE_IDS.flatMap((z) => [...ZONES[z]]);
    const matchedStates: SearchResult[] = allStates
      .filter((s) => s.toLowerCase().includes(q) || stateLabel(s, lang).toLowerCase().includes(q))
      .slice(0, 4)
      .map((s) => ({ kind: "state", state: s, label: stateLabel(s, lang) }));
    const matchedStations: SearchResult[] = stations
      .filter((f) => {
        const p = f.properties;
        return p.name.toLowerCase().includes(q) || (p.district ?? "").toLowerCase().includes(q) || p.state.toLowerCase().includes(q);
      })
      .slice(0, 6)
      .map((feature) => ({ kind: "station", feature }));
    const matchedRain: SearchResult[] = rainfallStations
      .filter((f) => {
        const p = f.properties;
        return p.name.toLowerCase().includes(q) || (p.district ?? "").toLowerCase().includes(q);
      })
      .slice(0, 4)
      .map((feature) => ({ kind: "rainfall", feature }));
    const matchedEonet: SearchResult[] = eonetEvents
      .filter((e) => e.title.toLowerCase().includes(q))
      .slice(0, 3)
      .map((event) => ({ kind: "eonet", event }));
    return {
      areas: [...matchedZones, ...matchedStates].slice(0, 5),
      stations: matchedStations,
      rainfall: matchedRain,
      eonet: matchedEonet,
      total: matchedZones.length + matchedStates.length + matchedStations.length + matchedRain.length + matchedEonet.length,
    };
  }, [query, lang, stations, rainfallStations, eonetEvents]);

  function selectResult(r: SearchResult) {
    // The result button unmounts with the popover: the drawer it opens returns focus to the search box
    // (desktop input, or the mobile search button whose input lives inside the closed popover).
    if (r.kind === "station" || r.kind === "rainfall" || r.kind === "eonet") setReturnFocus(firstVisible(desktopInput.current, searchTrigger.current));
    setSearchOpen(false);
    setQuery("");
    if (r.kind === "zone") onArea({ kind: "zone", id: r.zone });
    else if (r.kind === "state") onArea({ kind: "state", state: r.state });
    else if (r.kind === "station") onPickStation(r.feature);
    else if (r.kind === "rainfall") onPickRainfall(r.feature);
    else if (r.kind === "eonet") onPickEonet(r.event);
  }

  const chip = (key: string, label: string, onClick: () => void, extra?: Partial<React.ButtonHTMLAttributes<HTMLButtonElement>>) => (
    <button key={key} ref={(el) => { refs.current[key] = el; }} type="button" aria-pressed={active === key} onClick={onClick} className="seg-btn" {...extra}>{label}</button>
  );
  const mask = `linear-gradient(90deg, ${fade.l ? "transparent 0, #000 16px" : "#000 0"}, ${fade.r ? "#000 calc(100% - 16px), transparent 100%" : "#000 100%"})`;

  return (
    <div className="relative max-w-full">
      {/* relative z-20: anchors the search popover, and lifts the island's own stacking context (backdrop-filter) above the banners below it. */}
      <div className="glass r-dock relative z-20 flex w-fit max-w-full items-center gap-1 p-1 md:gap-1.5 md:p-1.5">
        <h1 className="flex shrink-0 items-center gap-1.5 pl-1 pr-0.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-md md:h-7 md:w-7 md:rounded-lg" style={{ background: "var(--fui-elevated)", color: "var(--fui-ink)" }} aria-hidden><WaveHeightIcon size={15} className="md:h-4 md:w-4" /></span>
          {/* Wordmark is visually hidden below 640px so the region label fits at 320px; it stays the heading's accessible name. */}
          <span className="sr-only text-[13px] font-bold tracking-wide sm:not-sr-only md:text-sm">{t(lang, "brand")}</span>
        </h1>

        <span className="h-4 w-px shrink-0 bg-[var(--fui-border-strong)]" aria-hidden />

        {/* Mobile compact Region / State dropdown button (avoids cramped horizontal scroll strip) */}
        <button
          type="button"
          data-popover="states"
          aria-expanded={open}
          aria-label={t(lang, "region")}
          onClick={() => { setOpen(!open); setSearchOpen(false); }}
          className="tap-coarse inline-flex h-8 min-w-0 max-w-[10.5rem] cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--fui-border)] bg-[var(--fui-elevated)] px-2.5 text-xs font-semibold text-[var(--fui-ink)] transition-colors hover:bg-[var(--fui-border)] lg:hidden"
        >
          <MapPinIcon size={14} className="shrink-0" />
          <span className="truncate">{areaLabel(area, lang)}</span>
          <ChevronDown size={14} strokeWidth={1.5} className={`shrink-0 text-[var(--fui-ink-muted)] transition-transform duration-150 ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>

        {/* Instant Search Trigger (mobile) / Input (desktop) */}
        <div data-popover="search" className="flex items-center">
          <button
            ref={searchTrigger}
            type="button"
            className="tap-coarse inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--fui-ink)] transition-colors hover:bg-[var(--fui-elevated)] md:hidden"
            aria-label={t(lang, "searchLabel")}
            aria-expanded={searchOpen}
            onClick={() => { setSearchOpen(!searchOpen); setOpen(false); setTimeout(() => searchInput.current?.focus(), 20); }}
          >
            <Search size={15} strokeWidth={1.5} aria-hidden />
          </button>
          <div className="hidden h-8 items-center rounded-lg border border-[var(--fui-border)] bg-[var(--fui-elevated)] px-2 md:flex">
            <Search size={14} strokeWidth={1.5} className="shrink-0 text-[var(--fui-ink-muted)]" aria-hidden />
            <input
              ref={desktopInput}
              type="search"
              value={query}
              onFocus={openSearchOnFocus}
              onClick={() => setSearchOpen(true)}
              onKeyDown={(e) => {
                // Escape closes the popover; it must not also trigger type=search's native clear (whose onChange re-opened it).
                if (e.key === "Escape" && searchOpen) { e.preventDefault(); searchDismissedAt.current = performance.now(); setSearchOpen(false); }
              }}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              placeholder={t(lang, "searchPlaceholder")}
              aria-label={t(lang, "searchLabel")}
              className="h-full w-48 bg-transparent px-1.5 text-xs text-[var(--fui-ink)] placeholder:text-[var(--fui-ink-muted)] focus:outline-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label={t(lang, "clearSearch")} className="p-0.5 text-[var(--fui-ink-muted)] hover:text-[var(--fui-ink)]">
                <X size={13} aria-hidden />
              </button>
            )}
          </div>

      {/* Search Results Popover (Desktop & Mobile). DOM-adjacent to the input so Tab order matches the
          visual order; anchored to the island (relative) so its geometry is unchanged. */}
      {searchOpen && (
        <div
          data-popover="search"
          role="region"
          aria-label={t(lang, "searchLabel")}
          className="sheet glass r-sheet absolute left-0 top-full z-30 mt-2 max-h-[min(28rem,calc(100dvh-9rem))] w-[min(24rem,calc(100vw-5.75rem))] overflow-y-auto p-3"
          style={{ background: "var(--glass-bg-solid)" }}
        >
          <div className="mb-2 flex items-center gap-1 rounded-lg border border-[var(--fui-border-strong)] bg-[var(--fui-elevated)] px-2.5 md:hidden">
            <Search size={15} className="shrink-0 text-[var(--fui-ink-muted)]" aria-hidden />
            <input
              ref={searchInput}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(lang, "searchPlaceholder")}
              aria-label={t(lang, "searchLabel")}
              className="h-11 min-w-0 flex-1 bg-transparent text-sm text-[var(--fui-ink)] focus:outline-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label={t(lang, "clearSearch")} className="btn !min-h-9 !min-w-9 !px-0">
                <X size={15} aria-hidden />
              </button>
            )}
          </div>
          {!results ? (
            <div className="space-y-1">
              <button type="button" className="btn w-full !justify-start gap-2 text-xs" onClick={() => { setSearchOpen(false); onNearMe(); }}>
                <LocateFixed size={15} aria-hidden />{t(lang, "nearMe")}
              </button>
              <p className="px-3 py-1 text-xs text-[var(--fui-ink-muted)]">{t(lang, "searchPlaceholder")}</p>
            </div>
          ) : results.total === 0 ? (
            <p className="px-2 py-3 text-xs text-[var(--fui-ink-muted)]">{t(lang, "searchEmpty")}</p>
          ) : (
            <div className="space-y-2 text-xs">
              {results.areas.length > 0 && (
                <div>
                  <p className="lbl px-2 pb-1">{t(lang, "searchStates")}</p>
                  {results.areas.map((r, i) => (
                    <button key={i} type="button" className="btn w-full !justify-start text-left text-xs" onClick={() => selectResult(r)}>
                      {"label" in r ? r.label : ""}
                    </button>
                  ))}
                </div>
              )}
              {results.stations.length > 0 && (
                <div>
                  <p className="lbl px-2 pb-1">{t(lang, "searchGauges")}</p>
                  {results.stations.map((r) => {
                    if (r.kind !== "station") return null;
                    const p = r.feature.properties;
                    return (
                      <button key={p.id} type="button" className="btn w-full !items-start !justify-between gap-2 !whitespace-normal !py-1.5 text-left text-xs" onClick={() => selectResult(r)}>
                        <ResultName name={p.name} place={placeOf(p.district, p.state, lang)} />
                        <span className="mono mt-px shrink-0 text-[11px] text-[var(--fui-ink-muted)]">{p.level != null ? `${p.level.toFixed(2)} m` : p.status}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {results.rainfall.length > 0 && (
                <div>
                  <p className="lbl px-2 pb-1">{t(lang, "searchRainfall")}</p>
                  {results.rainfall.map((r) => {
                    if (r.kind !== "rainfall") return null;
                    const p = r.feature.properties;
                    return (
                      <button key={p.id} type="button" className="btn w-full !items-start !justify-between gap-2 !whitespace-normal !py-1.5 text-left text-xs" onClick={() => selectResult(r)}>
                        <ResultName name={p.name} place={placeOf(p.district, p.state, lang)} />
                        <span className="mono mt-px shrink-0 text-[11px] text-[var(--fui-signal-active)]">{p.rain1h != null ? `${p.rain1h.toFixed(1)} mm/h` : "—"}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {results.eonet.length > 0 && (
                <div>
                  <p className="lbl px-2 pb-1">{t(lang, "searchEonet")}</p>
                  {results.eonet.map((r) => {
                    if (r.kind !== "eonet") return null;
                    return (
                      <button key={r.event.id} type="button" className="btn w-full !justify-start text-left text-xs" onClick={() => selectResult(r)}>
                        <span className="truncate font-semibold">{r.event.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
        </div>

        {/* Region / State Segmented Selector (lg+; below that the compact dropdown avoids a clipped strip) */}
        <div ref={scroller} className="seg-scroll hidden min-w-0 lg:block" style={{ WebkitMaskImage: mask, maskImage: mask }}>
          <nav aria-label={t(lang, "region")} className="seg">
            <span className="seg-thumb" style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} aria-hidden />
            {chip("all", t(lang, "areaAll"), () => onArea({ kind: "all" }))}
            {ZONE_IDS.map((z) => chip(z, ZONE_LABEL[z][lang], () => onArea({ kind: "zone", id: z })))}
            <button ref={(el) => { refs.current.states = el; }} type="button" data-popover="states" aria-pressed={active === "states"} aria-expanded={open} onClick={() => { setOpen(!open); setSearchOpen(false); }} className="seg-btn inline-flex items-center gap-1">
              {area.kind === "state" ? stateLabel(area.state, lang) : t(lang, "statesBtn")}<ChevronDown size={13} aria-hidden />
            </button>
          </nav>
        </div>
      </div>

      {/* Region & States Popover */}
      {open && (
        <div data-popover="states" role="group" aria-label={t(lang, "chooseState")} className="sheet glass r-sheet absolute left-0 top-full z-30 mt-2 max-h-[min(32rem,calc(100dvh-9rem))] w-[min(21rem,calc(100vw-4.5rem))] overflow-y-auto p-2.5" style={{ background: "var(--glass-bg-solid)" }}>
          <button type="button" className="btn !min-h-9 w-full !justify-start gap-2 text-xs" onClick={() => { setOpen(false); onNearMe(); }}><LocateFixed size={15} aria-hidden />{t(lang, "nearMe")}</button>

          {/* Quick Region / Zone Grid */}
          <div className="mt-2 border-t border-[var(--fui-border)] pt-2">
            <p className="lbl px-1.5 pb-1.5">{t(lang, "region")}</p>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                aria-pressed={area.kind === "all"}
                onClick={() => { setOpen(false); onArea({ kind: "all" }); }}
                className={`flex h-8 cursor-pointer items-center justify-center rounded-lg border px-2 text-xs font-semibold transition-colors ${area.kind === "all" ? "border-transparent bg-[var(--seg-active)] text-[var(--seg-active-ink)]" : "border-[var(--fui-border)] bg-[var(--fui-elevated)] text-[var(--fui-ink)] hover:bg-[var(--fui-border)]"}`}
              >
                {t(lang, "areaAll")}
              </button>
              {ZONE_IDS.map((z) => {
                const on = area.kind === "zone" && area.id === z;
                return (
                  <button
                    key={z}
                    type="button"
                    aria-pressed={on}
                    onClick={() => { setOpen(false); onArea({ kind: "zone", id: z }); }}
                    className={`flex h-8 cursor-pointer items-center justify-center rounded-lg border px-2 text-xs font-semibold transition-colors ${on ? "border-transparent bg-[var(--seg-active)] text-[var(--seg-active-ink)]" : "border-[var(--fui-border)] bg-[var(--fui-elevated)] text-[var(--fui-ink)] hover:bg-[var(--fui-border)]"}`}
                  >
                    {ZONE_LABEL[z][lang]}
                  </button>
                );
              })}
            </div>
          </div>

          {ZONE_IDS.map((z: ZoneId) => (
            <div key={z} className="mt-1.5">
              <p className="lbl px-2 pb-0.5 pt-2">{ZONE_LABEL[z][lang]}</p>
              {(ZONES[z] as readonly string[]).map((s) => {
                const c = stateCounts[s] ?? { DANGER: 0, WARNING: 0, ALERT: 0 };
                const on = area.kind === "state" && area.state === s;
                return (
                  <button key={s} type="button" aria-pressed={on} className="btn !min-h-9 w-full !justify-between gap-2 !px-2 text-xs" onClick={() => { setOpen(false); onArea({ kind: "state", state: s }); }}>
                    <span className="flex items-center gap-2">{on ? <Check size={13} aria-hidden /> : <span className="w-3.5" aria-hidden />}{stateLabel(s, lang)}</span>
                    <span className="num flex items-center gap-2 text-xs">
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

/** The clause's lead-in without the phrase that introduces its list ("… expected over the waters of" → "… expected"). */
function introText(sec: MetSection, showTitle: boolean): string {
  const intro = sec.intro.replace(/\s*(over the (?:states?|waters) of|di (?:kawasan perairan|negeri))$/i, "");
  const lead = sec.title?.split(/\s+/)[0]?.toLowerCase();
  const title = showTitle && sec.title && !intro.toLowerCase().startsWith(lead ?? "") ? `${sentenceCase(sec.title)}: ` : "";
  return `${title}${intro}.`;
}

/** Accessible static MET warning summary bar (replaces auto-scrolling marquee) with clickable states. */
export function WarningChip({
  warnings,
  lang,
  area,
  areaStates,
  onSelectState,
}: {
  warnings: WarningItem[];
  lang: Lang;
  area: Area;
  areaStates: Set<string> | null;
  onSelectState: (state: string) => void;
}) {
  const [open, setOpen] = useState(false);
  useDismiss(open, () => setOpen(false), "warning");
  const n = warnings.length;
  if (!n) return null;

  const parsed = warnings.map((w) => parseMetText(lang === "bm" ? w.textBm : w.textEn));
  const rainCount = warnings.filter((w) => w.category !== "wind").length;
  const windCount = warnings.filter((w) => w.category === "wind").length;
  const hits = areaStates ? parsed.some((p) => p?.areas.some((a) => areaStates.has(metStateKey(a.state)))) : false;
  const tone = rainCount > 0 ? "var(--wx)" : "var(--wx-wind)";
  const summaryParts = [
    `${n} ${t(lang, n === 1 ? "metWarning" : "metWarnings")}`,
    rainCount > 0 && windCount > 0 ? `${t(lang, "rainWarningTag")} & ${t(lang, "windWarningTag")}` : windCount > 0 ? t(lang, "windWarningTag") : t(lang, "rainWarningTag"),
    hits && area.kind !== "all" ? areaLabel(area, lang) : null,
  ].filter(Boolean);

  return (
    <div className="fade flex flex-col items-start gap-2">
      <button
        type="button"
        data-popover="warning"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="warn-panel"
        className="glass r-dock flex min-h-11 max-w-[min(28rem,calc(100vw-5.75rem))] items-center gap-2 px-3 text-left text-xs font-semibold"
        style={{ borderColor: `color-mix(in srgb, ${tone} 42%, transparent)` }}
      >
        {rainCount > 0 ? <WeatherForecastIcon size={16} className="shrink-0" /> : <WindSpeedIcon size={16} className="shrink-0" />}
        <span className="truncate">{summaryParts.join(" · ")}</span>
        <ChevronDown size={15} strokeWidth={1.5} aria-hidden className={`ml-auto shrink-0 transition-transform duration-[180ms] ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          id="warn-panel"
          data-popover="warning"
          role="dialog"
          aria-label={t(lang, "warnings")}
          className="warn-panel sheet r-sheet glass relative z-30 max-h-[min(60dvh,calc(100dvh-13rem))] w-[min(27rem,calc(100vw-5.75rem))] overflow-y-auto overscroll-contain p-4 text-sm leading-relaxed"
          style={{ background: "var(--glass-bg-solid)" }}
        >
          <div className="flex items-center justify-between gap-2 pb-1">
            <p className="text-xs text-[var(--fui-ink-muted)]">{t(lang, "tapStateToZoom")}</p>
            <button type="button" className="btn -mr-2 -mt-1 shrink-0 !px-0" onClick={() => setOpen(false)} aria-label={t(lang, "closeWarning")}><X size={16} strokeWidth={1.5} aria-hidden /></button>
          </div>
          <div className="mt-1 space-y-3">
            {warnings.map((w, i) => (
              <WarningBody
                key={w.id}
                w={w}
                p={parsed[i] ?? null}
                lang={lang}
                areaStates={areaStates}
                defaultExpanded={i === 0}
                collapsible={warnings.length > 1}
                onPickState={(st) => { setOpen(false); onSelectState(st); }}
              />
            ))}
          </div>
          <Emergency lang={lang} className="mt-3 w-full" />
          <p className="mt-3 border-t border-[var(--fui-border)] pt-2 text-[11px] text-[var(--fui-ink-muted)]">
            {t(lang, "metSourceAttribution")}
          </p>
        </div>
      )}
    </div>
  );
}

function ConditionBadges({ conditions }: { conditions: MetCondition[] }) {
  if (!conditions.length) return null;
  return (
    <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      {conditions.map((c, idx) => {
        const isHazard = c.kind === "hazard";
        const icon = c.kind === "wind" ? <WindSpeedIcon size={15} className="shrink-0" />
          : c.kind === "wave" ? <WaveHeightIcon size={15} className="shrink-0" />
          : <HazardLevelIcon size={15} className="shrink-0" />;
        return (
          <div
            key={`${c.kind}-${idx}`}
            className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${isHazard ? "sm:col-span-2" : ""}`}
            style={{
              background: isHazard ? "color-mix(in srgb, var(--st-danger) 8%, transparent)" : "var(--fui-surface)",
              borderColor: isHazard ? "color-mix(in srgb, var(--st-danger) 28%, transparent)" : "var(--fui-border)",
            }}
          >
            <span className="mt-0.5 shrink-0">{icon}</span>
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block text-[11px] font-medium text-[var(--fui-ink-muted)]">{c.label}</span>
              <span className={`mono block font-semibold ${isHazard ? "text-[var(--st-danger)]" : "text-[var(--fui-ink)]"}`}>{c.value}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function SectionIcon({ label, isWind }: { label?: string; isWind: boolean }) {
  const s = (label ?? "").toLowerCase();
  if (/shipping|perkapalan/.test(s)) return <MaritimeVesselIcon size={15} className="shrink-0" />;
  if (/water|perairan|nautical|nautika/.test(s)) return <NauticalAnchorIcon size={15} className="shrink-0" />;
  return isWind ? <WindSpeedIcon size={15} className="shrink-0" /> : <CategoryWarningIcon size={15} className="shrink-0" />;
}

function AreaChipList({ areas, onPickState }: { areas: MetArea[]; onPickState: (state: string) => void }) {
  const plain = areas.filter((a) => a.districts.length === 0);
  const detailed = areas.filter((a) => a.districts.length > 0);
  return (
    <div className="mt-2 space-y-2">
      {plain.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {plain.map((a) => {
            const key = metStateKey(a.state);
            const clickable = Boolean(zoneOf(key));
            return (
              <li key={a.state}>
                {clickable ? (
                  <button
                    type="button"
                    onClick={() => onPickState(key)}
                    className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border border-[var(--fui-border-strong)] bg-[var(--fui-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--fui-ink)] transition-colors hover:border-[var(--fui-signal-active)] hover:text-[var(--fui-signal-active)]"
                  >
                    <MapPinIcon size={12} className="shrink-0" />
                    <span>{a.state}</span>
                  </button>
                ) : (
                  <span className="inline-flex min-h-7 items-center rounded-full border border-[var(--fui-border)] bg-[var(--fui-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--fui-ink)]">
                    {a.state}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {detailed.length > 0 && (
        <ul className="space-y-1.5">
          {detailed.map((a) => {
            const key = metStateKey(a.state);
            const clickable = Boolean(zoneOf(key));
            return (
              <li key={`${a.state}|${a.districts.join(",")}`} className="rounded-lg border border-[var(--fui-border)] bg-[var(--fui-surface)] px-2.5 py-1.5">
                {clickable ? (
                  <button type="button" onClick={() => onPickState(key)} className="inline-flex items-center gap-1 text-left text-xs font-semibold hover:text-[var(--fui-signal-active)] hover:underline">
                    <MapPinIcon size={12} className="shrink-0" />
                    <span>{a.state}</span>
                  </button>
                ) : (
                  <span className="text-xs font-semibold">{a.state}</span>
                )}
                <p className="mt-0.5 text-xs leading-snug text-[var(--fui-ink-muted)]">{a.districts.join(", ")}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function WarningSectionBlock({
  sec,
  idx,
  totalSections,
  isWind,
  lang,
  tone,
  isMine,
  anyMine,
  more,
  onShowMore,
  onPickState,
}: {
  sec: MetSection;
  idx: number;
  totalSections: number;
  isWind: boolean;
  lang: Lang;
  tone: string;
  isMine: (a: MetArea) => boolean;
  anyMine: boolean;
  more: boolean;
  onShowMore: () => void;
  onPickState: (state: string) => void;
}) {
  const collapsible = idx > 0 && totalSections > 1;
  const [expanded, setExpanded] = useState(!collapsible);
  const mine = sec.areas.filter(isMine);
  const others = sec.areas.filter((a) => !isMine(a));
  const titleText = sec.label ?? (sec.title ? sentenceCase(sec.title) : `${t(lang, "affected")} (${sec.areas.length})`);

  const body = (
    <div className={collapsible ? "mt-2.5 border-t border-[var(--fui-border)] pt-2.5" : "mt-2"}>
      <p className="text-xs leading-relaxed text-[var(--fui-ink-muted)]">{introText(sec, totalSections > 1)}</p>
      {sec.conditions && sec.conditions.length > 0 && <ConditionBadges conditions={sec.conditions} />}
      {sec.noteRest && <p className="mt-2 text-xs leading-relaxed text-[var(--fui-ink-muted)]">{sec.noteRest}</p>}
      {mine.length > 0 && (
        <div className="mt-2.5">
          <h4 className="lbl">{t(lang, "inYourArea")}</h4>
          <AreaChipList areas={mine} onPickState={onPickState} />
        </div>
      )}
      {others.length > 0 && (
        <div className="mt-2.5">
          <h4 className="lbl">{mine.length ? `${t(lang, "otherStates")} (${others.length})` : `${t(lang, "affected")} (${others.length})`}</h4>
          {anyMine && !more ? (
            <button type="button" className="btn mt-1 !min-h-8 text-xs" onClick={onShowMore}>{t(lang, "showMore")} {others.length}</button>
          ) : (
            <AreaChipList areas={others} onPickState={onPickState} />
          )}
        </div>
      )}
      {sec.until && totalSections > 1 && (
        <p className="num mt-2.5 flex items-center gap-1.5 text-xs font-medium" style={{ color: tone }}>
          <TimerDurationIcon size={14} className="shrink-0" />
          <span>{t(lang, "until")} {sec.until}</span>
        </p>
      )}
    </div>
  );

  return (
    <section className="mt-2.5 rounded-xl border border-[var(--fui-border)] bg-[var(--fui-elevated)] p-3">
      {collapsible ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 text-left text-xs font-semibold text-[var(--fui-ink)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <SectionIcon label={sec.label} isWind={isWind} />
            <span className="truncate">{titleText}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-[var(--fui-ink-muted)]">
            <span className="mono">{sec.areas.length} {t(lang, "areasCount")}</span>
            <ChevronDown size={14} strokeWidth={1.5} className={`transition-transform duration-150 ${expanded ? "rotate-180" : ""}`} aria-hidden />
          </span>
        </button>
      ) : (
        <h3 className="flex items-center gap-2 text-xs font-semibold text-[var(--fui-ink)]">
          <SectionIcon label={sec.label} isWind={isWind} />
          <span className="min-w-0 flex-1">{titleText}</span>
        </h3>
      )}
      {expanded && body}
    </section>
  );
}

function FallbackSectionBlock({
  sec,
  idx,
  total,
  isWind,
  lang,
  tone,
}: {
  sec: MetFallbackSection;
  idx: number;
  total: number;
  isWind: boolean;
  lang: Lang;
  tone: string;
}) {
  const collapsible = idx > 0 && total > 1;
  const [expanded, setExpanded] = useState(!collapsible);
  const titleText = sec.label ?? sec.heading ?? `${t(lang, "affected")} (${sec.items.length})`;
  return (
    <section className="rounded-xl border border-[var(--fui-border)] bg-[var(--fui-elevated)] p-3">
      {collapsible ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 text-left text-xs font-semibold text-[var(--fui-ink)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <SectionIcon label={sec.label ?? sec.heading} isWind={isWind} />
            <span className="truncate">{titleText}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-[var(--fui-ink-muted)]">
            {sec.items.length > 0 && <span className="mono">{sec.items.length} {t(lang, "areasCount")}</span>}
            <ChevronDown size={14} strokeWidth={1.5} className={`transition-transform duration-150 ${expanded ? "rotate-180" : ""}`} aria-hidden />
          </span>
        </button>
      ) : (sec.label || sec.heading) ? (
        <h3 className="flex items-center gap-2 text-xs font-semibold text-[var(--fui-ink)]">
          <SectionIcon label={sec.label ?? sec.heading} isWind={isWind} />
          <span>{titleText}</span>
        </h3>
      ) : null}
      {expanded && (
        <div className={collapsible ? "mt-2.5 border-t border-[var(--fui-border)] pt-2.5" : ""}>
          {sec.body.map((para, j) => (
            <p key={j} className="mt-1.5 text-xs leading-relaxed text-[var(--fui-ink-muted)]">{para}</p>
          ))}
          {sec.conditions.length > 0 && <ConditionBadges conditions={sec.conditions} />}
          {sec.items.length > 0 && (
            <ul className="mt-2.5 flex flex-wrap gap-1.5">
              {sec.items.map((item) => (
                <li key={item} className="inline-flex min-h-7 items-center rounded-full border border-[var(--fui-border)] bg-[var(--fui-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--fui-ink)]">
                  {item}
                </li>
              ))}
            </ul>
          )}
          {sec.until && (
            <p className="num mt-2.5 flex items-center gap-1.5 text-xs font-medium" style={{ color: tone }}>
              <TimerDurationIcon size={14} className="shrink-0" />
              <span>{t(lang, "until")} {sec.until}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function WarningBody({
  w,
  p,
  lang,
  areaStates,
  defaultExpanded = true,
  collapsible = false,
  onPickState,
}: {
  w: WarningItem;
  p: ReturnType<typeof parseMetText>;
  lang: Lang;
  areaStates: Set<string> | null;
  defaultExpanded?: boolean;
  collapsible?: boolean;
  onPickState: (state: string) => void;
}) {
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState(defaultExpanded);
  const heading = sentenceCase((lang === "bm" ? w.headingBm : w.headingEn) ?? w.title ?? "");
  const isWind = w.category === "wind";
  const tone = isWind ? "var(--wx-wind)" : "var(--wx)";
  const end = w.validTo ? Date.parse(w.validTo) : NaN;
  const left = Math.round((end - Date.now()) / 60_000);
  const day = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10) : "");
  const sameDay = day(w.validFrom) === day(new Date().toISOString());
  const span = `${sameDay ? `${t(lang, "today")} ` : ""}${fmtMyt(w.validFrom, !sameDay)}–${fmtMyt(w.validTo)} MYT`;
  const remain = Number.isNaN(end) ? "" : left <= 0 ? t(lang, "ended") : `${t(lang, "endsIn")} ${left >= 60 ? `${Math.floor(left / 60)} ${t(lang, "hrAgo")} ${left % 60} min` : `${left} min`}`;
  const instruction = lang === "bm" ? w.instructionBm : w.instructionEn;
  const isMine = (a: MetArea) => Boolean(areaStates?.has(metStateKey(a.state)));
  const anyMine = Boolean(p?.areas.some(isMine));
  const fallbackSections = !p ? parseMetFallback((lang === "bm" ? w.textBm : w.textEn) ?? "") : [];

  const headerContent = (
    <div className="min-w-0 flex-1 text-left">
      <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: tone }}>
        <CategoryWarningIcon size={14} className="shrink-0" />
        <span>
          {isWind ? t(lang, "windWarningTag") : t(lang, "rainWarningTag")}
          {w.issued ? ` · ${t(lang, "issued")} ${fmtMyt(w.issued)} MYT` : ""}
        </span>
      </p>
      <h2 className="mt-1 text-base font-semibold leading-snug text-[var(--fui-ink)]">{heading}</h2>
      <p className="num mt-1 flex items-center gap-1.5 text-xs font-medium" style={{ color: tone }}>
        <TimerDurationIcon size={14} className="shrink-0" />
        <span>{span}{remain ? ` · ${remain}` : ""}</span>
      </p>
    </div>
  );

  return (
    <article className="[&+article]:border-t [&+article]:border-[var(--fui-border)] [&+article]:pt-3">
      {collapsible ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full cursor-pointer items-start justify-between gap-2 text-left"
        >
          {headerContent}
          <ChevronDown size={16} strokeWidth={1.5} className={`mt-1 shrink-0 text-[var(--fui-ink-muted)] transition-transform duration-150 ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      ) : (
        headerContent
      )}
      {open && (
        <div>
          {p ? (
            p.sections.map((sec, i) => (
              <WarningSectionBlock
                key={i}
                sec={sec}
                idx={i}
                totalSections={p.sections.length}
                isWind={isWind}
                lang={lang}
                tone={tone}
                isMine={isMine}
                anyMine={anyMine}
                more={more}
                onShowMore={() => setMore(true)}
                onPickState={onPickState}
              />
            ))
          ) : (
            <div className="mt-2.5 space-y-2.5">
              {fallbackSections.map((sec, i) => (
                <FallbackSectionBlock key={i} sec={sec} idx={i} total={fallbackSections.length} isWind={isWind} lang={lang} tone={tone} />
              ))}
            </div>
          )}
          {instruction && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--fui-border-strong)] bg-[var(--fui-elevated)] p-3 text-xs leading-relaxed">
              <HazardLevelIcon size={15} className="mt-0.5 shrink-0" />
              <p className="min-w-0 flex-1">
                <span className="font-semibold text-[var(--fui-ink)]">{t(lang, "instruction")}: </span>
                <span className="text-[var(--fui-ink-muted)]">{instruction}</span>
              </p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
