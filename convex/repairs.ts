import { cleanup, defineWorkflow, start as startWorkflow, vResultValidator, vWorkflowId } from "@convex-dev/workflow";
import { ConvexError, v } from "convex/values";
import evidence from "../evidence/ai-checkouts.json";
import { MAX_SOURCE } from "../shared/compile";
import { ENGINE_VERSION } from "../shared/engine";
import { isSample, sampleSource } from "../shared/samples";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { env, internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { newSlug } from "./exams";
import { addsUp } from "./lib/judge";
import { take } from "./lib/limits";
import { attempt, repairStage, repairStatus } from "./lib/validators";

export const MAX_TRIES = 3;
const DAY = 24 * 60 * 60 * 1000;

export const mechanicIsOn = () => Boolean(env.AI_API_KEY && env.AI_MODEL && env.DAYTONA_API_KEY);

/**
 * One repair, as a durable workflow: the original is marked, then the agent tries up to three times.
 * Every finished try is remembered, so after a stopped server the repair goes on with the next one.
 */
export const mend = defineWorkflow(components.workflow, {
  args: { repairId: v.id("repairs") },
}).handler(async (flow, { repairId }): Promise<void> => {
  for (let n = 0; n <= MAX_TRIES; n++) {
    const done = await flow.runAction(
      internal.mechanic.attempt, { repairId, n }, { retry: { maxAttempts: 2, initialBackoffMs: 5000, base: 2 } },
    );
    if (done) break;
  }
  await flow.runMutation(internal.repairs.finish, { repairId }, { inline: true });
});

export const afterMend = internalMutation({
  args: { workflowId: vWorkflowId, result: vResultValidator, context: v.object({ repairId: v.id("repairs") }) },
  returns: v.null(),
  handler: async (ctx, { workflowId, result, context }) => {
    if (result.kind !== "success") {
      const repair = await ctx.db.get("repairs", context.repairId);
      await stop(ctx, context.repairId, repair?.error ?? "The repair stopped. Try again in a few minutes.");
    }
    await cleanup(ctx, components.workflow, workflowId);
    return null;
  },
});

/** The code behind a tab or a tile. It is looked up here, never taken from the visitor. */
const known = (id: string) => (isSample(id) ? sampleSource(id) : evidence.answers.find((a) => a.id === id)?.code);

/**
 * A repair of one of our samples or of the fifteen is shared for two weeks if it worked, because the
 * free AI has a daily limit.
 */
export const start = mutation({
  args: { source: v.string(), sampleId: v.optional(v.string()), again: v.optional(v.boolean()) },
  returns: v.string(),
  handler: (ctx, args) => open(ctx, args),
});

async function open(ctx: MutationCtx, { source, sampleId, again }: { source: string; sampleId?: string; again?: boolean }) {
  if (!mechanicIsOn()) throw new ConvexError("The mechanic is not in today.");
  const ours = sampleId === undefined ? undefined : known(sampleId);
  const sample = ours === undefined ? null : sampleId!;
  const code = ours ?? source;
  if (!code.trim()) throw new ConvexError("Paste a checkout first.");
  if (code.length > MAX_SOURCE) throw new ConvexError(`Keep it under ${MAX_SOURCE} characters.`);

  if (sample && !again) {
    const latest = await ctx.db
      .query("repairs")
      .withIndex("by_sampleId", (q) => q.eq("sampleId", sample).gt("_creationTime", Date.now() - 14 * DAY))
      .order("desc")
      .take(20);
    const usable = latest.filter((r) => r.engine === ENGINE_VERSION && r.source === code);
    const fixed = usable.find((r) => r.status === "done" && r.attempts.at(-1)?.report?.passed);
    const busy = usable.find((r) => r.status === "waiting" || r.status === "running");
    // One that stayed broken is shared for an hour, so that a crowd doesn't use up the free AI.
    const broken = usable.find((r) => r.status === "done" && r._creationTime > Date.now() - DAY / 24);
    const shared = fixed ?? busy ?? broken;
    if (shared) return shared.slug;
  }
  await take(ctx, "ai", MAX_TRIES);
  const slug = newSlug();
  const repairId = await ctx.db.insert("repairs", {
    slug, sampleId: sample, source: code, engine: ENGINE_VERSION, status: "waiting", stage: "testing", attempts: [],
  });
  await startWorkflow(ctx, internal.repairs.mend, { repairId }, { onComplete: internal.repairs.afterMend, context: { repairId } });
  await ctx.scheduler.runAfter(12 * 60 * 1000, internal.repairs.fail, { repairId, error: "The repair took too long and was stopped." });
  return slug;
}

export const takeForFit = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!mechanicIsOn()) throw new ConvexError("The AI is not connected on this deployment.");
    await take(ctx, "ai", 1);
    return null;
  },
});

