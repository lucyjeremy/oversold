/**
 * Pull the plug. Ana buys a seat in this database in two ways at once, and the visitor picks the
 * moment at which both servers stop.
 *
 * Plain: one action that checks the seat, charges the card and saves the sale. Convex runs a
 * scheduled action at most once, so after the stop it stays dead, and Ana's second try starts over.
 * Durable: a Convex workflow that holds the seat first. The hold keeps Ben out, the workflow carries
 * on after the stop, and the payment key prevents a second charge.
 *
 * The stop is an error that we throw at that moment. The seat is real data. The card is not real.
 * The page shows plainPurchase and durablePurchase as they stand here.
 */
import { cleanup, defineWorkflow, start, vResultValidator, vWorkflowId } from "@convex-dev/workflow";
import { ConvexError, v } from "convex/values";
import { act, anaLost, newLane, PLUG_KEY, STOPS, type What } from "../shared/plug";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx } from "./_generated/server";
import { take } from "./lib/limits";
import { lane, plugStep } from "./lib/validators";

const BEAT = 550;
/** Inline: in the transaction of the workflow itself, without a trip through its queue. */
const HERE = { inline: true };
const RETRY = { retry: { maxAttempts: 4, initialBackoffMs: 300, base: 2 } };

/** Checks, charges, saves, answers. `pause` is where the plug can be pulled. */
export const plainPurchase = internalAction({
  args: { plugId: v.id("plugs"), stop: v.number() },
  returns: v.null(),
  handler: async (ctx, { plugId, stop }) => {
    const run = (what: What) => ctx.runMutation(internal.plug.step, { plugId, what });
    if (!(await run("check"))) {
      await run("refuse");
      return null;
    }
    await pause(ctx, plugId, stop === 1);
    await run("charge");
    await pause(ctx, plugId, stop === 2);
    await run("save");
    await pause(ctx, plugId, stop === 3);
    await run("tell");
    return null;
  },
});

/** Holds, charges, saves, answers. The two actions are where the plug can be pulled. */
export const durablePurchase = defineWorkflow(components.workflow, {
  args: { plugId: v.id("plugs"), stop: v.number() },
}).handler(async (flow, { plugId, stop }): Promise<void> => {
  const run = (what: What) => flow.runMutation(internal.plug.step, { plugId, what }, HERE);
  if (!(await run("hold"))) {
    await run("refuse");
    return;
  }
  try {
    await flow.runAction(internal.plug.charge, { plugId, stop }, RETRY);
  } catch {
    // The payment never worked. Nobody may be left holding the seat.
    await run("release");
    return;
  }
  await run("save");
  await flow.runAction(internal.plug.tell, { plugId, stop }, RETRY);
});

export const pull = mutation({
  args: { stop: v.number() },
  returns: v.object({ plain: v.id("plugs"), durable: v.id("plugs") }),
  handler: async (ctx, { stop }) => {
    if (!STOPS.some((s) => s.at === stop)) throw new ConvexError("There is no such moment.");
    await take(ctx, "plug");
    const { lane } = act(newLane(), "press");
    const plain = await ctx.db.insert("plugs", { side: "plain", stop, lane });
    const durable = await ctx.db.insert("plugs", { side: "durable", stop, lane });
    await ctx.scheduler.runAfter(0, internal.plug.plainPurchase, { plugId: plain, stop });
    await begin(ctx, durable, stop);
    return { plain, durable };
  },
});

const begin = (ctx: Parameters<typeof start>[0], plugId: Id<"plugs">, stop: number) =>
  start(ctx, internal.plug.durablePurchase, { plugId, stop }, { onComplete: internal.plug.afterDurable, context: null });

