import { ArrowLeft, CheckCircle2, Crosshair, Loader2, LocateFixed, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchConfig, postReport } from "../api";
import { DEPTH_LABEL, t, type Lang } from "../i18n";
import { useDialog } from "../useDialog";
import type { MapHandle } from "./MapView";

declare global {
  interface Window { turnstile?: { render(el: HTMLElement, o: Record<string, unknown>): string; reset(id?: string): void; remove(id: string): void } }
}

let tsPromise: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  tsPromise ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true; s.onload = () => res(); s.onerror = () => { tsPromise = null; rej(new Error("Could not load Turnstile")); };
    document.head.appendChild(s);
  });
  return tsPromise;
}

/** Resize to max 1280 px and re-encode (WebP, else JPEG). Re-encoding also strips EXIF/GPS metadata. */
export async function compressImage(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const toBlob = (type: string) => new Promise<Blob | null>((r) => c.toBlob(r, type, 0.8));
  const webp = await toBlob("image/webp");
  const out = webp && webp.type === "image/webp" ? webp : await toBlob("image/jpeg");
  if (!out) throw new Error("Could not process the photo");
  return out;
}

interface Props { lang: Lang; map: React.RefObject<MapHandle | null>; inset: number; onInset: (px: number) => void; onClose: () => void; onDone: () => void }

/**
 * Step 1 "where": a slim bar so the map (and its crosshair) stays visible.
 * Step 2 "details": a scrollable sheet with a pinned submit button.
 */
