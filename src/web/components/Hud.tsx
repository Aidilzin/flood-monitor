import { AlertOctagon, AlertTriangle, CloudRain, Eye, EyeOff, Siren } from "lucide-react";
import { fmtMyt } from "../../shared/time";
import { StatusBeaconPill } from "../vault/status-beacon-pill";
import { t, type Lang } from "../i18n";
import type { Bundle } from "../types";

interface Props {
  bundle: Bundle | null; lang: Lang; error: string | null;
  radarOn: boolean; onRadar: (v: boolean) => void; showBad: boolean; onShowBad: (v: boolean) => void; radarErr: string | null;
}

/** Floating telemetry HUD: one compact status strip + two 44px layer toggles. Leaves the right edge free for map controls. */
export function Hud({ bundle, lang, error, radarOn, onRadar, showBad, onShowBad, radarErr }: Props) {
  const m = bundle?.meta, c = m?.counts;
  const stale = m?.jps_last_sync_utc ? Date.now() - Date.parse(m.jps_last_sync_utc) > 20 * 60_000 : true;
  return (
    <div className="pointer-events-none absolute left-2 top-2 z-10 flex max-w-[calc(100%-4.5rem)] flex-col gap-1.5">
      <section aria-label="Telemetry" aria-live="polite" className="hud pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5">
        {m ? (
          <>
            <StatusBeaconPill label={`${fmtMyt(m.jps_last_sync_utc)} MYT`} tone={stale ? "warn" : "ok"} />
            <span className="mono flex items-center gap-2 text-xs font-semibold">
              <span style={{ color: "var(--st-alert)" }} title="Alert"><AlertTriangle size={13} aria-hidden className="mr-0.5 inline" />{c!.alert}<span className="sr-only"> alert</span></span>
              <span style={{ color: "var(--st-warning)" }} title="Warning"><Siren size={13} aria-hidden className="mr-0.5 inline" />{c!.warning}<span className="sr-only"> warning</span></span>
              <span style={{ color: "var(--st-danger)" }} title="Danger"><AlertOctagon size={13} aria-hidden className="mr-0.5 inline" />{c!.danger}<span className="sr-only"> danger</span></span>
            </span>
            <span className="lbl w-full normal-case tracking-normal">
              <span className="mono">{c!.live}</span> live · <span className="mono">{c!.stale}</span> stale · <span className="mono">{c!.faulty}</span> faulty · <span className="mono">{c!.active_clusters}</span> {c!.active_clusters === 1 ? "report pin" : "report pins"}
            </span>
          </>
        ) : <span className="lbl">{error ? "Offline" : t(lang, "loading")}</span>}
        {error && <span role="alert" className="w-full text-xs font-semibold text-[var(--st-danger)]">⚠ {error}</span>}
      </section>
      <div className="pointer-events-auto flex gap-1.5">
        <button type="button" className="btn text-xs" aria-pressed={radarOn} onClick={() => onRadar(!radarOn)}>
          <CloudRain size={16} aria-hidden />{t(lang, "radarShort")}
        </button>
        <button type="button" className="btn text-xs" aria-pressed={showBad} onClick={() => onShowBad(!showBad)} title={t(lang, "showStale")}>
          {showBad ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}<span className="max-[420px]:hidden">{t(lang, "showStale")}</span><span className="min-[421px]:hidden">{t(lang, "staleShort")}</span>
        </button>
      </div>
      {radarErr && <p className="hud pointer-events-auto px-2 py-1 text-xs text-[var(--st-danger)]">Radar unavailable: {radarErr}</p>}
    </div>
  );
}