/** One step of either purchase, in one transaction. False means that the seat was not to be had. */
export const step = internalMutation({
  args: { plugId: v.id("plugs"), what: plugStep, key: v.optional(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, { plugId, what, key }) => {
    const plug = await ctx.db.get("plugs", plugId);
    if (!plug) return false;
    const { lane, ok } = act(plug.lane, what, key);
    await ctx.db.patch("plugs", plugId, { lane });

    // Ben and Ana go on with their lives, whatever the server does.
    const later = (ms: number, then: "ben" | "back") => ctx.scheduler.runAfter(ms, internal.plug.step, { plugId, what: then });
    if (plug.side === "plain" && what === "stop") await later(2 * BEAT, "ben");
    if (plug.side === "plain" && what === "ben") await later(2 * BEAT, "back");
    if (plug.side === "durable" && what === "hold" && ok) await later(5 * BEAT, "ben");
    // Ana's second try is a new run of the same code. Nobody pulls the plug this time.
    if (what === "back") await ctx.scheduler.runAfter(BEAT, internal.plug.plainPurchase, { plugId, stop: 0 });

    if (plug.side === "plain" && lane.over) {
      const totals = await ctx.db.query("plugTotals").first();
      const lost = anaLost(lane) ? 1 : 0;
      if (totals) await ctx.db.patch("plugTotals", totals._id, { pulled: totals.pulled + 1, lost: totals.lost + lost });
      else await ctx.db.insert("plugTotals", { pulled: 1, lost });
    }
    return ok;
  },
});

/** Waits a beat, so that people can follow. If the plug is pulled here, this server is gone. */
async function pause(ctx: ActionCtx, plugId: Id<"plugs">, pulled: boolean) {
  await new Promise((resolve) => setTimeout(resolve, BEAT));
  if (!pulled) return;
  await ctx.runMutation(internal.plug.step, { plugId, what: "stop" });
  throw new Error("The visitor pulled the plug.");
}

const durableStep = { args: { plugId: v.id("plugs"), stop: v.number() }, returns: v.null() };

/** The workflow's payment. A stop of 0 is the test for a payment provider that never answers. */
export const charge = internalAction({
  ...durableStep,
  handler: async (ctx, { plugId, stop }) => {
    if (stop === 0) throw new Error("The payment provider does not answer.");
    const again = await isSecondTry(ctx, plugId, stop === 1 || stop === 2);
    await pause(ctx, plugId, stop === 1 && !again);
    await ctx.runMutation(internal.plug.step, { plugId, what: "charge", key: PLUG_KEY });
    if (stop === 2) await pause(ctx, plugId, !again);
    return null;
  },
});

/** The workflow's answer to Ana. */
export const tell = internalAction({
  ...durableStep,
  handler: async (ctx, { plugId, stop }) => {
    const again = await isSecondTry(ctx, plugId, stop === 3);
    await pause(ctx, plugId, stop === 3 && !again);
    await ctx.runMutation(internal.plug.step, { plugId, what: "tell" });
    return null;
  },
});

async function isSecondTry(ctx: ActionCtx, plugId: Id<"plugs">, stopsHere: boolean) {
  if (!stopsHere || !(await ctx.runQuery(internal.plug.hasStopped, { plugId }))) return false;
  await ctx.runMutation(internal.plug.step, { plugId, what: "resume" });
  return true;
}

export const hasStopped = internalQuery({
  args: { plugId: v.id("plugs") },
  returns: v.boolean(),
  handler: async (ctx, { plugId }) => (await ctx.db.get("plugs", plugId))?.lane.stopped ?? false,
});

export const afterDurable = internalMutation({
  args: { workflowId: vWorkflowId, result: vResultValidator, context: v.null() },
  returns: v.null(),
  handler: async (ctx, { workflowId, result }) => {
    if (result.kind === "failed") console.error("durable purchase failed", workflowId, result.error);
    await cleanup(ctx, components.workflow, workflowId);
    return null;
  },
});

/** For the test: a purchase whose payment never works. */
export const beginWithoutPayments = internalMutation({
  args: {},
  returns: v.id("plugs"),
  handler: async (ctx) => {
    const plugId = await ctx.db.insert("plugs", { side: "durable", stop: 0, lane: newLane() });
    await begin(ctx, plugId, 0);
    return plugId;
  },
});

export const watch = query({
  args: { plain: v.id("plugs"), durable: v.id("plugs") },
  returns: v.union(v.object({ plain: lane, durable: lane }), v.null()),
  handler: async (ctx, args) => {
    const plain = await ctx.db.get("plugs", args.plain);
    const durable = await ctx.db.get("plugs", args.durable);
    return plain && durable ? { plain: plain.lane, durable: durable.lane } : null;
  },
});

export const totals = query({
  args: {},
  returns: v.object({ pulled: v.number(), lost: v.number() }),
  handler: async (ctx) => {
    const row = await ctx.db.query("plugTotals").first();
    return { pulled: row?.pulled ?? 0, lost: row?.lost ?? 0 };
  },
});

export const removeOld = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("plugs")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - 60 * 60 * 1000))
      .take(200);
    for (const plug of old) await ctx.db.delete("plugs", plug._id);
    if (old.length === 200) await ctx.scheduler.runAfter(0, internal.plug.removeOld, {});
    return null;
  },
});
