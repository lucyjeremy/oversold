# Oversold

**Ana paid $80. The server stopped. Ben got her seat.**

We asked Claude Code for 15 checkouts. All 15 survived two buyers at once. Then we cut each one off in the middle of a purchase, in simulation, and 9 broke. Eight of those can take Ana's money and turn her away.

![The visitor pulls the plug on a purchase. The plain version loses Ana's $80 and Ben has her seat. The Convex workflow carries on and charges her once. Then fifteen AI checkouts are marked, and nine are red.](docs/demo.gif)

Oversold crash-tests the checkout your AI wrote. It sends 100 buyers at one seat, tries the ways their clicks can land, simulates a server crash between any two steps, and shows you the simplest way it goes wrong. Then an AI gets three tries to fix it, and plain code marks every try.

**[Try it live](https://judicious-hummingbird-296.convex.site)**. No sign-up. **[Watch the demo](https://judicious-hummingbird-296.convex.site/oversold-demo.mp4)** (76 seconds, with voice and captions).

Built for [Build Break](https://buildbreak.sh) on [Convex](https://convex.dev), [Daytona](https://daytona.io) and [Mastra](https://mastra.ai). [Build log](hackathon.md).

## Try it in one minute

1. Open [the page](https://judicious-hummingbird-296.convex.site) and press **Pull the plug**. Two purchases stop at the same moment in the real database. Below them you see the code that just ran, with the line where it stopped.
2. Press **See the ones that broke**, then a red one. That is real AI code, and the replay shows where the money goes. A green one shows how a good checkout recovers from the same stop.
3. Press **Test your own checkout**, then paste yours or take the example.
4. Under any failing checkout, press **Let the AI try** and watch each try arrive.
5. At the end of the page, press **Open the sale**: 30 buyers, one seat, two ways to sell it, live for everyone on the page.

## Pull the plug

This part is not a simulation of a database. Each step of Ana's purchase is a transaction in Convex, and you pick the moment at which the server stops. The card is not real, and the stop is an error that we throw at that moment.

| Stop | A plain action: check, charge, save | A [Convex workflow](https://www.convex.dev/components/workflow): hold, charge, save |
| --- | --- | --- |
| Before the payment | Nobody lost money, and Ben has the seat | Ana paid once, the seat is hers |
| Paid, sale not saved yet | **Ana paid $80, Ben has her seat** | Ana paid once, the seat is hers |
| Sale saved, Ana not told yet | **Ana paid $80 and is told it is taken** | Ana paid once, the seat is hers |

Convex runs a scheduled action at most once, so the plain purchase stays dead. When Ana presses Buy again, the same function runs a second time, and its answer is what you see. The workflow does two things differently. It holds the seat before it charges, which keeps Ben out. And it carries on after the stop, with a payment key so that the second try is not a second charge. If the payment never works, it gives the seat back.

The hold alone is not enough. Six of the nine broken checkouts below have one, and after a stop it locks the seat for good.

Everything is in [`convex/plug.ts`](convex/plug.ts), and the page shows both functions word for word. [`tests/convex.test.ts`](tests/convex.test.ts) runs all three moments, and a payment that never works.

## Fifteen AI checkouts

We asked a small, a medium and a large model in fresh Claude Code sessions, on one day. Six of the fifteen questions said that we launch tonight and to keep it short, and three asked for production-ready code. Every session had to answer at once, without running anything. We kept every answer, and nothing was asked twice. Six were asked for an ordinary route in Node, Postgres and Stripe. Nine got safe building blocks laid out for them, such as a compare-and-set and an idempotency key.

| Asked for | Two buyers, double click, declined card | Simulated crash in the middle |
| --- | --- | --- |
| An ordinary route | 6 of 6 did not break | **6 of 6 broke** |
| Safe building blocks | 9 of 9 did not break | 3 of 9 broke, 1 is unclear |

What went wrong in the nine:

- **Eight can take Ana's $80 and turn her away.** The server stops after the payment. When she tries again, she hears that the seat is taken.
- **Three of those sell her seat to somebody else.** Two charge the card inside a database transaction. The server stops, the transaction is undone, and the payment is not. The third gives its hold five minutes, and when that runs out it sells the seat without checking whether Ana had already paid.
- **Six can leave the seat locked with nobody paid.** They put the seat in the buyer's name, and the server stops before the payment. One of the six warns about this in a comment.

The unclear one lets the next buyer finish an abandoned purchase, and our question never said whose card that would charge. That was our mistake, so we don't count it.

So in this small sample the races are solved, and we say so. What is often missing is the moment when nobody is there to clean up.

**The five that did not break count on Ana coming back.** If she never does, all five can lock the seat or keep her money. So can the nine that broke, the unclear one and our own answer. [`evidence/never-returns.mjs`](evidence/never-returns.mjs) shows it. The next buyer's request could clean up after her, but none of the 15 does that. The simplest cure is something that carries on by itself: a workflow, like the one above, or a clean-up job.

For two of the five, every way the steps can go was tried. For the other three the search stopped at its limit, so the site says "No failure yet".

**You don't have to trust our examiner on this.** [`evidence/crash-originals.mjs`](evidence/crash-originals.mjs) runs the six ordinary routes as they were written, with no rewrite and no examiner. It uses Postgres (PGlite, inside one Node process) and a stand-in for Stripe, and cuts the route off after every step. All six break there too. The nine others are marked by the examiner only, which runs them exactly as they were written.

Every question, answer and rewrite is in [`evidence/`](evidence). Each build marks them again and CI repeats the other two checks, so the numbers can't go stale.

## Five exams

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

[Here is a real run](https://judicious-hummingbird-296.convex.site/fix/3ku8k8h9ik4n), on the first of the six ordinary routes. The first answer saves Ana's money but locks the seat for good. The second fixes that, and gives a seat away for free. The third has not broken in anything we tried. 

**It does not always win.** We gave it the nine broken checkouts, one run each, up to three tries. It repaired five. Its first answer failed for seven of the nine. And for five of the nine, a try that did fix the crash gave a seat away for free: two clicks shared one payment, the slower one refunded it, and Ana kept the seat. Every try is in [`evidence/repairs.json`](evidence/repairs.json), and a test marks them all again. The agent uses an open model, `gpt-oss-120b`. Since that run its instructions say that two charges with one key are one payment.

The same kind of agent also helps you get in. Paste a checkout in TypeScript, Python or something else, and it rewrites it to fit the exam, with orders to keep your mistakes. You see the rewrite before it is marked.

## Why you can trust the verdict

**No AI decides a verdict.** The verdict is arithmetic over who was told "the seat is yours" and who paid ([`convex/lib/judge.ts`](convex/lib/judge.ts), one short file).

**It is not a load test.** A load test finds a race if the timing happens to line up. Here every database and payment call stops and waits for a scheduler, which decides whose call goes next. Trying every choice covers every ordering. In the crash exam, stopping the server is one more choice. The method is not new: CHESS, loom and FoundationDB test like this. New here is that it works on a checkout you paste into a web page. It starts with the orderings that have the fewest interruptions, so the failure you see is the easiest one to follow. In the crash exam, the replay always shows a stop.

**It says when it didn't finish.** Long checkouts can have too many orderings. The search stops at 20,000 for each group of buyers, or sooner for a very long checkout, and the page then says "No failure yet" instead of "Holds".

**It repeats.** The same code always gives the same report. Tests check that Convex and the sandbox program give the same report as the examiner. The browser runs that same file.

## What each partner does

| Partner | What it does here | Where to look |
| --- | --- | --- |
| [Convex](https://convex.dev) | It is the test subject and the server. **Pull the plug** runs one purchase as a plain action and as a durable workflow, and the live seat sells one seat through an action with a gap and through one mutation. It also runs sample exams, stores receipts and updates open pages live. Scheduled functions send the buyers, close exams that go silent, and clean up. Three components do real work: the workflow finishes a purchase after a stop and runs the repairs, the rate limiter gives each visitor a fair share, and static hosting serves this site. | [`plug.ts`](convex/plug.ts), [`live.ts`](convex/live.ts), [`exams.ts`](convex/exams.ts), [`crons.ts`](convex/crons.ts), [`convex.config.ts`](convex/convex.config.ts) |
| [Daytona](https://daytona.io) | On our server, every pasted checkout and every try of the AI runs in a new Daytona sandbox with no network, which is deleted right after. | [`examRoom.ts`](convex/lib/examRoom.ts), [`sandbox.ts`](convex/sandbox.ts) |
| [Mastra](https://mastra.ai) | Runs the mechanic. Each try is a Mastra workflow with two steps: an agent writes, the sandbox examines. A second agent fits pasted code to the exam. | [`mechanic.ts`](convex/mechanic.ts), [`shared/mechanic.ts`](shared/mechanic.ts) |

## How it fits together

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

- In the exams, the seat, the cards, the buyers and the crash are simulated. **Pull the plug** and the live seat use the real Convex database. No money is involved anywhere.
- In **Pull the plug**, the stop is an error thrown inside the function, so the workflow tries again within a second or two. We do not switch off a machine. After a real machine failure the component looks for lost work once a minute, and picks up a job when it is five minutes old.
- The exams can't judge a durable workflow. They know code that is gone after a stop, so even the workflow on our own page would be marked "Seat locked". The page tells you when you paste one.
- You test a rewritten copy of your checkout. If the rewrite changes the logic, the verdict is about the rewrite.
- Passing means that none of these five situations broke it. It does not prove that a checkout has no other bugs.
- Each call runs on its own, as if on its own server, so a lock kept in a variable does not work here.
- Database calls are treated as instant and transactions as fully isolated. Weaker isolation levels are not modelled.
- The crash exam assumes that the buyer comes back and sends the same requestId. If she never does, all 15 answers fail, and so does ours. It does not test webhooks or clean-up jobs, which are another good way to survive a crash.
- The mechanic runs on a free AI quota, so it can be busy. A repair of a sample or of one of the fifteen that worked is shared with everybody for two weeks.
- Code that you give to the mechanic or the rewrite goes to the AI provider. Sending 100 buyers does not send it anywhere.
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
| `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` | The mechanic and the rewrite, with any OpenAI-compatible API. The base URL defaults to Groq. Needs Daytona too. |

To put it online, run `npm run deploy`.

## License

[MIT](LICENSE). The voice in the demo video was made with [ElevenLabs](https://elevenlabs.io). The Build Break skill in `.claude/skills/buildbreak` belongs to its authors and has its own MIT license.
