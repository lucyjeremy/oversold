/// <reference types="vite/client" />
import rateLimiter from "@convex-dev/rate-limiter/test";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { v } from "convex/values";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { internalAction, type ActionCtx } from "../convex/_generated/server";
import schema from "../convex/schema";
import { runExam } from "../shared/engine";
import { behind, DEFAULT_SHOP, DOORS, isUnclear, outcome, RECORDED, REPAIRED_SHOP, type View } from "../shared/game";
import { sampleHandler, sampleSource } from "../shared/samples";

/** The real one needs an AI and a sandbox. A test can say what a try does. */
type Try = (ctx: ActionCtx, args: { repairId: Id<"repairs">; n: number }) => Promise<boolean>;
const mechanic: { attempt: Try } = { attempt: async () => true };
const modules = {
  ...import.meta.glob("../convex/**/*.ts"),
  "../convex/mechanic.ts": async () => ({
    attempt: internalAction({
      args: { repairId: v.id("repairs"), n: v.number() },
      handler: (ctx, args): Promise<boolean> => mechanic.attempt(ctx, args),
    }),
  }),
};

function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  workflow.register(t);
  return t;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  mechanic.attempt = async () => true;
});

test("a sample exam runs, is saved and is counted once", async () => {
  const t = setup();
  const slug = await t.mutation(api.exams.startSample, { sampleId: "check-then-sell" });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const exam = await t.query(api.exams.get, { slug });
  expect(exam).toMatchObject({ status: "done", where: "convex", report: { passed: false } });
  expect(exam!.report).toEqual(await runExam(sampleHandler("check-then-sell")));
  const sold = exam!.report!.crowd.winners.length;
  expect(await t.query(api.exams.frontDoor, {})).toMatchObject({ exams: 1, failed: 1, extraSeats: sold - 1 });
});

test("an exam can only be begun once, and only finished while running", async () => {
  const t = setup();
  const examId = await t.run((ctx) =>
    ctx.db.insert("exams", { slug: "s", sampleId: "box-office", source: "", where: "convex", status: "waiting" }));
  const report = await runExam(sampleHandler("box-office"));

  await t.mutation(internal.exams.finish, { examId, report });
  expect((await t.query(api.exams.get, { slug: "s" }))!.status).toBe("waiting");

  expect(await t.mutation(internal.exams.begin, { examId })).not.toBeNull();
  expect(await t.mutation(internal.exams.begin, { examId })).toBeNull();
  await t.mutation(internal.exams.finish, { examId, report });
  await t.mutation(internal.exams.finish, { examId, report });
  await t.mutation(internal.exams.expire, { examId });
  expect((await t.query(api.exams.get, { slug: "s" }))!.status).toBe("done");
  expect(await t.query(api.exams.frontDoor, {})).toMatchObject({ exams: 1, failed: 0, extraSeats: 0 });
});

