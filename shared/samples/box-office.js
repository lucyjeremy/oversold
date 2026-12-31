export async function buy({ db, pay, buyer, seat, price, requestId }) {
  // 1. Check and claim in one step.
  const mine = await db.transaction(async (tx) => {
    const row = await tx.get("seats/" + seat);
    if (row.status !== "free" && row.buyer !== buyer) return false;
    if (row.status === "free") {
      await tx.set("seats/" + seat, { status: "held", buyer });
    }
    return true;
  });
  if (!mine) return { ok: false, reason: "sold out" };

  // 2. A second click sends the same key, so it is the same payment.
  try {
    await pay.charge({ amount: price, idempotencyKey: requestId });
  } catch {
    // 3. No money, no seat. Put it back, but only if it is still ours to give.
    await db.transaction(async (tx) => {
      const row = await tx.get("seats/" + seat);
      if (row.status === "held" && row.buyer === buyer) {
        await tx.set("seats/" + seat, { status: "free", buyer: null });
      }
    });
    return { ok: false, reason: "card declined" };
  }

  await db.set("seats/" + seat, { status: "sold", buyer });
  return { ok: true };
}
