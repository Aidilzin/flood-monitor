/**
 * MET Malaysia warning text is one long sentence: "<intro> over the states of A (d1, d2 and d3) • B • C: d1, d2 (x) until <time>."
 * (BM: "... di negeri A (d1, d2 dan d3) • ... sehingga <time>."). Split it into a readable structure; return null
 * whenever the shape is not what we expect, so the caller can fall back to the raw text instead of showing nonsense.
 */
export interface MetArea { state: string; districts: string[] }
export interface MetParsed { intro: string; areas: MetArea[]; until?: string }

/** Split on commas and "and"/"dan" that are not inside parentheses. */
function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = "";
  const flush = () => { const v = cur.trim(); if (v) out.push(v); cur = ""; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === ",") { flush(); continue; }
    if (depth === 0) { const m = /^\s+(and|dan)\s+/i.exec(s.slice(i)); if (m) { flush(); i += m[0].length - 1; continue; } }
    cur += ch;
  }
  flush();
  return out;
}

function parseArea(raw: string): MetArea | null {
  const s = raw.trim().replace(/[.;]+$/, "");
  if (!s) return null;
  let m = /^([^(:]+?)\s*\((.+)\)$/.exec(s);
  if (m) return { state: m[1]!.trim(), districts: splitTop(m[2]!) };
  m = /^([^:(]+):\s*(.+)$/.exec(s);
  if (m) return { state: m[1]!.trim(), districts: splitTop(m[2]!) };
  return /[(:]/.test(s) ? null : { state: s, districts: [] };
}

export function parseMetText(text: string | null | undefined): MetParsed | null {
  if (!text) return null;
  const items = text.trim().split(/\s+•\s+/);
  // The intro ends at the phrase that introduces the list; try the most specific phrase first.
  const head = items[0]!;
  const m = [/^(.*\bstates? of)\s+(.+)$/i, /^(.*\bnegeri)\s+(.+)$/i, /^(.*\bover)\s+(.+)$/i, /^(.*\bdi)\s+(.+)$/i].map((re) => re.exec(head)).find(Boolean);
  if (!m) return null;
  items[0] = m[2]!;
  let until: string | undefined;
  const last = /^(.*?)\s+(?:until|sehingga)\s+(.+)$/i.exec(items[items.length - 1]!);
  if (last) { items[items.length - 1] = last[1]!; until = last[2]!.replace(/\.$/, ""); }
  const areas = items.map(parseArea);
  if (!areas.length || areas.some((a) => !a || a.state.length > 40)) return null;
  return { intro: m[1]!.trim(), areas: areas as MetArea[], until };
}

/** Compare a MET state name with a JPS state key ("W.P. Kuala Lumpur" ~ "KUALA LUMPUR", "Penang" ~ "PULAU PINANG"). */
export function metStateKey(name: string): string {
  const s = name.toUpperCase().replace(/^W\.?\s?P\.?\s+/, "").replace(/^WILAYAH PERSEKUTUAN\s+/, "").trim();
  return s === "PENANG" ? "PULAU PINANG" : s;
}
