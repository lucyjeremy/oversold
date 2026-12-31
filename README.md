# Oversold

**One seat. A hundred buyers. How many times does your checkout sell it?**

![Four checkouts take the exam. The first sells one seat 14 times. The next two each fail in a different way. The last one passes.](docs/demo.gif)

Ask an AI for a checkout and you often get this: read the seat, see that it is free, charge the card, save the sale. It works every time you try it, because you are one person. Oversold sends 100 buyers at it, then tries the orders their clicks could land in, and shows you the shortest one that breaks it.

**[Try it live](https://judicious-hummingbird-296.convex.site)**. No sign-up. The first exam runs as soon as the page opens.

Built for [Build Break](https://buildbreak.sh) on [Convex](https://convex.dev), [Daytona](https://daytona.io) and [Sentry](https://sentry.io). [Build log](hackathon.md).

## Try it in one minute

1. Open [the page](https://judicious-hummingbird-296.convex.site). **Check, then sell** has already sold seat A1 14 times.
2. Press **Play it back**. Ben buys the seat in the gap between Ana's read and her payment.
3. Go through the next three tabs. Each one fixes the last bug and meets a new one, until **The one that holds**.
4. Press **Open the sale**. This time it is a real database: 30 buyers, two ways of selling, live for everyone on the page.
5. Open **Your code**, copy the prompt for your coding agent, and paste what it gives you.

## Three exams

| Exam | What happens | What it catches |
| --- | --- | --- |
| Two buyers, one seat | Ana and Ben press Buy together | The seat sold twice, or someone who paid and got nothing |
| The double click | Ana presses Buy twice | One buyer charged twice |
| The declined card | Ana's card fails while Ben is buying | A seat nobody can buy any more |

What the samples get, with every possible ordering tried:

| Sample | Two buyers | Double click | Declined card | 100 buyers |
| --- | --- | --- | --- | --- |
| Check, then sell | breaks in 18 of 20 | breaks in 18 of 20 | holds in 10 | sold 14 times |
| Claim it first | holds in 4 | breaks in 6 of 6 | holds in 5 | sold once |
| Hold and hope | holds in 6 | holds in 20 | breaks in 2 of 5 | sold once |
| The one that holds | holds in 6 | holds in 20 | holds in 6 | sold once |

## Why you can trust the verdict

**No AI decides anything.** The verdict is arithmetic over who was told "the seat is yours" and who paid ([`judge` in `shared/engine.ts`](shared/engine.ts)).

**It is not a load test.** A load test finds a race if the timing happens to line up. Here every database and payment call stops and waits for a scheduler, which decides whose call goes next. Trying every choice covers every ordering. It starts with the orderings that have the fewest interruptions, so the failure you see is the easiest one to follow.

**It says when it didn't finish.** Long checkouts can have too many orderings. The search stops at 4,000 per exam, and the page then says "no failure in the first 4,000" instead of "holds".

**It repeats.** The same code always gives the same report. Tests check that the browser, Convex and the sandbox program agree.

## What each partner does

| Partner | What it does here | Where to look |
| --- | --- | --- |
| [Convex](https://convex.dev) | Runs sample exams, stores receipts and updates open pages live. It is also a test subject: the live seat sells the same seat through an action with a gap, and through one mutation. Scheduled functions send the buyers, close exams that go silent, and clean up. Two components do real work: the rate limiter caps the cost of a busy day, and static hosting serves this site. | [`live.ts`](convex/live.ts), [`exams.ts`](convex/exams.ts), [`crons.ts`](convex/crons.ts), [`convex.config.ts`](convex/convex.config.ts) |
| [Daytona](https://daytona.io) | Runs pasted code for shareable receipts. Each exam gets a new sandbox with no network. It is deleted right after, or after two minutes if something goes wrong. | [`sandbox.ts`](convex/sandbox.ts) |
| [Sentry](https://sentry.io) | Collects browser errors when a DSN is set. Reports leave out pasted code and receipt links. | [`reporting.ts`](src/reporting.ts) |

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

Your code runs in a Daytona sandbox. Most answers take a few seconds, and the hourly limit is shared by all visitors.

## The prompt

The **Copy the prompt** button gives you the text in [`src/copy.ts`](src/copy.ts). It asks your agent to keep your checkout's logic and its mistakes, and only change how it talks to the database.

## Limits worth knowing

- The seat, the cards and the first 100 buyers are simulated. The live seat uses the real Convex database, and no money is involved.
- You test a rewritten copy of your checkout. If the rewrite changes the logic, the verdict is about the rewrite.
- Database calls are treated as instant and transactions as fully isolated. Weaker isolation levels are not modelled.
- Pasted code and the examiner share one sandbox process, so someone could forge a verdict on their own code. It would only fool readers of that receipt, which shows the code.
- Anyone with a receipt's link can see the code on it. Receipts are deleted after 30 days.
- There is no sign-in, so rate limits are shared by all visitors.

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
