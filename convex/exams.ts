import { ConvexError, v } from "convex/values";
import { MAX_SOURCE } from "../shared/compile";
import { runExam } from "../shared/engine";
import { SCENARIOS } from "../shared/scenarios";
import type { Report } from "../shared/types";
import { isSample, sampleHandler, sampleSource } from "../shared/samples";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  env, internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx,
} from "./_generated/server";
import { take } from "./lib/limits";
import { report } from "./lib/validators";

const DAY = 24 * 60 * 60 * 1000;
const KEEP_FOR = 30 * DAY;

export function newSlug() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

/** Our own samples run in Convex. They are part of this repo, so they need no sandbox. */
export const startSample = mutation({
  args: { sampleId: v.string() },
  returns: v.string(),
  handler: async (ctx, { sampleId }) => {
    if (!isSample(sampleId)) throw new ConvexError("There is no sample with that name.");
    await take(ctx, "sampleExam");
    const slug = newSlug();
    const examId = await ctx.db.insert("exams", {
      slug, sampleId, source: sampleSource(sampleId), where: "convex", status: "waiting",
    });
    await ctx.scheduler.runAfter(0, internal.exams.runSample, { examId });
    return slug;
  },
});

/** Pasted code never runs in Convex. It goes to a throwaway Daytona sandbox with no network. */
export const startCustom = mutation({
  args: { source: v.string() },
  returns: v.string(),
  handler: async (ctx, { source }) => {
    return await createCustom(ctx, source);
  },
});

export const startFromApi = internalMutation({
  args: { source: v.string() },
  returns: v.string(),
  handler: async (ctx, { source }) => await createCustom(ctx, source),
});

async function createCustom(ctx: MutationCtx, source: string) {
  if (!source.trim()) throw new ConvexError("Paste a checkout first.");
  if (source.length > MAX_SOURCE) throw new ConvexError(`Keep it under ${MAX_SOURCE} characters.`);
  if (!env.DAYTONA_API_KEY) throw new ConvexError("The sandbox is not connected on this deployment.");
  await take(ctx, "sandboxExam");
  const slug = newSlug();
  const examId = await ctx.db.insert("exams", {
    slug, sampleId: null, source, where: "daytona", status: "waiting",
  });
  await ctx.scheduler.runAfter(0, internal.sandbox.run, { examId });
  return slug;
}

export const runSample = internalAction({
  args: { examId: v.id("exams") },
  returns: v.null(),
  handler: async (ctx, { examId }) => {
    const exam = await ctx.runMutation(internal.exams.begin, { examId });
    if (!exam?.sampleId || !isSample(exam.sampleId)) return null;
    try {
      const result = await runExam(sampleHandler(exam.sampleId));
      await ctx.runMutation(internal.exams.finish, { examId, report: result });
    } catch (error) {
      console.error(error);
      await ctx.runMutation(internal.exams.fail, { examId, error: "The exam stopped early. Try again." });
    }
    return null;
  },
});

/** Claims the exam, so a job that is delivered twice only runs once. */
export const begin = internalMutation({
  args: { examId: v.id("exams") },
  returns: v.union(v.object({ source: v.string(), sampleId: v.union(v.string(), v.null()) }), v.null()),
  handler: async (ctx, { examId }) => {
    const exam = await ctx.db.get("exams", examId);
    if (exam?.status !== "waiting") return null;
    await ctx.db.patch("exams", examId, { status: "running" });
    await ctx.scheduler.runAfter(3 * 60 * 1000, internal.exams.expire, { examId });
    return { source: exam.source, sampleId: exam.sampleId };
  },
});

export const finish = internalMutation({
  args: { examId: v.id("exams"), report },
  returns: v.null(),
  handler: async (ctx, { examId, report }) => {
    const exam = await ctx.db.get("exams", examId);
    if (exam?.status !== "running") return null;
    if (!addsUp(report)) throw new Error("The report contradicts itself.");
    await ctx.db.patch("exams", examId, { status: "done", report, finishedAt: Date.now() });

    const add = {
      exams: 1,
      failed: report.passed ? 0 : 1,
      extraSeats: Math.max(0, report.crowd.winners.length - 1),
    };
    const totals = await ctx.db.query("totals").first();
    if (!totals) await ctx.db.insert("totals", add);
    else {
      await ctx.db.patch("totals", totals._id, {
        exams: totals.exams + add.exams,
        failed: totals.failed + add.failed,
        extraSeats: totals.extraSeats + add.extraSeats,
      });
    }
    return null;
  },
});

