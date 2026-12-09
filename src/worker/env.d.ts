/**
 * Cloudflare Worker secret bindings configured via `wrangler secret put`.
 * Declared here so `npm run types && npm run build` succeeds in Cloudflare Workers Builds
 * and CI without needing a local `.dev.vars` file.
 */
interface Env {
  ADMIN_SYNC_TOKEN: string;
  TURNSTILE_SECRET_KEY: string;
  MET_API_KEY: string;
}
