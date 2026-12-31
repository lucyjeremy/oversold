# Hackathon log

- **Project:** Oversold
- **Event:** Build Break
- **What it does:** Tests a checkout for race conditions and crashes by trying the orders its steps could land in and stopping the server between them, then lets an AI repair it under the same exams.
- **Live app:** https://judicious-hummingbird-296.convex.site
- **Repo:** https://github.com/lucyjeremy/oversold
- **Frontend:** Convex static hosting
- **Convex deployment:** https://judicious-hummingbird-296.convex.cloud
- **Components:** @convex-dev/rate-limiter, @convex-dev/static-hosting
- **Partner stack:** convex, daytona, mastra, sentry
- **Convex features:** schema, indexes, realtime queries, mutations, actions, Node actions, scheduled functions, crons, HTTP actions, components, typed environment variables
- **Auth:** none
- **AI models:** an open model on Groq, set by `AI_MODEL` on the deployment
- **Started:** 2026-12-31T12:27:44Z
- **Last updated:** 2026-12-31T14:08:35Z

## Partner evidence

- **Convex:** runs sample exams, stores receipts, and hosts the live seat that is sold through a careless action and a careful mutation (`convex/schema.ts`, `convex/exams.ts`, `convex/live.ts`, `convex/crons.ts`)
- **Daytona:** runs every piece of code we did not write, pasted checkouts and the mechanic's versions, in new sandboxes with no network (`convex/lib/examRoom.ts`, `convex/sandbox.ts`, `convex/mechanic.ts`)
- **Mastra:** an agent inside a workflow that rewrites a failing checkout until the exams pass or three tries are used, and a second agent that fits pasted code to the exam (`convex/mechanic.ts`)
- **Sentry:** reports broken pages, sandboxes that never start and an AI that is out of quota, without pasted code; wired in, but off until `SENTRY_DSN` is set (`src/reporting.tsx`, `convex/lib/reportError.ts`)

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

### 2026-12-31 - cb129ad
Asked fresh coding sessions for fifteen checkouts, to see whether the exams say anything about real AI code. All fifteen survived every race, so the exams were too easy. Added the crash: the server stops between any two steps, and the buyer comes back later. Nine of the fifteen break there (`shared/engine.ts`, `evidence/`).

Two verdicts against the fifteen were unfair and were our fault. The simulated decline had no error code, and one rewrite treated reserving money as taking it. Fixed both, marked one answer as unclear, and added a second check that runs the six unedited Node routes on a real Postgres with no examiner involved. It agrees (`evidence/crash-originals.mjs`, `tests/evidence.test.ts`).

Added the mechanic. A Mastra agent rewrites a failing checkout, and each version takes the five exams in a Daytona sandbox while the page updates live. In three of its first four runs on the live site, the first answer failed an exam. On one of the fifteen, the first answer locked the seat, the second gave a seat away for free, and the third held up. A second agent fits pasted code in any language to the exam. Convex features: Node actions, scheduled functions, realtime queries, indexes (`convex/mechanic.ts`, `convex/repairs.ts`, `src/FixPage.tsx`).
