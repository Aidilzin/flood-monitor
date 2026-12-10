/**
 * MET Malaysia warning text is one long sentence: "<intro> over the states of A (d1, d2 and d3) • B • C: d1, d2 (x) until <time>."
 * (BM: "... di negeri A (d1, d2 dan d3) • ... sehingga <time>."). Split it into a readable structure; return null
 * whenever the shape is not what we expect, so the caller can fall back to the raw text instead of showing nonsense.
 *
 * Some warnings hold several of those sentences, each with its own list and end time:
 * - numbered: "1) Thunderstorms … state of Pahang (…) until 2:00 AM; … 2) Thunderstorms … state of Sarawak: Miri (…) until 4:00 AM; …"
 * - marine, in sections: "SECTION A: FOR MALAYSIAN WATERS […] 1) THUNDERSTORMS WARNING Thunderstorms … over the waters of
 *   Perlis & Kedah • … • Lahad Datu until 5:00 AM; Friday, …. This condition may cause … SECTION B: FOR SHIPPING 1) …"
 * Each sentence is parsed on its own. Read as one list, the first sentence's "until 5:00 AM; …" landed mid-list and its
 * "5:00" colon was taken for a "State: districts" separator ("Lahad Datu until 5" / "00 AM; Friday, …").
 */
export interface MetArea { state: string; districts: string[] }
export interface MetSection {
  /** "Section A · Malaysian Waters (Within 24 Nautical Miles)" when the text is sectioned. */
  label?: string;
  /** Upper-case sub-title that opens a clause, e.g. "THUNDERSTORMS WARNING". */
  title?: string;
  intro: string;
  areas: MetArea[];
  /** "5:00 AM; Friday, 11 December 2026" */
  until?: string;
  /** Sentences after the end time, e.g. "This condition may cause strong winds up to 50 kmph …". */
  note?: string;
}
export interface MetParsed {
  /** First section's intro / end time, and every section's areas (for "is my state affected?"). */
  intro: string;
  areas: MetArea[];
  until?: string;
  sections: MetSection[];
}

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

/** Text that belongs to a sentence, not to a place name: times, clause ends, "until". */
const NOT_A_PLACE = /\d{1,2}[:.]\d{2}|;|\b(?:until|sehingga)\b/i; // not ". ": "W.P. Kuala Lumpur" is a place

function parseArea(raw: string): MetArea | null {
  const s = raw.trim().replace(/[.;]+$/, "");
  if (!s) return null;
  let area: MetArea | null;
  let m = /^([^(:]+?)\s*\((.+)\)$/.exec(s);
  if (m) area = { state: m[1]!.trim(), districts: splitTop(m[2]!) };
  else if ((m = /^([^:(]+):\s*(.+)$/.exec(s))) area = { state: m[1]!.trim(), districts: splitTop(m[2]!) };
  else area = /[(:]/.test(s) ? null : { state: s, districts: [] };
  if (!area || area.state.length > 40 || /\d/.test(area.state) || NOT_A_PLACE.test(area.state)) return null;
  if (area.districts.some((d) => d.length > 80 || NOT_A_PLACE.test(d))) return null;
  return area;
}

const INTRO = [/^(.*\bstates? of)\s+(.+)$/i, /^(.*\bnegeri)\s+(.+)$/i, /^(.*\bwaters of)\s+(.+)$/i, /^(.*\bperairan)\s+(.+)$/i, /^(.*\bover)\s+(.+)$/i, /^(.*\bdi)\s+(.+)$/i];

function parseClause(body: string): Omit<MetSection, "label"> | null {
  let text = body.trim(), title: string | undefined;
  const tm = /^((?:[A-Z][A-Z&'-]+\s+)+)(?=[A-Z][a-z])/.exec(text);
  if (tm) { title = tm[1]!.trim(); text = text.slice(tm[0].length); }
  const items = text.split(/\s+•\s+/);
  const m = INTRO.map((re) => re.exec(items[0]!)).find(Boolean);
  if (!m) return null;
  items[0] = m[2]!;
  let until: string | undefined, note: string | undefined;
  // The end time is the first "until"/"sehingga" followed by a clock time ("sehingga 50 kmsj" in the note is not one).
  const last = /^(.*?)\s+(?:until|sehingga)\s+(\d{1,2}[:.]\d{2}\b.*)$/i.exec(items[items.length - 1]!);
  if (last) {
    items[items.length - 1] = last[1]!;
    const [time, ...rest] = last[2]!.split(/\.\s+(?=[A-Z])/);
    until = time!.replace(/\.$/, "").trim();
    note = rest.join(". ").trim() || undefined;
  }
  const areas = items.map(parseArea);
  if (!areas.length || areas.some((a) => !a)) return null;
  return { title, intro: m[1]!.trim(), areas: areas as MetArea[], until, note };
}

const SMALL = new Set(["and", "of", "the", "for", "within", "to", "dan", "untuk", "dalam", "di", "kepada"]);
const titleCase = (s: string) => s.toLowerCase().replace(/[\p{L}']+/gu, (w, i: number) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));

/** Clause markers: "SECTION A:" / "SEKSYEN A:" and "1)" at a word boundary. */
const MARKER = /(?:^|\s)((?:SECTION|SEKSYEN)\s+[A-Z]\s*:|\d{1,2}\))\s+/g;

export function parseMetText(text: string | null | undefined): MetParsed | null {
  if (!text?.trim()) return null;
  const src = text.trim();
  const marks = [...src.matchAll(MARKER)];
  const sections: MetSection[] = [];
  if (!marks.length) {
    const c = parseClause(src);
    if (!c) return null;
    sections.push(c);
  } else {
    if (src.slice(0, marks[0]!.index).trim()) return null; // unexpected preamble
    let label: string | undefined;
    for (let k = 0; k < marks.length; k++) {
      const mk = marks[k]!, start = mk.index! + mk[0].length, end = k + 1 < marks.length ? marks[k + 1]!.index! : src.length;
      const chunk = src.slice(start, end).trim();
      if (/^(?:SECTION|SEKSYEN)/i.test(mk[1]!)) {
        const name = titleCase(mk[1]!.replace(/\s*:$/, ""));
        const desc = titleCase(chunk.replace(/^(?:FOR|UNTUK)\s+/i, "").replace(/\[/g, "(").replace(/\]/g, ")"));
        label = desc ? `${name} · ${desc}` : name;
        continue;
      }
      const c = parseClause(chunk);
      if (!c) return null;
      sections.push({ label, ...c });
    }
    if (!sections.length) return null;
  }
  return { intro: sections[0]!.intro, areas: sections.flatMap((s) => s.areas), until: sections[0]!.until, sections };
}

/** Raw-text fallback, one clause / list item per line. */
export function metTextLines(text: string): string {
  return text.trim().replace(/\s+((?:SECTION|SEKSYEN)\s+[A-Z]\s*:|\d{1,2}\))\s+/g, "\n\n$1 ").replace(/\s+•\s+/g, "\n");
}

/** Compare a MET state name with a JPS state key ("W.P. Kuala Lumpur" ~ "KUALA LUMPUR", "Penang" ~ "PULAU PINANG"). */
export function metStateKey(name: string): string {
  const s = name.toUpperCase().replace(/^W\.?\s?P\.?\s+/, "").replace(/^WILAYAH PERSEKUTUAN\s+/, "").trim();
  return s === "PENANG" ? "PULAU PINANG" : s;
}
