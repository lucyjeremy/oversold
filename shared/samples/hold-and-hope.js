export async function buy({ db, pay, buyer, seat, price, requestId }) {
  const mine = await db.transaction(async (tx) => {
    const row = await tx.get("seats/" + seat);
    if (row.status !== "free" && row.buyer !== buyer) return false;
    await tx.set("seats/" + seat, { status: "held", buyer });
    return true;
  });
  if (!mine) return { ok: false, reason: "sold out" };

  await pay.charge({ amount: price, idempotencyKey: requestId });
  await db.set("seats/" + seat, { status: "sold", buyer });

  return { ok: true };
}
