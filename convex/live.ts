/**
 * The live seat. The same thirty buyers go for one seat in this very database, by two paths.
 *
 * Careless: an action reads the seat in one transaction and sells it in another.
 * Careful: one mutation does both. Convex reruns it if the seat changed, so it can only sell once.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { take } from "./lib/limits";

const BUYERS = 30;

export const start = mutation({
  args: {},
  returns: v.id("rounds"),
  handler: async (ctx) => {
    await take(ctx, "liveRound");
    const roundId = await ctx.db.insert("rounds", { buyers: BUYERS, carelessSeatFree: true, carefulSeatFree: true });
    await ctx.scheduler.runAfter(0, internal.live.sendCareless, { roundId });
    await ctx.scheduler.runAfter(0, internal.live.sendCareful, { roundId });
    return roundId;
  },
});

const everyBuyer = (buy: (buyer: number) => Promise<unknown>) =>
  Promise.all(Array.from({ length: BUYERS }, (_, i) => buy(i + 1)));

/** All thirty at once. */
export const sendCareless = internalAction({
  args: { roundId: v.id("rounds") },
  returns: v.null(),
  handler: async (ctx, { roundId }) => {
    await everyBuyer(async (buyer) => {
      const sold = await ctx.runQuery(internal.live.carelessSeatIsFree, { roundId });
      // This gap is the bug. Anything can happen to the seat before the next line runs.
      await ctx.runMutation(internal.live.recordCareless, { roundId, buyer, sold });
    });
    return null;
  },
});

export const sendCareful = internalAction({
  args: { roundId: v.id("rounds") },
  returns: v.null(),
  handler: async (ctx, { roundId }) => {
    await everyBuyer((buyer) => ctx.runMutation(internal.live.buyCarefully, { roundId, buyer }));
    return null;
  },
});

export const carelessSeatIsFree = internalQuery({
  args: { roundId: v.id("rounds") },
  returns: v.boolean(),
  handler: async (ctx, { roundId }) => (await ctx.db.get("rounds", roundId))?.carelessSeatFree ?? false,
});

export const recordCareless = internalMutation({
  args: { roundId: v.id("rounds"), buyer: v.number(), sold: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { roundId, buyer, sold }) => {
    if (sold) await ctx.db.patch("rounds", roundId, { carelessSeatFree: false });
    await ctx.db.insert("sales", { roundId, path: "careless", buyer, sold });
    return null;
  },
});

export const buyCarefully = internalMutation({
  args: { roundId: v.id("rounds"), buyer: v.number() },
  returns: v.null(),
  handler: async (ctx, { roundId, buyer }) => {
    const round = await ctx.db.get("rounds", roundId);
    if (!round) return null;
    const sold = round.carefulSeatFree;
    if (sold) await ctx.db.patch("rounds", roundId, { carefulSeatFree: false });
    await ctx.db.insert("sales", { roundId, path: "careful", buyer, sold });
    return null;
  },
});

const side = v.object({ answered: v.number(), sold: v.array(v.number()) });

/** The newest round. Everyone on the page watches the same one. */
export const latest = query({
  args: {},
  returns: v.union(
    v.object({ roundId: v.id("rounds"), startedAt: v.number(), buyers: v.number(), careless: side, careful: side }),
    v.null(),
  ),
  handler: async (ctx) => {
    const round = await ctx.db.query("rounds").order("desc").first();
    if (!round) return null;
    const sales = await ctx.db.query("sales").withIndex("by_roundId", (q) => q.eq("roundId", round._id)).take(BUYERS * 2);
    const count = (path: "careless" | "careful") => {
      const mine = sales.filter((s) => s.path === path);
      return { answered: mine.length, sold: mine.filter((s) => s.sold).map((s) => s.buyer) };
    };
    return {
      roundId: round._id, startedAt: round._creationTime, buyers: round.buyers,
      careless: count("careless"), careful: count("careful"),
    };
  },
});

/** Keeps the newest round so the page is never empty. */
export const removeOld = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const newest = await ctx.db.query("rounds").order("desc").first();
    const old = await ctx.db.query("rounds").order("asc").take(20);
    let removed = 0;
    for (const round of old) {
      if (round._id === newest?._id || round._creationTime > Date.now() - 60 * 60 * 1000) continue;
      const sales = await ctx.db.query("sales").withIndex("by_roundId", (q) => q.eq("roundId", round._id)).take(BUYERS * 2);
      for (const sale of sales) await ctx.db.delete("sales", sale._id);
      await ctx.db.delete("rounds", round._id);
      removed++;
    }
    if (removed === 20) await ctx.scheduler.runAfter(0, internal.live.removeOld, {});
    return null;
  },
});
