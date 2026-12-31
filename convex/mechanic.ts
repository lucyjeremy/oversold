"use node";

/**
 * The mechanic. A Mastra agent rewrites a checkout that failed, and the examiner marks the rewrite in
 * a new Daytona sandbox. The agent never decides whether it succeeded. If the new code fails too, it
 * gets the exact ordering that broke it and tries again, up to three times.
 *
 * One call of `attempt` is one try. The loop around it is `mend` in repairs.ts, a Convex workflow, so
 * a repair survives a stopped server as well.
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
import type { Attempt } from "./lib/validators";

const Job = z.object({ code: z.string(), problem: z.string(), slip: z.string() });
const Draft = z.object({ code: z.string(), note: z.string().nullable(), cutOff: z.boolean() });
const Verdict = z.object({ holds: z.boolean() });

/** Marks the original (n = 0) or makes one try. True means that there is nothing left to do. */
export const attempt = internalAction({
  args: { repairId: v.id("repairs"), n: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { repairId, n }): Promise<boolean> => {
    const repair = await ctx.runMutation(internal.repairs.begin, { repairId });
    if (!repair) return true;
    // The server may have stopped after this try was marked. Then it must not be made twice.
    const before = repair.attempts[n];
    if (before) return before.report?.passed ?? false;

    let waitingFor = "The sandbox";
    const save = (version: Attempt) => ctx.runMutation(internal.repairs.addAttempt, { repairId, n, attempt: version });
    const mark = async (code: string, note: string | null) => {
      waitingFor = "The sandbox";
      const answer = await examine(code);
      await save({ code, note, ...answer });
      return "report" in answer && answer.report.passed;
    };

    const writeStep = createStep({
      id: "write",
      inputSchema: Job,
      outputSchema: Draft,
      execute: async ({ inputData: { code, problem, slip }, mastra }) => {
        waitingFor = "The AI";
        const again = slip && `\n\nYour last answer could not be run, so start from the code above again. The problem was: ${slip}`;
        try {
          const written = await ask(
            mastra.getAgent("mechanic"),
            `The checkout:\n\n\`\`\`js\n${code}\n\`\`\`\n\nWhat the examiner found:\n\n${problem}${again}`,
          );
          return { ...written, cutOff: false };
        } catch (error) {
          if (error instanceof CutOff) return { code: "", note: null, cutOff: true };
          throw error;
        }
      },
    });
    const examineStep = createStep({
      id: "examine",
      inputSchema: Draft,
      outputSchema: Verdict,
      execute: async ({ inputData: { code, note, cutOff } }) => {
        if (cutOff) {
          await save({ code, note, error: "This answer was cut off before the end. Write a shorter one." });
          return { holds: false };
        }
        await ctx.runMutation(internal.repairs.setStage, { repairId, stage: "testing" });
        return { holds: await mark(code, note) };
      },
    });
    const oneTry = createWorkflow({ id: "one-try", inputSchema: Job, outputSchema: Verdict })
      .then(writeStep).then(examineStep).commit();

    try {
      if (n === 0) return await mark(repair.source, null);
      const mastra = new Mastra({ agents: agents(), workflows: { oneTry } });
      const run = await mastra.getWorkflow("oneTry").createRun();
      const result = await run.start({ inputData: jobFor(repair.source, repair.attempts) });
      if (result.status !== "success") throw result.status === "failed" ? result.error : new Error(result.status);
      return result.result.holds;
    } catch (error) {
      console.error("repair try failed", error);
      const why = waitingFor === "The AI" ? "It runs on a free quota and may be busy." : "Nothing is wrong with your code.";
      await ctx.runMutation(internal.repairs.setTrouble, { repairId, error: `${waitingFor} did not answer. ${why} Try again in a few minutes.` });
      throw error;
    }
  },
});

/** One exam in a sandbox of its own, with a second chance if the sandbox dies. */
async function examine(code: string): Promise<Answer> {
  for (let chance = 1; ; chance++) {
    let room: Awaited<ReturnType<typeof openExamRoom>> | undefined;
    try {
      room = await openExamRoom(env.DAYTONA_API_KEY);
      return await room.examine(code);
    } catch (error) {
      if (chance === 2) throw error;
    } finally {
      await room?.close().catch(() => {});
    }
  }
}

/** The agent works on the last version that could be run, with what the examiner found in it. */
function jobFor(source: string, attempts: Attempt[]) {
  const ran = attempts.filter((a) => a.report).at(-1);
  const last = attempts.at(-1);
  return {
    code: ran?.code ?? source,
    problem: ran?.report ? describeFailure(ran.report) : attempts[0]?.error ?? "",
    slip: attempts.length > 1 ? last?.error ?? "" : "",
  };
}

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
