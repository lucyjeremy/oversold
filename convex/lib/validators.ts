import { v, type Infer } from "convex/values";
import type { Report } from "../../shared/types";

export const whereRun = v.union(v.literal("convex"), v.literal("daytona"));

const rule = v.union(
  v.literal("sold-twice"),
  v.literal("charged-twice"),
  v.literal("charged-no-seat"),
  v.literal("seat-not-paid"),
  v.literal("seat-stuck"),
  v.literal("never-finished"),
);

const step = v.object({
  call: v.number(),
  who: v.string(),
  kind: v.union(
    v.literal("read"), v.literal("write"), v.literal("transaction"), v.literal("charge"),
    v.literal("refund"), v.literal("wait"), v.literal("answer"), v.literal("crash"),
  ),
  text: v.string(),
});

export const report = v.object({
  engine: v.number(),
  passed: v.boolean(),
  scenarios: v.array(
    v.object({
      id: v.union(
        v.literal("last-seat"), v.literal("double-click"), v.literal("declined-card"), v.literal("declined-double-click"),
        v.literal("crash"),
      ),
      tried: v.number(),
      broken: v.number(),
      complete: v.boolean(),
      rule: v.union(rule, v.null()),
      finding: v.union(v.string(), v.null()),
      steps: v.array(step),
    }),
  ),
  crowd: v.object({
    buyers: v.number(),
    winners: v.array(v.string()),
    paid: v.number(),
    taken: v.number(),
    finished: v.boolean(),
  }),
});

export const repairStatus = v.union(v.literal("waiting"), v.literal("running"), v.literal("done"), v.literal("failed"));
/** What the mechanic is busy with while a repair runs. */
export const repairStage = v.union(v.literal("writing"), v.literal("testing"));

/** One version of the code and its marks. The first is always the original, so it has no note. */
export const attempt = v.object({
  code: v.string(),
  note: v.union(v.string(), v.null()),
  report: v.optional(report),
  error: v.optional(v.string()),
});

/** A game about the last seat: who is at the counter, and what the database saw them do. */
export const role = v.union(v.literal("first"), v.literal("second"));
export const gameMode = v.union(v.literal("robbed"), v.literal("race"), v.literal("thief"), v.literal("friend"));
export const line = v.object({
  who: role,
  /** Whose name is on the seat after this. */
  owner: v.union(role, v.null()),
  what: v.union(
    v.literal("presses"), v.literal("looks"), v.literal("saved"), v.literal("charged"), v.literal("same payment"),
    v.literal("refunded"), v.literal("told yes"), v.literal("told no"), v.literal("stopped"), v.literal("an hour"),
  ),
});
/** The shop that can't be robbed: what a step can do, and what the page can show. */
export const cureStep = v.union(
  v.literal("back"), v.literal("held"), v.literal("charged"), v.literal("saved"), v.literal("told"),
  v.literal("cancelled"), v.literal("given back"), v.literal("ben"),
);
export const cureLine = v.union(cureStep, v.literal("presses"), v.literal("stopped"), v.literal("same payment"), v.literal("ben refused"));

// The stored shape and the examiner's shape must stay the same type, in both directions.
type Stored = Infer<typeof report>;
export const toStored = (r: Report): Stored => r;
export const fromStored = (r: Stored): Report => r;
export type Attempt = Infer<typeof attempt>;
