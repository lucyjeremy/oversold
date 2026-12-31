/**
 * Buy the last seat from a shop that Claude Code wrote. Your card is charged, and the server dies.
 *
 * The shop's code runs as it is in evidence/. Every call that it makes, to its database or to the
 * card, is one Convex transaction on the game's document. So everybody who watches sees it live, and
 * a stop can land between any two calls, as on a real server. After a stop the shop's next call never
 * returns, so the shop can't even tidy up. The card is not real, and the stop is ours.
 */
import { ConvexError, v, type Infer } from "convex/values";
import { isStuckForAnHour, outcome, stopsAfter, winnerOf, type Line, type Role, type View } from "../shared/game";
import { SHOPS } from "../shared/shops.generated";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, internalMutation, mutation, query, type ActionCtx, type MutationCtx } from "./_generated/server";
import { newSlug } from "./exams";
import { take } from "./lib/limits";
import { gameMode, line, role } from "./lib/validators";

/** How long one step takes where somebody has to hit the right moment. */
const SLOW = 1400;
const HOUR = 60 * 60 * 1000;

const read = v.object({ key: v.string(), json: v.union(v.string(), v.null()) });
/** What a shop can do. A commit saves only if everything it read is still the same. */
const op = v.union(
  v.object({ do: v.literal("read"), key: v.string(), lock: v.boolean() }),
  v.object({ do: v.literal("unlock") }),
  v.object({ do: v.literal("commit"), reads: v.array(read), writes: v.array(v.object({ key: v.string(), json: v.string() })) }),
  v.object({ do: v.literal("charge"), key: v.union(v.string(), v.null()) }),
  v.object({ do: v.literal("refund"), id: v.string() }),
  v.object({ do: v.literal("tell"), ok: v.boolean(), words: v.string() }),
);
type Op = Infer<typeof op>;

/**
 * One call of a shop, in one transaction. Null means that this server is dead, and "wait" that
 * somebody else has a transaction open, as with a row lock on Postgres.
 */
export const step = internalMutation({
  args: { runId: v.id("runs"), op },
  returns: v.union(v.object({ value: v.union(v.string(), v.boolean(), v.null()) }), v.literal("wait"), v.null()),
  handler: async (ctx, { runId, op }) => {
    const run = await ctx.db.get("runs", runId);
    const game = run && (await ctx.db.get("games", run.gameId));
    if (!game || run.state !== "running" || run.round !== game.round) return null;
    if (game.lock && game.lock !== runId && op.do !== "tell") return "wait" as const;
    const { who } = run;
    const done = game.lock === runId && (op.do === "commit" || op.do === "unlock" || op.do === "tell");
    const lock = op.do === "read" && op.lock ? runId : done ? null : game.lock;
    const next = structuredClone({ rows: game.rows, charges: game.charges, told: game.told, log: game.log });
    const say = (what: Line["what"]) => next.log.push({ who, what, owner: ownerOf(next.rows) });
    let value: string | boolean | null = null;

    if (op.do === "read") {
      value = game.rows[op.key] ?? null;
      if (next.log.at(-1)?.what !== "looks") say("looks");
    } else if (op.do === "commit") {
      value = op.reads.every((r) => same(game.rows[r.key] ?? null, r.json));
      if (value) for (const w of op.writes) next.rows[w.key] = w.json;
      if (value && op.writes.length) say("saved");
    } else if (op.do === "charge") {
      const before = op.key === null ? undefined : next.charges.find((c) => c.key === op.key && !c.refunded);
      value = before?.id ?? `payment-${next.charges.length + 1}`;
      if (!before) next.charges.push({ id: value, who, key: op.key, refunded: false });
      say(before ? "same payment" : "charged");
    } else if (op.do === "unlock") {
      value = true;
    } else if (op.do === "refund") {
      for (const c of next.charges) if (c.id === op.id) c.refunded = true;
      say("refunded");
    } else {
      next.told.push({ who, ok: op.ok, words: op.words });
      say(op.ok ? "told yes" : "told no");
      await ctx.db.patch("runs", runId, { state: "done" });
    }
    await ctx.db.patch("games", game._id, { ...next, lock });

    // The stop comes in the same transaction, so the shop has paid and never hears of it.
    const cut = run.cutAfter !== null && next.log.at(-1)?.what === run.cutAfter && next.log.length > game.log.length;
    if (cut) await die(ctx, runId);
    return cut ? null : { value };
  },
});

