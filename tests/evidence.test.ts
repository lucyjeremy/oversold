import { expect, test } from "vitest";
import { crashEverywhere, originals } from "../evidence/crash-originals.mjs";
import { neverReturns } from "../evidence/never-returns.mjs";
import { attack, situations } from "../evidence/attack-our-answer.mjs";
import evidence from "../evidence/ai-checkouts.json";
import repairs from "../evidence/repairs.json";
import { compile } from "../shared/compile";
import { everyOrdering, runExam } from "../shared/engine";
import { EVIDENCE } from "../shared/evidence.generated";
import { EXAMPLE_FIT } from "../shared/exampleFit";
import { readsBuyerAsObject } from "../shared/mechanic";
import { sampleSource } from "../shared/samples";
import { SCENARIOS } from "../shared/scenarios";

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

test("eight of the nine can take Ana's money and turn her away", async () => {
  const money = new Set<string>();
  for (const { id, original } of originals) {
    const outcomes = (await crashEverywhere(original)).map((run) => run.outcome);
    if (outcomes.some((o) => o === "PAID, NO SEAT" || o.startsWith("paid and it is hers, but told"))) money.add(id);
  }
  // The nine that got the interface itself were never rewritten, so the examiner can speak for them.
  const crash = SCENARIOS.find((s) => s.id === "crash")!;
  for (const { id } of EVIDENCE.filter((e) => e.group === "blocks" && e.failed.length && !e.unclear)) {
    const { code } = evidence.answers.find((a) => a.id === id)!;
    await everyOrdering(compile(code), crash, (run) => void (run.rule === "charged-no-seat" && money.add(id)));
  }
  expect(money.size).toBe(8);
  expect(money).not.toContain("stack-large-plain");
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
  expect(readsBuyerAsObject(EXAMPLE_FIT.code)).toBe(false);
});

test("our own answer holds in every situation with two or three clicks", async () => {
  const result = await attack();
  expect(result).toEqual({ situations: 312, orderings: 280_128, complete: true, broken: [] });
}, 90_000);

test("the same attack finds the bugs in our earlier answers", async () => {
  const small = situations().filter((s) => s.calls.length === 3 && !s.crash);
  const result = await attack(small, sampleSource("nearly-right"));
  expect(result.broken.length).toBeGreaterThan(0);
}, 90_000);

test("the AI's repairs of the nine still get the marks they got", async () => {
  const red = EVIDENCE.filter((e) => e.failed.length && !e.unclear).map((e) => e.id);
  expect(repairs.runs.map((r) => r.id).sort()).toEqual(red.sort());
  for (const { id, tries } of repairs.runs) {
    for (const t of tries) {
      const report = await runExam(compile(t.code));
      expect(report.passed, id).toBe(t.passed);
      expect(report.scenarios.filter((s) => s.rule).map((s) => `${s.id}: ${s.rule}`), id).toEqual(t.broke);
    }
  }
  // The numbers on the page and in the README.
  expect(repairs.runs.filter((r) => r.tries.at(-1)!.passed)).toHaveLength(5);
  expect(repairs.runs.filter((r) => !r.tries[0].passed)).toHaveLength(7);
  expect(repairs.runs.filter((r) => r.tries.some((t) => t.broke.includes("double-click: seat-not-paid")))).toHaveLength(5);
}, 60_000);
