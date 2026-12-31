/**
 * The shop you can't rob: the same seat, sold by a durable Convex workflow. The visitor pulls the plug
 * as often as they like. The hold keeps other buyers out, the workflow tries every broken step again,
 * and the payment key makes sure that no second try is a second charge.
 *
 * `purchase` is shown on the page as it stands here.
 */
import { cleanup, defineWorkflow, start, vResultValidator, vWorkflowId } from "@convex-dev/workflow";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx, type MutationCtx } from "./_generated/server";
import { take } from "./lib/limits";
import { cureLine, cureStep } from "./lib/validators";

const BEAT = 700;
/** After this many stops the plug needs a rest, and so does our free plan. */
export const MAX_STOPS = 8;
/** In the transaction of the workflow itself, without a trip through its queue. */
const HERE = { inline: true };
const TRY_AGAIN = { retry: { maxAttempts: 60, initialBackoffMs: 200, base: 1 } };

export const purchase = defineWorkflow(components.workflow, {
  args: { cureId: v.id("cures") },
}).handler(async (flow, { cureId }): Promise<void> => {
  await flow.runMutation(internal.cure.step, { cureId, what: "held" }, HERE);
  try {
    await flow.runAction(internal.cure.charge, { cureId }, TRY_AGAIN);
  } catch {
    // The payment never worked. Nobody may be left holding the seat.
    await flow.runMutation(internal.cure.step, { cureId, what: "given back" }, HERE);
    return;
  }
  await flow.runMutation(internal.cure.step, { cureId, what: "saved" }, HERE);
  await flow.runAction(internal.cure.tell, { cureId }, TRY_AGAIN);
});

export const open = mutation({
  args: {},
  returns: v.id("cures"),
  handler: async (ctx) => {
    await take(ctx, "game");
    return await begin(ctx, true);
  },
});

/** For the test: a payment provider that never answers. */
export const openForTest = internalMutation({
  args: { cardWorks: v.boolean() },
  returns: v.id("cures"),
  handler: (ctx, { cardWorks }) => begin(ctx, cardWorks),
});

async function begin(ctx: MutationCtx, cardWorks: boolean) {
  const cureId = await ctx.db.insert("cures", { log: ["presses"], down: false, stops: 0, payments: [], owner: null, cardWorks });
  await start(ctx, internal.cure.purchase, { cureId }, { onComplete: internal.cure.done, context: null });
  return cureId;
}

/** The plug. It only counts when a server was running. */
export const pull = mutation({
  args: { cureId: v.id("cures") },
  returns: v.null(),
  handler: async (ctx, { cureId }) => {
    const cure = await ctx.db.get("cures", cureId);
    if (!cure || cure.down || cure.stops >= MAX_STOPS || cure.log.includes("told") || cure.log.includes("given back")) return null;
    await ctx.db.patch("cures", cureId, { down: true, stops: cure.stops + 1, log: [...cure.log, "stopped"] });
    return null;
  },
});

/** One step, in one transaction. False means that the plug is out, and this server is gone. */
export const step = internalMutation({
  args: { cureId: v.id("cures"), what: cureStep, key: v.optional(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, { cureId, what, key }) => {
    const cure = await ctx.db.get("cures", cureId);
    if (!cure) return false;
    if (what === "back") {
      if (cure.down) await ctx.db.patch("cures", cureId, { down: false, log: [...cure.log, "back"] });
      return cure.cardWorks;
    }
    if (cure.down && (what === "charged" || what === "told")) return false;
    const paid = key !== undefined && cure.payments.includes(key);
    await ctx.db.patch("cures", cureId, {
      log: [...cure.log, paid ? "same payment" : what],
      payments: what === "charged" && key && !paid ? [...cure.payments, key] : what === "given back" ? [] : cure.payments,
      owner: what === "given back" ? null : "you",
    });
    return true;
  },
});

/** Waits a beat, so that people can aim, and then does one step. Throws when the plug was pulled. */
async function run(ctx: ActionCtx, cureId: Id<"cures">, what: "charged" | "told", key?: string) {
  if (!(await ctx.runMutation(internal.cure.step, { cureId, what: "back" }))) throw new Error("The payment provider does not answer.");
  await new Promise((resolve) => setTimeout(resolve, BEAT));
  if (!(await ctx.runMutation(internal.cure.step, { cureId, what, key }))) throw new Error("The visitor pulled the plug.");
}

const attempt = { args: { cureId: v.id("cures") }, returns: v.null() };

export const charge = internalAction({
  ...attempt,
  handler: async (ctx, { cureId }) => {
    await run(ctx, cureId, "charged", "your-first-click");
    // Paid, but the workflow does not know it yet. A stop here is the one that loses the money elsewhere.
    await new Promise((resolve) => setTimeout(resolve, BEAT));
    if (!(await ctx.runQuery(internal.cure.isUp, { cureId }))) throw new Error("The visitor pulled the plug.");
    return null;
  },
});

export const tell = internalAction({
  ...attempt,
  handler: async (ctx, { cureId }) => {
    await run(ctx, cureId, "told");
    return null;
  },
});

export const isUp = internalQuery({
  args: { cureId: v.id("cures") },
  returns: v.boolean(),
  handler: async (ctx, { cureId }) => (await ctx.db.get("cures", cureId))?.down === false,
});

export const done = internalMutation({
  args: { workflowId: vWorkflowId, result: vResultValidator, context: v.null() },
  returns: v.null(),
  handler: async (ctx, { workflowId, result }) => {
    if (result.kind === "failed") console.error("purchase failed", workflowId, result.error);
    await cleanup(ctx, components.workflow, workflowId);
    return null;
  },
});

export const watch = query({
  args: { cureId: v.id("cures") },
  returns: v.union(v.object({ log: v.array(cureLine), stops: v.number(), payments: v.number(), owner: v.union(v.literal("you"), v.null()) }), v.null()),
  handler: async (ctx, { cureId }) => {
    const cure = await ctx.db.get("cures", cureId);
    return cure && { log: cure.log, stops: cure.stops, payments: cure.payments.length, owner: cure.owner };
  },
});

export const removeOld = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("cures")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - 60 * 60 * 1000))
      .take(200);
    for (const cure of old) await ctx.db.delete("cures", cure._id);
    if (old.length === 200) await ctx.scheduler.runAfter(0, internal.cure.removeOld, {});
    return null;
  },
});
