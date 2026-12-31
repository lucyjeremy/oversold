import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { compile } from "../shared/compile";
import { runExam } from "../shared/engine";
import { SANDBOX_PROGRAM } from "../shared/sandboxProgram.generated";
import { SAMPLES, sampleHandler, sampleSource, type SampleId } from "../shared/samples";
import type { Report } from "../shared/types";

const rules = (r: Report) => r.scenarios.map((s) => s.rule);

describe("the four samples", () => {
  const expected: Record<SampleId, (string | null)[]> = {
    "check-then-sell": ["sold-twice", "charged-twice", null],
    "claim-then-charge": [null, "charged-twice", null],
    "hold-and-hope": [null, null, "seat-stuck"],
    "box-office": [null, null, null],
  };
  for (const { id } of SAMPLES) {
    test(id, async () => {
      const report = await runExam(sampleHandler(id));
      expect(rules(report)).toEqual(expected[id]);
      expect(report.passed).toBe(id === "box-office");
      expect(report.scenarios.every((s) => s.complete)).toBe(true);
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

  test("the failure shown needs only one interruption", async () => {
    const { steps } = (await runExam(sampleHandler("check-then-sell"))).scenarios[0];
    const moves = steps.filter((s) => s.kind !== "answer").map((s) => s.call);
    const switches = moves.filter((c, i) => i > 0 && c !== moves[i - 1]).length;
    expect(switches).toBeLessThanOrEqual(2);
  });

  test("is repeatable", async () => {
    const code = `async function buy({db,pay,buyer,seat,price}) { if (Math.random() > 0.5) await db.get("x"); await db.set("t", Date.now()); return {ok:false}; }`;
    expect(await runExam(compile(code))).toEqual(await runExam(compile(code)));
  });
});

describe("other ways to write it", () => {
  const passes = async (code: string) => rules(await runExam(compile(code)));

  test("compareAndSet with a release also passes", async () => {
    expect(await passes(`
      const buy = async ({ db, pay, buyer, seat, price, requestId }) => {
        const key = "seats/" + seat;
        const row = await db.get(key);
        if (row.buyer !== buyer) {
          if (row.status !== "free") return { ok: false };
          const won = await db.compareAndSet(key, row, { status: "held", buyer });
          if (!won && (await db.get(key)).buyer !== buyer) return { ok: false };
        }
        try { await pay.charge({ amount: price, idempotencyKey: requestId }); }
        catch { await db.set(key, { status: "free", buyer: null }); return { ok: false }; }
        await db.set(key, { status: "sold", buyer });
        return { ok: true };
      }`)).toEqual([null, null, null]);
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
  writeFileSync(join(dir, "checkout.js"), sampleSource("check-then-sell"));
  const out = execFileSync("node", [join(dir, "program.cjs"), join(dir, "checkout.js")], { encoding: "utf8" });
  expect(out.startsWith("OVERSOLD_REPORT ")).toBe(true);
  expect(JSON.parse(out.slice(16)).report).toEqual(await runExam(sampleHandler("check-then-sell")));
});
