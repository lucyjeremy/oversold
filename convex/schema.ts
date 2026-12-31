import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { attempt, cureLine, gameMode, line, repairStage, repairStatus, report, role, whereRun } from "./lib/validators";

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

  /** One seat, one of the fifteen shops, and two people at the counter. */
  games: defineTable({
    slug: v.string(),
    shop: v.string(),
    mode: gameMode,
    round: v.number(),
    /** The shop's own database, row by row, as JSON. Every shop has its own idea of a row. */
    rows: v.record(v.string(), v.string()),
    charges: v.array(v.object({ id: v.string(), who: role, key: v.union(v.string(), v.null()), refunded: v.boolean() })),
    told: v.array(v.object({ who: role, ok: v.boolean(), words: v.string() })),
    log: v.array(line),
    /** How far the clock of the shop has moved on. */
    hours: v.number(),
    /** The purchase that has a transaction open. Everybody else waits. */
    lock: v.union(v.id("runs"), v.null()),
    /** The secrets of the one or two people who play, and which of them is the first buyer. */
    tokens: v.array(v.string()),
    buyer: v.number(),
    /** Rounds won, in the order of the tokens. */
    wins: v.array(v.number()),
  }).index("by_slug", ["slug"]),

  /** One press of Buy: one server that runs the shop's code until it answers or dies. */
  runs: defineTable({
    gameId: v.id("games"),
    round: v.number(),
    who: role,
    state: v.union(v.literal("waiting"), v.literal("running"), v.literal("dead"), v.literal("done")),
    cutAfter: v.union(v.literal("charged"), v.literal("saved"), v.null()),
  }).index("by_gameId_and_round", ["gameId", "round"]),

  /** A purchase in the shop that can't be robbed. */
  cures: defineTable({
    log: v.array(cureLine),
    down: v.boolean(),
    stops: v.number(),
    payments: v.array(v.string()),
    owner: v.union(v.literal("you"), v.literal("ben"), v.null()),
    /** For the tests: a card that never answers, or one that charges and never says so. */
    card: v.union(v.literal("works"), v.literal("dead"), v.literal("mute")),
  }),
});
