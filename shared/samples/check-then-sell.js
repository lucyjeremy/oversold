export async function buy({ db, pay, buyer, seat, price }) {
  const row = await db.get("seats/" + seat);
  if (row.status !== "free") {
    return { ok: false, reason: "sold out" };
  }

  await pay.charge({ amount: price });
  await db.set("seats/" + seat, { status: "sold", buyer });

  return { ok: true };
}