test("an exam that goes silent is closed", async () => {
  const t = setup();
  const examId = await t.run((ctx) =>
    ctx.db.insert("exams", { slug: "s", sampleId: null, source: "x", where: "daytona", status: "waiting" }));
  await t.mutation(internal.exams.begin, { examId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.query(api.exams.get, { slug: "s" })).toMatchObject({ status: "failed", error: expect.stringContaining("too long") });
});

test("a report with the wrong shape is refused", async () => {
  const t = setup();
  const examId = await t.run((ctx) =>
    ctx.db.insert("exams", { slug: "s", sampleId: null, source: "x", where: "daytona", status: "running" }));
  const forged = { passed: true } as never;
  await expect(t.mutation(internal.exams.finish, { examId, report: forged })).rejects.toThrow();
});

test("a report that contradicts itself is refused", async () => {
  const t = setup();
  const examId = await t.run((ctx) =>
    ctx.db.insert("exams", { slug: "s", sampleId: null, source: "x", where: "daytona", status: "running" }));
  const honest = await runExam(sampleHandler("check-then-sell"));
  await expect(t.mutation(internal.exams.finish, { examId, report: { ...honest, passed: true } })).rejects.toThrow("contradicts");
  await expect(t.mutation(internal.exams.finish, { examId, report: { ...honest, scenarios: [] } })).rejects.toThrow("contradicts");
});

test("an exam that never starts is closed", async () => {
  const t = setup();
  await t.run((ctx) => ctx.db.insert("exams", { slug: "s", sampleId: null, source: "x", where: "daytona", status: "waiting" }));
  await t.mutation(internal.exams.closeSilent, {});
  expect((await t.query(api.exams.get, { slug: "s" }))!.status).toBe("waiting");
  vi.advanceTimersByTime(11 * 60 * 1000);
  await t.mutation(internal.exams.closeSilent, {});
  expect((await t.query(api.exams.get, { slug: "s" }))!.status).toBe("failed");
});

test("one visitor can't lock out another", async () => {
  const t = setup();
  const greedy = t.withRequestMetadata({ ip: "203.0.113.7", userAgent: "test" });
  const other = t.withRequestMetadata({ ip: "198.51.100.20", userAgent: "test" });
  const game = { shop: DEFAULT_SHOP, mode: "robbed" as const };
  for (let i = 0; i < 80; i++) await greedy.mutation(api.buy.open, game);
  await expect(greedy.mutation(api.buy.open, game)).rejects.toThrow("busy");
  await other.mutation(api.buy.open, game);
});

test("pasted code is refused without a sandbox, and never runs in Convex", async () => {
  const t = setup();
  await expect(t.mutation(api.exams.startCustom, { source: "async function buy(){}" })).rejects.toThrow("sandbox is not connected");
  await expect(t.mutation(api.exams.startCustom, { source: " " })).rejects.toThrow("Paste a checkout");
  await expect(t.mutation(api.exams.startSample, { sampleId: "toString" })).rejects.toThrow("no sample");
});

test("the rate limit stops a flood", async () => {
  const t = setup();
  const game = { shop: DEFAULT_SHOP, mode: "robbed" as const };
  for (let i = 0; i < 150; i++) await t.mutation(api.buy.open, game);
  await expect(t.mutation(api.cure.open, {})).rejects.toThrow("busy");
});

test("old receipts are removed, new ones stay", async () => {
  const t = setup();
  const now = Date.now();
  await t.run(async (ctx) => {
    for (const [slug, age] of [["old", 31], ["new", 29]] as const) {
      await ctx.db.insert("exams", { slug, sampleId: null, source: "", where: "daytona", status: "failed", finishedAt: now - age * 86_400_000 });
    }
  });
  await t.mutation(internal.exams.removeOld, {});
  expect(await t.query(api.exams.get, { slug: "old" })).toBeNull();
  expect(await t.query(api.exams.get, { slug: "new" })).not.toBeNull();
});

function withMechanic() {
  vi.stubEnv("AI_API_KEY", "test");
  vi.stubEnv("AI_MODEL", "test");
  vi.stubEnv("DAYTONA_API_KEY", "test");
}

test("without an AI key the mechanic is not offered", async () => {
  const t = setup();
  expect((await t.query(api.exams.frontDoor, {})).mechanic).toBe(false);
  await expect(t.mutation(api.repairs.start, { source: "x" })).rejects.toThrow("not in today");
});

test("a sample's repair is shared, pasted code and a fresh start are not", async () => {
  withMechanic();
  const t = setup();
  const sample = { source: "ignored", sampleId: "check-then-sell" };
  const first = await t.mutation(api.repairs.start, sample);
  expect(await t.mutation(api.repairs.start, sample)).toBe(first);
  expect(await t.mutation(api.repairs.start, { ...sample, again: true })).not.toBe(first);
  const mine = await t.mutation(api.repairs.start, { source: sampleSource("check-then-sell") });
  expect(mine).not.toBe(first);
  const row = await t.run((ctx) => ctx.db.query("repairs").withIndex("by_slug", (q) => q.eq("slug", first)).unique());
  // One that stayed broken is shared for an hour, not for two weeks.
  await t.run(async (ctx) => {
    for (const r of await ctx.db.query("repairs").collect()) await ctx.db.patch("repairs", r._id, { status: "done" });
  });
  const again = await t.mutation(api.repairs.start, sample);
  vi.advanceTimersByTime(61 * 60 * 1000);
  const later = await t.mutation(api.repairs.start, sample);
  expect(later).not.toBe(again);
  expect(row).toMatchObject({ source: sampleSource("check-then-sell"), sampleId: "check-then-sell" });
});

test("a repair keeps every version, and a stopped one can't be changed", async () => {
  withMechanic();
  const t = setup();
  const slug = await t.mutation(api.repairs.start, { source: "x" });
  const repairId = await t.run(async (ctx) => (await ctx.db.query("repairs").first())!._id);
  expect(await t.mutation(internal.repairs.begin, { repairId })).toEqual({ source: "x", attempts: [] });

  const report = await runExam(sampleHandler("nearly-right"));
  await t.mutation(internal.repairs.addAttempt, { repairId, n: 0, attempt: { code: "x", note: null, report } });
  // A try that was already saved is not saved twice.
  await t.mutation(internal.repairs.addAttempt, { repairId, n: 0, attempt: { code: "x again", note: null, report } });
  await expect(
    t.mutation(internal.repairs.addAttempt, { repairId, n: 1, attempt: { code: "y", note: null, report: { ...report, passed: true } } }),
  ).rejects.toThrow("contradicts");
  await t.mutation(internal.repairs.fail, { repairId, error: "Stopped." });
  await t.mutation(internal.repairs.addAttempt, { repairId, n: 1, attempt: { code: "z", note: null, error: "late" } });
  await t.mutation(internal.repairs.finish, { repairId });
  const seen = await t.query(api.repairs.get, { slug });
  expect(seen).toMatchObject({ status: "failed", error: "Stopped." });
  expect(seen!.attempts.map((a) => a.code)).toEqual(["x"]);
  expect(await t.mutation(internal.repairs.begin, { repairId })).toBeNull();
});

test("a repair goes on after its server stopped, and does not repeat a finished try", async () => {
  vi.useRealTimers();
  withMechanic();
  const t = setup();
  const good = await runExam(sampleHandler("box-office"));
  const bad = await runExam(sampleHandler("nearly-right"));
  const asked: number[] = [];
  mechanic.attempt = async (ctx, { repairId, n }) => {
    asked.push(n);
    await ctx.runMutation(internal.repairs.begin, { repairId });
    await ctx.runMutation(internal.repairs.addAttempt, { repairId, n, attempt: { code: `try ${n}`, note: null, report: n === 2 ? good : bad } });
    // The first server stops right after it saved its work.
    if (n === 1 && asked.filter((x) => x === 1).length === 1) throw new Error("The server stopped.");
    return n === 2;
  };
  const slug = await t.mutation(api.repairs.start, { source: "x" });
  const seen = await vi.waitFor(async () => {
    await t.finishInProgressScheduledFunctions().catch(() => {});
    const now = (await t.query(api.repairs.get, { slug }))!;
    if (now.status !== "done") throw new Error("not yet");
    return now;
  }, { timeout: 40_000, interval: 200 });
  expect(asked).toEqual([0, 1, 1, 2]);
  expect(seen.attempts.map((a) => a.code)).toEqual(["try 0", "try 1", "try 2"]);
}, 60_000);

test("a repair that never works ends with a message", async () => {
  vi.useRealTimers();
  withMechanic();
  const t = setup();
  mechanic.attempt = async (ctx, { repairId }) => {
    await ctx.runMutation(internal.repairs.begin, { repairId });
    await ctx.runMutation(internal.repairs.setTrouble, { repairId, error: "The AI did not answer." });
    throw new Error("busy");
  };
  const slug = await t.mutation(api.repairs.start, { source: "x" });
  await vi.waitFor(async () => {
    await t.finishInProgressScheduledFunctions().catch(() => {});
    expect(await t.query(api.repairs.get, { slug })).toMatchObject({ status: "failed", error: "The AI did not answer." });
  }, { timeout: 40_000, interval: 200 });
}, 60_000);

test("a repair of one of the fifteen is found by its id, not by what the visitor sends", async () => {
  withMechanic();
  const t = setup();
  const slug = await t.mutation(api.repairs.start, { source: "something else", sampleId: "stack-small-plain" });
  expect(await t.mutation(api.repairs.start, { source: "", sampleId: "stack-small-plain" })).toBe(slug);
  const mine = await t.mutation(api.repairs.start, { source: "my code", sampleId: "no-such-id" });
  const row = await t.run((ctx) => ctx.db.query("repairs").withIndex("by_slug", (q) => q.eq("slug", mine)).unique());
  expect(row).toMatchObject({ source: "my code", sampleId: null });
});

// ---------------------------------------------------------------- the last seat

/** Buys as the page does: press, and let the browser's action run the shop. */
async function press(t: ReturnType<typeof setup>, game: { slug: string; token: string }) {
  const runId = await t.mutation(api.buy.press, game);
  if (runId) await t.action(api.buy.serve, { runId });
  return runId;
}
async function until(t: ReturnType<typeof setup>, game: { slug: string; token?: string }, ready: (view: View) => boolean) {
  return await vi.waitFor(async () => {
    const view = (await t.query(api.buy.watch, game))!;
    if (!ready(view)) throw new Error("not yet");
    return view;
  }, { timeout: 30_000, interval: 60 });
}

test("behind every door is what the page says: nine shops break, five hold, one is unclear", async () => {
  vi.useRealTimers();
  const ends = await Promise.all(DOORS.map(async (shop) => {
    const t = setup();
    const game = await t.mutation(api.buy.open, { shop, mode: "robbed" });
    await press(t, game);
    await until(t, game, (v) => v.told.some((x) => x.who === "second"));
    await press(t, game);
    const view = await until(t, game, (v) => v.told.some((x) => x.who === "first"));
    expect(outcome(view), shop).toBe(behind(shop));
    // No shop sells the seat twice, and no shop charges you twice.
    expect(view.told.filter((x) => x.ok), shop).toHaveLength(view.owner && outcome(view) !== "refused" && outcome(view) !== "locked" ? 1 : 0);
    expect(view.paid.first, shop).toBe(shop === "stack-large-plain" ? 0 : 80);
    return outcome(view);
  }));
  expect(DOORS).toHaveLength(15);
  expect(new Set(DOORS).size).toBe(15);
  expect(ends.filter((e) => e !== "yours")).toHaveLength(9);
  expect(DOORS.filter(isUnclear)).toHaveLength(1);
}, 60_000);

test("the recording is what the first shop really does", async () => {
  vi.useRealTimers();
  const t = setup();
  const game = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "robbed" });
  await press(t, game);
  await until(t, game, (v) => v.told.length === 1);
  await press(t, game);
  expect(await until(t, game, (v) => v.told.length === 2)).toEqual(RECORDED);
}, 30_000);

