import { expect, test } from "vitest";
import { crashEverywhere, originals } from "../evidence/crash-originals.mjs";
import { neverReturns } from "../evidence/never-returns.mjs";
import { compile } from "../shared/compile";
import { runExam } from "../shared/engine";
import { EVIDENCE } from "../shared/evidence.generated";
import { EXAMPLE_FIT } from "../shared/exampleFit";

const EXPECTED: Record<string, string> = { "seat-stuck": "SEAT LOCKED, nobody paid", "charged-no-seat": "PAID, NO SEAT" };

test("the unedited routes fail on Postgres in the way the examiner says", async () => {
  expect(originals).toHaveLength(6);
  for (const { id, original } of originals) {
    const outcomes = (await crashEverywhere(original)).map((run) => run.outcome);
    const { failed } = EVIDENCE.find((e) => e.id === id)!;
    expect(failed.map((f) => f.exam), id).toEqual(["crash"]);
    expect(outcomes, id).toContain(EXPECTED[failed[0].rule]);
  }
});

test("the numbers in the README are the numbers in the evidence", () => {
  const count = (rule: string) => EVIDENCE.filter((e) => e.failed.some((f) => f.rule === rule)).length;
  expect(EVIDENCE).toHaveLength(15);
  expect(EVIDENCE.filter((e) => e.failed.length && !e.unclear)).toHaveLength(9);
  expect(EVIDENCE.filter((e) => e.unclear)).toHaveLength(1);
  expect(EVIDENCE.every((e) => e.failed.every((f) => f.exam === "crash"))).toBe(true);
  expect([count("seat-stuck"), count("charged-no-seat")]).toEqual([6, 3]);
});

test("if Ana never comes back, all fifteen and our own answer fail", async () => {
  const results = await neverReturns();
  expect(results).toHaveLength(16);
  expect(results.every((r) => r.finding)).toBe(true);
});

test("the stored rewrite of the example runs, and breaks", async () => {
  const report = await runExam(compile(EXAMPLE_FIT.code));
  expect(report.passed).toBe(false);
  expect(report.crowd.winners.length).toBeGreaterThan(1);
});
