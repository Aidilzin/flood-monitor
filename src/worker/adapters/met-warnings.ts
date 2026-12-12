/**
 * MET Malaysia warnings via data.gov.my. Probed live 2026-12-04.
 *
 * URL: https://api.data.gov.my/weather/warning/?limit=100   (NOTE the trailing slash: without it
 *      the API answers 301 -> /weather/warning/?limit=..., so we always request the final URL.)
 * Response: JSON array of
 *   { warning_issue: { issued, title_bm, title_en }, valid_from, valid_to,
 *     heading_en, text_en, instruction_en, heading_bm, text_bm, instruction_bm }
 * - No id field: we derive one from issued + title_en + valid_from + heading_en + text_en. The heading and text
 *   carry the affected states/districts, so two warnings issued together for different areas stay distinct.
 * - The feed can repeat a warning: seen live 2026-12-11, two rows identical except valid_to (02:00 vs 04:00 MYT),
 *   i.e. MET extended it. Such rows share an id and are merged, keeping the latest valid_to.
 * - Timestamps are naive "YYYY-MM-DDTHH:mm:ss" in Malaysia time (UTC+8).
 * - The feed only holds the CURRENT set (4 records when probed). `valid_from`/`valid_to` and the
 *   instruction fields can be null (title "No Advisory"). Titles seen: "Thunderstorms Warning",
 *   "Strong Winds and Rough Seas Warning", "No Advisory".
 * - Marine warnings list "waters of Selangor" etc.; they must never corroborate a land flood.
 * - MET re-issues a warning as it evolves (seen 2026-12-12: the same strong-winds warning, valid from 15 Dec, issued
 *   at 12:50, 17:40 and 21:00 MYT with revised text). Only the latest issue is current: see supersedeWarnings.
 */
import { z } from "zod";
import type { WarningRecord } from "../../shared/types";
import { STATE_ALIASES } from "../../shared/constants";
import { naiveMytToUtcIso } from "../../shared/time";

export const WARNINGS_URL = "https://api.data.gov.my/weather/warning/?limit=100";

const nstr = z.string().nullable().optional();
const rowSchema = z.object({
  warning_issue: z.object({ issued: nstr, title_bm: nstr, title_en: nstr }),
  valid_from: nstr, valid_to: nstr,
  heading_en: nstr, heading_bm: nstr, text_en: nstr, text_bm: nstr,
  instruction_en: nstr, instruction_bm: nstr,
});
const payloadSchema = z.array(z.unknown());

/** Only rain/thunderstorm/flood warnings can corroborate a flood report. */
export const RELEVANT_TITLE = /thunderstorm|rain|flood|ribut petir|hujan|banjir/i;

/** Strong winds & rough seas advisories (displayed for situational awareness, never corroborate land floods). */
export const WIND_TITLE = /strong wind|rough sea|angin kencang|laut bergelora/i;

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** Keep one record per id; a repeated warning keeps its latest end time (an extension, not a second warning). */
export function dedupeWarnings(list: WarningRecord[]): WarningRecord[] {
  const byId = new Map<string, WarningRecord>();
  for (const w of list) {
    const prev = byId.get(w.id);
    if (!prev || (w.valid_to_utc ?? "") > (prev.valid_to_utc ?? "")) byId.set(w.id, w);
  }
  return [...byId.values()];
}

/** Reissue key: the same warning (heading) for the same validity start. Null when either is unknown. */
export function reissueKey(heading: string | null | undefined, validFromUtc: string | null | undefined): string | null {
  const h = (heading ?? "").trim().toUpperCase();
  return h && validFromUtc ? `${h}|${validFromUtc}` : null;
}

/**
 * Keep only the latest issue of each warning: records with the same heading and valid_from but an older issued time
 * were superseded by MET. A null issued time counts as oldest. Equal issued times are never superseded (MET issues
 * separate same-time warnings for different areas). Timestamps are toISOString() strings, so string order is time order.
 */
export function supersedeWarnings(list: WarningRecord[]): WarningRecord[] {
  const latest = new Map<string, string>();
  for (const w of list) {
    const k = reissueKey(w.heading_en, w.valid_from_utc);
    if (k && (w.issued_at_utc ?? "") > (latest.get(k) ?? "")) latest.set(k, w.issued_at_utc ?? "");
  }
  return list.filter((w) => {
    const k = reissueKey(w.heading_en, w.valid_from_utc);
    return !k || (w.issued_at_utc ?? "") >= (latest.get(k) ?? "");
  });
}

