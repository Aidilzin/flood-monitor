/**
 * NASA EONET v3 regional flood & severe storm adapter (complementary satellite context).
 *
 * Endpoint: https://eonet.gsfc.nasa.gov/api/v3/events
 * Verified query parameters:
 *   category=floods,severeStorms
 *   status=open
 *   bbox=minLon,maxLat,maxLon,minLat  -> 99.0,7.8,119.5,0.5 (Peninsular Malaysia, Sabah & Sarawak)
 *
 * Fails open: callers wrap fetches in isolated try/catch with strict timeouts so EONET downtime
 * never blocks JPS, MetMalaysia, or radar feeds.
 */
import { z } from "zod";
import { EONET_BOUNDS } from "../../shared/constants";
import type { EonetCategory, EonetEventRecord, EonetSource } from "../../shared/types";

export const EONET_BBOX_PARAM = `${EONET_BOUNDS.minLon.toFixed(1)},${EONET_BOUNDS.maxLat.toFixed(1)},${EONET_BOUNDS.maxLon.toFixed(1)},${EONET_BOUNDS.minLat.toFixed(1)}`;
export const EONET_URL = `https://eonet.gsfc.nasa.gov/api/v3/events?category=floods,severeStorms&status=open&bbox=${EONET_BBOX_PARAM}`;

const sourceSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
});

const categorySchema = z.object({
  id: z.string().min(1),
  title: z.string().nullable().optional(),
});

const geometrySchema = z.object({
  date: z.string().nullable().optional(),
  type: z.string().min(1),
  coordinates: z.unknown(),
  magnitudeValue: z.number().nullable().optional(),
  magnitudeUnit: z.string().nullable().optional(),
});

const eventSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  link: z.string().nullable().optional(),
  closed: z.string().nullable().optional(),
  categories: z.array(categorySchema).min(1),
  sources: z.array(sourceSchema).optional().default([]),
  geometry: z.array(geometrySchema).min(1),
});

const payloadSchema = z.object({
  events: z.array(z.unknown()),
});

const SAFE_URL = /^https?:\/\//i;

function sanitizeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return SAFE_URL.test(trimmed) ? trimmed : null;
}

/** Extract [lng, lat] from GeoJSON Point or Polygon ring centroid. */
function extractLngLat(type: string, coords: unknown): [number, number] | null {
  if (type === "Point" && Array.isArray(coords) && coords.length >= 2) {
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }
  if (type === "Polygon" && Array.isArray(coords) && Array.isArray(coords[0])) {
    const ring = coords[0] as unknown[];
    let sumLng = 0;
    let sumLat = 0;
    let count = 0;
    for (const pt of ring) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const lng = Number(pt[0]);
      const lat = Number(pt[1]);
      if (Number.isFinite(lng) && Number.isFinite(lat)) {
        sumLng += lng;
        sumLat += lat;
        count++;
      }
    }
    return count > 0 ? [sumLng / count, sumLat / count] : null;
  }
  return null;
}

export function inEonetRegion(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= EONET_BOUNDS.minLat &&
    lat <= EONET_BOUNDS.maxLat &&
    lng >= EONET_BOUNDS.minLon &&
    lng <= EONET_BOUNDS.maxLon
  );
}

function normalizeCategory(categories: { id: string; title?: string | null }[]): { id: EonetCategory; title: string | null } | null {
  for (const c of categories) {
    if (c.id === "floods" || c.id === "severeStorms") {
      return { id: c.id, title: c.title ?? null };
    }
  }
  return null;
}

function isoOrNull(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function parseEonetEvents(json: unknown): EonetEventRecord[] {
  const parsedPayload = payloadSchema.safeParse(json);
  if (!parsedPayload.success) return [];

  const out: EonetEventRecord[] = [];
  const seen = new Set<string>();

  for (const raw of parsedPayload.data.events) {
    const r = eventSchema.safeParse(raw);
    if (!r.success) continue; // malformed event must not drop the rest
    const ev = r.data;
    if (ev.closed) continue; // only open events
    if (seen.has(ev.id)) continue;

    const cat = normalizeCategory(ev.categories);
    if (!cat) continue;

    // Pick the most recent valid geometry entry
    const sortedGeom = [...ev.geometry].sort((a, b) => {
      const ta = a.date ? Date.parse(a.date) : 0;
      const tb = b.date ? Date.parse(b.date) : 0;
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });

    let chosen: { lng: number; lat: number; date: string | null; magVal: number | null; magUnit: string | null } | null = null;
    for (const g of sortedGeom) {
      const pt = extractLngLat(g.type, g.coordinates);
      if (!pt) continue;
      const [lng, lat] = pt;
      if (!inEonetRegion(lat, lng)) continue;
      chosen = {
        lng: Math.round(lng * 1e5) / 1e5,
        lat: Math.round(lat * 1e5) / 1e5,
        date: isoOrNull(g.date),
        magVal: g.magnitudeValue ?? null,
        magUnit: g.magnitudeUnit ?? null,
      };
      break;
    }
    if (!chosen) continue;

    const sources: EonetSource[] = [];
    for (const s of ev.sources) {
      const safe = sanitizeUrl(s.url);
      if (safe) sources.push({ id: s.id.trim(), url: safe });
    }

    seen.add(ev.id);
    out.push({
      id: ev.id.trim(),
      title: ev.title.trim(),
      category: cat.id,
      category_title: cat.title,
      lat: chosen.lat,
      lng: chosen.lng,
      event_date_utc: chosen.date,
      magnitude_value: chosen.magVal,
      magnitude_unit: chosen.magUnit,
      sources,
      link: sanitizeUrl(ev.link),
    });
  }

  return out;
}

export async function fetchEonetEvents(fetchImpl: typeof fetch = fetch): Promise<EonetEventRecord[]> {
  const res = await fetchImpl(EONET_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`NASA EONET HTTP ${res.status}`);
  return parseEonetEvents(await res.json());
}
