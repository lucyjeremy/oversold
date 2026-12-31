/**
 * Pull the plug. Ana buys a seat in this database in two ways at once, and the visitor picks the
 * moment at which both servers stop.
 *
 * Plain: one action that charges the card and then saves the sale, the order that two of the fifteen
 * AI checkouts use. Convex runs a scheduled action at most once, so after the stop it stays dead.
 * Durable: the same steps as a Convex workflow, which holds the seat first. It remembers which steps
 * are done and tries the broken one again, and the payment key stops a second charge.
 *
 * The stop is an error that we throw at that moment. The seat is real data. The card is not real.
 */
import { cleanup, defineWorkflow, start, vResultValidator, vWorkflowId } from "@convex-dev/workflow";
import { ConvexError, v } from "convex/values";
import { act, anaLost, newLane } from "../shared/plug";
import { components, internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { take } from "./lib/limits";
import { lane, plugStep } from "./lib/validators";

const BEAT = 550;
const beat = () => new Promise((resolve) => setTimeout(resolve, BEAT));
/** Runs in the transaction of the workflow itself, without a trip through its queue. */
const HERE = { inline: true };
const RETRY = { retry: { maxAttempts: 4, initialBackoffMs: 300, base: 2 } };

export const pull = mutation({
  args: { stop: v.number() },
  returns: v.object({ plain: v.id("plugs"), durable: v.id("plugs") }),
  handler: async (ctx, { stop }) => {
    if (![1, 2, 3, 4].includes(stop)) throw new ConvexError("There is no such moment.");
    await take(ctx, "plug");
    const plain = await ctx.db.insert("plugs", { side: "plain", stop, lane: newLane() });
    const durable = await ctx.db.insert("plugs", { side: "durable", stop, lane: newLane() });
    await ctx.scheduler.runAfter(0, internal.plug.plainPurchase, { plugId: plain, stop });
    await start(ctx, internal.plug.durablePurchase, { plugId: durable, stop }, { onComplete: internal.plug.afterDurable, context: null });
    return { plain, durable };
  },
});

/** One step of either purchase, in one transaction. */
export const step = internalMutation({
  args: { plugId: v.id("plugs"), what: plugStep },
  returns: v.null(),
  handler: async (ctx, { plugId, what }) => {
    const plug = await ctx.db.get("plugs", plugId);
    if (!plug) return null;
    const next = act(plug.lane, what);
    await ctx.db.patch("plugs", plugId, { lane: next });

    // Ben and Ana go on with their lives, whatever the server does.
    const later = (ms: number, then: "ben" | "back") => ctx.scheduler.runAfter(ms, internal.plug.step, { plugId, what: then });
    if (plug.side === "plain" && (what === "stop" || what === "tell")) await later(2 * BEAT, "ben");
    if (plug.side === "plain" && what === "ben") await later(2 * BEAT, "back");
    if (plug.side === "durable" && what === "hold") await later(5 * BEAT, "ben");

    if (plug.side === "plain" && what === "back") {
      const totals = await ctx.db.query("plugTotals").first();
      const lost = anaLost(next) ? 1 : 0;
      if (totals) await ctx.db.patch("plugTotals", totals._id, { pulled: totals.pulled + 1, lost: totals.lost + lost });
      else await ctx.db.insert("plugTotals", { pulled: 1, lost });
    }
    return null;
  },
});

export const plainPurchase = internalAction({
  args: { plugId: v.id("plugs"), stop: v.number() },
  returns: v.null(),
  handler: async (ctx, { plugId, stop }) => {
    const steps = ["press", "charge", "save", "tell"] as const;
    for (const [done, what] of steps.entries()) {
      if (done === stop) {
        await ctx.runMutation(internal.plug.step, { plugId, what: "stop" });
        throw new Error("The visitor pulled the plug. This action is gone for good.");
      }
      await ctx.runMutation(internal.plug.step, { plugId, what });
      await beat();
    }
    return null;
  },
});

export const durablePurchase = defineWorkflow(components.workflow, {
  args: { plugId: v.id("plugs"), stop: v.number() },
}).handler(async (flow, { plugId, stop }): Promise<void> => {
  await flow.runMutation(internal.plug.step, { plugId, what: "press" }, HERE);
  await flow.runMutation(internal.plug.step, { plugId, what: "hold" }, HERE);
  await flow.runAction(internal.plug.durableStep, { plugId, what: "charge", stopBefore: stop === 1, stopAfter: stop === 2 }, RETRY);
  await flow.runMutation(internal.plug.step, { plugId, what: "save" }, HERE);
  await flow.runAction(internal.plug.durableStep, { plugId, what: "tell", stopBefore: stop === 3, stopAfter: false }, RETRY);
});

/** The step that talks to the outside world. It dies once, at the same moment as the plain purchase. */
export const durableStep = internalAction({
  args: { plugId: v.id("plugs"), what: plugStep, stopBefore: v.boolean(), stopAfter: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { plugId, what, stopBefore, stopAfter }) => {
    const again = (stopBefore || stopAfter) && (await ctx.runQuery(internal.plug.hasStopped, { plugId }));
    const go = (next: typeof what) => ctx.runMutation(internal.plug.step, { plugId, what: next });
    if (again) await go("resume");
    await beat();
    if (!stopBefore || again) await go(what);
    if ((stopBefore || stopAfter) && !again) {
      if (stopAfter) await beat();
      await go("stop");
      throw new Error("The visitor pulled the plug. The workflow will try this step again.");
    }
    return null;
  },
});

export const hasStopped = internalQuery({
  args: { plugId: v.id("plugs") },
  returns: v.boolean(),
  handler: async (ctx, { plugId }) => (await ctx.db.get("plugs", plugId))?.lane.stopped ?? false,
});

export const afterDurable = internalMutation({
  args: { workflowId: vWorkflowId, result: vResultValidator, context: v.null() },
  returns: v.null(),
  handler: async (ctx, { workflowId }) => {
    await cleanup(ctx, components.workflow, workflowId);
    return null;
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
