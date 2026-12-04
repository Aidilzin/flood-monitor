// Opt-in benchmark: JPS_BENCH=/path/to/latestreadingstrendabc.json npx vitest run tests/jps.bench.test.ts
import { readFileSync } from "node:fs";
import { it } from "vitest";
import { parseJpsPayload } from "../src/worker/adapters/jps";

const file = process.env.JPS_BENCH;
it.runIf(file)("JPS parse timing", () => {
  const txt = readFileSync(file!, "utf8");
  const now = Date.now();
  const med = (f: () => unknown) => { const t: number[] = []; for (let i = 0; i < 25; i++) { const a = performance.now(); f(); t.push(performance.now() - a); } t.sort((x, y) => x - y); return { min: +t[0]!.toFixed(2), median: +t[12]!.toFixed(2) }; };
  console.log("JSON.parse only :", med(() => JSON.parse(txt)));
  console.log("parseJpsPayload :", med(() => parseJpsPayload(txt, now)));
});
