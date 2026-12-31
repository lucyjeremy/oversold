/** An ordinary route for visitors who have no checkout at hand. */
export const EXAMPLE = `@app.post("/buy")
async def buy(seat_id: int, user: User = Depends(current_user)):
    seat = await db.fetchrow("SELECT status FROM seats WHERE id = $1", seat_id)
    if seat["status"] != "free":
        raise HTTPException(409, "sold out")
    stripe.PaymentIntent.create(amount=8000, currency="usd", customer=user.stripe_id, confirm=True)
    await db.execute("UPDATE seats SET status = 'sold', buyer = $2 WHERE id = $1", seat_id, user.id)
    return {"ok": True}`;
