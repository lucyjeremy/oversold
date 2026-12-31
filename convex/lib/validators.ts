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
    v.literal("refund"), v.literal("wait"), v.literal("answer"),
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

// The stored shape and the examiner's shape must stay the same type, in both directions.
type Stored = Infer<typeof report>;
export const toStored = (r: Report): Stored => r;
export const fromStored = (r: Stored): Report => r;
