# Hackathon log

- **Project:** Oversold
- **Event:** Build Break
- **What it does:** You buy the last seat. Your card is charged, the server dies, and the shop says it's sold. Claude Code wrote that shop. We asked for 15, crashed them all, and 9 broke. You can buy from any of them, hold the plug yourself, or take a friend's seat with a link. One shop survives every stop: it is a Convex workflow. Then take the question home, because your coding agent can answer it for your own checkout.
- **Live app:** https://judicious-hummingbird-296.convex.site
- **Repo:** https://github.com/lucyjeremy/oversold
- **Frontend:** Convex static hosting
- **Convex deployment:** https://judicious-hummingbird-296.convex.cloud
- **Components:** @convex-dev/workflow (the shop that survives, and every AI repair), @convex-dev/rate-limiter (a fair share per visitor), @convex-dev/static-hosting
- **Partner stack:** convex, daytona, mastra
- **Convex features:** schema, indexes, realtime queries, mutations, actions, Node actions, durable workflows, scheduled functions, crons, HTTP actions, components, typed environment variables
- **Auth:** none. A game has one secret per player, and the live query never returns it
- **AI models:** openai/gpt-oss-120b on Groq (repairs). The fifteen shops were written by Claude Code
- **Started:** 2026-12-31T12:27:44Z
- **Last updated:** 2026-12-31T18:47:15Z

## Review it in two minutes