export function ReportModal({ lang, map, onInset, onClose, onDone }: Props) {
  const [step, setStep] = useState<1 | 2>(1);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [depth, setDepth] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [gps, setGps] = useState<"idle" | "busy" | "ok" | "err">("idle");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [tsFail, setTsFail] = useState(false);
  const [tsTry, setTsTry] = useState(0);
  const tsEl = useRef<HTMLDivElement>(null);
  const tsId = useRef<string | null>(null);
  const bar = useRef<HTMLElement>(null);
  useDialog(bar, onClose);

  // Tell the map how much of its bottom edge the step-1 bar covers, so the crosshair sits in the visible part.
  // Only the portrait mobile bottom bar covers the map; on desktop and short landscape the panel sits beside it.
  useEffect(() => { const mobilePortrait = matchMedia("(max-width: 767px) and (min-height: 481px)").matches; onInset(step === 1 && mobilePortrait && bar.current ? bar.current.offsetHeight + 8 : 0); return () => onInset(0); }, [step, gps, err, onInset]);

  useEffect(() => {
    if (step !== 2) return;
    let dead = false;
    Promise.all([fetchConfig(), loadTurnstile()]).then(([cfg]) => {
      if (dead || !tsEl.current || !window.turnstile) return;
      tsId.current = window.turnstile.render(tsEl.current, {
        sitekey: cfg.turnstileSiteKey, callback: (tk: string) => setToken(tk), "expired-callback": () => setToken(null), "error-callback": () => setToken(null),
      });
      setTsFail(false);
    }).catch((e: Error) => { console.error(e); setTsFail(true); });
    return () => { dead = true; if (tsId.current) { window.turnstile?.remove(tsId.current); tsId.current = null; } };
  }, [step, tsTry]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function useGps() {
    if (!navigator.geolocation) { setGps("err"); return; }
    setGps("busy");
    navigator.geolocation.getCurrentPosition(
      (p) => { map.current?.flyToPoint(p.coords.longitude, p.coords.latitude); setGps("ok"); },
      () => setGps("err"), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
  }
  async function onFile(f: File | undefined) {
    if (!f) return;
    setErr(null);
    try { const b = await compressImage(f); setPhoto(b); setPreview(URL.createObjectURL(b)); }
    catch (e) { setErr((e as Error).message); }
  }
  async function submit() {
    if (!depth || !token || !pos) return;
    setBusy(true); setErr(null);
    const f = new FormData();
    f.set("lat", pos.lat.toFixed(6)); f.set("lng", pos.lng.toFixed(6)); f.set("depth", depth);
    if (note.trim()) f.set("description", note.trim());
    f.set("cf-turnstile-response", token);
    if (photo) f.set("image", photo, photo.type === "image/webp" ? "photo.webp" : "photo.jpg");
    try { const r = await postReport(f); setDone(r.summary); onDone(); }
    catch (e) { setErr((e as Error).message || t(lang, "sendFail")); if (tsId.current) { window.turnstile?.reset(tsId.current); setToken(null); } }
    finally { setBusy(false); }
  }

  const shell = "report-sheet sheet glass r-sheet overscroll-contain absolute inset-x-3 bottom-3 z-30 flex flex-col md:inset-x-auto md:right-[4.75rem] md:w-[24rem]";

  if (step === 1) {
    return (
      <section ref={bar} role="dialog" aria-label={t(lang, "report")} className={`${shell} gap-3 p-4 md:bottom-3`} style={{ background: "var(--glass-bg-solid)" }}>
        <div className="flex items-center justify-between"><h2 tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">{t(lang, "report")}</h2>
          <button type="button" onClick={onClose} aria-label={t(lang, "cancelReport")} className="btn -mr-2 !px-0"><X size={20} strokeWidth={1.5} aria-hidden /></button></div>
        <button type="button" onClick={useGps} disabled={gps === "busy"} className={`btn w-full !min-h-12 ${gps === "ok" ? "border-[var(--fui-border-strong)]" : "btn-primary"}`}>
          {gps === "busy" ? <Loader2 className="animate-spin" size={18} strokeWidth={1.5} aria-hidden /> : <LocateFixed size={18} strokeWidth={1.5} aria-hidden />}{t(lang, "useGps")}
        </button>
        <p className="flex items-start gap-2 text-xs leading-snug text-[var(--fui-ink-muted)]"><Crosshair size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden />
          {gps === "err" ? t(lang, "gpsUnavailable") : gps === "ok" ? t(lang, "gpsSet") : ""}{gps === "ok" ? t(lang, "crosshairAfterGps") : t(lang, "crosshair")} {t(lang, "crosshairNote")}</p>
        <button type="button" className={`btn w-full !min-h-12 ${gps === "ok" ? "btn-primary" : "border-[var(--fui-border-strong)]"}`} onClick={() => { const c = map.current?.crosshairPoint(); if (c) { setPos(c); setStep(2); } }}>{t(lang, "next")}</button>
      </section>
    );
  }

  return (
    <section ref={bar} role="dialog" aria-modal="false" aria-label={t(lang, "report")} className={`${shell} max-h-[82dvh] md:top-3 md:bottom-3 md:max-h-none`} style={{ background: "var(--glass-bg-solid)" }}>
      <div className="flex items-center justify-between px-4 pt-3">
        <button type="button" onClick={() => setStep(1)} className="btn !px-2 text-xs"><ArrowLeft size={16} strokeWidth={1.5} aria-hidden />{t(lang, "changeLocation")}</button>
        <button type="button" onClick={onClose} aria-label={t(lang, "close")} className="btn -mr-2 !px-0"><X size={20} strokeWidth={1.5} aria-hidden /></button>
      </div>
      {done ? (
        <div className="p-6 text-center safe-bottom"><p className="inline-flex items-center justify-center gap-2 text-lg font-semibold text-[var(--st-normal)]"><CheckCircle2 size={20} strokeWidth={1.5} aria-hidden />{done}</p><div><button type="button" onClick={onClose} className="btn btn-primary mt-4 px-8">{t(lang, "backToMap")}</button></div></div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
            <p className="mono mt-1 text-xs text-[var(--fui-ink-muted)]">{pos?.lat.toFixed(5)}, {pos?.lng.toFixed(5)}</p>
            <fieldset className="mt-2"><legend className="text-sm font-semibold">{t(lang, "depth")}</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {Object.entries(DEPTH_LABEL).map(([k, v]) => (
                  <label key={k} data-on={depth === k} className="depth-opt">
                    <input type="radio" name="depth" value={k} checked={depth === k} onChange={() => setDepth(k)} className="sr-only" />
                    <span className="font-semibold">{lang === "bm" ? v.bm : v.en}</span><span className="text-xs text-[var(--fui-ink-muted)]">{lang === "bm" ? v.en : v.bm}</span>{depth === k && <span className="text-xs text-[var(--fui-ink-muted)]">{lang === "bm" ? (v.hintBm ?? v.hint) : v.hint}</span>}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="mt-3 block text-sm font-semibold">{t(lang, "photo")}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void onFile(e.target.files?.[0])} className="mt-1 block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-[var(--fui-elevated)] file:px-3 file:text-[var(--fui-ink)]" />
            </label>
            {preview && <img src={preview} alt={t(lang, "photoPreviewAlt")} className="mt-2 max-h-28 rounded-lg" />}
            <label className="mt-3 block text-sm font-semibold">{t(lang, "notes")}
              <textarea value={note} maxLength={280} onChange={(e) => setNote(e.target.value)} rows={2} className="field mt-1 font-normal" />
            </label>
            <p className="mt-1 text-xs leading-snug text-[var(--fui-ink-muted)]">{t(lang, "privacy")}</p>
            <div ref={tsEl} className="mt-3 min-h-[65px]" />
            <p className="mt-3 rounded-lg bg-[var(--fui-elevated)] p-3 text-xs leading-snug">{t(lang, "disclaimer")}</p>
          </div>
          <div className="border-t border-[var(--fui-border)] px-4 pt-3 safe-bottom">
            {err && <p role="alert" className="mb-2 text-sm font-semibold text-[var(--st-danger)]">{err}</p>}
            {tsFail ? (
              <div role="alert" className="mb-2 flex items-center justify-between gap-2 text-sm"><span className="font-medium text-[var(--st-danger)]">{t(lang, "tsFail")}</span>
                <button type="button" className="btn shrink-0 text-sm" onClick={() => { setTsFail(false); setTsTry((n) => n + 1); }}>{t(lang, "retrySecurityCheck")}</button></div>
            ) : (!depth || !token) && !busy ? <p role="status" className="mb-2 text-sm text-[var(--fui-ink-muted)]">{!depth ? t(lang, "chooseDepth") : t(lang, "doCheck")}</p> : null}
            <button type="button" onClick={() => void submit()} disabled={!depth || !token || busy} className="btn btn-primary w-full !min-h-12">
              {busy && <Loader2 className="animate-spin" size={18} aria-hidden />}{t(lang, "submit")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
