/**
 * Buys in all fifteen shops, and in the repaired one, on a real Convex deployment. The server stops, Ben
 * comes along, and we come back, exactly as on the page. Then 20 people play the first shop at once.
 *
 * node evidence/live.mjs [https://your-deployment.convex.cloud]
 */
import { ConvexClient } from "convex/browser";
import { anyApi as api } from "convex/server";
import { build } from "esbuild";

const url = process.argv[2] ?? "https://judicious-hummingbird-296.convex.cloud";
const out = await build({
  entryPoints: [new URL("../shared/game.ts", import.meta.url).pathname], bundle: true, platform: "node", format: "esm", write: false,
});
const { behind, DEFAULT_SHOP, DOORS, outcome, REPAIRED_SHOP } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`
);
const client = new ConvexClient(url);

const until = (game, ok) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("nothing happened for 20 seconds")), 20_000);
  const stop = client.onUpdate(api.buy.watch, game, (view) => {
    if (!view || !ok(view)) return;
    clearTimeout(timer);
    setTimeout(stop, 0);
    resolve(view);
  });
});
const press = async (game) => {
  const runId = await client.mutation(api.buy.press, game);
  if (runId) client.action(api.buy.serve, { runId }).catch(() => {});
};

async function play(shop, expected) {
  const start = Date.now();
  const game = await client.mutation(api.buy.open, { shop, mode: "robbed" });
  await press(game);
  await until(game, (v) => v.told.some((t) => t.who === "second"));
  await press(game);
  const view = await until(game, (v) => v.told.some((t) => t.who === "first"));
  return { shop, ending: outcome(view), right: outcome(view) === expected, ms: Date.now() - start };
}

let wrong = 0;
const report = (results) => {
  for (const r of results) if (r.status === "rejected" || !r.value.right) wrong++;
  return results.map((r) => r.value ?? { shop: "?", ending: String(r.reason), right: false, ms: 0 });
};
const all = [...DOORS.map((shop) => [shop, behind(shop)]), [REPAIRED_SHOP, "yours"]];
for (const r of report(await Promise.allSettled(all.map(([shop, end]) => play(shop, end))))) {
  console.log(`${r.right ? "as on its door" : "NOT AS ON ITS DOOR"}  ${r.shop}: ${r.ending}, ${r.ms} ms`);
}
const crowd = report(await Promise.allSettled(Array.from({ length: 20 }, () => play(DEFAULT_SHOP, "robbed"))));
console.log(`20 at once: ${crowd.filter((r) => r.right).length} ended right, the slowest after ${Math.max(...crowd.map((r) => r.ms))} ms`);
process.exit(wrong ? 1 : 0);
