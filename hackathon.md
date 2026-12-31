# Hackathon log

- **Project:** Oversold
- **Event:** Build Break
- **What it does:** Crash-tests the checkout your AI wrote. It tries the orders that buyers' clicks can land in, simulates a server crash between any two steps, and replays how the money or the seat gets lost. Then a Mastra agent gets three tries to repair it, and plain code, not AI, marks every try.
- **Live app:** https://judicious-hummingbird-296.convex.site
- **Repo:** https://github.com/lucyjeremy/oversold
- **Frontend:** Convex static hosting
- **Convex deployment:** https://judicious-hummingbird-296.convex.cloud
- **Components:** @convex-dev/workflow (finishes a purchase after the visitor stops it), @convex-dev/rate-limiter (a fair share per visitor), @convex-dev/static-hosting
- **Partner stack:** convex, daytona, mastra
- **Convex features:** schema, indexes, realtime queries, mutations, actions, Node actions, durable workflows, scheduled functions, crons, HTTP actions, components, typed environment variables
- **Auth:** none
- **AI models:** openai/gpt-oss-120b on Groq
- **Started:** 2026-12-31T12:27:44Z
- **Last updated:** 2026-12-31T15:15:19Z

## Review it in two minutes

1. Open the live app and press **Pull the plug**. The same purchase stops at the same moment twice in the real Convex database: a plain action loses Ana's $80, and a workflow carries on and charges her once.
2. Press the first red tile. It is a checkout that Claude Code wrote, and the replay shows where the money goes.
3. Open [a recorded repair](https://judicious-hummingbird-296.convex.site/fix/3ku8k8h9ik4n). The first try locks the seat, the second gives a seat away for free, and the third has not broken in anything we tried.
4. Read `convex/lib/judge.ts` (the whole verdict), `convex/plug.ts` and `convex/mechanic.ts`.

## What is new here

A load test finds a race if the timing happens to line up. Here every database and payment call waits for a scheduler that picks whose call goes next, so trying every choice covers every ordering, and a crash is one more choice. The method is known from CHESS, loom and FoundationDB. What we have not seen before is this on a checkout that you paste into a web page, with an AI that has to pass the same exams. If the search stops early, the page says "No failure yet" instead of "Holds".

## Checked, not claimed

| What | Result | Run it |
| --- | --- | --- |
| 15 Claude Code checkouts, two buyers, double click, declined card | 0 of 15 break | `npm run generate` |
| The same 15, simulated crash in the middle | 9 break: 6 lock the seat, 3 lose the money. 1 more is unclear and not counted | `npm run generate` |
| The same 15, if the buyer never comes back | 15 of 15 break, and so does our own answer | `node evidence/never-returns.mjs` |
| The 6 ordinary routes as they were written, on Postgres (PGlite), without our examiner | 6 of 6 break the same way | `node evidence/crash-originals.mjs` |
| Pull the plug, all four moments, plain action and workflow | The workflow charges once every time | `npm test` |
| Verdicts, ordering counts, Convex functions, sandbox program | 60 tests | `npm test` |

Our own model answer was wrong twice. Both times we fixed it, added the missing case to the exams, and kept a test for it.

## Partner evidence

- **Convex:** the test subject and the server. One purchase runs as a plain action and as a durable workflow, and one seat is sold through a careless action and a careful mutation. It also runs sample exams, stores receipts and updates open pages live (`convex/plug.ts`, `convex/live.ts`, `convex/exams.ts`, `convex/schema.ts`, `convex/crons.ts`)
- **Daytona:** on our server, every pasted checkout and every AI repair runs in a new sandbox with no network, deleted right after (`convex/lib/examRoom.ts`, `convex/sandbox.ts`, `convex/mechanic.ts`)
- **Mastra:** an agent inside a workflow that rewrites a failing checkout until the exams pass or three tries are used, and a second agent that fits pasted code to the exam (`convex/mechanic.ts`)

## Log

### 2026-12-31 - 91fd076
Built the examiner. It parks every database and payment call, tries the possible orderings with the fewest interruptions first, and judges each one by who was told yes and who paid. Four sample checkouts, each fixing the last one's bug, and three exams (`shared/engine.ts`, `shared/scenarios.ts`, `shared/samples/`).

Added receipts with a link, a live seat in the real database, rate limits, cleanup jobs and an HTTP endpoint for coding agents. Convex features: schema, indexes, queries, mutations, actions, scheduled functions, crons, HTTP actions (`convex/`).

Checked on a local Convex backend: all four samples end to end, and the live seat, which sold 4 times through the careless path and once through the mutation in each of four rounds. The Daytona path has been tested only up to a refused key, where it closes the receipt with a clear message. It has not yet run an exam in a real sandbox (done in 8fda63a, below).

### 2026-12-31 - d6af951
Put the site online with Convex static hosting and ran the same checks there. All four samples gave the same reports as on the local backend. The live seat sold 4, 4, 4 and 5 times through the careless path, and once each time through the mutation. The sandbox is not connected on the live site yet.

### 2026-12-31 - 8fda63a
Connected Daytona on the live site and moved to its v2 API. Pasted code now gets a receipt from a fresh sandbox. Checked live: a failing checkout, a passing one, a syntax error, an endless loop stopped at the time limit, and a request to the internet that was blocked. (`convex/sandbox.ts`).

### 2026-12-31 - f35a258
Reviewed the exams before submitting and found that our own "correct" sample was wrong. If a buyer double-clicks with a declined card, it can put a seat back on sale that somebody else has already paid for. The three exams never tried that. Added it as a fourth exam: the old answer breaks in 36 of 202 orderings and stays on the site as "Nearly right", and the new one holds in all 202 (`shared/scenarios.ts`, `shared/samples/`).

The same review led to fairer waiting for locks and timed holds, advice that matches what the replay shows, "No failure yet" when the search stops at 10,000 orderings, limits per visitor through Convex request metadata, a consistency check on sandbox reports, and a job that closes exams that never started (`shared/engine.ts`, `convex/lib/limits.ts`, `convex/exams.ts`, `convex/crons.ts`).

38 tests now cover the verdicts, the ordering counts, the Convex functions, and that Convex and the sandbox program give the same report. GitHub Actions runs them on every push (`tests/`, `.github/workflows/ci.yml`).

### 2026-12-31 - cb129ad
Asked fresh coding sessions for fifteen checkouts, to see whether the exams say anything about real AI code. All fifteen survived every race, so the exams were too easy. Added the crash: the server stops between any two steps, and the buyer comes back later. Nine of the fifteen break there (`shared/engine.ts`, `evidence/`).

Two verdicts against the fifteen were unfair and were our fault. The simulated decline had no error code, and one rewrite treated reserving money as taking it. Fixed both, marked one answer as unclear, and added a second check that runs the six unedited Node routes on Postgres (PGlite) with no examiner involved. It agrees (`evidence/crash-originals.mjs`, `tests/evidence.test.ts`).

Added the mechanic. A Mastra agent rewrites a failing checkout, and each version takes the five exams in a Daytona sandbox while the page updates live. In three of its first four runs on the live site, the first answer failed an exam. On one of the fifteen, the first answer locked the seat, the second gave a seat away for free, and the third passed. A second agent fits pasted code to the exam. Convex features: Node actions, scheduled functions, realtime queries, indexes (`convex/mechanic.ts`, `convex/repairs.ts`, `src/FixPage.tsx`).

### 2026-12-31 - 69ce149
Removed the optional Sentry reporting. It was never connected on the live site, and code that nobody runs does not belong here (`convex/convex.config.ts`, `src/main.tsx`).

### 2026-12-31 - b99adb5
Asked for a cold review before submitting, and it found that our model answer charges Ana a second time if she reloads the page and presses Buy again. All fifteen AI answers get that right. Fixed the answer and added the second visit to the double-click exam. A checkout that returns the wrong shape now gets a clear message instead of five red exams. The verdict moved to its own short file, and the mechanic is registered with Mastra (`shared/samples/box-office.js`, `shared/engine.ts`, `convex/lib/judge.ts`, `convex/mechanic.ts`).

### 2026-12-31 - 7178ca6
The page opened with a bug that AI no longer writes, and the real finding was further down. Now it opens with **Pull the plug**: the visitor stops a purchase in the Convex database at one of four moments and watches a plain action and a Convex workflow deal with it. Convex features: durable workflow component, scheduled functions, realtime queries (`convex/plug.ts`, `shared/plug.ts`, `src/Plug.tsx`).

Corrected our own claims. The crash in the exams is simulated, the Postgres check runs in one process, and the checkouts that hold count on the buyer coming back (`evidence/never-returns.mjs`, `README.md`).

### 2026-12-31 - 41aa205
Ran all four moments on the live site. The workflow side took nine seconds, so its mutations now run inline and it ends in about five. Shared repairs are prepared after a deploy, so that visitors don't wait for the AI's daily quota (`convex/plug.ts`, `convex/repairs.ts`).
