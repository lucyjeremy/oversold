export const REPO = "https://github.com/lucyjeremy/oversold";

export const PROMPT = `Rewrite the checkout in this project as one plain JavaScript function so I can test it for race conditions at Oversold. Keep its logic and the order of its steps exactly as they are now, including any mistakes. Do not fix anything.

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

Use only what is listed here: no imports, no fetch, no types. Only use a transaction, compareAndSet or idempotencyKey where my code already has one. Reply with the function only.`;
