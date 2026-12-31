# Oversold

**One seat. A hundred buyers. How many times does your checkout sell it?**

![Five checkouts take the exam. The first sells one seat 14 times. The next three each fail in a different way. The last one passes.](docs/demo.gif)

Ask an AI for a checkout and you can get this: read the seat, see that it is free, charge the card, save the sale. It works every time you try it, because you are one person. Oversold sends 100 buyers at it, then tries the orders their clicks could land in, and shows you the simplest one that breaks it.

**[Try it live](https://judicious-hummingbird-296.convex.site)**. No sign-up. The first exam runs as soon as the page opens.

Built for [Build Break](https://buildbreak.sh) on [Convex](https://convex.dev) and [Daytona](https://daytona.io). [Build log](hackathon.md).

## Try it in one minute

1. Open [the page](https://judicious-hummingbird-296.convex.site). **Check, then sell** has already sold seat A1 14 times.
2. Press **Play it back**. Ben buys the seat in the gap between Ana's read and her payment.
3. Go through the next four tabs. Each one fixes the last bug and meets a new one, until **The one that holds**.
4. Press **Open the sale**. This time it is a real database: 30 buyers, two ways of selling, live for everyone on the page.
5. Press **Test your own checkout**, copy the prompt for your coding agent, and paste what it gives you.

## Four exams

| Exam | What happens | What it catches |
| --- | --- | --- |
| Two buyers, one seat | Ana and Ben press Buy together | The seat sold twice, or someone who paid and got nothing |
| The double click | Ana presses Buy twice | One buyer charged twice |
| The declined card | Ana's card fails while Ben is buying | A seat nobody can buy any more |
| The declined double click | Ana double-clicks, her card fails twice, and Ben buys in between | A seat that goes back on sale after Ben paid for it |

What the samples get, with every possible ordering tried:

| Sample | Two buyers | Double click | Declined card | Declined double click | 100 buyers |
| --- | --- | --- | --- | --- | --- |
| Check, then sell | breaks in 18 of 20 | breaks in 18 of 20 | holds in 10 | holds in 200 | sold 14 times |
| Claim it first | holds in 4 | breaks in 6 of 6 | holds in 5 | breaks in 54 of 158 | sold once |
| Hold and hope | holds in 6 | holds in 20 | breaks in 2 of 5 | breaks in 24 of 36 | sold once |
| Nearly right | holds in 6 | holds in 20 | holds in 6 | breaks in 36 of 202 | sold once |
| The one that holds | holds in 6 | holds in 20 | holds in 6 | holds in 202 | sold once |

**Nearly right was our own answer.** The first version of this site had three exams and showed that code as the correct one. A review of the exams found an ordering they never tried, in which it sells the seat to Ben and then to Chloe. So now there is a fourth exam, and our old answer fails it.

## Why you can trust the verdict

**No AI decides anything.** The verdict is arithmetic over who was told "the seat is yours" and who paid ([`judge` in `shared/engine.ts`](shared/engine.ts)).

**It is not a load test.** A load test finds a race if the timing happens to line up. Here every database and payment call stops and waits for a scheduler, which decides whose call goes next. Trying every choice covers every ordering. It starts with the orderings that have the fewest interruptions, so the failure you see is the easiest one to follow.

**It says when it didn't finish.** Long checkouts can have too many orderings. The search stops at 10,000 per exam, and the page then says "No failure yet" instead of "Holds".

**It repeats.** The same code always gives the same report. Tests check that Convex and the sandbox program give the same report as the examiner. The browser runs that same file.

## What each partner does

| Partner | What it does here | Where to look |
| --- | --- | --- |
| [Convex](https://convex.dev) | Runs sample exams, stores receipts and updates open pages live. It is also a test subject: the live seat sells the same seat through an action with a gap, and through one mutation. Scheduled functions send the buyers, close exams that go silent, and clean up. Two components do real work: the rate limiter gives each visitor a fair share and caps how much work can start, and static hosting serves this site. | [`live.ts`](convex/live.ts), [`exams.ts`](convex/exams.ts), [`crons.ts`](convex/crons.ts), [`convex.config.ts`](convex/convex.config.ts) |
| [Daytona](https://daytona.io) | Runs pasted code for shareable receipts. Each exam gets a new sandbox with no network. It is deleted right after, or after two minutes if something goes wrong. | [`sandbox.ts`](convex/sandbox.ts) |
| [Sentry](https://sentry.io) | Optional, and off on the live site for now. Set `SENTRY_DSN` on the Convex deployment and browser errors are reported, without pasted code or receipt links. | [`reporting.tsx`](src/reporting.tsx) |

## How it fits together

```mermaid
flowchart LR
  P["Pasted code"] -->|"Send 100 buyers"| W["Web Worker<br/>your own computer"]
  P -->|"Print a receipt"| C["Convex"]
  S["Our samples"] --> C
  C -->|"pasted code only"| D["Daytona sandbox<br/>no network"]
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
- await pay.charge({ amount, idempotencyKey }) returns { id }, or throws if the card is declined. idempotencyKey is optional. amount has the same unit as price, so pass price unchanged.
- await pay.refund(id) gives the money back.
- requestId is the same when one buyer double-clicks.
- Return { ok: true } if the buyer has the seat, or { ok: false, reason } if not.

Use only what is listed here: no imports, no fetch, no types. Only use a transaction, compareAndSet or idempotencyKey where my code already has one. Reply with the function only.
```

</details>

## Limits worth knowing

- The seat, the cards and the first 100 buyers are simulated. The live seat uses the real Convex database, and no money is involved.
- You test a rewritten copy of your checkout. If the rewrite changes the logic, the verdict is about the rewrite.
- Passing means that none of these four situations broke it. It does not prove that a checkout has no other bugs.
- Each call runs on its own, as if on its own server, so a lock kept in a variable does not work here.
- Database calls are treated as instant and transactions as fully isolated. Weaker isolation levels are not modelled.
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

To check pasted code on the server, set a Daytona key on your Convex deployment with `npx convex env set DAYTONA_API_KEY`. To put it online, run `npm run deploy`.

## License

[MIT](LICENSE). The Build Break skill in `.claude/skills/buildbreak` belongs to its authors and has its own MIT license.