for (const [after, end] of [["looks", "early"], ["charged", "robbed"], ["saved", "refused"]] as const) {
  test(`the plug after "${after}" ends as "${end}"`, async () => {
    vi.useRealTimers();
    const t = setup();
    const game = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "thief" });
    expect(await t.mutation(api.buy.press, game)).toBeNull(); // Nobody buys behind Ana's back.
    await until(t, game, (v) => v.log.at(-1)?.what === after);
    expect(await t.mutation(api.buy.pull, game)).toBe(true);
    expect(await t.mutation(api.buy.pull, game)).toBe(false);
    if (end === "robbed") await press(t, game);
    const view = await until(t, game, (v) => outcome(v) !== null);
    expect(outcome(view)).toBe(end);
    if (end === "robbed") expect(view).toMatchObject({ owner: "second", paid: { first: 80, second: 80 } });
  }, 40_000);
}

test("whoever comes back first gets the seat, and Ana pays once", async () => {
  vi.useRealTimers();
  const t = setup();
  const game = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "thief" });
  await until(t, game, (v) => v.log.at(-1)?.what === "charged");
  await t.mutation(api.buy.pull, game);
  const view = await until(t, game, (v) => outcome(v) !== null);
  expect(outcome(view)).toBe("came back");
  expect(view).toMatchObject({ owner: "first", paid: { first: 80, second: 0 } });
}, 40_000);

