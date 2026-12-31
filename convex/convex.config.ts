import { defineApp } from "convex/server";
import { v } from "convex/values";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import staticHosting from "@convex-dev/static-hosting/convex.config";

// The site owns "/", so our own HTTP endpoints live under /api.
const app = defineApp({
  httpPrefix: "/api",
  env: {
    // Without a key, samples still work and pasted code is checked in the visitor's browser only.
    DAYTONA_API_KEY: v.optional(v.string()),
  },
});
app.use(rateLimiter);
app.use(staticHosting, { httpPrefix: "/" });

export default app;