/** What a try needs to know. Null once the repair is over, so that a late try stops by itself. */
export const begin = internalMutation({
  args: { repairId: v.id("repairs") },
  returns: v.union(v.object({ source: v.string(), attempts: v.array(attempt) }), v.null()),
  handler: async (ctx, { repairId }) => {
    const repair = await ctx.db.get("repairs", repairId);
    if (repair?.status !== "waiting" && repair?.status !== "running") return null;
    if (repair.status === "waiting") await ctx.db.patch("repairs", repairId, { status: "running" });
    return { source: repair.source, attempts: repair.attempts };
  },
});

/** Kept for the visitor in case the workflow gives up. A second chance that works clears it. */
export const setTrouble = internalMutation({
  args: { repairId: v.id("repairs"), error: v.string() },
  returns: v.null(),
  handler: async (ctx, { repairId, error }) => {
    if ((await ctx.db.get("repairs", repairId))?.status === "running") await ctx.db.patch("repairs", repairId, { error });
    return null;
  },
});

export const setStage = internalMutation({
  args: { repairId: v.id("repairs"), stage: repairStage },
  returns: v.null(),
  handler: async (ctx, { repairId, stage }) => {
    if ((await ctx.db.get("repairs", repairId))?.status === "running") await ctx.db.patch("repairs", repairId, { stage });
    return null;
  },
});

export const addAttempt = internalMutation({
  args: { repairId: v.id("repairs"), n: v.number(), attempt },
  returns: v.null(),
  handler: async (ctx, { repairId, n, attempt }) => {
    const repair = await ctx.db.get("repairs", repairId);
    if (repair?.status !== "running" || repair.attempts.length !== n) return null;
    if (attempt.report && !addsUp(attempt.report)) throw new Error("The report contradicts itself.");
    const kept = { ...attempt, code: attempt.code.slice(0, MAX_SOURCE * 2) };
    await ctx.db.patch("repairs", repairId, { attempts: [...repair.attempts, kept], stage: "writing", error: undefined });
    return null;
  },
});

export const finish = internalMutation({
  args: { repairId: v.id("repairs") },
  returns: v.null(),
  handler: async (ctx, { repairId }) => {
    if ((await ctx.db.get("repairs", repairId))?.status === "running") {
      await ctx.db.patch("repairs", repairId, { status: "done", finishedAt: Date.now() });
    }
    return null;
  },
});

export const fail = internalMutation({
  args: { repairId: v.id("repairs"), error: v.string() },
  returns: v.null(),
  handler: async (ctx, { repairId, error }) => {
    await stop(ctx, repairId, error);
    return null;
  },
});

async function stop(ctx: MutationCtx, repairId: Id<"repairs">, error: string) {
  const repair = await ctx.db.get("repairs", repairId);
  if (repair?.status !== "running" && repair?.status !== "waiting") return;
  await ctx.db.patch("repairs", repairId, { status: "failed", error, finishedAt: Date.now() });
}

export const get = query({
  args: { slug: v.string() },
  returns: v.union(
    v.object({
      slug: v.string(), source: v.string(), sampleId: v.union(v.string(), v.null()), status: repairStatus, stage: repairStage,
      error: v.optional(v.string()), attempts: v.array(attempt), maxTries: v.number(), createdAt: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx, { slug }) => {
    const repair = await ctx.db.query("repairs").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
    if (!repair) return null;
    const { source, sampleId, status, stage, error, attempts } = repair;
    return { slug, source, sampleId, status, stage, error, attempts, maxTries: MAX_TRIES, createdAt: repair._creationTime };
  },
});

export const tidy = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const waiting = await ctx.db.query("repairs").withIndex("by_status_and_finishedAt", (q) => q.eq("status", "waiting")).take(50);
    for (const repair of waiting) {
      if (repair._creationTime < Date.now() - 10 * 60 * 1000) await stop(ctx, repair._id, "The repair never started. Try again.");
    }
    for (const status of ["done", "failed"] as const) {
      const old = await ctx.db
        .query("repairs")
        .withIndex("by_status_and_finishedAt", (q) => q.eq("status", status).lt("finishedAt", Date.now() - 30 * DAY))
        .take(20);
      for (const repair of old) await ctx.db.delete("repairs", repair._id);
    }
    return null;
  },
});

/**
 * We run this after a deploy: `npx convex run repairs:warm '{"ids": ["stack-small-plain"]}'`.
 * It prepares shared repairs one at a time, so that a visitor finds one that is ready. `inHours` waits
 * until the free AI has a new day.
 */
export const warm = internalMutation({
  args: { ids: v.array(v.string()), inHours: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { ids, inHours = 0 }) => {
    for (const [i, id] of ids.entries()) {
      if (known(id) !== undefined) await ctx.scheduler.runAfter(inHours * 60 * 60 * 1000 + i * 80_000, internal.repairs.prepare, { sampleId: id });
    }
    return null;
  },
});

export const prepare = internalMutation({
  args: { sampleId: v.string() },
  returns: v.null(),
  handler: async (ctx, { sampleId }) => {
    await open(ctx, { source: "", sampleId });
    return null;
  },
});