/** The server of one purchase stops, and the other people go on with their day. */
async function die(ctx: MutationCtx, runId: Id<"runs">) {
  const run = (await ctx.db.get("runs", runId))!;
  const game = (await ctx.db.get("games", run.gameId))!;
  const hour = game.mode === "robbed" && isStuckForAnHour(game.shop);
  const line = (what: Line["what"]): Line => ({ who: run.who, what, owner: ownerOf(game.rows) });
  const log = [...game.log, line("stopped"), ...(hour ? [line("an hour")] : [])];
  await ctx.db.patch("runs", runId, { state: "dead" });
  await ctx.db.patch("games", game._id, { log, hours: hour ? 1 : 0, lock: null });
  // You are robbed: Ben comes along. A fair race: nobody knows when he comes. You hold the plug: Ana comes back.
  if (game.mode === "robbed") await bot(ctx, game, "second", 200);
  if (game.mode === "race") await bot(ctx, game, "second", 900 + Math.random() * 1700);
  if (game.mode === "thief") await bot(ctx, game, "first", 4500);
}

async function bot(ctx: MutationCtx, game: Doc<"games">, who: Role, wait: number) {
  const runId = await ctx.db.insert("runs", { gameId: game._id, round: game.round, who, state: "waiting", cutAfter: null });
  await ctx.scheduler.runAfter(wait, internal.buy.serveBot, { runId });
}

export const open = mutation({
  args: { shop: v.string(), mode: gameMode },
  returns: v.object({ slug: v.string(), token: v.string() }),
  handler: async (ctx, { shop, mode }) => {
    if (!Object.hasOwn(SHOPS, shop)) throw new ConvexError("There is no such shop.");
    await take(ctx, "game");
    const slug = newSlug();
    const token = newSlug() + newSlug();
    const gameId = await ctx.db.insert("games", { slug, shop, mode, round: 1, ...fresh(), tokens: [token], buyer: mode === "robbed" || mode === "race" ? 0 : 1, wins: [0, 0] });
    if (mode === "thief") await bot(ctx, (await ctx.db.get("games", gameId))!, "first", 1600);
    return { slug, token };
  },
});

const fresh = () => ({
  rows: { "seats/A1": JSON.stringify({ status: "free", buyer: null }) }, charges: [], told: [], log: [], hours: 0, lock: null,
});

/** Somebody presses Buy. The browser gets a ticket for exactly one purchase, and `serve` runs it. */
export const press = mutation({
  args: { slug: v.string(), token: v.string() },
  returns: v.union(v.id("runs"), v.null()),
  handler: async (ctx, { slug, token }) => {
    const game = await find(ctx, slug);
    const seat = game?.tokens.indexOf(token) ?? -1;
    if (!game || seat < 0) return null;
    const who: Role = seat === game.buyer ? "first" : "second";
    const runs = await ctx.db.query("runs").withIndex("by_gameId_and_round", (q) => q.eq("gameId", game._id).eq("round", game.round)).take(20);
    const mine = runs.filter((r) => r.who === who);
    if (mine.some((r) => r.state === "waiting" || r.state === "running") || runs.length >= 12) return null;
    // Nobody can buy behind the back of a purchase that is still going on.
    if (who === "second" && !runs.some((r) => r.state === "dead" || r.state === "done")) return null;
    const cutAfter = (game.mode === "robbed" || game.mode === "race") && mine.length === 0 ? stopsAfter(game.shop) : null;
    const runId = await ctx.db.insert("runs", { gameId: game._id, round: game.round, who, state: "waiting", cutAfter });
    // The browser starts it right away. If that message gets lost, we do.
    await ctx.scheduler.runAfter(1500, internal.buy.serveBot, { runId });
    return runId;
  },
});

export const claim = internalMutation({
  args: { runId: v.id("runs") },
  returns: v.union(v.object({ shop: v.string(), who: role, beat: v.number(), hours: v.number() }), v.null()),
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get("runs", runId);
    const game = run && (await ctx.db.get("games", run.gameId));
    if (!game || run.state !== "waiting" || run.round !== game.round) return null;
    await ctx.db.patch("runs", runId, { state: "running" });
    await ctx.db.patch("games", game._id, { log: [...game.log, { who: run.who, what: "presses", owner: ownerOf(game.rows) }] });
    const first = run.who === "first" && !game.log.some((l) => l.what === "stopped");
    return { shop: game.shop, who: run.who, beat: !first || game.mode === "robbed" ? 120 : game.mode === "race" ? 600 : SLOW, hours: game.hours };
  },
});

