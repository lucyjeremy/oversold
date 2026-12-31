"use node";

import { Daytona, type DaytonaV2Client } from "@daytona/sdk";
import { ImageNotFoundError } from "@daytona/sdk/v2";
import { SANDBOX_PROGRAM } from "../../shared/sandboxProgram.generated";
import type { Report } from "../../shared/types";

const MARK = "OVERSOLD_REPORT ";
const MAX_OUTPUT = 200_000;
const RUN_SECONDS = 30;
const IMAGE = "oversold-node";

export type Answer = { report: Report } | { error: string };

/** No network, and gone after `seconds` even if the action dies before it can delete it. */
async function openSandbox(daytona: DaytonaV2Client, seconds: number) {
  const create = () =>
    daytona.create(IMAGE, {
      networkPolicy: { blockAll: true },
      lifecyclePolicy: { timeoutSeconds: seconds, onTimeout: "delete" },
      labels: { app: "oversold" },
      waitSeconds: 60,
      createTimeoutSeconds: 60,
    });
  try {
    return await create();
  } catch (error) {
    if (!(error instanceof ImageNotFoundError)) throw error;
    // First exam on a new Daytona project: fetch plain Node once, then reuse it.
    await daytona.images.pull("node:22-slim", { name: IMAGE, timeoutSeconds: 90 });
    return await create();
  }
}

/** A fresh Daytona sandbox with the examiner in it. Always `close` it. */
export async function openExamRoom(apiKey: string | undefined, seconds = 120) {
  const daytona = new Daytona({ apiKey });
  const sandbox = await openSandbox(daytona.v2, seconds);
  if (sandbox.state !== "started") await sandbox.wait();
  await sandbox.fs.writeText("/tmp/program.cjs", SANDBOX_PROGRAM);

  return {
    async examine(source: string): Promise<Answer> {
      await sandbox.fs.writeText("/tmp/checkout.js", source);
      const { stdout, exitCode } = await sandbox.exec(
        { argv: ["node", "--max-old-space-size=256", "/tmp/program.cjs", "/tmp/checkout.js"] },
        { executionTimeoutSeconds: RUN_SECONDS },
      );
      const line = stdout.slice(0, MAX_OUTPUT).split("\n").find((l) => l.startsWith(MARK));
      if (!line) {
        return {
          error: exitCode === 0
            ? "The checkout ended the exam early."
            : "The checkout ran too long or crashed. Look for a loop with no await in it.",
        };
      }
      const answer = JSON.parse(line.slice(MARK.length)) as { report?: Report; error?: string };
      if (answer.report) return { report: answer.report };
      return { error: `Your checkout could not be tested. ${String(answer.error).slice(0, 200)}` };
    },
    async close() {
      // It has a limited lifetime, so a failed delete cleans itself up.
      await sandbox.delete().catch((error: unknown) => console.warn("sandbox delete failed", error));
      await daytona.close();
    },
  };
}
