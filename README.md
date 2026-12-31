# Oversold

**We asked an AI for 15 checkouts. All 15 survived two buyers at once. Then we stopped the server halfway through a payment, and 9 of them lost the money or the seat.**

![One seat is sold 14 times. Then fifteen AI checkouts are marked, and nine turn red. In one of them Ana pays, the server stops, and Ben gets her seat. An AI repairs it: the first try locks the seat, the second gives a seat away, the third holds up.](docs/demo.gif)

A checkout works every time you try it, because you are one person and your server stays up. Oversold sends 100 buyers at one seat, tries the orders their clicks could land in, stops the server between any two steps, and shows you the simplest way it breaks. Then an AI gets three tries to fix it, and the same exams mark every try.

**[Try it live](https://judicious-hummingbird-296.convex.site)**. No sign-up. The first exam runs as soon as the page opens. **[Watch the demo](docs/oversold-demo.mp4)** (82 seconds, with sound).

Built for [Build Break](https://buildbreak.sh) on [Convex](https://convex.dev), [Daytona](https://daytona.io) and [Mastra](https://mastra.ai). [Build log](hackathon.md).

## Try it in one minute

1. Open [the page](https://judicious-hummingbird-296.convex.site). **Check, then sell** has already sold seat A1 14 times.
2. Press **Play it back**. Ben buys the seat in the gap between Ana's read and her payment.
3. Go through the next four tabs. Each one fixes the last bug and meets a new one, until **The one that holds**.
4. Scroll to **We asked an AI for 15 checkouts** and press a red one. That is real AI code, and the replay shows where the money goes.
5. Press **Open the sale**. This time it is a real database: 30 buyers, two ways of selling, live for everyone on the page.
6. Press **Test your own checkout** and paste one of yours.

## Fifteen AI checkouts

We gave fresh Claude Code sessions a plain question and kept every answer. Nothing was asked twice or left out. Six were asked for an ordinary route in Node, Postgres and Stripe. Nine got safe building blocks laid out for them, such as a compare-and-set and an idempotency key.

| Asked for | Four races | Server stops halfway |
| --- | --- | --- |
| An ordinary route | 6 of 6 hold | **0 of 6 hold** |
| Safe building blocks | 9 of 9 hold | 5 of 9 hold, 1 is unclear |

What went wrong in the nine:

- **Six leave the seat locked until somebody repairs it by hand.** They put the seat in the buyer's name, then the server stops before the payment. When the same buyer tries again, the seat is "taken". One of the six warns about this in a comment.
- **Three take Ana's money and sell her seat to somebody else.** Two charge the card inside a database transaction. The server stops, the transaction is undone, and the payment is not. The third gives its hold five minutes, and when that runs out it sells the seat without checking whether Ana had already paid.

The unclear one lets the next buyer finish an abandoned purchase, and our question never said whose card that would charge. That was our mistake, so we don't count it.

So these agents are good at races now, and we say so. What they miss is the moment when nobody is there to clean up.

**You don't have to trust our examiner on this.** [`evidence/crash-originals.mjs`](evidence/crash-originals.mjs) runs the six ordinary routes as they were written, with no rewrite and no examiner. It uses a real Postgres and a stand-in for Stripe, and stops the server after every step. All six break there too, in the same way. The nine others are marked by the examiner only.

Every question, answer and rewrite is in [`evidence/`](evidence). Each build marks them again and CI repeats the Postgres check, so the numbers can't go stale.

## Five exams

| Exam | What happens | What it catches |
| --- | --- | --- |
| Two buyers, one seat | Ana and Ben press Buy together | The seat sold twice, or someone who paid and got nothing |
| The double click | Ana presses Buy twice | One buyer charged twice |
| The declined card | Ana's card fails while Ben is buying | A seat nobody can buy any more |
| The declined double click | Ana double-clicks, her card fails twice, and Ben buys in between | A seat that goes back on sale after Ben paid for it |
| The crash | The server stops between any two of Ana's steps, inside a transaction, or before it answers. An hour later she tries again, and Chloe wants the seat too | Money taken for nothing, a second charge, or a seat that is locked for good |

What the samples get, with every possible ordering tried:

| Sample | Two buyers | Double click | Declined card | Declined double click | Crash | 100 buyers |
| --- | --- | --- | --- | --- | --- | --- |
| Check, then sell | breaks in 18 of 20 | breaks in 18 of 20 | holds in 10 | holds in 200 | breaks in 132 of 163 | sold 14 times |
| Claim it first | holds in 4 | breaks in 6 of 6 | holds in 5 | breaks in 54 of 158 | breaks in 6 of 28 | sold once |
| Hold and hope | holds in 6 | holds in 20 | breaks in 2 of 5 | breaks in 24 of 36 | holds in 48 | sold once |
| Nearly right | holds in 6 | holds in 20 | holds in 6 | breaks in 36 of 202 | holds in 48 | sold once |
| The one that holds | holds in 6 | holds in 20 | holds in 6 | holds in 202 | holds in 48 | sold once |

**Nearly right was our own answer.** The first version of this site had three exams and showed that code as the correct one. A review of the exams found an ordering they never tried, in which it sells the seat to Ben and then to Chloe. So we added that exam, and our old answer fails it.

## The mechanic

Press **Let the AI try** under any failing checkout. A [Mastra](https://mastra.ai) agent gets the code and the replay of what broke, and writes a new version. That version takes all five exams in a Daytona sandbox. If it fails, the agent gets the new replay and tries again, up to three times. You watch each try arrive live, and the page has a link to share.

The agent never decides whether it succeeded. It can say what it likes, but only the exams can turn a try green.

[Here is a real run](https://judicious-hummingbird-296.convex.site/fix/3ku8k8h9ik4n), on the first of the six ordinary routes. The first answer saves Ana's money but locks the seat for good. The second fixes that, and gives a seat away for free. The third holds up. In our first four runs, three needed more than one try.

The same kind of agent also helps you get in. Paste a checkout in any language, and it rewrites it to fit the exam, with orders to keep your mistakes. You see the rewrite before it is marked.

## Why you can trust the verdict

**No AI decides a verdict.** The verdict is arithmetic over who was told "the seat is yours" and who paid ([`judge` in `shared/engine.ts`](shared/engine.ts)).

**It is not a load test.** A load test finds a race if the timing happens to line up. Here every database and payment call stops and waits for a scheduler, which decides whose call goes next. Trying every choice covers every ordering. In the crash exam, stopping the server is one more choice. It starts with the orderings that have the fewest interruptions, so the failure you see is the easiest one to follow.

**It says when it didn't finish.** Long checkouts can have too many orderings. The search stops at 20,000 per exam, or sooner for a very long checkout, and the page then says "No failure yet" instead of "Holds".

**It repeats.** The same code always gives the same report. Tests check that Convex and the sandbox program give the same report as the examiner. The browser runs that same file.

## What each partner does

| Partner | What it does here | Where to look |
| --- | --- | --- |
| [Convex](https://convex.dev) | Runs sample exams, stores receipts and updates open pages live. It is also a test subject: the live seat sells the same seat through an action with a gap, and through one mutation. Scheduled functions send the buyers, close exams that go silent, and clean up. Two components do real work: the rate limiter gives each visitor a fair share and caps how much work can start, and static hosting serves this site. | [`live.ts`](convex/live.ts), [`exams.ts`](convex/exams.ts), [`crons.ts`](convex/crons.ts), [`convex.config.ts`](convex/convex.config.ts) |
| [Daytona](https://daytona.io) | Runs every piece of code we did not write: pasted checkouts and whatever the mechanic comes up with. Each job gets a new sandbox with no network, which is deleted right after. | [`examRoom.ts`](convex/lib/examRoom.ts), [`sandbox.ts`](convex/sandbox.ts) |
| [Mastra](https://mastra.ai) | Runs the mechanic: an agent inside a workflow that loops until the exams pass or three tries are used. A second agent fits pasted code to the exam. | [`mechanic.ts`](convex/mechanic.ts), [`shared/mechanic.ts`](shared/mechanic.ts) |
| [Sentry](https://sentry.io) | Wired in, and not connected on the live site yet. Hears about it when a page breaks, a sandbox never starts or the AI is out of quota. Reports leave out pasted code, prompts and receipt links. | [`reporting.tsx`](src/reporting.tsx), [`reportError.ts`](convex/lib/reportError.ts) |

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

The **Copy the prompt** button gives you the text in [`src/copy.ts`](src/copy.ts). It asks your agent to keep your checkout's logic and its mistakes, and only change how it talks to the database.

<details>
<summary>Show the prompt</summary>

```text
Rewrite the checkout in this project as one plain JavaScript function so I can test it for race conditions at Oversold. Keep its logic and the order of its steps exactly as they are now, including any mistakes. Do not fix anything.

async function buy({ db, pay, buyer, seat, price, requestId }) { ... }

- The seat is the row "seats/" + seat. It starts as { status: "free", buyer: null }.
- await db.get(key) reads a row, or null.
- await db.set(key, value) writes a row.
- await db.compareAndSet(key, expected, next) writes only if the row still equals expected, and returns true or false.
- await db.transaction(async (tx) => { ... }) runs tx.get and tx.set as one step. If it throws, nothing is saved. Use only tx inside it, never db.
- await pay.charge({ amount, idempotencyKey }) charges the card of this call's buyer and returns { id }. If the card is declined it throws an error whose code is "card_declined". idempotencyKey is optional. amount has the same unit as price, so pass price unchanged.
- await pay.refund(id) gives the money back.
- requestId is the same when one buyer double-clicks.
- Return { ok: true } if the buyer has the seat, or { ok: false, reason } if not.

Use only what is listed here: no imports, no fetch, no types. Only use a transaction, compareAndSet or idempotencyKey where my code already has one. Reply with the function only.
```

</details>

## Limits worth knowing

- The seat, the cards and the first 100 buyers are simulated. The live seat uses the real Convex database, and no money is involved.
- You test a rewritten copy of your checkout. If the rewrite changes the logic, the verdict is about the rewrite.
- Passing means that none of these five situations broke it. It does not prove that a checkout has no other bugs.
- Each call runs on its own, as if on its own server, so a lock kept in a variable does not work here.
- Database calls are treated as instant and transactions as fully isolated. Weaker isolation levels are not modelled.
- The crash exam assumes that the buyer comes back and sends the same requestId. It does not test webhooks or clean-up jobs, which are another good way to survive a crash.
- The mechanic runs on a free AI quota, so it can be busy. A repair of one of our samples that worked is shared with everybody for two weeks.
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
| `SENTRY_DSN` | Error reports |
To put it online, run `npm run deploy`.

## License

The voice in the demo video was made with [ElevenLabs](https://elevenlabs.io). [MIT](LICENSE). The Build Break skill in `.claude/skills/buildbreak` belongs to its authors and has its own MIT license.
