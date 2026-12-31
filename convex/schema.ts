import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { attempt, lane, repairStage, repairStatus, report, whereRun } from "./lib/validators";

export default defineSchema({
  /** One official exam. The slug is the only way to open it, and it is unguessable. */
  exams: defineTable({
    slug: v.string(),
    sampleId: v.union(v.string(), v.null()),
    source: v.string(),
    where: whereRun,
    status: v.union(v.literal("waiting"), v.literal("running"), v.literal("done"), v.literal("failed")),
    error: v.optional(v.string()),
    report: v.optional(report),
    finishedAt: v.optional(v.number()),
  })
    .index("by_slug", ["slug"])
    .index("by_status_and_finishedAt", ["status", "finishedAt"]),

  /** One checkout on the mechanic's bench, with every version it tried. */
  repairs: defineTable({
    slug: v.string(),
    sampleId: v.union(v.string(), v.null()),
    source: v.string(),
    engine: v.number(),
    status: repairStatus,
    stage: repairStage,
    attempts: v.array(attempt),
    error: v.optional(v.string()),
    finishedAt: v.optional(v.number()),
  })
    .index("by_slug", ["slug"])
    .index("by_sampleId", ["sampleId"])
    .index("by_status_and_finishedAt", ["status", "finishedAt"]),

  /** One row, updated in the same transaction that finishes an exam. */
  totals: defineTable({
    exams: v.number(),
    failed: v.number(),
    extraSeats: v.number(),
  }),

  /** Pull the plug: one side of one purchase. Two rows per visitor, so the sides never wait for each other. */
  plugs: defineTable({
    side: v.union(v.literal("plain"), v.literal("durable")),
    stop: v.number(),
    lane,
  }),
  plugTotals: defineTable({ pulled: v.number(), lost: v.number() }),

  /** The live seat: the same crowd sent at our own database, twice. */
  rounds: defineTable({
    buyers: v.number(),
    /** What the careless path believes about the seat. */
    carelessSeatFree: v.boolean(),
    carefulSeatFree: v.boolean(),
  }),
  sales: defineTable({
    roundId: v.id("rounds"),
    path: v.union(v.literal("careless"), v.literal("careful")),
    buyer: v.number(),
    sold: v.boolean(),
  }).index("by_roundId", ["roundId"]),
});
