"use node";

/**
 * The mechanic. A Mastra agent rewrites a checkout that failed, and the examiner marks the rewrite
 * in a Daytona sandbox. The agent never decides whether it succeeded. If the new code fails too, it
 * gets the exact ordering that broke it and tries again, up to three times.
 */
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Mastra } from "@mastra/core";
import { Agent } from "@mastra/core/agent";
import { createStep, createWorkflow } from "@mastra/core/workflows";
import { v } from "convex/values";
import { z } from "zod";
import { MAX_SOURCE } from "../shared/compile";
import { describeFailure, FIT_INSTRUCTIONS, fitsTheTest, readAnswer, readsBuyerAsObject, REPAIR_INSTRUCTIONS } from "../shared/mechanic";
import { internal } from "./_generated/api";
import { env, action, internalAction } from "./_generated/server";
import { openExamRoom, type Answer } from "./lib/examRoom";
import { MAX_TRIES } from "./repairs";

/** `code` is the last version that could be run, and `problem` is what the examiner found in it. */
const Work = z.object({ code: z.string(), problem: z.string(), slip: z.string(), tries: z.number(), done: z.boolean() });

export const repair = internalAction({
  args: { repairId: v.id("repairs") },
  returns: v.null(),
  handler: async (ctx, { repairId }) => {
    const job = await ctx.runMutation(internal.repairs.begin, { repairId });
    if (!job) return null;
    let room: Awaited<ReturnType<typeof openExamRoom>> | undefined;
    let waitingFor = "The sandbox";
    try {
      const examine = async (code: string): Promise<Answer> => {
        waitingFor = "The sandbox";
        for (let attempt = 1; ; attempt++) {
          try {
            room ??= await openExamRoom(env.DAYTONA_API_KEY, 420);
            return await room.examine(code);
          } catch (error) {
            await room?.close().catch(() => {});
            room = undefined;
            if (attempt === 2) throw error;
          }
        }
      };
      const mark = async (code: string, note: string | null) => {
        const answer = await examine(code).catch(async (error: unknown) => {
          const unmarked = { code, note, error: "The sandbox stopped before this version was marked." };
          await ctx.runMutation(internal.repairs.addAttempt, { repairId, attempt: unmarked });
          throw error;
        });
        await ctx.runMutation(internal.repairs.addAttempt, { repairId, attempt: { code, note, ...answer } });
        return answer;
      };

      const tryOnce = createStep({
        id: "rewrite-and-examine",
        inputSchema: Work,
        outputSchema: Work,
        execute: async ({ inputData: work, mastra }) => {
          waitingFor = "The AI";
          const slip = work.slip && `\n\nYour last answer could not be run, so start from the code above again. The problem was: ${work.slip}`;
          const written = await ask(
            mastra.getAgent("mechanic"), `The checkout:\n\n\`\`\`js\n${work.code}\n\`\`\`\n\nWhat the examiner found:\n\n${work.problem}${slip}`,
          ).catch((error: unknown) => {
            if (error instanceof CutOff) return null;
            throw error;
          });
          if (!written) {
            const error = "This answer was cut off before the end.";
            await ctx.runMutation(internal.repairs.addAttempt, { repairId, attempt: { code: "", note: null, error } });
            return { ...work, slip: `${error} Write a shorter one.`, tries: work.tries + 1 };
          }
          const { code, note } = written;
          await ctx.runMutation(internal.repairs.setStage, { repairId, stage: "testing" });
          const answer = await mark(code, note);
          const tries = work.tries + 1;
          if ("error" in answer) return { ...work, slip: answer.error, tries };
          return { code, problem: describeFailure(answer.report), slip: "", tries, done: answer.report.passed };
        },
      });
      const untilItHolds = createWorkflow({ id: "repair-until-it-holds", inputSchema: Work, outputSchema: Work })
        .dountil(tryOnce, async ({ inputData }) => inputData.done || inputData.tries >= MAX_TRIES)
        .commit();

      const original = await mark(job.source, null);
      if ("error" in original || !original.report.passed) {
        const problem = "error" in original ? original.error : describeFailure(original.report);
        const mastra = new Mastra({ agents: agents(), workflows: { untilItHolds } });
        const run = await mastra.getWorkflow("untilItHolds").createRun();
        const result = await run.start({ inputData: { code: job.source, problem, slip: "", tries: 0, done: false } });
        if (result.status !== "success") throw result.status === "failed" ? result.error : new Error(result.status);
      }
      await ctx.runMutation(internal.repairs.finish, { repairId });
    } catch (error) {
      console.error("repair failed", error);
      const why = waitingFor === "The AI" ? "It runs on a free quota and may be busy." : "Nothing is wrong with your code.";
      await ctx.runMutation(internal.repairs.fail, { repairId, error: `${waitingFor} did not answer. ${why} Try again in a few minutes.` });
    } finally {
      await room?.close();
    }
    return null;
  },
});

function agent(id: string, instructions: string) {
  const provider = createOpenAICompatible({
    name: "ai",
    baseURL: env.AI_BASE_URL ?? "https://api.groq.com/openai/v1",
    apiKey: env.AI_API_KEY,
  });
  return new Agent({ id, name: id, instructions, model: provider.chatModel(env.AI_MODEL ?? "") });
}

/** Both agents, registered with Mastra. Built per run, because the key and the model can change. */
const agents = () => ({ mechanic: agent("mechanic", REPAIR_INSTRUCTIONS), fitter: agent("fitter", FIT_INSTRUCTIONS) });

class CutOff extends Error {}

async function ask(who: Agent, prompt: string) {
  const { text, finishReason } = await who.generate(prompt, {
    maxSteps: 1,
    modelSettings: { maxOutputTokens: 4000, temperature: 0.2, maxRetries: 3 },
    abortSignal: AbortSignal.timeout(90_000),
  });
  // A cut-off answer is not an answer. Marking it would blame the AI for our time limit.
  if (finishReason === "length") throw new CutOff("The AI's answer was cut off before the end.");
  if (!text.trim() || (finishReason as string) === "aborted") {
    throw new Error(`The AI gave no complete answer (${finishReason}).`);
  }
  return readAnswer(text);
}

/** Rewrites any checkout to fit the exam's small interface. The visitor sees the result before it is tested. */
export const fit = action({
  args: { source: v.string() },
  returns: v.union(v.object({ code: v.string(), note: v.union(v.string(), v.null()) }), v.object({ error: v.string() })),
  handler: async (ctx, { source }): Promise<{ code: string; note: string | null } | { error: string }> => {
    if (source.length > MAX_SOURCE) return { error: `Keep it under ${MAX_SOURCE} characters.` };
    await ctx.runMutation(internal.repairs.takeForFit, {});
    try {
      const fitter = new Mastra({ agents: agents() }).getAgent("fitter");
      const code = `The code:\n\n\`\`\`\n${source}\n\`\`\``;
      let answer = await ask(fitter, code);
      if (readsBuyerAsObject(answer.code)) {
        await ctx.runMutation(internal.repairs.takeForFit, {});
        answer = await ask(fitter, `${code}\n\nYour last answer read a property of buyer. Here buyer is a string, the buyer itself. Answer again without that.`);
      }
      if (!fitsTheTest(answer.code)) return { error: "The AI found no checkout in this. Paste the code that takes the payment and saves the sale." };
      return answer;
    } catch (error) {
      console.error("fit failed", error);
      return { error: "The AI did not answer. Try again in a minute, or copy the prompt and use your own agent." };
    }
  },
});
