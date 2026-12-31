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
    // The mechanic. Any OpenAI-compatible API works. Without a key and a model the buttons are hidden.
    AI_API_KEY: v.optional(v.string()),
    AI_MODEL: v.optional(v.string()),
    AI_BASE_URL: v.optional(v.string()),
    // Turns on browser error reports. No rebuild needed, because the page asks for it.
    SENTRY_DSN: v.optional(v.string()),
  },
});
app.use(rateLimiter);
app.use(staticHosting, { httpPrefix: "/" });

export default app;