test("two friends play, a third one watches, and then they swap sides", async () => {
  vi.useRealTimers();
  const t = setup();
  const host = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "friend" });
  const token = (await t.mutation(api.buy.join, { slug: host.slug }))!;
  const friend = { slug: host.slug, token };
  expect((await t.query(api.buy.watch, friend))!.you).toBe("first");
  expect((await t.query(api.buy.watch, { slug: host.slug }))!.you).toBeNull();
  expect(JSON.stringify(await t.query(api.buy.watch, friend))).not.toContain(host.token);

  const buying = press(t, friend);
  await until(t, host, (v) => v.log.at(-1)?.what === "charged");
  expect(await t.mutation(api.buy.join, { slug: host.slug })).toBeNull(); // Too late to take a place.
  expect(await t.mutation(api.buy.pull, friend)).toBe(false); // The buyer does not hold the plug.
  expect(await t.mutation(api.buy.pull, { slug: host.slug, token: "guess" })).toBe(false);
  expect(await t.mutation(api.buy.pull, host)).toBe(true);
  await buying;
  await Promise.all([press(t, host), press(t, friend)]);
  const view = await until(t, host, (v) => v.told.length === 2);
  expect(view.told.filter((x) => x.ok)).toHaveLength(1);
  // The row stays locked while somebody pays, so the slower one hears no before a second payment.
  const slower = view.told.find((x) => !x.ok)!.who;
  expect(view.paid[slower]).toBe(slower === "first" ? 80 : 0);

  await t.mutation(api.buy.swap, friend);
  await t.mutation(api.buy.swap, host); // The second one to press changes nothing.
  const hostWon = view.owner === "second";
  expect(await t.query(api.buy.watch, host)).toMatchObject({ round: 2, you: "first", wins: hostWon ? [1, 0] : [0, 1], log: [], told: [], owner: null, paid: { first: 0, second: 0 } });
}, 40_000);

