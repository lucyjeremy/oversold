/// <reference types="vite/client" />
import rateLimiter from "@convex-dev/rate-limiter/test";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { runExam } from "../shared/engine";
import { anaLost, anaPaid, ending } from "../shared/plug";
import { sampleHandler, sampleSource } from "../shared/samples";

const modules = import.meta.glob("../convex/**/*.ts");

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
  expect(await t.mutation(internal.repairs.begin, { repairId })).toEqual({ source: "x" });
  expect(await t.mutation(internal.repairs.begin, { repairId })).toBeNull();

  const report = await runExam(sampleHandler("nearly-right"));
  await t.mutation(internal.repairs.addAttempt, { repairId, attempt: { code: "x", note: null, report } });
  await expect(
    t.mutation(internal.repairs.addAttempt, { repairId, attempt: { code: "y", note: null, report: { ...report, passed: true } } }),
  ).rejects.toThrow("contradicts");
  await t.mutation(internal.repairs.fail, { repairId, error: "Stopped." });
  await t.mutation(internal.repairs.addAttempt, { repairId, attempt: { code: "z", note: null, error: "late" } });
  await t.mutation(internal.repairs.finish, { repairId });
  const seen = await t.query(api.repairs.get, { slug });
  expect(seen).toMatchObject({ status: "failed", error: "Stopped." });
  expect(seen!.attempts.map((a) => a.code)).toEqual(["x"]);
});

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
  4: "Nothing broke. Try an earlier moment.",
};

for (const stop of [1, 2, 3, 4]) {
  test(`pull the plug at moment ${stop}: the plain purchase breaks as told, the workflow never does`, async () => {
    vi.useRealTimers();
    const t = setup();
    const ids = await t.mutation(api.plug.pull, { stop });
    const seen = await vi.waitFor(async () => {
      await t.finishInProgressScheduledFunctions().catch(() => {});
      const now = (await t.query(api.plug.watch, ids))!;
      if (!now.plain.over || !now.durable.anaTold || !now.durable.log.some((l) => l.text.startsWith("Ben"))) throw new Error("not yet");
      return now;
    }, { timeout: 20_000, interval: 150 });
    expect(ending(seen.plain).text).toBe(PLAIN_ENDINGS[stop]);
    expect(seen.durable).toMatchObject({ owner: "Ana", seat: "sold", stopped: stop < 4 });
    expect(anaPaid(seen.durable)).toBe(80);
    expect(await t.query(api.plug.totals, {})).toEqual({ pulled: 1, lost: anaLost(seen.plain) ? 1 : 0 });
  }, 30_000);
}
