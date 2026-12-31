export async function buy({ db, pay, buyer, seat, price, requestId }) {
  // 1. Check and claim in one step. One hold belongs to one request.
  const row = await db.transaction(async (tx) => {
    const now = await tx.get("seats/" + seat);
    if (now.status !== "free") return now;
    const hold = { status: "held", buyer, requestId };
    await tx.set("seats/" + seat, hold);
    return hold;
  });
  if (row.buyer !== buyer) return { ok: false, reason: "sold out" };
  if (row.status === "sold") return { ok: true };
  if (row.requestId !== requestId) return { ok: false, reason: "your other click is still being paid" };

  // 2. Every try of this request sends the same key, so it is one payment.
  try {
    await pay.charge({ amount: price, idempotencyKey: requestId });
  } catch (error) {
    // 3. Only a real no from the card frees the seat, and only while this request still holds it.
    if (error.code !== "card_declined") throw error;
    await db.transaction(async (tx) => {
      const now = await tx.get("seats/" + seat);
      if (now.status === "held" && now.requestId === requestId) {
        await tx.set("seats/" + seat, { status: "free", buyer: null });
      }
    });
    return { ok: false, reason: "card declined" };
  }

  // 4. Nobody else can free or sell a seat that this request has paid for.
  await db.set("seats/" + seat, { status: "sold", buyer });
  return { ok: true };
}
