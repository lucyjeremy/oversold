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
  /** The same exam with other cards. Both are tried, and either can fail it. */
  orCalls?: Call[];
  /** Arrives an hour after the others finish, unless this buyer already has the seat. */
  retry?: Call;
  /** The same person presses Buy once more after all of this, from a fresh page. */
  again?: Call;
  /** The server that handles the first call may stop once, between any two steps or before it answers. */
  crash?: boolean;
  /** Crash only: these come an hour after everybody else, or an hour before the first caller is back. */
  others?: Call[];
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
    question: "Ana's page is slow, so she presses Buy twice, and once more after a reload. Is she charged once?",
    calls: [
      { buyer: "Ana", requestId: "ana-1" },
      { buyer: "Ana", requestId: "ana-1" },
    ],
    again: { buyer: "Ana", requestId: "ana-2" },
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
    question: "Ana double-clicks and her card is declined, or she reloads and tries another card. If Ben buys the seat in between, does he keep it?",
    calls: [
      { buyer: "Ana", requestId: "ana-1", declines: true },
      { buyer: "Ana", requestId: "ana-1", declines: true },
      { buyer: "Ben", requestId: "ben-1" },
    ],
    orCalls: [
      { buyer: "Ana", requestId: "ana-1", declines: true },
      { buyer: "Ana", requestId: "ana-2" },
      { buyer: "Ben", requestId: "ben-1" },
    ],
    retry: { buyer: "Chloe", requestId: "chloe-1" },
  },
  {
    id: "crash",
    title: "The crash",
    question: "The server stops while Ana is paying, so she tries again later. Does she pay once and get what she paid for?",
    calls: [
      { buyer: "Ana", requestId: "ana-1" },
      { buyer: "Ben", requestId: "ben-1" },
    ],
    retry: { buyer: "Ana", requestId: "ana-1" },
    others: [{ buyer: "Chloe", requestId: "chloe-1" }],
    crash: true,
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
    name: "Seat locked",
    fix: "When the card is declined, put the seat back to free before you answer, but only if this buyer still holds it.",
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

  const cameBack = exam.steps.some((s) => s.call >= (scenario?.calls.length ?? 0) && s.text.startsWith("Card charged"));
  if (exam.id === "double-click" && exam.rule === "charged-twice" && cameBack) {
    return { name: rule.name, fix: "Ana already has this seat, and her new click has a new requestId. Check whether the seat is hers before you charge, and answer ok: true." };
  }

  if (exam.id === "crash" && exam.steps.some((s) => s.kind === "crash")) {
    const first = scenario!.calls.length;
    const mine = exam.steps.filter((s) => s.call === 0).map((s) => s.text);
    const back = exam.steps.filter((s) => s.call >= first && s.who === "Ana").map((s) => s.text);
    const seatIsHers = back.some((t) => /seats\/A1[^,]*: [^,]+, Ana|row is [^,]+, Ana/.test(t));
    const lostHold = exam.steps.some((s) => s.call >= first && s.who !== "Ana" && s.text.startsWith("Told: the seat"));
    const charged = mine.findIndex((t) => t.startsWith("Card charged"));
    const savedFirst = mine.slice(0, charged).some((t) => /^Writes|then writes/.test(t));

    if (exam.rule === "never-finished") {
      return { name: rule.name, fix: "The server stopped while it held a lock, and nobody gives the lock back. Give it a time limit, and save a hold in Ana's name before you charge, so that nobody sells the seat after she has paid." };
    }
    if (exam.rule === "sold-twice" && exam.finding?.includes("Chloe")) {
      return { name: rule.name, fix: "Ana was told yes, but the seat was never marked as sold, so the next buyer got it too. Set the seat to sold before you answer ok: true, also when you find an earlier payment." };
    }
    if (exam.rule === "seat-stuck" && !mine.some((t) => /^Writes seats|seats.*then writes/.test(t))) {
      return { name: rule.name, fix: "The server stopped and left something behind that turns everybody away, such as a lock. Give it a time limit." };
    }
    if (exam.rule === "seat-stuck") {
      return { name: rule.name, fix: "The server stopped while the seat was on hold, and the hold never ends. Let the same requestId carry on with its own hold. A time limit works too, if you refund a payment whose hold was lost." };
    }
    if (exam.rule === "charged-twice") {
      return { name: rule.name, fix: "After the server stopped, Ana's second try charged her again. Send requestId as the idempotencyKey, so the payment provider sees it is the same payment." };
    }
    if (exam.rule === "charged-no-seat" && seatIsHers) {
      return { name: "Paid, but turned away", fix: "Ana's money was taken and the seat is in her name, but her second try is turned away. When the seat already belongs to this buyer, finish the sale and answer ok: true." };
    }
    if (exam.rule === "charged-no-seat" && lostHold && savedFirst) {
      return { name: rule.name, fix: "Ana's hold ran out after she had paid, and the seat went to somebody else. When she comes back, look up her payment by requestId and refund it." };
    }
    if (exam.rule === "charged-no-seat" && !savedFirst) {
      return { name: rule.name, fix: "The card was charged before anything was saved, so the server forgot about the payment when it stopped. Save a hold first, charge after that, and let the next try finish the sale." };
    }
    if (exam.rule === "charged-no-seat") {
      return { name: rule.name, fix: "The payment went through, but the next try did not finish the sale. When the same requestId comes back, look up what was already done, and finish it or refund it." };
    }
  }
  return rule;
}