test("the friend's place goes to whoever opened the link last, until the first purchase", async () => {
  vi.useRealTimers();
  const t = setup();
  const host = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "friend" });
  const { slug } = host;
  const early = { slug, token: (await t.mutation(api.buy.join, { slug }))! };
  const friend = { slug, token: (await t.mutation(api.buy.join, { slug }))! };
  expect((await t.query(api.buy.watch, early))!.you).toBeNull();
  expect((await t.query(api.buy.watch, friend))!.you).toBe("first");
  expect((await t.query(api.buy.watch, host))!.you).toBe("second");
  expect(await t.mutation(api.buy.press, early)).toBeNull();
  await press(t, friend);
  expect(await t.mutation(api.buy.join, { slug })).toBeNull();
}, 30_000);

test("after a plug that was pulled too early, two friends can go on", async () => {
  vi.useRealTimers();
  const t = setup();
  const host = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "friend" });
  const friend = { slug: host.slug, token: (await t.mutation(api.buy.join, { slug: host.slug }))! };
  const buying = press(t, friend);
  await until(t, host, (v) => v.log.at(-1)?.what === "looks");
  await t.mutation(api.buy.pull, host);
  await buying;
  expect(outcome((await t.query(api.buy.watch, host))!)).toBe("early");
  await t.mutation(api.buy.swap, host);
  expect(await t.query(api.buy.watch, host)).toMatchObject({ round: 2, you: "first", wins: [0, 0] });
}, 30_000);

for (const fast of [true, false]) {
  test(`the race against Ben is open: ${fast ? "back at once, and the seat is yours" : "too slow, and it is his"}`, async () => {
    vi.useRealTimers();
    const t = setup();
    const game = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "race" });
    await press(t, game);
    if (!fast) await until(t, game, (v) => v.told.some((x) => x.who === "second"));
    await press(t, game);
    const view = await until(t, game, (v) => v.told.some((x) => x.who === "first"));
    expect(outcome(view)).toBe(fast ? "came back" : "robbed");
    expect(view.paid.first).toBe(80);
  }, 30_000);
}

test("a purchase whose browser went away is served anyway", async () => {
  vi.useRealTimers();
  const t = setup();
  const game = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "robbed" });
  await t.mutation(api.buy.press, game);
  await until(t, game, (v) => v.log.some((l) => l.what === "stopped"));
}, 30_000);

