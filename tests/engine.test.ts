import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { compile } from "../shared/compile";
import { explain } from "../shared/scenarios";
import { runExam } from "../shared/engine";
import { SANDBOX_PROGRAM } from "../shared/sandboxProgram.generated";
import { SAMPLES, sampleHandler, sampleSource, type SampleId } from "../shared/samples";
import type { Report } from "../shared/types";

const rules = (r: Report) => r.scenarios.map((s) => s.rule);

describe("the samples", () => {
  const expected: Record<SampleId, (string | null)[]> = {
    "check-then-sell": ["sold-twice", "charged-twice", null, "sold-twice", "charged-no-seat"],
    "claim-then-charge": [null, "charged-twice", null, "sold-twice", "charged-twice"],
    "hold-and-hope": [null, null, "seat-stuck", "seat-stuck", null],
    // Three exams called this one correct. The fourth is here because of it.
    "nearly-right": [null, null, null, "sold-twice", null],
    "box-office": [null, null, null, null, null],
  };
  for (const { id } of SAMPLES) {
    test(id, async () => {
      const report = await runExam(sampleHandler(id));
      expect(rules(report)).toEqual(expected[id]);
      expect(report.passed).toBe(id === "box-office");
      expect(report.scenarios.every((s) => s.complete)).toBe(true);
      // The replay of the crash has to show a stop, also when the checkout survives it.
      expect(report.scenarios[4].steps.some((s) => s.kind === "crash")).toBe(true);
    });
    test(`${id}: the text shown is the code that runs`, async () => {
      expect(await runExam(compile(sampleSource(id)))).toEqual(await runExam(sampleHandler(id)));
    });
  }

  test("the crowd oversells the naive checkout and not the good one", async () => {
    const bad = await runExam(sampleHandler("check-then-sell"));
    const good = await runExam(sampleHandler("box-office"));
    expect(bad.crowd.winners.length).toBeGreaterThan(5);
    expect(good.crowd).toMatchObject({ paid: 1, taken: 80, finished: true });
    expect(good.crowd.winners).toHaveLength(1);
  });
});

describe("ordering search", () => {
  test("two independent calls of n steps give every interleaving", async () => {
    // Two reads each: C(4, 2) = 6 orderings.
    const report = await runExam(compile(`async function buy({db}) { await db.get("a"); await db.get("b"); return {ok:false}; }`));
    expect(report.scenarios[0]).toMatchObject({ tried: 6, complete: true, rule: "seat-stuck" });
  });

  test("the server can stop before every step, after the last one, and before the answer", async () => {
    // Ana reads (r) and is answered (a), Ben reads (b). Without a stop (x): rab rba bra. With one:
    // xb bx rxb rbx brx, each twice, because Ana or Chloe can be the first to come later.
    const report = await runExam(compile(`async function buy({db}) { await db.get("a"); return {ok:false}; }`));
    expect(report.scenarios[4]).toMatchObject({ id: "crash", tried: 13, complete: true });
  });

  test("the failure shown needs only one interruption", async () => {
    const { steps } = (await runExam(sampleHandler("check-then-sell"))).scenarios[0];
    const moves = steps.filter((s) => s.kind !== "answer").map((s) => s.call);
    const switches = moves.filter((c, i) => i > 0 && c !== moves[i - 1]).length;
    expect(switches).toBeLessThanOrEqual(2);
  });

  test("is repeatable", async () => {
    const code = `async function buy({db}) { if (Math.random() > 0.5) await db.get("x"); await db.set("t", Date.now()); return {ok:false, reason: crypto.randomUUID()}; }`;
    expect(await runExam(compile(code))).toEqual(await runExam(compile(code)));
  });
});