/** A report from the sandbox was written next to untrusted code, so check that it holds together. */
export function addsUp(report: Report) {
  const everyExam =
    report.scenarios.length === SCENARIOS.length && report.scenarios.every((s, i) => s.id === SCENARIOS[i].id);
  const passed =
    report.scenarios.every((s) => s.rule === null) && report.crowd.winners.length === 1 && report.crowd.finished;
  return everyExam && report.passed === passed;
}

export const fail = internalMutation({
  args: { examId: v.id("exams"), error: v.string() },
  returns: v.null(),
  handler: async (ctx, { examId, error }) => {
    await stop(ctx, examId, error);
    return null;
  },
});

/** An action can die without a word. This makes sure its receipt doesn't print forever. */
export const expire = internalMutation({
  args: { examId: v.id("exams") },
  returns: v.null(),
  handler: async (ctx, { examId }) => {
    await stop(ctx, examId, "The exam took too long and was stopped.");
    return null;
  },
});

async function stop(ctx: MutationCtx, examId: Id<"exams">, error: string) {
  const exam = await ctx.db.get("exams", examId);
  if (exam?.status !== "running" && exam?.status !== "waiting") return;
  await ctx.db.patch("exams", examId, { status: "failed", error, finishedAt: Date.now() });
}

/** For an exam whose job never started at all, so `expire` was never booked. */
export const closeSilent = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const waiting = await ctx.db
      .query("exams")
      .withIndex("by_status_and_finishedAt", (q) => q.eq("status", "waiting"))
      .take(100);
    for (const exam of waiting) {
      if (exam._creationTime < Date.now() - 10 * 60 * 1000) await stop(ctx, exam._id, "The exam never started. Try again.");
    }
    return null;
  },
});

const publicExam = v.object({
  slug: v.string(),
  sampleId: v.union(v.string(), v.null()),
  source: v.string(),
  where: v.union(v.literal("convex"), v.literal("daytona")),
  status: v.union(v.literal("waiting"), v.literal("running"), v.literal("done"), v.literal("failed")),
  error: v.optional(v.string()),
  report: v.optional(report),
  createdAt: v.number(),
});

async function load(ctx: { db: MutationCtx["db"] | import("./_generated/server").QueryCtx["db"] }, slug: string) {
  const exam = await ctx.db.query("exams").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
  if (!exam) return null;
  const { sampleId, source, where, status, error, report } = exam;
  return { slug, sampleId, source, where, status, error, report, createdAt: exam._creationTime };
}

export const get = query({
  args: { slug: v.string() },
  returns: v.union(publicExam, v.null()),
  handler: async (ctx, { slug }) => await load(ctx, slug),
});

export const getForApi = internalQuery({
  args: { slug: v.string() },
  returns: v.union(publicExam, v.null()),
  handler: async (ctx, { slug }) => await load(ctx, slug),
});

export const frontDoor = query({
  args: {},
  returns: v.object({ exams: v.number(), failed: v.number(), extraSeats: v.number(),
    sandbox: v.boolean(),
    mechanic: v.boolean(),
    /** Safe to publish: a Sentry DSN can only send reports. */
    sentryDsn: v.union(v.string(), v.null()),
  }),
  handler: async (ctx) => {
    const totals = await ctx.db.query("totals").first();
    return {
      exams: totals?.exams ?? 0,
      failed: totals?.failed ?? 0,
      extraSeats: totals?.extraSeats ?? 0,
      sandbox: Boolean(env.DAYTONA_API_KEY),
      mechanic: Boolean(env.AI_API_KEY && env.AI_MODEL && env.DAYTONA_API_KEY),
      sentryDsn: env.SENTRY_DSN || null,
    };
  },
});

export const removeOld = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    let more = false;
    for (const status of ["done", "failed"] as const) {
      const old = await ctx.db
        .query("exams")
        .withIndex("by_status_and_finishedAt", (q) => q.eq("status", status).lt("finishedAt", Date.now() - KEEP_FOR))
        .take(50);
      for (const exam of old) await ctx.db.delete("exams", exam._id);
      more ||= old.length === 50;
    }
    if (more) await ctx.scheduler.runAfter(0, internal.exams.removeOld, {});
    return null;
  },
});