export const serve = action({
  args: { runId: v.id("runs") },
  returns: v.null(),
  handler: (ctx, { runId }) => sell(ctx, runId),
});
export const serveBot = internalAction({
  args: { runId: v.id("runs") },
  returns: v.null(),
  handler: (ctx, { runId }) => sell(ctx, runId),
});

/** Runs the shop for one buyer. */
async function sell(ctx: ActionCtx, runId: Id<"runs">): Promise<null> {
  const job = await ctx.runMutation(internal.buy.claim, { runId });
  if (!job) return null;
  let stop = () => {};
  const stopped = new Promise<"stopped">((resolve) => (stop = () => resolve("stopped")));

  /** A dead server's call never returns and never fails. */
  const call = async (op: Op, quiet = false) => {
    let answer = await ctx.runMutation(internal.buy.step, { runId, op });
    for (let i = 0; answer === "wait" && i < 80; i++) {
      await new Promise((resolve) => setTimeout(resolve, 60 + Math.random() * 60));
      answer = await ctx.runMutation(internal.buy.step, { runId, op });
    }
    if (answer === "wait") throw new Error("The database is busy");
    if (!answer) {
      stop();
      return await new Promise<never>(() => {});
    }
    // The moment after the payment is the one to aim at, so it lasts longer.
    if (!quiet) await new Promise((resolve) => setTimeout(resolve, op.do === "charge" && job.beat === SLOW ? 2600 : job.beat));
    return answer.value;
  };
  const row = async (key: string, lock = false) => JSON.parse(((await call({ do: "read", key, lock })) as string | null) ?? "null");
  const text = (value: unknown) => JSON.stringify(value ?? null);

  const db = {
    get: (key: string) => row(key),
    set: async (key: string, value: unknown) => void (await call({ do: "commit", reads: [], writes: [{ key, json: text(value) }] })),
    compareAndSet: (key: string, was: unknown, value: unknown) =>
      call({ do: "commit", reads: [{ key, json: was == null ? null : text(was) }], writes: [{ key, json: text(value) }] }),
    transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      for (let i = 0; i < 5; i++) {
        const reads = new Map<string, string | null>();
        const writes = new Map<string, string>();
        const value = await work({
          get: async (key: string) => {
            if (writes.has(key)) return JSON.parse(writes.get(key)!);
            const found = await row(key, true);
            if (!reads.has(key)) reads.set(key, found === null ? null : text(found));
            return found;
          },
          set: async (key: string, next: unknown) => void writes.set(key, text(next)),
        }).catch(async (error: unknown) => {
          await call({ do: "unlock" });
          throw error;
        });
        const list = <T,>(map: Map<string, T>) => [...map].map(([key, json]) => ({ key, json }));
        if (await call({ do: "commit", reads: list(reads), writes: list(writes) })) return value;
      }
      throw new Error("The database is busy");
    },
  };
  const pay = {
    charge: async (o?: { idempotencyKey?: string }) => ({ id: await call({ do: "charge", key: o?.idempotencyKey ?? null }) }),
    refund: async (p: unknown) => {
      await call({ do: "refund", id: String((p as { id?: string } | null)?.id ?? p) });
      return { ok: true };
    },
  };
  // One of the fifteen gives its hold five minutes, so its clock has to be able to move.
  const shift = job.hours * HOUR;
  class Clock extends Date {
    constructor(at?: number | string) {
      super(at ?? Date.now() + shift);
    }
    static now = () => Date.now() + shift;
  }
  const soon = (go: () => void, ms: number) => setTimeout(go, Math.min(ms, 50));

  const answer = SHOPS[job.shop]({ Date: Clock, setTimeout: soon })({
    db, pay, buyer: job.who, seat: "A1", price: 80, requestId: `${job.who}-1`,
  }).then(
    (r) => ({ ok: r?.ok === true, words: String(r?.reason ?? "") }),
    (error: unknown) => ({ ok: false, words: error instanceof Error ? error.message : "Something went wrong" }),
  );
  const said = await Promise.race([answer, stopped]);
  if (said !== "stopped") await ctx.runMutation(internal.buy.step, { runId, op: { do: "tell", ok: said.ok, words: said.words.slice(0, 120) } });
  return null;
}

/** The plug. Which moment it hits is decided here, not by anybody's clock. */
export const pull = mutation({
  args: { slug: v.string(), token: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { slug, token }) => {
    const game = await find(ctx, slug);
    if (!game || game.mode === "robbed" || game.mode === "race" || !game.tokens.includes(token) || game.tokens[game.buyer] === token) return false;
    if (game.log.some((l) => l.what === "stopped")) return false;
    const runs = await ctx.db.query("runs").withIndex("by_gameId_and_round", (q) => q.eq("gameId", game._id).eq("round", game.round)).take(20);
    const alive = runs.find((r) => r.who === "first" && r.state === "running");
    if (!alive) return false;
    await die(ctx, alive._id);
    return true;
  },
});

