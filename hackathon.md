# Hackathon log

- **Project:** Oversold
- **Event:** Build Break
- **What it does:** Tests a checkout function for race conditions by trying the orders its database and payment calls could land in, then prints the ordering that breaks it.
- **Live app:** https://judicious-hummingbird-296.convex.site
- **Repo:** https://github.com/lucyjeremy/oversold
- **Frontend:** Convex static hosting
- **Convex deployment:** https://judicious-hummingbird-296.convex.cloud
- **Components:** @convex-dev/rate-limiter, @convex-dev/static-hosting
- **Partner stack:** convex, daytona, sentry
- **Convex features:** schema, indexes, realtime queries, mutations, actions, Node actions, scheduled functions, crons, HTTP actions, components, typed environment variables
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-31T12:27:44Z
- **Last updated:** 2026-12-31T13:38:05Z

## Partner evidence

- **Convex:** runs sample exams, stores receipts, and hosts the live seat that is sold through a careless action and a careful mutation (`convex/schema.ts`, `convex/exams.ts`, `convex/live.ts`, `convex/crons.ts`)
- **Daytona:** runs pasted code in a new sandbox with no network for each shareable receipt (`convex/sandbox.ts`)
- **Sentry:** browser error reports without pasted code or receipt links; wired in, but off until `SENTRY_DSN` is set (`convex/convex.config.ts`, `src/reporting.tsx`)

## Log

### 2026-12-31 - 91fd076
Built the examiner. It parks every database and payment call, tries the possible orderings with the fewest interruptions first, and judges each one by who was told yes and who paid. Four sample checkouts, each fixing the last one's bug, and three exams (`shared/engine.ts`, `shared/scenarios.ts`, `shared/samples/`).

Added receipts with a link, a live seat in the real database, rate limits, cleanup jobs and an HTTP endpoint for coding agents. Convex features: schema, indexes, queries, mutations, actions, scheduled functions, crons, HTTP actions (`convex/`).

Checked on a local Convex backend: all four samples end to end, and the live seat, which sold 4 times through the careless path and once through the mutation in each of four rounds. The Daytona path has been tested only up to a refused key, where it closes the receipt with a clear message. It has not yet run an exam in a real sandbox.

### 2026-12-31 - d6af951
Put the site online with Convex static hosting and ran the same checks there. All four samples gave the same reports as on the local backend. The live seat sold 4, 4, 4 and 5 times through the careless path, and once each time through the mutation. The sandbox and Sentry are not connected on the live site yet.

### 2026-12-31 - 8fda63a
Connected Daytona on the live site and moved to its v2 API. Pasted code now gets a receipt from a fresh sandbox. Checked live: a failing checkout, a passing one, a syntax error, an endless loop stopped at the time limit, and a request to the internet that was blocked. Sentry is not connected yet (`convex/sandbox.ts`).

### 2026-12-31 - f35a258
Reviewed the exams before submitting and found that our own "correct" sample was wrong. If a buyer double-clicks with a declined card, it can put a seat back on sale that somebody else has already paid for. The three exams never tried that. Added it as a fourth exam: the old answer breaks in 36 of 202 orderings and stays on the site as "Nearly right", and the new one holds in all 202 (`shared/scenarios.ts`, `shared/samples/`).

The same review led to fairer waiting for locks and timed holds, advice that matches what the replay shows, "No failure yet" when the search stops at 10,000 orderings, limits per visitor through Convex request metadata, a consistency check on sandbox reports, and a job that closes exams that never started (`shared/engine.ts`, `convex/lib/limits.ts`, `convex/exams.ts`, `convex/crons.ts`).

38 tests now cover the verdicts, the ordering counts, the Convex functions, and that Convex and the sandbox program give the same report. GitHub Actions runs them on every push (`tests/`, `.github/workflows/ci.yml`).
