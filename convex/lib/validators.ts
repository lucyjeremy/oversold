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

/** Pull the plug: one step, and what one side of the purchase looks like after it. */
export const plugStep = v.union(
  v.literal("press"), v.literal("check"), v.literal("hold"), v.literal("charge"), v.literal("save"),
  v.literal("tell"), v.literal("refuse"), v.literal("release"), v.literal("stop"), v.literal("resume"),
  v.literal("ben"), v.literal("back"),
);
const person = v.union(v.literal("Ana"), v.literal("Ben"));
export const lane = v.object({
  seat: v.union(v.literal("free"), v.literal("held"), v.literal("sold")),
  owner: v.union(person, v.null()),
  payments: v.array(v.object({ who: person, key: v.union(v.string(), v.null()), refunded: v.optional(v.boolean()) })),
  anaTold: v.union(v.boolean(), v.null()),
  stopped: v.boolean(),
  over: v.boolean(),
  log: v.array(v.object({
    text: v.string(),
    tone: v.union(v.literal("plain"), v.literal("paid"), v.literal("stop"), v.literal("good"), v.literal("bad")),
  })),
});

// The stored shape and the examiner's shape must stay the same type, in both directions.
type Stored = Infer<typeof report>;
export const toStored = (r: Report): Stored => r;
export const fromStored = (r: Stored): Report => r;
export type Attempt = Infer<typeof attempt>;
