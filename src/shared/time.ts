/** "dd/MM/yyyy HH:mm" (Malaysia time, UTC+8) -> UTC ISO string, or null if malformed. */
export function jpsTimeToUtcIso(s: string | undefined | null): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec((s ?? "").trim());
  if (!m) return null;
  const [, dd, mo, yyyy, hh, mi] = m;
  const t = Date.UTC(+yyyy!, +mo! - 1, +dd!, +hh! - 8, +mi!);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** data.gov.my timestamps carry no offset ("2026-12-04T08:40:00") and are Malaysia time. */
export function naiveMytToUtcIso(s: string | undefined | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec((s ?? "").trim());
  if (!m) return null;
  const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]! - 8, +m[5]!, +(m[6] ?? 0));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function fmtMyt(iso: string | null | undefined, withDate = false): string {
  if (!iso) return "—";
  const d = new Date(new Date(iso).getTime() + 8 * 3600_000);
  if (Number.isNaN(d.getTime())) return "—";
  const p = (n: number) => String(n).padStart(2, "0");
  const hm = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  return withDate ? `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${hm}` : hm;
}
