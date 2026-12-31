/**
 * The crash exam assumes that Ana comes back. This asks what happens if she never does: her server
 * stops, she gives up, and an hour later Chloe wants the seat.
 *
 * If the sale was saved in her name and she paid once, that counts as fine, though nobody told her.
 * None of the fifteen passes, and neither does our own answer. The next buyer could clean up after
 * her, but the simplest way is something that carries on by itself: a durable workflow or a job.
 *
 * node evidence/never-returns.mjs
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

export async function neverReturns() {
  const out = await build({
    stdin: {
      contents: `export { everyOrdering } from "./shared/engine"; export { compile } from "./shared/compile";
        export { PRICE, SCENARIOS, SEAT_KEY } from "./shared/scenarios"; export { sampleSource } from "./shared/samples";`,
      resolveDir: new URL("..", import.meta.url).pathname, loader: "ts",
    },
    bundle: true, platform: "node", format: "esm", write: false,
  });
  const { everyOrdering, compile, PRICE, SCENARIOS, SEAT_KEY, sampleSource } = await import(
    `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`
  );
  const crash = SCENARIOS.find((s) => s.id === "crash");
  const { answers } = JSON.parse(readFileSync(new URL("./ai-checkouts.json", import.meta.url), "utf8"));
  const all = [...answers.map((a) => ({ id: a.id, code: a.code })), { id: "our own answer", code: sampleSource("box-office") }];
  const log = console.error;
  console.error = () => {};
  const results = [];
  for (const { id, code } of all) {
    let finding = null;
    await everyOrdering(compile(code), { ...crash, retry: undefined }, ({ world, rule, finding: found }) => {
      const row = world.rows.get(SEAT_KEY);
      const saved = row?.status === "sold" && row.buyer === "Ana" && world.kept("Ana") === PRICE && world.kept("Chloe") === 0;
      if (rule && !saved) finding ??= found;
    });
    results.push({ id, finding });
  }
  console.error = log;
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const results = await neverReturns();
  for (const { id, finding } of results) console.log(`${id}: ${finding ?? "holds"}`);
  console.log(`\n${results.filter((r) => r.finding).length} of ${results.length} break.`);
}
