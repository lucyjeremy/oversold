import type { Report, RuleId, ScenarioId, ScenarioReport } from "./types";

export const SEAT = "A1";
export const SEAT_KEY = `seats/${SEAT}`;
export const PRICE = 80;

export type Call = { buyer: string; requestId: string; declines?: boolean };

export type Scenario = {
  id: ScenarioId;
  title: string;
  question: string;
  calls: Call[];
  /** Arrives an hour after the others finish, unless this buyer already has the seat. */
  retry?: Call;
};

export const SCENARIOS: Scenario[] = [
  {
    id: "last-seat",
    title: "Two buyers, one seat",
    question: "Ana and Ben press Buy at the same moment. Does only one of them get it?",
    calls: [
      { buyer: "Ana", requestId: "ana-1" },
      { buyer: "Ben", requestId: "ben-1" },
    ],
    retry: { buyer: "Chloe", requestId: "chloe-1" },
  },
  {
    id: "double-click",
    title: "The double click",
    question: "Ana's page is slow, so she presses Buy twice. Is she charged once?",
    calls: [
      { buyer: "Ana", requestId: "ana-1" },
      { buyer: "Ana", requestId: "ana-1" },
    ],
  },
  {
    id: "declined-card",
    title: "The declined card",
    question: "Ana's card is declined. Can Ben still buy the seat afterwards?",
    calls: [
      { buyer: "Ana", requestId: "ana-1", declines: true },
      { buyer: "Ben", requestId: "ben-1" },
    ],
    retry: { buyer: "Ben", requestId: "ben-2" },
  },
  {
    id: "declined-double-click",
    title: "The declined double click",
    question: "Ana double-clicks with a card that is declined. If Ben buys the seat, does he keep it?",
    calls: [
      { buyer: "Ana", requestId: "ana-1", declines: true },
      { buyer: "Ana", requestId: "ana-1", declines: true },
      { buyer: "Ben", requestId: "ben-1" },
    ],
    retry: { buyer: "Chloe", requestId: "chloe-1" },
  },
];

export const RULES: Record<RuleId, { name: string; fix: string }> = {
  "sold-twice": {
    name: "Seat sold twice",
    fix: "Check the seat and claim it in one step. Put the read and the write in the same db.transaction, so nobody can get in between.",
  },
  "charged-twice": {
    name: "Charged twice",
    fix: "Send requestId as the idempotencyKey when you charge. The payment provider then treats the second click as the same payment.",
  },
  "charged-no-seat": {
    name: "Paid, but no seat",
    fix: "Claim the seat before you charge. If the claim can still fail after the charge, refund it.",
  },
  "seat-not-paid": {
    name: "Seat given away",
    fix: "Only answer ok: true after the charge has gone through. If you refund a second click, check first whether this buyer already has the seat.",
  },
  "seat-stuck": {
    name: "Seat stuck",
    fix: "When the charge fails, put the seat back to free before you answer, but only if this buyer still holds it.",
  },
  "never-finished": {
    name: "Never finished",
    fix: "The checkout kept going without an answer. Look for a retry loop with no limit, or an await on something other than db and pay.",
  },
};

const CODE_ERROR = /is not (a function|defined|iterable)|Cannot (read|set|destructure|access)/;

/** The same rule can break for different reasons, so match the advice to what the replay shows. */
export function explain(report: Report, exam: ScenarioReport): { name: string; fix: string } | null {
  if (!exam.rule) return null;
  const rule = RULES[exam.rule];

  const crash = exam.steps.find((s) => s.kind === "answer" && CODE_ERROR.test(s.text));
  if (crash) {
    const error = crash.text.replace(/^Told: no seat \((.*)\)$/, "$1");
    return { name: "Your code stopped", fix: `It hit an error: ${error}. Use only the calls listed in the prompt.` };
  }

  const alone = report.scenarios.find((s) => s.id === "last-seat");
  if (exam.rule === "seat-stuck" && alone?.rule === "seat-stuck" && alone.broken === alone.tried) {
    return {
      name: "Nobody could buy",
      fix: `Your checkout turned everyone away. The seat is the row ${SEAT_KEY}, and it starts as { status: "free", buyer: null }. compareAndSet needs that whole row.`,
    };
  }

  const scenario = SCENARIOS.find((s) => s.id === exam.id);
  const late = scenario?.retry?.buyer;
  const cameLate = late !== undefined && scenario!.calls.every((c) => c.buyer !== late);
  if (exam.rule === "sold-twice" && cameLate && exam.finding?.includes(late)) {
    return {
      name: rule.name,
      fix: "The seat went back on sale after somebody bought it. Before you set it to free, check that this buyer still holds it, and do both in one db.transaction.",
    };
  }
  return rule;
}
