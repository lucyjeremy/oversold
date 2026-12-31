"use node";

import { Daytona, type DaytonaV2Client } from "@daytona/sdk";
import { ImageNotFoundError } from "@daytona/sdk/v2";
import { v } from "convex/values";
import { SANDBOX_PROGRAM } from "../shared/sandboxProgram.generated";
import type { Report } from "../shared/types";
import { internal } from "./_generated/api";
import { env, internalAction } from "./_generated/server";

const MARK = "OVERSOLD_REPORT ";
const MAX_OUTPUT = 200_000;
const RUN_SECONDS = 20;
const IMAGE = "oversold-node";

/** No network, and gone after two minutes even if this action dies before it can delete it. */
async function openSandbox(daytona: DaytonaV2Client) {
  const create = () =>
    daytona.create(IMAGE, {
      networkPolicy: { blockAll: true },
      lifecyclePolicy: { timeoutSeconds: 120, onTimeout: "delete" },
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

/** Runs pasted code in a fresh Daytona sandbox: no network, one exam, then deleted. */
export const run = internalAction({
  args: { examId: v.id("exams") },
  returns: v.null(),
  handler: async (ctx, { examId }) => {
    const exam = await ctx.runMutation(internal.exams.begin, { examId });
    if (!exam) return null;
    const fail = (error: string) => ctx.runMutation(internal.exams.fail, { examId, error });

    const daytona = new Daytona({ apiKey: env.DAYTONA_API_KEY });
    let sandbox;
    try {
      sandbox = await openSandbox(daytona.v2);
      if (sandbox.state !== "started") await sandbox.wait();
      await sandbox.fs.writeText("/tmp/program.cjs", SANDBOX_PROGRAM);
      await sandbox.fs.writeText("/tmp/checkout.js", exam.source);
      const { stdout, exitCode } = await sandbox.exec(
        { argv: ["node", "--max-old-space-size=256", "/tmp/program.cjs", "/tmp/checkout.js"] },
        { executionTimeoutSeconds: RUN_SECONDS },
      );
      const line = stdout.slice(0, MAX_OUTPUT).split("\n").find((l) => l.startsWith(MARK));
      if (!line) {
        await fail(exitCode === 0 ? "The checkout ended the exam early." : "The checkout ran too long or crashed. Look for a loop with no await in it.");
        return null;
      }
      const answer = JSON.parse(line.slice(MARK.length)) as { report?: Report; error?: string };
      if (answer.report) {
        // `finish` checks every field again, because this text came from beside untrusted code.
        await ctx.runMutation(internal.exams.finish, { examId, report: answer.report });
      } else {
        await fail(`Your checkout could not be tested. ${String(answer.error).slice(0, 200)}`);
      }
    } catch (error) {
      console.error("sandbox exam failed", error);
      await fail("The sandbox did not answer. Try again in a minute.");
    } finally {
      // It has a two-minute lifetime, so a failed delete cleans itself up.
      await sandbox?.delete().catch((error: unknown) => console.warn("sandbox delete failed", error));
      await daytona.close();
    }
    return null;
  },
});
