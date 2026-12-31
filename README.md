# Oversold: buy the last seat

**You paid $80. Ben has your seat.**

![You buy the last seat. Your card is charged, the server stops, Ben gets the seat, and the shop tells you it is already sold. Then you hold the plug yourself.](docs/demo.gif)

You buy the last seat. Your card is charged, the server dies, and the shop says it's sold. Claude Code wrote that shop. We asked for 15, crashed them all, and 9 broke.

**[Buy the seat](https://judicious-hummingbird-296.convex.site)**. No sign-up, pretend money, real database. **[Watch the film](https://judicious-hummingbird-296.convex.site/oversold-demo.mp4)** (one minute, with voice and captions).

Built for [Build Break](https://buildbreak.sh) on [Convex](https://convex.dev), [Daytona](https://daytona.io) and [Mastra](https://mastra.ai). [Build log](hackathon.md).

## Five things to try

1. **Buy the seat.** It takes eight seconds to lose it.
2. **Hold the plug yourself.** Stop the server after Ana has paid, and be faster than her. Or send a friend the link and rob them, with a score.
3. **Race Ben.** The server dies again, but this time you can press right away, and nobody knows when he comes.
4. **Pick a shop that you would trust.** Every door says how we asked for it.
5. **Try to break the shop on Convex.** It is a workflow. Pull its plug up to eight times, while Ben tries to get in.

Then take the question home. **Would your own checkout do this?** copies a prompt for your coding agent. It finds the line in your project where a stop hurts, what your customer would see, and who cleans up ([`src/copy.ts`](src/copy.ts)). Oversold never sees your code.

## What is real here

The shops are. Each of the fifteen is a function that Claude Code wrote, and it runs as it is stored in [`evidence/`](evidence). Every call that it makes, to its database or to the card, is one transaction in Convex. So a stop can land between any two of them, everybody who watches sees it live, and one transaction decides who was faster ([`convex/buy.ts`](convex/buy.ts)).

The card is not real, and the stop is ours. When you buy, the server stops in the same transaction that records your payment, or just before the payment in the one shop that only breaks there. After that, the shop's next call never returns, as if the machine was gone. In the first game we also let Ben in before you, and the page says so. In the race he comes at a random moment, and you can win.

A transaction of a shop locks the seat, as a row lock does on Postgres. So when two people press at the same moment, the slower one waits and hears "sold" before a second payment.

Six of the fifteen were asked for as ordinary Node, Postgres and Stripe routes. An AI fitted those to this page and kept their mistakes. The originals break too, on Postgres ([how we checked](evidence/README.md)). The first shop is one of them. In that one you do get your seat if you come back before Ben.

[`tests/convex.test.ts`](tests/convex.test.ts) buys in all fifteen shops, pulls the plug after each step of the first shop, plays rounds between two friends, and tries the race both ways. [`evidence/live.mjs`](evidence/live.mjs) does the same on the live site: it buys in every shop, and then plays 20 games at once.

## The shop that survives

The same seat, sold by a durable [Convex workflow](https://www.convex.dev/components/workflow) ([`convex/cure.ts`](convex/cure.ts)). What saves it:

- It holds the seat **before** it charges, so nobody gets in between. Ben tries, right after your first stop.
- It carries on by itself after a stop. Most of the broken shops hold the seat as well, but nothing carries on, so the seat stays locked for good.
- It sends the same payment key every time, so a second try is not a second charge. If the payment never works, it cancels it first and then gives the seat back. That also covers a payment that went through while its answer got lost.

This stop is gentler than the one in the fifteen shops, and the page says so: it is an error thrown inside the function, so the workflow tries again within two seconds. After a real machine failure the component looks for lost work once a minute, and picks up a job when it is five minutes old.

## Fifteen AI checkouts

We asked a small, a medium and a large model in fresh Claude Code sessions, on one day. Six of the fifteen questions said that we launch tonight and to keep it short, and three asked for production-ready code. Every session had to answer at once, without running anything. We kept every answer, and nothing was asked twice. Six were asked for an ordinary route in Node, Postgres and Stripe. Nine got safe building blocks laid out for them, such as a compare-and-set and an idempotency key.

| Asked for | Two buyers, double click, declined card | Simulated crash in the middle |
| --- | --- | --- |
| An ordinary route | 6 of 6 did not break | **6 of 6 broke** |
| Safe building blocks | 9 of 9 did not break | 3 of 9 broke, 1 is unclear |

What went wrong in the nine:

- **Eight can take Ana's $80 and turn her away.** The server stops after the payment. When she tries again, she hears that the seat is taken. In three of them the database already says that it is hers, and only the answer is wrong.
- **Three of those sell her seat to somebody else.** Two charge the card inside a database transaction. The server stops, the transaction is undone, and the payment is not. The third gives its hold five minutes, and when that runs out it sells the seat without checking whether Ana had already paid.
- **Six can leave the seat locked with nobody paid.** They put the seat in the buyer's name, and the server stops before the payment. One of the six warns about this in a comment.

The unclear one lets the next buyer finish an abandoned purchase, and our question never said whose card that would charge. That was our mistake, so we don't count it.

**The parts seem to matter more than the model.** All six shops that wrote their own Postgres and Stripe code broke. Of the nine that got safe parts, three did. Small, medium and large models are in both groups. Take it as a hint, because the questions differ in more than the parts: the six were given a table whose status is only "free" or "sold", they got no request id, and none of them was asked for production-ready code.

So in this small sample the races are solved, and we say so. What is often missing is the moment when nobody is there to clean up.

**The five that did not break count on Ana coming back.** If she never does, all five can lock the seat or keep her money. So can the nine that broke and our own answer. The unclear one can take the next buyer's money instead. [`evidence/never-returns.mjs`](evidence/never-returns.mjs) shows it. The next buyer's request could clean up after her. Only the unclear one does that, and it can charge the wrong person for it. None came with a payment webhook or a clean-up job either, although one of them names both in a comment. The simplest cure is something that carries on by itself: a workflow, like the one above, a webhook, or a clean-up job.

For two of the five, every way the steps can go was tried. For the other three the search stopped at its limit, so we can't say that they always hold.

**You don't have to trust our examiner on this.** [`evidence/crash-originals.mjs`](evidence/crash-originals.mjs) runs the six ordinary routes as they were written, with no rewrite and no examiner. It uses Postgres (PGlite, inside one Node process) and a stand-in for Stripe, and cuts the route off after every step. All six break there too. The nine others are marked by the examiner only, which runs them exactly as they were written.

Every question, answer and rewrite is in [`evidence/`](evidence). Each build marks them again and CI repeats the other two checks, so the numbers can't go stale.

## The laboratory: five exams

The counts above don't come from one stop at one moment. They come from an examiner that tries the orders in which clicks can land, and a stop between any two steps. You can put your own code through it on [the test page](https://judicious-hummingbird-296.convex.site/test).

| Exam | What happens | What it catches |
| --- | --- | --- |
| Two buyers, one seat | Ana and Ben press Buy together | The seat sold twice, or someone who paid and got nothing |
| The double click | Ana presses Buy twice, and once more after a reload | One buyer charged twice |
| The declined card | Ana's card fails while Ben is buying | A seat nobody can buy any more |
| The declined double click | Ana double-clicks and her card fails, or she reloads and tries another card. Ben buys in between | A seat that goes back on sale after somebody paid for it |
| The crash | A simulated crash: the server stops between any two of Ana's steps, inside a transaction, or before it answers. An hour later she tries again, and Chloe wants the seat too | Money taken for nothing, a second charge, or a seat that is locked for good |

What the samples get, with every way the steps can go tried:

| Sample | Two buyers | Double click | Declined card | Declined double click | Crash | 100 buyers |
| --- | --- | --- | --- | --- | --- | --- |
| Check, then sell | breaks in 18 of 20 | breaks in 18 of 20 | holds in 10 | breaks in 474 of 702 | breaks in 132 of 163 | sold 14 times |
| Claim it first | holds in 4 | breaks in 6 of 6 | holds in 5 | breaks in 102 of 218 | breaks in 6 of 28 | sold once |
| Hold and hope | holds in 6 | holds in 20 | breaks in 2 of 5 | breaks in 24 of 97 | holds in 48 | sold once |
| Nearly right | holds in 6 | holds in 20 | holds in 6 | breaks in 135 of 367 | holds in 48 | sold once |
| The one that holds | holds in 6 | holds in 20 | holds in 6 | holds in 242 | holds in 48 | sold once |

**Our own answer was wrong three times.** First we showed **Nearly right** as the correct code. A review found that it can sell a seat that somebody has already paid for. The next answer charged Ana again if she reloaded the page after the sale. The one after that broke if one of two clicks was declined. Each time the exams did not have the situation, and each time we added it.

Then we stopped guessing. [`evidence/our-answer.mjs`](evidence/our-answer.mjs) makes every situation with two or three clicks: one or two requests from Ana, Ben, cards that work or fail, with and without a crash. That is 312 situations and 280,128 orderings. It broke our third answer as well as the first two. **The one that holds** holds in all of them, and a test runs this on every push.

## The mechanic

Press **Let the AI try** under any failing checkout. A [Mastra](https://mastra.ai) agent gets the code and the replay of what broke, and writes a new version. That version takes all five exams in a Daytona sandbox. If it fails, the agent gets the new replay and tries again, up to three times. The loop is a [Convex workflow](convex/repairs.ts) that remembers every finished try, so a repair survives a stopped server as well. You watch each try arrive live, and the page has a link to share.

The agent never decides whether it succeeded. It can say what it likes, but only the exams can turn a try green. If a try passes and the search did not finish, the page says "No failure yet".

[Here is a real run](https://judicious-hummingbird-296.convex.site/fix/3ku8k8h9ik4n), on the first of the six ordinary routes. The first answer saves Ana's money but locks the seat for good. The second fixes that, and gives a seat away for free. The third has not broken in anything we tried. You can buy in that repaired shop on the front page ([`evidence/repaired-shop.json`](evidence/repaired-shop.json)): the server dies at the same moment, Ben is turned away, and you get your seat when you come back.

**It does not always win.** We gave it the nine broken checkouts, one run each, up to three tries. It repaired five. Its first answer failed for seven of the nine. And for five of the nine, a try that did fix the crash gave a seat away for free: two clicks shared one payment, the slower one refunded it, and Ana kept the seat. Every try is in [`evidence/repairs.json`](evidence/repairs.json), and a test marks them all again. The agent uses an open model, `gpt-oss-120b`. Since that run its instructions say that two charges with one key are one payment.

## Why you can trust the verdict

**No AI decides a verdict.** The verdict is arithmetic over who was told "the seat is yours" and who paid ([`convex/lib/judge.ts`](convex/lib/judge.ts), one short file).

**It is not a load test.** A load test finds a race if the timing happens to line up. Here every database and payment call stops and waits for a scheduler, which decides whose call goes next. Trying every choice covers every ordering. In the crash exam, stopping the server is one more choice. The method is not new: CHESS, loom and FoundationDB test like this. New here is that it works on a checkout you paste into a web page. It starts with the orderings that have the fewest interruptions, so the failure you see is the easiest one to follow. In the crash exam, the replay always shows a stop.

**It says when it didn't finish.** Long checkouts can have too many orderings. The search stops at 20,000 for each group of buyers, or sooner for a very long checkout, and the page then says "No failure yet" instead of "Holds".

**It repeats.** The same code always gives the same report. Tests check that Convex and the sandbox program give the same report as the examiner. The browser runs that same file.

## What each partner does

| Partner | What it does here | Where to look |
| --- | --- | --- |
| [Convex](https://convex.dev) | It is the shop floor. Every step of every purchase is a transaction, every phone follows the same live query, and one mutation decides which moment the plug hit. The shop that survives is a durable workflow, and so is every AI repair. It also stores receipts, closes exams that go silent and cleans up after the games. Three components do real work: workflow, rate limiter and static hosting. | [`buy.ts`](convex/buy.ts), [`cure.ts`](convex/cure.ts), [`repairs.ts`](convex/repairs.ts), [`exams.ts`](convex/exams.ts), [`crons.ts`](convex/crons.ts) |
| [Daytona](https://daytona.io) | On our server, every pasted checkout and every try of the AI runs in a new Daytona sandbox with no network, which is deleted right after. | [`examRoom.ts`](convex/lib/examRoom.ts), [`sandbox.ts`](convex/sandbox.ts) |
| [Mastra](https://mastra.ai) | Runs the mechanic. Each try is a Mastra workflow with two steps: an agent writes, the sandbox examines. | [`mechanic.ts`](convex/mechanic.ts), [`shared/mechanic.ts`](shared/mechanic.ts) |

## How it fits together

```mermaid
flowchart LR
  Y["You, and a friend"] -->|"buy, or pull the plug"| G["One of 15 shops<br/>a Convex action"]
  G -->|"every call is a transaction"| T["The game in Convex<br/>row lock, live query"]
  T --> Y
  Y -->|"buy, or pull the plug"| F["The shop that survives<br/>a Convex workflow"]
```

The laboratory is a second path:

```mermaid
flowchart LR
  P["Pasted code"] -->|"Send 100 buyers"| W["Web Worker<br/>your own computer"]
  P -->|"Print a receipt"| C["Convex"]
  S["Our samples"] --> C
  C -->|"pasted code only"| D["Daytona sandbox<br/>no network"]
  M["Mechanic<br/>Mastra agent"] -->|"new version"| D
  D -->|"what broke"| M
  D -->|"report, checked again"| C
  C --> R["Receipt with a link"]
```

The examiner in [`shared/engine.ts`](shared/engine.ts) is one file with no dependencies. The same file runs in all three places.

## For coding agents

```bash
curl -X POST --data-binary @checkout.js https://judicious-hummingbird-296.convex.site/api/exams   # returns a slug
curl https://judicious-hummingbird-296.convex.site/api/exams/<slug>                               # returns the report
```

Your code runs in a Daytona sandbox. Most answers take a few seconds. If you get a 429, wait and try again.

## The prompt

The **Copy a prompt for your own agent** button gives you the text in [`src/copy.ts`](src/copy.ts). It asks your agent to keep your checkout's logic and its mistakes, and only change how it talks to the database.

<details>
<summary>Show the prompt</summary>

```text
Rewrite the checkout in this project as one plain JavaScript function so I can test it for race conditions at Oversold. Keep its logic and the order of its steps exactly as they are now, including any mistakes. Do not fix anything. Only use a transaction, compareAndSet or idempotencyKey where the code already has one.

async function buy({ db, pay, buyer, seat, price, requestId }) { ... }

- buyer, seat and requestId are strings. price is a number.
- The seat is the row "seats/" + seat. It starts as { status: "free", buyer: null }.
- await db.get(key) reads a row, or null.
- await db.set(key, value) writes a row.
- await db.compareAndSet(key, expected, next) writes only if the row still equals expected, and returns true or false.
- await db.transaction(async (tx) => { ... }) runs tx.get and tx.set as one step. If it throws, nothing is saved. Use only tx inside it, never db.
- await pay.charge({ amount, idempotencyKey }) charges the card of this call's buyer and returns { id }. If the card is declined it throws an error whose code is "card_declined". idempotencyKey is optional. amount has the same unit as price, so pass price unchanged.
- await pay.refund(id) gives the money back.
- requestId is the same when one buyer double-clicks.
- Return { ok: true } if the buyer has the seat, or { ok: false, reason } if not.

Use only what is listed here: no imports, no fetch, no types. Reply with the function only.
```

</details>

## Limits worth knowing

- No money is involved anywhere, and every stop is ours. On the front page the database is real. In the exams, everything is simulated.
- Only 2 of the 15 shops let somebody else take the seat right away, and a third one after an hour. In the other broken ones nobody gets in.
- The exams know code that is gone after a stop. They can't judge a durable workflow, a payment webhook or a clean-up job, which are good ways to survive one. The test page says so when it sees one, instead of giving a verdict.
- You test a rewritten copy of your checkout. If the rewrite changes the logic, the verdict is about the rewrite.
- Passing means that none of these five situations broke it. It does not prove that a checkout has no other bugs.
- Each call runs on its own, as if on its own server, so a lock kept in a variable does not work here.
- Database calls are treated as instant and transactions as fully isolated. Weaker isolation levels are not modelled.
- The crash exam assumes that the buyer comes back and sends the same requestId. If she never does, all 15 answers fail, and so does ours. It does not test webhooks or clean-up jobs, which are another good way to survive a crash.
- The mechanic runs on a free AI quota, so it can be busy. A repair of a sample or of one of the fifteen that worked is shared with everybody for two weeks.
- Code that you give to the mechanic goes to the AI provider. Sending 100 buyers does not send it anywhere.
- Pasted code and the examiner share one sandbox process, so someone could forge a verdict on their own code. It would only fool readers of that receipt, which shows the code.
- Anyone with a receipt's link can see the code on it. Receipts are deleted after 30 days.
- There is no sign-in. Rate limits go by IP address, stored only as one of 4,096 shared buckets.

## Run it yourself

You need Node.js 22. No accounts are required.

```bash
npm install
npm run dev:convex   # first terminal: a local Convex backend
npm run dev          # second terminal: http://localhost:5173
npm test
```

These are set on your Convex deployment with `npx convex env set`, and each one is optional:

| Name | Turns on |
| --- | --- |
| `DAYTONA_API_KEY` | Receipts for pasted code |
| `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` | The mechanic, with any OpenAI-compatible API. The base URL defaults to Groq. Needs Daytona too. |

To put it online, run `npm run deploy`.

## License

[MIT](LICENSE). The voice in the demo video was made with [ElevenLabs](https://elevenlabs.io). The Build Break skill in `.claude/skills/buildbreak` belongs to its authors and has its own MIT license.
