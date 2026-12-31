export async function buy({ db, pay, buyer, seat, price }) {
  const mine = await db.transaction(async (tx) => {
    const row = await tx.get("seats/" + seat);
    if (row.status !== "free" && row.buyer !== buyer) return false;
    await tx.set("seats/" + seat, { status: "sold", buyer });
    return true;
  });
  if (!mine) return { ok: false, reason: "sold out" };

  try {
    await pay.charge({ amount: price });
  } catch {
    await db.set("seats/" + seat, { status: "free", buyer: null });
    return { ok: false, reason: "card declined" };
  }
  return { ok: true };
}
