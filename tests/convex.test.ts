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
import { anaLost, anaPaid, ending } from "../shared/plug";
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
  for (let i = 0; i < 5; i++) await greedy.mutation(api.live.start, {});
  await expect(greedy.mutation(api.live.start, {})).rejects.toThrow("busy");
  await other.mutation(api.live.start, {});
});

test("pasted code is refused without a sandbox, and never runs in Convex", async () => {
  const t = setup();
  await expect(t.mutation(api.exams.startCustom, { source: "async function buy(){}" })).rejects.toThrow("sandbox is not connected");
  await expect(t.mutation(api.exams.startCustom, { source: " " })).rejects.toThrow("Paste a checkout");
  await expect(t.mutation(api.exams.startSample, { sampleId: "toString" })).rejects.toThrow("no sample");
});

test("the rate limit stops a flood", async () => {
  const t = setup();
  for (let i = 0; i < 10; i++) await t.mutation(api.live.start, {});
  await expect(t.mutation(api.live.start, {})).rejects.toThrow("busy");
});

test("the careful path sells the live seat exactly once", async () => {
  const t = setup();
  await t.mutation(api.live.start, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const round = await t.query(api.live.latest, {});
  expect(round!.careful).toMatchObject({ answered: 30 });
  expect(round!.careful.sold).toHaveLength(1);
  expect(round!.careless.answered).toBe(30);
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

const PLAIN_ENDINGS: Record<number, string> = {
  1: "You got lucky. Nobody lost money, and Ben has the seat.",
  2: "Ana paid $80. Ben has her seat.",
  3: "Ana paid $80. The seat is in her name, and she is told it is taken.",
};

for (const stop of [1, 2, 3]) {
  test(`pull the plug at moment ${stop}: the plain purchase breaks as told, the workflow never does`, async () => {
    vi.useRealTimers();
    const t = setup();
    const ids = await t.mutation(api.plug.pull, { stop });
    const seen = await vi.waitFor(async () => {
      await t.finishInProgressScheduledFunctions().catch(() => {});
      const now = (await t.query(api.plug.watch, ids))!;
      if (!now.plain.over || !now.durable.over || !now.durable.log.some((l) => l.text.startsWith("Ben"))) throw new Error("not yet");
      return now;
    }, { timeout: 25_000, interval: 150 });
    expect(ending(seen.plain).text).toBe(PLAIN_ENDINGS[stop]);
    // The refusal is what the same code answers when it runs a second time.
    expect(seen.plain.log.slice(-2).map((l) => l.text)).toEqual(["Ana presses Buy again", "Ana is told: taken"]);
    expect(seen.durable).toMatchObject({ owner: "Ana", seat: "sold", stopped: true, anaTold: true });
    expect(anaPaid(seen.durable)).toBe(80);
    expect(await t.query(api.plug.totals, {})).toEqual({ pulled: 1, lost: anaLost(seen.plain) ? 1 : 0 });
  }, 40_000);
}

test("if the payment never works, the workflow gives the seat back", async () => {
  vi.useRealTimers();
  const t = setup();
  const plugId = await t.mutation(internal.plug.beginWithoutPayments, {});
  const lane = await vi.waitFor(async () => {
    await t.finishInProgressScheduledFunctions().catch(() => {});
    const row = await t.run((ctx) => ctx.db.get("plugs", plugId));
    if (!row!.lane.over) throw new Error("not yet");
    return row!.lane;
  }, { timeout: 25_000, interval: 150 });
  expect(lane).toMatchObject({ seat: "free", owner: null, anaTold: false });
  expect(anaPaid(lane)).toBe(0);
  expect(await t.mutation(internal.plug.step, { plugId, what: "ben" })).toBe(true);
}, 40_000);

test("pull accepts only the three moments", async () => {
  const t = setup();
  for (const stop of [0, 4, 1.5]) await expect(t.mutation(api.plug.pull, { stop })).rejects.toThrow("no such moment");
});
