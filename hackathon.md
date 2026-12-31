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
- **Last updated:** 2026-12-31T13:13:01Z

## Partner evidence

- **Convex:** runs sample exams, stores receipts, and hosts the live seat that is sold through a careless action and a careful mutation (`convex/schema.ts`, `convex/exams.ts`, `convex/live.ts`, `convex/crons.ts`)
- **Daytona:** runs pasted code in a new sandbox with no network for each shareable receipt (`convex/sandbox.ts`)
- **Sentry:** browser error reports without pasted code or receipt links; off until a DSN is set (`src/reporting.ts`)

## Log

### 2026-12-31 - 91fd076
Built the examiner. It parks every database and payment call, tries the possible orderings with the fewest interruptions first, and judges each one by who was told yes and who paid. Four sample checkouts, each fixing the last one's bug, and three exams (`shared/engine.ts`, `shared/scenarios.ts`, `shared/samples/`).

Added receipts with a link, a live seat in the real database, rate limits, cleanup jobs and an HTTP endpoint for coding agents. Convex features: schema, indexes, queries, mutations, actions, scheduled functions, crons, HTTP actions (`convex/`).

Checked on a local Convex backend: all four samples end to end, and the live seat, which sold 4 times through the careless path and once through the mutation in each of four rounds. The Daytona path has been tested only up to a refused key, where it closes the receipt with a clear message. It has not yet run an exam in a real sandbox.

### 2026-12-31 - d6af951
Put the site online with Convex static hosting and ran the same checks there. All four samples gave the same reports as on the local backend. The live seat sold 4, 4, 4 and 5 times through the careless path, and once each time through the mutation. The sandbox and Sentry are not connected on the live site yet.

### 2026-12-31 - working tree
Connected Daytona on the live site and moved to its v2 API. Pasted code now gets a receipt from a fresh sandbox. Checked live: a failing checkout, a passing one, a syntax error, an endless loop stopped at the time limit, and a request to the internet that was blocked. Sentry is not connected yet (`convex/sandbox.ts`).
