# BNJR · Malaysia flood monitor

Real-time flood map for Malaysia, with river gauges, MET warnings, rain radar, flood forecasts, satellite context and community reports. It runs entirely on the Cloudflare **free tier**: Workers + static assets, D1, R2, KV, Cron Triggers and Turnstile.

**Live:** https://flood-monitor.aidilzin.workers.dev

> Not an official warning service. For emergencies call 999, and follow JPS, MET Malaysia and NADMA advice.

## Features

- **River gauges:** every JPS Public InfoBanjir water-level gauge in Malaysia. Each gauge is classified `LIVE / STALE / FAULTY` before it is shown, and colour-coded NORMAL / ALERT / WARNING / DANGER. Pilot states (Selangor, Kuala Lumpur, Putrajaya) also get a 6-hour sparkline and rise rate.
- **Warnings:** MET Malaysia rain and thunderstorm warnings via `api.data.gov.my` (marine warnings are ignored). Multi-section warnings are parsed per clause, so each area gets the right severity.
- **Radar:** RainViewer, covering the past 2 hours, behind a provider interface (a MetMalaysia stub is ready).
- **Forecasts:** the MET Malaysia 7-day forecast; Open-Meteo hourly weather and wind; and a Copernicus GloFAS river-discharge flood outlook compared with the recent baseline.
- **Satellite context:** NASA EONET open flood and severe-storm events, a NASA POWER 7-day catchment rainfall baseline, and optional NASA GIBS precipitation and flood overlays (off by default).
- **Citizen reports:** Turnstile-protected and collecting no personal data. Reports are cross-checked against warnings and gauges into trust tiers (see below).
- **UI:** English / Bahasa Malaysia, light and dark themes, a region picker (North, Central, South, East Coast, Sabah, Sarawak), keyboard and screen-reader support, and mobile sheets. The design tokens are in [`DESIGN.md`](DESIGN.md).

## Architecture

A cron trigger every 5 minutes pulls the upstreams in the Worker (a Hono API), classifies the data in memory, and diff-upserts the pilot states into D1. It then compiles a single snapshot to R2. Map visitors never touch D1: `/api/snapshot` streams that R2 object. The client is React + MapLibre GL (OpenFreeMap tiles), built by Vite and served as Workers static assets. Each upstream fetch is isolated and time-bounded, so one provider going down degrades its layer only.

## Local development

```bash
nvm use 22                         # Node 22+
npm install
cp .dev.vars.example .dev.vars     # Turnstile test keys (always pass) + dev admin token
npm run types                      # wrangler types -> worker-configuration.d.ts
npm run db:migrate:local
npm run dev                        # http://localhost:5173
```

In another shell, put data in the local stack with one of these:

```bash
npm run seed:local                 # deterministic populated snapshot (gauges in every band, 6 h history, reports); loopback-only
# or pull the real upstreams once (cron does this every 5 min in production):
curl -X POST -H "Authorization: Bearer dev-sync-token-change-me" http://localhost:5173/api/admin/sync
```

`seed:local` refuses any non-loopback URL and writes D1 with `--local` only. MET warnings and NASA EONET are still fetched live, so offline they are simply empty.

Checks: `npm run typecheck`, `npm test`, `npm run build`. Benchmark the JPS parser with `JPS_BENCH=/path/to/latestreadingstrendabc.json npx vitest run tests/jps.bench.test.ts`.

## Deploy

Production deploys automatically. **Cloudflare Workers Builds is connected to this repo, so every push to `master` builds and deploys the Worker.** D1 migrations are not applied by the build: run `npm run db:migrate:remote` before pushing a commit that depends on a new migration.

First-time setup for your own account (fork):

```bash
npx wrangler login
npx wrangler d1 create flood-db                 # copy database_id into wrangler.jsonc
npx wrangler r2 bucket create flood-snapshots
npx wrangler kv namespace create geo-cache      # copy id into wrangler.jsonc
npx wrangler d1 migrations apply flood-db --remote
npx wrangler secret put TURNSTILE_SECRET_KEY    # real secret from the Turnstile dashboard
npx wrangler secret put ADMIN_SYNC_TOKEN        # long random string
# optional: npx wrangler secret put MET_API_KEY
# set TURNSTILE_SITE_KEY (public) in wrangler.jsonc "vars" to your real site key, and add your domain to the widget
npm run deploy                                   # or connect the repo to Workers Builds
curl -X POST -H "Authorization: Bearer <token>" https://<your-worker>.workers.dev/api/admin/sync   # first snapshot now
```

