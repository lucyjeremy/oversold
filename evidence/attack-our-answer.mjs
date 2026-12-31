/**
 * Our own model answer was wrong three times, each time in a situation that the exams did not have.
 * So this makes every situation with two or three clicks, instead of the ones that we thought of:
 * Ana with one or two requests, Ben, cards that work or are declined, with and without a crash, and a
 * late buyer after all of it. Every ordering of every situation is run.
 *
 * node evidence/attack-our-answer.mjs
 */
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const PEOPLE = [
  ["Ana", "ana-1", false], ["Ana", "ana-1", true], ["Ana", "ana-2", false], ["Ana", "ana-2", true],
  ["Ben", "ben-1", false], ["Ben", "ben-1", true],
].map(([buyer, requestId, declines]) => ({ buyer, requestId, declines }));

/** One request always pays with the same card. */
const possible = (calls) => calls.every((a) => calls.every((b) => a.requestId !== b.requestId || a.declines === b.declines));

export function situations() {
  const chloe = { buyer: "Chloe", requestId: "chloe-1" };
  const groups = PEOPLE.flatMap((a) => PEOPLE.flatMap((b) => [[a, b], ...PEOPLE.map((c) => [a, b, c])])).filter(possible);
  return groups.flatMap((calls) => {
    const paid = calls.some((c) => c.buyer === "Ana" && !c.declines);
    return [
      { calls, retry: chloe, again: paid ? { buyer: "Ana", requestId: "ana-9" } : undefined },
      { calls, crash: true, retry: { ...calls[0] }, others: [chloe] },
    ].map((s) => ({ id: "crash", title: "", question: "", ...s }));
  });
}

/** Runs every ordering of the given situations against a checkout, by default our own answer. */
export async function attack(list = situations(), source) {
  const out = await build({
    stdin: {
      contents: `export { everyOrdering } from "./shared/engine"; export { compile } from "./shared/compile";
        export { sampleSource } from "./shared/samples";`,
      resolveDir: new URL("..", import.meta.url).pathname, loader: "ts",
    },
    bundle: true, platform: "node", format: "esm", write: false,
  });
  const { everyOrdering, compile, sampleSource } = await import(
    `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`
  );
  const handler = compile(source ?? sampleSource("box-office"));
  const result = { situations: list.length, orderings: 0, complete: true, broken: [] };
  for (const situation of list) {
    let finding = null;
    const whole = await everyOrdering(handler, situation, (run) => {
      result.orderings++;
      if (run.rule) finding ??= run.finding;
    });
    result.complete &&= whole;
    if (finding) {
      const who = situation.calls.map((c) => c.requestId + (c.declines ? " (declined)" : "")).join(", ");
      result.broken.push(`${who}${situation.crash ? ", crash" : ""}: ${finding}`);
    }
  }
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { situations: n, orderings, complete, broken } = await attack();
  for (const line of broken) console.log(line);
  console.log(`${broken.length} of ${n} situations break our answer. ${orderings.toLocaleString("en")} orderings${complete ? ", all of them" : ", not all of them"}.`);
  process.exitCode = broken.length ? 1 : 0;
}