export interface WarningsFeed {
  records: WarningRecord[];
  /** Rows that failed the row schema (dropped). */
  rejected: number;
  /** Rows in the payload array. */
  total: number;
}

export function parseWarningsFeed(json: unknown): WarningsFeed {
  const arr = payloadSchema.parse(json);
  const out: WarningRecord[] = [];
  let rejected = 0;
  for (const item of arr) {
    const r = rowSchema.safeParse(item);
    if (!r.success) { rejected++; continue; } // one malformed record must not drop the rest
    const w = r.data;
    const title = w.warning_issue.title_en ?? null;
    const from = naiveMytToUtcIso(w.valid_from);
    const rec: WarningRecord = {
      id: fnv1a(`${w.warning_issue.issued ?? ""}|${title ?? ""}|${w.valid_from ?? ""}|${w.heading_en ?? ""}|${w.text_en ?? ""}`),
      title_en: title,
      heading_en: w.heading_en ?? null, heading_bm: w.heading_bm ?? null,
      text_en: w.text_en ?? null, text_bm: w.text_bm ?? null,
      instruction_en: w.instruction_en ?? null, instruction_bm: w.instruction_bm ?? null,
      valid_from_utc: from,
      valid_to_utc: naiveMytToUtcIso(w.valid_to),
      issued_at_utc: naiveMytToUtcIso(w.warning_issue.issued),
    };
    rec.category = warningCategory(rec);
    out.push(rec);
  }
  return { records: supersedeWarnings(dedupeWarnings(out)), rejected, total: arr.length };
}

export function parseWarnings(json: unknown): WarningRecord[] {
  return parseWarningsFeed(json).records;
}

export function isRelevant(w: WarningRecord): boolean {
  return RELEVANT_TITLE.test(w.title_en ?? "") || RELEVANT_TITLE.test(w.heading_en ?? "");
}

export function isWindWarning(w: WarningRecord): boolean {
  return WIND_TITLE.test(w.title_en ?? "") || WIND_TITLE.test(w.heading_en ?? "");
}

export function isDisplayableWarning(w: WarningRecord): boolean {
  return isRelevant(w) || isWindWarning(w);
}

export function warningCategory(w: WarningRecord): "rain" | "wind" {
  return isWindWarning(w) && !isRelevant(w) ? "wind" : "rain";
}

export function isActive(w: WarningRecord, nowMs: number): boolean {
  if (!w.valid_from_utc || !w.valid_to_utc) return false;
  return Date.parse(w.valid_from_utc) <= nowMs && nowMs <= Date.parse(w.valid_to_utc);
}

/** Drop sentences about the sea so "waters of Selangor" cannot match a land location. */
export function landText(text: string | null): string {
  if (!text) return "";
  return text
    .split(/(?<=[.;])\s+|\s*SECTION [A-Z]:/i)
    .filter((s) => !/\bwaters?\b|\bseas?\b|\bshipping\b|nautical|\bboats?\b|\bcoastal\b/i.test(s))
    .join(" ")
    .toLowerCase();
}

/** Does an active, relevant warning name this state or district? */
export function warningMentions(w: WarningRecord, state: string | null, district: string | null): boolean {
  const text = landText(w.text_en);
  if (!text) return false;
  const names: string[] = [];
  if (state) names.push(state.toLowerCase(), ...(STATE_ALIASES[state] ?? []));
  if (district && district.length > 2) names.push(district.toLowerCase());
  return names.some((n) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z])`).test(text));
}

/**
 * Throws on timeout, HTTP error, invalid JSON or a non-array payload, so a failed fetch never reaches D1.
 * `complete` is true only when every row parsed and the array was non-empty (MET always serves at least a
 * "No Advisory" row, so [] looks like an upstream glitch). Only a complete feed may retire warnings missing from it.
 */
export async function fetchWarnings(fetchImpl: typeof fetch = fetch): Promise<{ records: WarningRecord[]; complete: boolean }> {
  const res = await fetchImpl(WARNINGS_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`MET warnings HTTP ${res.status}`);
  const feed = parseWarningsFeed(await res.json());
  return { records: feed.records, complete: feed.rejected === 0 && feed.total > 0 };
}