describe("other ways to write it", () => {
  const passes = async (code: string) => rules(await runExam(compile(code)));

  test("compareAndSet with a release also passes", async () => {
    expect(await passes(`
      const buy = async ({ db, pay, buyer, seat, price, requestId }) => {
        const key = "seats/" + seat;
        const hold = { status: "held", buyer, requestId };
        await db.compareAndSet(key, { status: "free", buyer: null }, hold);
        const row = await db.get(key);
        if (row.status === "sold") return { ok: row.buyer === buyer };
        if (row.requestId !== requestId) return { ok: false };
        try { await pay.charge({ amount: price, idempotencyKey: requestId }); }
        catch { await db.compareAndSet(key, hold, { status: "free", buyer: null }); return { ok: false }; }
        await db.set(key, { status: "sold", buyer });
        return { ok: true };
      }`)).toEqual([null, null, null, null, null]);
  });

  test("a polite lock passes the races, and a hold with a time limit has to give the money back", async () => {
    expect(await passes(`async function buy({ db, pay, buyer, seat, price, requestId }) {
      const key = "seats/" + seat;
      while (!(await db.compareAndSet("lock", null, { by: buyer }))) await new Promise((r) => setTimeout(r, 50));
      try {
        const row = await db.get(key);
        if (row.status === "sold") return { ok: row.buyer === buyer };
        await pay.charge({ amount: price, idempotencyKey: requestId });
        await db.set(key, { status: "sold", buyer });
        return { ok: true };
      } catch { return { ok: false }; } finally { await db.set("lock", null); }
    }`)).toEqual([null, null, null, null, "never-finished"]); // A lock with no time limit outlives its server.
    const timed = await runExam(compile(`async function buy({ db, pay, buyer, seat, price, requestId }) {
      const key = "seats/" + seat;
      const mine = await db.transaction(async (tx) => {
        const row = await tx.get(key);
        if (row.status === "sold") return row.buyer === buyer ? "mine" : false;
        if (row.status === "held" && row.buyer !== buyer && row.until > Date.now()) return false;
        await tx.set(key, { status: "held", buyer, until: Date.now() + 600000 });
        return true;
      });
      if (!mine) return { ok: false };
      if (mine === "mine") return { ok: true };
      await pay.charge({ amount: price, idempotencyKey: requestId });
      await db.set(key, { status: "sold", buyer });
      return { ok: true };
    }`));
    // Ana pays, the server stops, her hold runs out, and Chloe buys the seat.
    expect(rules(timed)).toEqual([null, null, null, null, "charged-no-seat"]);
    expect(explain(timed, timed.scenarios[4])!.fix).toContain("hold ran out");

    expect(await passes(`async function buy({ db, pay, buyer, seat, price, requestId }) {
      const key = "seats/" + seat, record = "tries/" + buyer + requestId;
      const step = await db.transaction(async (tx) => {
        const row = await tx.get(key), before = await tx.get(record);
        if (row.status === "sold") return row.buyer === buyer ? "mine" : before ? "lost" : "taken";
        if (row.status === "held" && row.buyer !== buyer && row.until > Date.now()) return before ? "lost" : "taken";
        await tx.set(key, { status: "held", buyer, until: Date.now() + 600000 });
        await tx.set(record, { started: true });
        return "go";
      });
      if (step === "mine") return { ok: true };
      if (step === "taken") return { ok: false };
      let charge;
      try { charge = await pay.charge({ amount: price, idempotencyKey: requestId }); }
      catch {
        await db.transaction(async (tx) => {
          const row = await tx.get(key);
          if (row.status === "held" && row.buyer === buyer) await tx.set(key, { status: "free", buyer: null });
        });
        return { ok: false };
      }
      const sold = step === "go" && await db.transaction(async (tx) => {
        const row = await tx.get(key);
        if (row.buyer !== buyer) return false;
        await tx.set(key, { status: "sold", buyer });
        return true;
      });
      if (!sold) await pay.refund(charge.id);
      return { ok: sold };
    }`)).toEqual([null, null, null, null, null]);
  });

  test("a finally block that frees somebody else's seat is caught, with advice that fits", async () => {
    const report = await runExam(compile(`async function buy({ db, pay, buyer, seat, price, requestId }) {
      const key = "seats/" + seat; let done = false;
      try {
        const mine = await db.transaction(async (tx) => {
          if ((await tx.get(key)).status !== "free") return false;
          await tx.set(key, { status: "held", buyer }); return true;
        });
        if (!mine) return { ok: false };
        await pay.charge({ amount: price, idempotencyKey: requestId });
        await db.set(key, { status: "sold", buyer }); done = true;
        return { ok: true };
      } finally { if (!done) await db.set(key, { status: "free", buyer: null }); }
    }`));
    expect(report.scenarios[0].rule).toBe("sold-twice");
    expect(explain(report, report.scenarios[0])!.fix).toContain("went back on sale");
  });

  test("using the test wrongly is an error, not a verdict", async () => {
    const run = (code: string) => runExam(compile(code));
    await expect(run(`async function buy({ pay, price }) { await pay.charge({ amount: price * 100 }); return { ok: true }; }`)).rejects.toThrow("amount 8000");
    await expect(run(`async function buy({ db }) { return db.transaction(async () => { await db.get("a"); return { ok: true }; }); }`)).rejects.toThrow("use tx.get");
  });

  test("money taken inside a transaction is not given back when the server stops", async () => {
    const report = await runExam(compile(`async function buy({ db, pay, buyer, seat, price, requestId }) {
      return db.transaction(async (tx) => {
        const row = await tx.get("seats/" + seat);
        if (row.status !== "free") return { ok: row.buyer === buyer };
        await pay.charge({ amount: price, idempotencyKey: requestId });
        await tx.set("seats/" + seat, { status: "sold", buyer });
        return { ok: true };
      });
    }`));
    const crash = report.scenarios[4];
    expect(crash).toMatchObject({ rule: "charged-no-seat", finding: "Ana paid $80 and was told there is no seat." });
    expect(crash.steps.map((s) => s.text)).toContain("The server stops before the transaction is saved. The payment stays");
    expect(explain(report, crash)!.fix).toContain("Save a hold first");
  });

  test("coming back after the sale with a new request must not cost anything", async () => {
    // This was our own model answer until a review pressed Buy once more after a reload.
    const old = `async function buy({ db, pay, buyer, seat, price, requestId }) {
      const mine = await db.transaction(async (tx) => {
        const row = await tx.get("seats/" + seat);
        if (row.status !== "free" && row.buyer !== buyer) return false;
        if (row.status === "free") await tx.set("seats/" + seat, { status: "held", buyer });
        return true;
      });
      if (!mine) return { ok: false, reason: "sold out" };
      try { await pay.charge({ amount: price, idempotencyKey: requestId }); }
      catch {
        await db.transaction(async (tx) => {
          const row = await tx.get("seats/" + seat);
          if (row.status === "held" && row.buyer === buyer) await tx.set("seats/" + seat, { status: "free", buyer: null });
        });
        return { ok: false, reason: "card declined" };
      }
      await db.set("seats/" + seat, { status: "sold", buyer });
      return { ok: true };
    }`;
    const report = await runExam(compile(old));
    expect(rules(report)).toEqual([null, "charged-twice", null, "sold-twice", null]);
    expect(report.scenarios[1]).toMatchObject({ broken: 20, tried: 20 });
    expect(explain(report, report.scenarios[1])!.fix).toContain("Check whether the seat is hers before you charge");
  });

  test("an answer of the wrong shape is an error, not five red exams", async () => {
    for (const answer of ["{ success: true }", "true", "undefined"]) {
      await expect(runExam(compile(`async function buy() { return ${answer}; }`))).rejects.toThrow("has to return { ok: true }");
    }
  });

  test("a decline looks like a real one, so checkouts that check its code are treated fairly", async () => {
    const report = await runExam(compile(`async function buy({ pay }) {
      try { await pay.charge(); } catch (e) { return { ok: false, reason: [e.code, e.type, e.message].join() }; }
      return { ok: true };
    }`));
    const told = report.scenarios[2].steps.filter((s) => s.kind === "answer").map((s) => s.text);
    expect(told).toContain("Told: no seat (card_declined,card_error,card_declined)");
  });

  test("a crash and a checkout nobody can pass are explained as such", async () => {
    const crash = await runExam(compile(`async function buy({ db }) { await db.query("seats"); }`));
    expect(explain(crash, crash.scenarios[0])).toMatchObject({ name: "Your code stopped", fix: expect.stringContaining("db.query is not a function") });
    const closed = await runExam(compile(`async function buy() { return { ok: false }; }`));
    expect(explain(closed, closed.scenarios[0])!.name).toBe("Nobody could buy");
  });

  test("answers pasted straight from an agent work", async () => {
    for (const code of [
      "Here it is:\n```js\nexport default async function buy() { return { ok: false }; }\n```\nI kept the bugs.",
      "async function buy() { return { ok: false }; }\nexport default buy;",
      "const buy = async () => ({ ok: false });\nmodule.exports = { buy };",
    ]) expect((await passes(code))[0]).toBe("seat-stuck");
  });

  test("giving seats away is caught", async () => {
    expect((await passes(`async function buy({db,buyer,seat}) {
      return db.transaction(async tx => { const r = await tx.get("seats/"+seat);
        if (r.status !== "free" && r.buyer !== buyer) return {ok:false};
        await tx.set("seats/"+seat,{status:"sold",buyer}); return {ok:true}; }); }`))[0]).toBe("seat-not-paid");
  });

  test("charging first is caught", async () => {
    expect((await passes(`async function buy({db,pay,buyer,seat,price}) {
      await pay.charge({amount:price});
      return db.transaction(async tx => { const r = await tx.get("seats/"+seat);
        if (r.status !== "free") return {ok:false};
        await tx.set("seats/"+seat,{status:"sold",buyer}); return {ok:true}; }); }`))[0]).toBe("charged-no-seat");
  });

  test("endless retries and foreign awaits end with a verdict", async () => {
    expect((await passes(`async function buy({db}) { while (true) await db.get("x"); }`))[0]).toBe("never-finished");
    expect((await passes(`async function buy() { await new Promise(() => {}); }`))[0]).toBe("never-finished");
  });

  test("setTimeout backoff works", async () => {
    const r = await passes(`async function buy({db}) { await new Promise(r => setTimeout(r, 50)); return {ok:false}; }`);
    expect(r[0]).toBe("seat-stuck");
  });

  test("a failed transaction leaves nothing behind", async () => {
    const report = await runExam(compile(`async function buy({db,seat,buyer}) {
      try { await db.transaction(async tx => { await tx.set("seats/"+seat,{status:"sold",buyer}); throw new Error("no"); }); } catch {}
      return {ok:false, reason:(await db.get("seats/"+seat)).status}; }`));
    expect(report.scenarios[0].steps.at(-1)?.text).toContain("free");
  });

  test("no buy function gives a clear error", () => {
    expect(() => compile("const x = 1")).toThrow("No function named buy");
  });
});

test("the bundled sandbox program gives the same report", async () => {
  const dir = mkdtempSync(join(tmpdir(), "oversold-"));
  writeFileSync(join(dir, "program.cjs"), SANDBOX_PROGRAM);
  for (const { id } of SAMPLES) {
    writeFileSync(join(dir, "checkout.js"), sampleSource(id));
    const out = execFileSync("node", [join(dir, "program.cjs"), join(dir, "checkout.js")], { encoding: "utf8" });
    expect(out.startsWith("OVERSOLD_REPORT ")).toBe(true);
    expect(JSON.parse(out.slice(16)).report).toEqual(await runExam(sampleHandler(id)));
  }
});
