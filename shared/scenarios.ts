import type { RuleId, ScenarioId } from "./types";

export const SEAT = "A1";
export const SEAT_KEY = `seats/${SEAT}`;
export const PRICE = 80;

export type Call = { buyer: string; requestId: string; declines?: boolean };

export type Scenario = {
  id: ScenarioId;
  title: string;
  question: string;
  calls: Call[];
  /** Runs alone, after the others finish, unless this buyer already has the seat. */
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
    fix: "Only answer ok: true after the charge has gone through.",
  },
  "seat-stuck": {
    name: "Seat stuck",
    fix: "When the charge fails, put the seat back to free before you answer.",
  },
  "never-finished": {
    name: "Never finished",
    fix: "The checkout kept going without an answer. Look for a retry loop with no limit, or an await on something other than db and pay.",
  },
};
