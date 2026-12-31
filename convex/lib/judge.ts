/**
 * The verdict. Plain arithmetic over who was told yes and who paid. No AI is involved.
 *
 * The examiner in shared/engine.ts calls `judge` after every ordering it runs, in the browser, in
 * Convex and in the sandbox. `passes` decides about the whole report, and exams.ts and repairs.ts
 * use it again on every report that comes back from a sandbox.
 */
import { PRICE, SCENARIOS, SEAT, type Scenario } from "../../shared/scenarios";
import type { Report, RuleId } from "../../shared/types";

export type Facts = {
  /** Everybody who pressed Buy in this ordering. */
  buyers: string[];
  /** Everybody who was told that the seat is theirs. */
  owners: string[];
  /** What a buyer paid, minus refunds. */
  kept: (buyer: string) => number;
  /** False when a checkout never answered. */
  finished: boolean;
};
export type Verdict = { rule: RuleId | null; finding: string | null };

export function judge({ buyers, owners, kept, finished }: Facts, scenario: Scenario): Verdict {
  if (!finished) return { rule: "never-finished", finding: "The checkout never gave an answer." };
  if (owners.length > 1) {
    return { rule: "sold-twice", finding: `${owners.join(" and ")} were both told seat ${SEAT} is theirs.` };
  }
  for (const buyer of buyers) {
    const paid = kept(buyer);
    if (paid > PRICE) return { rule: "charged-twice", finding: `${buyer} paid $${paid} for a $${PRICE} seat.` };
    if (paid > 0 && !owners.includes(buyer)) {
      return { rule: "charged-no-seat", finding: `${buyer} paid $${paid} and was told there is no seat.` };
    }
    if (paid < PRICE && owners.includes(buyer)) {
      return { rule: "seat-not-paid", finding: `${buyer} got the seat but paid $${paid} of $${PRICE}.` };
    }
  }
  if (owners.length === 0) {
    const last = scenario.retry?.buyer;
    const finding = scenario.crash
      ? "Nobody has the seat, and nobody can buy it any more."
      : last
        ? `Nobody has the seat, and ${last} still can't buy it.`
        : "Nobody got the seat, though it was free and the cards worked.";
    return { rule: "seat-stuck", finding };
  }
  return { rule: null, finding: null };
}

/** A checkout passes when no exam broke it and the crowd of 100 bought the seat exactly once. */
export const passes = (report: Pick<Report, "scenarios" | "crowd">) =>
  report.scenarios.every((s) => s.rule === null) && report.crowd.winners.length === 1 && report.crowd.finished;

/** A sandbox report was written next to untrusted code, so check that it is whole and agrees with itself. */
export function addsUp(report: Report) {
  const everyExam =
    report.scenarios.length === SCENARIOS.length && report.scenarios.every((s, i) => s.id === SCENARIOS[i].id);
  return everyExam && report.passed === passes(report);
}
