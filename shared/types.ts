/** What a checkout receives. The same shape runs in Convex, in the browser and in the sandbox. */
export type SeatRow = { status: string; buyer: string | null; [key: string]: unknown };

export type Handler = (ctx: Record<string, unknown>) => Promise<unknown>;

export type Step = {
  /** Index into the scenario's calls. */
  call: number;
  who: string;
  kind: "read" | "write" | "transaction" | "charge" | "refund" | "wait" | "answer" | "crash";
  text: string;
};

export type RuleId =
  | "sold-twice"
  | "charged-twice"
  | "charged-no-seat"
  | "seat-not-paid"
  | "seat-stuck"
  | "never-finished";

export type ScenarioReport = {
  id: ScenarioId;
  /** Orderings that were run. */
  tried: number;
  /** Orderings that broke a rule. */
  broken: number;
  /** True when every possible ordering was run, false when the limit was hit first. */
  complete: boolean;
  rule: RuleId | null;
  finding: string | null;
  /** The simplest ordering that breaks a rule, or an ordinary run when nothing broke. */
  steps: Step[];
};

export type CrowdReport = {
  buyers: number;
  /** Names of everyone who was told the seat is theirs. */
  winners: string[];
  /** Buyers who paid. */
  paid: number;
  /** Money kept from buyers, in dollars. */
  taken: number;
  finished: boolean;
};

export type Report = {
  engine: number;
  passed: boolean;
  scenarios: ScenarioReport[];
  crowd: CrowdReport;
};

export type ScenarioId = "last-seat" | "double-click" | "declined-card" | "declined-double-click" | "crash";