## Data sources and attribution

| Source | Used for | Terms / attribution |
|---|---|---|
| [JPS Public InfoBanjir](https://publicinfobanjir.water.gov.my) | River gauge levels and thresholds | Department of Irrigation and Drainage Malaysia |
| [MET Malaysia via data.gov.my](https://developer.data.gov.my) | Warnings, 7-day forecast | Open data, data.gov.my |
| [RainViewer](https://www.rainviewer.com) | Rain radar | Attribution required: "Weather data by RainViewer" |
| [Open-Meteo](https://open-meteo.com) | Hourly weather, wind, GloFAS flood API | CC BY 4.0; GloFAS data © Copernicus Emergency Management Service |
| [NASA EONET](https://eonet.gsfc.nasa.gov), [POWER](https://power.larc.nasa.gov), [GIBS](https://earthdata.nasa.gov/gibs) | Flood and storm events, rainfall baseline, satellite overlays | NASA open data |
| [OpenFreeMap](https://openfreemap.org) | Base map tiles | © OpenMapTiles, © OpenStreetMap contributors |

## Upstream facts (probed live, 2026-12-04)

| Source | Finding |
|---|---|
| JPS | `…/wp-content/themes/enlighten/data/latestreadingstrendabc.json`, 1.3 MB, 2,720 rows (1,306 are water-level gauges), cryptic keys `a`..`nn`, times `dd/MM/yyyy HH:mm` MYT, `-9999`/`""` mean no data. A bare GET works; no CORS, so it is fetched server-side. Key meanings are documented in `src/worker/adapters/jps.ts`. |
| MET | Needs the trailing slash (`/weather/warning/`, else 301). No id field. Timestamps have no offset (MYT). Only the current handful of records are served. |
| RainViewer | Colour scheme is ignored on the free tier. z=8 tiles are empty, so the source uses `maxzoom: 7`. Tiles send CORS `*` so browsers load them directly. |

## Deviations from the brief (please read)

1. **JPS gives one threshold per gauge, not four.** `o` is the threshold of the band the gauge is currently in. The four threshold columns are filled over time (`COALESCE` on upsert) as a gauge changes band. Until then the drawer shows what is known, and `est_minutes_to_danger` is often unavailable. It is never guessed.
2. **D1 persists only the pilot states** (`PERSIST_STATES`: Selangor, Kuala Lumpur, Putrajaya). The free tier allows ~100k rows written per day, and index updates count. The first full sync wrote 263 station rows + 194 history rows for the pilot. Steady state is at most ~390 rows per JPS update (about 15 min, so ≤ ~38k/day), and a run with no new JPS data writes 0 rows (verified). Doing the same for all 1,306 gauges would be roughly 5x more and would exceed the budget. All states still appear on the map: they are classified in memory and served from the R2 snapshot. Only the 6-hour sparkline and rise rate need D1, so they exist for pilot states only. Set `PERSIST_STATES` to `*` on a paid plan.
3. **Reports are hidden at `expires_at` (4 h) but rows and photos are purged after 7 days**, otherwise the 7-day duplicate-photo check could never find anything.
4. **Only water-level gauges are published** (1,306 of 2,720 rows). Rain-only gauges are skipped to save payload and writes.
5. **Negative water levels** between 0 and -5 m are accepted and flagged "assumed below-datum"; below -5 m is `FAULTY`.
6. **CPU**: see below. The 10 ms target is not guaranteed.

## CPU fallback (stay at $0 if the cron hits Error 1102)

Measured in Node 22 (same V8 as Workers): `JSON.parse` of the 1.3 MB JPS file is ~7 ms and the full parse + classification is ~8-10 ms, so the free 10 ms limit is marginal. After deploying, watch `npx wrangler tail`. If you see **Error 1102 / "Worker exceeded CPU time limit"**:

1. In `wrangler.jsonc` set `"JPS_MODE": "external"` and `npm run deploy`. The cron then only refreshes warnings, clusters and the snapshot; it no longer fetches or parses JPS.
2. Feed JPS from outside: `FLOOD_URL=https://<worker> ADMIN_SYNC_TOKEN=<token> node scripts/external-jps-sync.mjs` (add `--dry-run` to test). It uploads only the 1,306 water-level rows and 14 keys (~277 KB) to `POST /api/admin/ingest-jps`. The Worker still classifies every row (LIVE/STALE/FAULTY), so the uploader cannot bypass data hygiene, and the same D1 diff-upsert + R2 publish path runs.
3. Automate it with `.github/workflows/jps-fallback-sync.yml`: add repo secrets `FLOOD_URL` and `ADMIN_SYNC_TOKEN`, run it once via *Actions -> Run workflow*, then uncomment the `schedule:` block (`*/15 * * * *`; GitHub may delay scheduled runs, and JPS only refreshes about every 15 min). Any machine with Node 18+ and cron works too. Not yet tested against JPS from GitHub's IP ranges.

## Free-tier notes and risks

- **Worker CPU**: see "CPU fallback" above. Built-in mitigations: no per-row zod, one pass with memoised time/state conversions, and zero D1 writes when nothing changed. Visitor requests only stream an R2 object.
- **KV writes** (~1,000/day free): each accepted report uses 2 (rate limit + one-report-per-cell), so roughly 500 reports/day.
- **Radar**: RainViewer allows 100 requests/IP/min; tiles are cached by the browser for 2 days.
- Report photos are re-encoded in the browser (strips EXIF/GPS). The server checks magic bytes and size but cannot strip EXIF from a hand-crafted upload.
- Rate limiting in KV is eventually consistent: anti-spam, not a hard guarantee.

## Privacy (PDPA)

No names, emails, phone numbers or raw IPs are stored in D1. For rate limiting, `CF-Connecting-IP` is hashed with a daily salt and kept only in KV for 15-45 minutes.

## Trust tiers

`UNVERIFIED`: no active rain warning naming the area and no LIVE gauge at ALERT+ within 10 km. `LIKELY`: one of those exists. `CONFIRMED`: corroborated and >= 2 reports in the same 6-char geohash cell within 45 min (one client can report a cell once per window, duplicate photos are rejected).

## Phase 2 hooks

`citizen_reports.source` is extensible (`telegram`, ...); a Telegram webhook only needs to insert rows and call `refreshSnapshotFromState`. Workers AI triage can run before insert. `radar.ts` already takes a second provider.

## Security headers and CSP

`public/_headers` is copied into `dist/client` by `npm run build` and served by Workers static assets. `default-src 'none'`, with these allowed origins:
- `challenges.cloudflare.com` (Turnstile script, iframe and XHR);
- `tiles.openfreemap.org` (style, sprite, glyphs and tiles);
- `tilecache.rainviewer.com` and `api.rainviewer.com` (radar);
- `gibs.earthdata.nasa.gov` (satellite overlays);
- `api.data.gov.my`, `api.open-meteo.com`, `flood-api.open-meteo.com`, `eonet.gsfc.nasa.gov` and `power.larc.nasa.gov`.

`worker-src 'self' blob:` is required by MapLibre. The Inter font is self-hosted through `@fontsource-variable/inter` (`font-src 'self'`, no font CDN). `style-src 'unsafe-inline'` stays because MapLibre and the ui-vault components set inline styles. API (Worker) responses carry no CSP because they are JSON.

## UI: ui-vault items

MIT-licensed, dependency-free items vendored from https://github.com/Aidilzin/ui-vault (see [`src/web/vault/README.md`](src/web/vault/README.md)): `style-fui-tactical`, `motif-hud-corner-brackets`, `telemetry-inline-sparkline`, `telemetry-diff-delta-pill`, and `svg-ripple-pulse` (adapted, used for danger gauges).