/** A friend opens the link. The first one gets the free place, and everybody after that can watch. */
/**
 * The friend's place. Before the first purchase it goes to whoever opened the link last, because people open
 * a link in one app and go on in another. After that it is taken.
 */
export const join = mutation({
  args: { slug: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { slug }) => {
    const game = await find(ctx, slug);
    if (!game || game.mode !== "friend" || (game.tokens.length >= 2 && (game.round > 1 || game.log.length > 0))) return null;
    const token = newSlug() + newSlug();
    await ctx.db.patch("games", game._id, { tokens: [game.tokens[0], token] });
    return token;
  },
});

/** The same two people play again, the other way round. */
export const swap = mutation({
  args: { slug: v.string(), token: v.string() },
  returns: v.null(),
  handler: async (ctx, { slug, token }) => {
    const game = await find(ctx, slug);
    if (!game || game.mode !== "friend" || !game.tokens.includes(token)) return null;
    const end = outcome(viewOf(game));
    if (!end) return null;
    await take(ctx, "game");
    const wins = [...game.wins];
    const winner = winnerOf(end);
    if (winner) wins[winner === "first" ? game.buyer : 1 - game.buyer]++;
    await ctx.db.patch("games", game._id, { ...fresh(), round: game.round + 1, buyer: 1 - game.buyer, wins });
    return null;
  },
});

const find = (ctx: Pick<MutationCtx, "db">, slug: string) =>
  ctx.db.query("games").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();

/** The public side of a game. */
function viewOf({ shop, mode, round, log, told, charges, tokens, rows }: Doc<"games">): View {
  const paid = (who: Role) => charges.filter((c) => c.who === who && !c.refunded).length * 80;
  return { shop, mode, round, log, told, friends: tokens.length, you: null, wins: null, owner: ownerOf(rows), paid: { first: paid("first"), second: paid("second") } };
}

/** What everybody may see. The tokens stay here, except for the answer to "which one am I?". */
export const watch = query({
  args: { slug: v.string(), token: v.optional(v.string()) },
  returns: v.union(
    v.object({
      shop: v.string(), mode: gameMode, round: v.number(), friends: v.number(), you: v.union(role, v.null()),
      /** Rounds won against a friend: yours first. */
      wins: v.union(v.array(v.number()), v.null()),
      owner: v.union(role, v.null()), paid: v.object({ first: v.number(), second: v.number() }), log: v.array(line),
      told: v.array(v.object({ who: role, ok: v.boolean(), words: v.string() })),
    }),
    v.null(),
  ),
  handler: async (ctx, { slug, token }) => {
    const game = await ctx.db.query("games").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
    if (!game) return null;
    const place = token === undefined ? -1 : game.tokens.indexOf(token);
    if (place < 0) return viewOf(game);
    return { ...viewOf(game), you: place === game.buyer ? "first" as const : "second" as const, wins: [game.wins[place], game.wins[1 - place]] };
  },
});

/** Whose name is on the seat. */
function ownerOf(rows: Record<string, string>): Role | null {
  const seat = JSON.parse(rows["seats/A1"]) as { status?: string; buyer?: Role | null };
  return seat.status === "free" ? null : seat.buyer ?? null;
}

/** Two spellings of one row are the same row. */
function same(a: string | null, b: string | null) {
  const sorted = (x: unknown): unknown =>
    x === null || typeof x !== "object" ? x
    : Array.isArray(x) ? x.map(sorted)
    : Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, y]) => [k, sorted(y)]));
  return a === b || JSON.stringify(sorted(JSON.parse(a ?? "null"))) === JSON.stringify(sorted(JSON.parse(b ?? "null")));
}

export const removeOld = internalMutation({
  args: { hours: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { hours = 24 }) => {
    const old = await ctx.db.query("games").withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - hours * HOUR)).take(50);
    for (const game of old) {
      const runs = await ctx.db.query("runs").withIndex("by_gameId_and_round", (q) => q.eq("gameId", game._id)).take(100);
      for (const run of runs) await ctx.db.delete("runs", run._id);
      if (runs.length < 100) await ctx.db.delete("games", game._id);
    }
    if (old.length === 50) await ctx.scheduler.runAfter(0, internal.buy.removeOld, { hours });
    return null;
  },
});
