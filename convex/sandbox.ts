"use node";

import { Daytona } from "@daytona/sdk";
import { v } from "convex/values";
import { SANDBOX_PROGRAM } from "../shared/sandboxProgram.generated";
import type { Report } from "../shared/types";
import { internal } from "./_generated/api";
import { env, internalAction } from "./_generated/server";

const MARK = "OVERSOLD_REPORT ";
const MAX_OUTPUT = 200_000;
const RUN_SECONDS = 45;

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
      sandbox = await daytona.v0.create(
        {
          language: "javascript",
          networkBlockAll: true,
          ephemeral: true,
          autoStopInterval: 2,
          ttlMinutes: 5,
          labels: { app: "oversold" },
        },
        { timeout: 60 },
      );
      await sandbox.fs.uploadFile(Buffer.from(SANDBOX_PROGRAM), "program.cjs");
      await sandbox.fs.uploadFile(Buffer.from(exam.source), "checkout.js");
      const { result, exitCode } = await sandbox.process.executeCommand(
        "node --max-old-space-size=256 program.cjs checkout.js", undefined, undefined, RUN_SECONDS,
      );
      const line = result.slice(0, MAX_OUTPUT).split("\n").find((l) => l.startsWith(MARK));
      if (!line) {
        await fail(exitCode === 0 ? "The checkout ended the exam early." : "The checkout ran too long or crashed. Look for a loop with no await in it.");
        return null;
      }
      const answer = JSON.parse(line.slice(MARK.length)) as { report?: Report; error?: string };
      if (answer.report) {
        // `finish` checks every field again, because this text came from beside untrusted code.
        await ctx.runMutation(internal.exams.finish, { examId, report: answer.report });
      } else {
        await fail(`Your code could not start: ${String(answer.error).slice(0, 200)}`);
      }
    } catch (error) {
      console.error("sandbox exam failed", error);
      await fail("The sandbox did not answer. Try again in a minute.");
    } finally {
      // It stops when idle and has a five-minute lifetime, so a failed delete cleans itself up.
      await sandbox?.delete().catch((error: unknown) => console.warn("sandbox delete failed", error));
    }
    return null;
  },
});
