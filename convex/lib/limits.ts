import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError } from "convex/values";
import { components } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";

// Each kind of work has a share for one visitor and a share for everyone. The first stops one script
// from locking the others out. The second caps how much work can start at all.
const limits = new RateLimiter(components.rateLimiter, {
  sampleExam: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 60 },
  sampleExamEach: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 10 },
  sandboxExam: { kind: "token bucket", rate: 120, period: HOUR, capacity: 6 },
  sandboxExamEach: { kind: "token bucket", rate: 60, period: HOUR, capacity: 4 },
  // Counted in AI requests. A repair takes three.
  ai: { kind: "token bucket", rate: 90, period: 24 * HOUR, capacity: 60 },
  aiEach: { kind: "token bucket", rate: 12, period: HOUR, capacity: 9 },
  plug: { kind: "token bucket", rate: 400, period: HOUR, capacity: 25 },
  plugEach: { kind: "token bucket", rate: 90, period: HOUR, capacity: 10 },
  liveRound: { kind: "token bucket", rate: 120, period: HOUR, capacity: 10 },
  liveRoundEach: { kind: "token bucket", rate: 40, period: HOUR, capacity: 5 },
});

export async function take(ctx: MutationCtx, name: "sampleExam" | "sandboxExam" | "liveRound" | "plug" | "ai", count = 1) {
  const { ip } = await ctx.meta.getRequestMetadata();
  const mine = ip ? await limits.limit(ctx, `${name}Each`, { key: bucket(ip), count }) : null;
  const all = mine && !mine.ok ? mine : await limits.limit(ctx, name, { count });
  if (!all.ok) {
    const seconds = Math.ceil((all.retryAfter ?? 1000) / 1000);
    throw new ConvexError(`The box office is busy. Try again in ${seconds < 120 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`}.`);
  }
}

/** One of 4,096 buckets. Many addresses share each one, so what is stored can't be traced back to an address. */
function bucket(ip: string) {
  let hash = 2166136261;
  for (let i = 0; i < ip.length; i++) hash = Math.imul(hash ^ ip.charCodeAt(i), 16777619);
  return `visitor-${(hash >>> 0) % 4096}`;
}
