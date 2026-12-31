export async function buy({ db, pay, buyer, seat, price, requestId }) {
  // 1. Check and claim in one step.
  const row = await db.transaction(async (tx) => {
    const now = await tx.get("seats/" + seat);
    if (now.status !== "free") return now;
    const hold = { status: "held", buyer, requestId };
    await tx.set("seats/" + seat, hold);
    return hold;
  });
  if (row.buyer !== buyer) return { ok: false, reason: "sold out" };
  if (row.status === "sold") return { ok: true };

  // 2. Every try for this hold sends its key, so it is one payment.
  try {
    await pay.charge({ amount: price, idempotencyKey: row.requestId });
  } catch (error) {
    // 3. Only a real no from the card frees the seat, and only while it is still ours to give.
    if (error.code !== "card_declined") throw error;
    await db.transaction(async (tx) => {
      const now = await tx.get("seats/" + seat);
      if (now.status === "held" && now.requestId === row.requestId) {
        await tx.set("seats/" + seat, { status: "free", buyer: null });
      }
    });
    return { ok: false, reason: "card declined" };
  }

  await db.set("seats/" + seat, { status: "sold", buyer });
  return { ok: true };
}