1. Open the live app and press **Buy seat A1**. Eight seconds later you have paid and Ben has your seat. The shop is real AI code, and every step of it is a transaction in the Convex database.
2. Press **Now you hold the plug** and take the seat from Ana, our bot. **Rob a friend** plays the same game on two phones, with a score. **Race Ben for it** is a race that you can win.
3. Press **Now try it on Convex**. Buy there, and pull its plug up to eight times while Ben tries to get in.
4. Read `convex/buy.ts` (a stranger's code on a live database, with a server that can die between any two calls), `convex/cure.ts` (the workflow) and `convex/lib/judge.ts` (the verdict, with no AI in it).

## Checked, not claimed

| What | Result | Run it |
| --- | --- | --- |
| Buying in all 15 shops on Convex, with a stop | 9 end red, 5 give you the seat, 1 is unclear because of our question | `npm test` |
| The plug after each step, two friends who press at once, the race both ways, strangers, spectators | Every ending is what the database says | `npm test` |
| The workflow, stopped 8 times, with Ben at the door, a dead card, and a payment whose answer is lost | One charge, or the payment is cancelled and the seat is free again | `npm test` |
| The live site: a purchase in every shop, then 20 games at once | All 16 end as their doors say, and all 20 end right, the slowest after 4.2 seconds | `node evidence/live.mjs` |
| The same 15 in a simulation of every ordering | 0 break with two buyers, a double click or a declined card. 9 break in a crash | `npm run generate` |
| The 6 ordinary routes as they were written, on Postgres (PGlite) | 6 of 6 break | `node evidence/crash-originals.mjs` |
| If the buyer never comes back | All 14 that we count fail, and so does our own answer | `node evidence/never-returns.mjs` |
| Our own answer, every situation with 2 or 3 clicks | 0 of 312 break it, in 280,128 orderings | `node evidence/our-answer.mjs` |
| An AI repairing the 9 broken shops, three tries each | 5 repaired, and 7 first answers failed | `npm test` |

80 tests run on every push.

## Partner evidence

- **Convex:** the shop floor. Each call of a shop is one transaction on the game's document, both phones follow one live query, and one mutation decides which moment the plug hit (`convex/buy.ts`). The shop that survives is a durable workflow (`convex/cure.ts`), and so is every repair (`convex/repairs.ts`)
- **Daytona:** every pasted checkout and every try of the AI runs in a new sandbox with no network, deleted right after (`convex/lib/examRoom.ts`, `convex/sandbox.ts`)
- **Mastra:** each try is a Mastra workflow with two steps, an agent that writes and a sandbox that examines (`convex/mechanic.ts`)

## Log

### 2026-12-31 - 91fd076
Built the examiner. It parks every database and payment call, tries the possible orderings with the fewest interruptions first, and judges each one by who was told yes and who paid (`shared/engine.ts`, `shared/scenarios.ts`). Added receipts with a link, a live sale, rate limits, cleanup jobs and an HTTP endpoint for coding agents (`convex/`).

### 2026-12-31 - d6af951
Put the site online with Convex static hosting and ran the same checks there.

### 2026-12-31 - 8fda63a
Connected Daytona and moved to its v2 API. Checked live: a failing checkout, a passing one, a syntax error, an endless loop that was stopped, and a request to the internet that was blocked (`convex/sandbox.ts`).

### 2026-12-31 - f35a258
Reviewed the exams and found that our own "correct" sample was wrong: after a declined double click it can sell a seat that somebody has paid for. Added that as a fourth exam. The old answer stays as "Nearly right" (`shared/scenarios.ts`).

### 2026-12-31 - cb129ad
Asked fresh Claude Code sessions for fifteen checkouts. All survived every race, so the exams were too easy. Added the crash, and nine of the fifteen break (`evidence/`). Two verdicts were unfair and were our fault, so we fixed them, marked one answer as unclear, and added a second check that runs the six unedited routes on Postgres (PGlite) without our examiner. Added the mechanic, a Mastra agent whose versions are marked in a Daytona sandbox (`convex/mechanic.ts`, `convex/repairs.ts`).

### 2026-12-31 - 69ce149
Removed the optional Sentry reporting. It was never connected on the live site.

### 2026-12-31 - b99adb5
A cold review found that our model answer charges Ana again if she reloads after the sale. Fixed it and added the case to the exams. The verdict moved to its own short file (`convex/lib/judge.ts`).

### 2026-12-31 - 7178ca6
The page opened with a bug that AI no longer writes. Now it opened with a plug: the visitor stops a purchase in the Convex database and watches a plain action and a workflow deal with it. Corrected our own claims about what is simulated.

### 2026-12-31 - 41aa205
The workflow side took nine seconds on the live site, so its mutations now run inline.

### 2026-12-31 - 41d1e8b
Recording the demo showed that a visitor's own code box still held the AI's code. Fixed.

### 2026-12-31 - 975848d
Three independent reviews tried to break the new version, and all three were right about something.

- The model answer was wrong again, when one of two clicks is declined. Now each hold has one request and one payment, and a script attacks it with all 312 situations of two or three clicks (`shared/samples/box-office.js`, `evidence/our-answer.mjs`).
- The workflow had no way out when the payment never works, and would have locked the seat like the checkouts we criticise. Now it gives the seat back (now in `convex/cure.ts`).
- Three green tiles said "Holds" although the search had not finished (`shared/engine.ts`, now `src/Doors.tsx`).

Ran the mechanic on the nine broken checkouts. It repaired five. For five of the nine, a try that fixed the crash gave a seat away for free (`evidence/repairs.json`).

### 2026-12-31 - ffea9f7
A last jury found the irony: we tell people to survive a stopped server, and our own AI repair was one long action that did not. Now it is a Convex workflow that remembers every finished try, and each try gets its own Daytona sandbox. A test stops the server right after a try was saved, and the repair goes on without repeating it (`convex/repairs.ts`, `convex/mechanic.ts`, `tests/convex.test.ts`).

The exams can't judge a durable workflow, because they only know code that is gone after a stop. The page says so now instead of failing one (`src/BoxOffice.tsx`, now `src/TestPage.tsx`). The README also says how we asked for the fifteen: six of the questions were in a hurry, and no session could run its code.

### 2026-12-31 - 6843488
Four new judges compared the app with the strongest entries of the week, and all four named the same gap: the best minute happened to Ana, not to the visitor. So we rebuilt the front page. You buy, you pay, and you lose the seat.

- The fifteen AI answers used to be tiles with a replay. Now they are shops that sell to you on the real database, with their code exactly as it is stored in `evidence/`. A stop is a run that is marked dead: its next call never returns, so not even the shop's own error handling can tidy up (`convex/buy.ts`, `src/Game.tsx`).
- You can hold the plug against a bot, or against a friend with a link. Whoever is first after the stop gets the seat, decided by one transaction.
- The workflow can be stopped live, up to eight times (`convex/cure.ts`).
- The laboratory moved to `/test`. We removed the AI rewrite of pasted code, because it once blamed a sound route for a bug that it did not have. For webhooks, clean-up jobs and workflows the page now says that it can't judge them (`shared/mechanic.ts`, `src/TestPage.tsx`).

### 2026-12-31 - b9494e1
The same four judges and one bug hunter went through the new front page. All of them found the same unfair sentence: "Ben was faster than you", although nobody could press before Ben was done. Now the page says that we let him in, and there is a real race that you can win.

- Two friends who pressed at the same moment could both pay in a shop that locks its row, because our adapter did not lock it. Now it does, as Postgres would (`convex/buy.ts`).
- A plug that was pulled too early ended a round between friends for good. A purchase whose browser went away waited for ever. Both have a test now.
- The workflow shop had no second buyer, so "you can't rob it" was only a claim. Now Ben tries to get in after the first stop. And if no answer ever comes from the card, it cancels the payment before it gives the seat back (`convex/cure.ts`).
- Every door says how we asked for that shop. The doors show something that we had missed: all six shops that wrote their own Postgres and Stripe code broke, and only three of the nine that got safe parts.
- You can buy in the shop that the Mastra agent repaired and the Daytona sandbox passed. The seat is still gone, but you get your money back.
- The buttons fit on a small laptop, before and after the game.

### 2026-12-31 - 080d65d
A third round with the same judges. Four of four said the same thing: nothing on the page is about the visitor's own work. Now every game ends with **Would your own checkout do this?** It copies a question for your coding agent, which finds the line where a stop hurts and who cleans up (`src/copy.ts`). We tried it on one of the fifteen routes, and it found the line, the missing webhook and a case that we had not listed.

The judges also caught four false statements, and all of them are gone:

- One shop said "You have paid" when the server had stopped before the payment.
- The repaired shop sold code from another run than the one we linked. Now it is the same run, and it is in `evidence/repaired-shop.json`. In this one you keep your seat.
- "Nobody loses money any more" was not true for a buyer who never comes back.
- The stop in the workflow shop is gentler than the one in the fifteen shops: an error, not a dead machine. The page says so now, next to the button.

And from the bug hunter: whoever opened a friend's link first kept the place for good, even the host who only wanted to look at it. Now the last one to open it before the first purchase gets it. On a laptop the link is also a QR code, so you can be your own friend. `evidence/live.mjs` buys in every shop on the live site and compares the endings with the doors.