test("the shop that the AI repaired knows you after the same stop", async () => {
  vi.useRealTimers();
  const t = setup();
  const game = await t.mutation(api.buy.open, { shop: REPAIRED_SHOP, mode: "robbed" });
  await press(t, game);
  await until(t, game, (v) => v.told.some((x) => x.who === "second"));
  await press(t, game);
  const view = await until(t, game, (v) => v.told.some((x) => x.who === "first"));
  // Ben was let in first, as in the broken shop. This one held the seat before it charged.
  expect(outcome(view)).toBe("yours");
  expect(view.paid).toEqual({ first: 80, second: 0 });
}, 30_000);

test("a purchase is served once, and a stranger can't press", async () => {
  vi.useRealTimers();
  const t = setup();
  const game = await t.mutation(api.buy.open, { shop: DEFAULT_SHOP, mode: "robbed" });
  expect(await t.mutation(api.buy.press, { slug: game.slug, token: "guess" })).toBeNull();
  const runId = (await t.mutation(api.buy.press, game))!;
  expect(await t.mutation(api.buy.press, game)).toBeNull();
  await Promise.all([t.action(api.buy.serve, { runId }), t.action(api.buy.serve, { runId })]);
  const view = await until(t, game, (v) => v.log.some((l) => l.what === "stopped"));
  expect(view.log.filter((l) => l.who === "first" && l.what === "charged")).toHaveLength(1);
  await expect(t.mutation(api.buy.open, { shop: "toString", mode: "robbed" })).rejects.toThrow("no such shop");
}, 30_000);

test("the workflow survives every stop, and charges once", async () => {
  vi.useRealTimers();
  const t = setup();
  const cureId = await t.mutation(api.cure.open, {});
  const cure = await vi.waitFor(async () => {
    await t.mutation(api.cure.pull, { cureId });
    await t.finishInProgressScheduledFunctions().catch(() => {});
    const now = (await t.query(api.cure.watch, { cureId }))!;
    if (!now.log.includes("told")) throw new Error("not yet");
    return now;
  }, { timeout: 50_000, interval: 250 });
  expect(cure).toMatchObject({ stops: 8, payments: 1, owner: "you" });
  expect(cure.log.filter((l) => l === "charged")).toHaveLength(1);
}, 60_000);

test("nobody gets the held seat in between, not even right after a stop", async () => {
  vi.useRealTimers();
  const t = setup();
  const cureId = await t.mutation(api.cure.open, {});
  await vi.waitFor(async () => expect((await t.query(api.cure.watch, { cureId }))!.log).toContain("held"), { timeout: 10_000, interval: 50 });
  await t.mutation(api.cure.pull, { cureId });
  const cure = await vi.waitFor(async () => {
    const now = (await t.query(api.cure.watch, { cureId }))!;
    if (!now.log.includes("told")) throw new Error("not yet");
    return now;
  }, { timeout: 30_000, interval: 100 });
  expect(cure).toMatchObject({ payments: 1, owner: "you" });
  expect(cure.log).toContain("ben refused");
}, 40_000);

for (const [card, log] of [["dead", ["presses", "held", "cancelled", "given back"]], ["mute", ["presses", "held", "charged"]]] as const) {
  test(`if the card is ${card}, the workflow cancels the payment and gives the seat back`, async () => {
    vi.useRealTimers();
    const t = setup();
    const cureId = await t.mutation(internal.cure.openForTest, { card });
    const cure = await vi.waitFor(async () => {
      const now = (await t.query(api.cure.watch, { cureId }))!;
      if (now.log.at(-1) !== "given back") throw new Error("not yet");
      return now;
    }, { timeout: 55_000, interval: 250 });
    expect(cure).toMatchObject({ payments: 0, owner: null });
    expect(cure.log.slice(0, log.length)).toEqual(log);
    expect(cure.log.filter((l) => l === "charged").length).toBeLessThanOrEqual(1);
  }, 60_000);
}

test("what the exams can't judge is refused with a reason, not with a red verdict", async () => {
  withMechanic();
  const t = setup();
  const webhook = `async function buy() {} app.post("/webhook", (req) => stripe.webhooks.constructEvent(req.body))`;
  await expect(t.mutation(api.exams.startCustom, { source: webhook })).rejects.toThrow("payment webhook");
  await expect(t.mutation(api.repairs.start, { source: webhook })).rejects.toThrow("payment webhook");
});
