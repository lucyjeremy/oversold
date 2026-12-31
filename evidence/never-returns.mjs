/**
 * The crash exam assumes that Ana comes back. This asks what happens if she never does: her server
 * stops, she gives up, and an hour later Chloe wants the seat.
 *
 * No code that only runs when somebody presses Buy can win this. It needs something that carries on
 * by itself, such as a durable workflow or a clean-up job.
 *
 * node evidence/never-returns.mjs
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

export async function neverReturns() {
  const out = await build({
    stdin: {
      contents: `export { runExam } from "./shared/engine"; export { compile } from "./shared/compile";
        export { SCENARIOS } from "./shared/scenarios"; export { sampleSource } from "./shared/samples";`,
      resolveDir: new URL("..", import.meta.url).pathname, loader: "ts",
    },
    bundle: true, platform: "node", format: "esm", write: false,
  });
  const { runExam, compile, SCENARIOS, sampleSource } = await import(
    `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`
  );
  const crash = SCENARIOS.find((s) => s.id === "crash");
  const { answers } = JSON.parse(readFileSync(new URL("./ai-checkouts.json", import.meta.url), "utf8"));
  const all = [...answers.map((a) => ({ id: a.id, code: a.code })), { id: "our own answer", code: sampleSource("box-office") }];
  const log = console.error;
  console.error = () => {};
  const results = [];
  for (const { id, code } of all) {
    const { scenarios } = await runExam(compile(code), [{ ...crash, retry: undefined }]);
    results.push({ id, finding: scenarios[0].finding });
  }
  console.error = log;
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const results = await neverReturns();
  for (const { id, finding } of results) console.log(`${id}: ${finding ?? "holds"}`);
  console.log(`\n${results.filter((r) => r.finding).length} of ${results.length} break.`);
}
