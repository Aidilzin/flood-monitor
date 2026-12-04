import { Hono } from "hono";
import { adminRoutes } from "./routes/admin";
import { reportRoutes } from "./routes/reports";
import { snapshotRoutes } from "./routes/snapshot";
import { runSync } from "./services/sync";

const app = new Hono<{ Bindings: Env }>();
const api = new Hono<{ Bindings: Env }>();
api.route("/", snapshotRoutes);
api.route("/", reportRoutes);
api.route("/", adminRoutes);
api.notFound((c) => c.json({ error: "not found" }, 404));
api.onError((e, c) => { console.error("api error", e.message); return c.json({ error: "internal error" }, 500); });
app.route("/api", api);

export default {
  fetch: app.fetch,
  // Every 5 minutes. Cron failures are logged, never thrown, so one bad run cannot disable the trigger.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runSync(env).then((s) => console.log("sync", JSON.stringify(s))).catch((e) => console.error("sync failed", (e as Error).message)));
  },
} satisfies ExportedHandler<Env>;
