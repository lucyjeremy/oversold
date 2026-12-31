import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

// There is no sign-in and mutations don't see IP addresses, so these are shared by everyone.
// They cap what a busy day can cost. They don't stop one visitor from using the whole share.
export const limits = new RateLimiter(components.rateLimiter, {
  sampleExam: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 60 },
  sandboxExam: { kind: "token bucket", rate: 120, period: HOUR, capacity: 20 },
  liveRound: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 10 },
});
