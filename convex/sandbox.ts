"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction } from "./_generated/server";
import { openExamRoom } from "./lib/examRoom";
import { reportError } from "./lib/reportError";

/** Runs pasted code in a fresh Daytona sandbox: no network, one exam, then deleted. */
export const run = internalAction({
  args: { examId: v.id("exams") },
  returns: v.null(),
  handler: async (ctx, { examId }) => {
    const exam = await ctx.runMutation(internal.exams.begin, { examId });
    if (!exam) return null;
    let room;
    try {
      room = await openExamRoom(env.DAYTONA_API_KEY);
      const answer = await room.examine(exam.source);
      // `finish` checks the report again, because it was written beside untrusted code.
      if ("report" in answer) await ctx.runMutation(internal.exams.finish, { examId, report: answer.report });
      else await ctx.runMutation(internal.exams.fail, { examId, error: answer.error });
    } catch (error) {
      await reportError(error, "sandbox");
      await ctx.runMutation(internal.exams.fail, { examId, error: "The sandbox did not answer. Try again in a minute." });
    } finally {
      await room?.close();
    }
    return null;
  },
});
