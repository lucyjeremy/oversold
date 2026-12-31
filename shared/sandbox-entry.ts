/** Runs inside the Daytona sandbox: node program.cjs <checkout file>. Bundled by scripts/generate.mjs. */
import { readFileSync } from "node:fs";
import { compile } from "./compile";
import { runExam } from "./engine";

const MARK = "OVERSOLD_REPORT ";
const write = process.stdout.write.bind(process.stdout);
for (const name of ["log", "info", "warn", "error", "debug"] as const) console[name] = () => {};

async function main() {
  try {
    const report = await runExam(compile(readFileSync(process.argv[2], "utf8")));
    write(`${MARK}${JSON.stringify({ report })}\n`);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    write(`${MARK}${JSON.stringify({ error: text.slice(0, 200) })}\n`);
  }
}
void main();
