# Fifteen AI checkouts

[`ai-checkouts.json`](ai-checkouts.json) holds fifteen checkouts that fresh Claude Code sessions wrote on 31 December 2026, with the exact question each one got.

- **`blocks`** (nine): three wordings, asked of a small, a medium and a large model. Each got the building blocks listed under `blocks`.
- **`stack`** (six): two wordings, asked of the same three. `original` is the Node, Postgres and Stripe route as it was written. `code` is that route rewritten to fit the exam by a separate session, which was told to keep every step and every mistake. `fitNote` is what that session said it had to leave out.

Every session was told to answer straight away, without reading files or running anything. There was one round. No answer was dropped, repeated or edited.

## Checked in two ways

1. **The examiner** marks `code` for all fifteen. `npm run generate` does this on every build and writes `shared/evidence.generated.ts`, which the site reads.
2. **The originals on Postgres.** `node evidence/crash-originals.mjs` runs the six `stack` routes as they were written, against Postgres (PGlite, inside one Node process) and a stand-in for Stripe, and cuts the route off after every step. No rewrite and no examiner are involved. `tests/evidence.test.ts` checks that both ways agree.

The second check exists because the first one was unfair once. A route that only reserves money on the card was rewritten as if it had taken it. That rewrite is still in the file as `firstFit`, next to the corrected one.

One answer, `blocks-large-production`, fails the exam and is not counted. Its `unclear` field says why: the question left something open that the exam then holds against it.

## If the buyer never comes back

`node evidence/never-returns.mjs` runs the crash exam without Ana's second visit. A sale that was saved in her name and paid once counts as fine. All fifteen still fail, and so does our own answer. The next buyer's request could clean up after her. Only `blocks-large-production` does that, and it can charge the wrong person for it.

## Our own answer

`node evidence/our-answer.mjs` runs our model answer through every situation with two or three clicks, 312 in all, and every ordering of each. It takes about fifteen seconds.

## The repairs

[`repairs.json`](repairs.json) holds what the mechanic wrote for the nine broken checkouts: one run each, up to three tries, nothing repeated or left out. `tests/evidence.test.ts` marks every try again. Five of the nine were repaired.

[`repaired-shop.json`](repaired-shop.json) is an earlier run on the live site, on the first `stack` route. Its third try is the repaired shop that you can buy from on the front page. The run of the same route in `repairs.json` passed on its third try as well, with other code.

## On the live site

`node evidence/live.mjs` buys in every shop on the live database, the way the page does, and compares each ending with the label on its door. Then it plays 20 games in the first shop at the same time. Give it another Convex URL to test your own copy.

## What this does not show

- Fifteen answers from one product are a small sample. Other questions or agents would give other numbers.
- The check assumes that the buyer tries again with the same request. A clean-up job or payment webhooks can repair some of these failures. A few answers mention that in a comment, and none of the six routes includes one.
- The Stripe stand-in knows payments, reservations and idempotency keys. It has no webhooks and no timeouts.
