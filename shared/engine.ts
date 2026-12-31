/**
 * The examiner. It runs a checkout under a scheduler that decides, step by step, whose database
 * call happens next. Nothing here is random except the seeded crowd, so any result can be replayed.
 *
 * Every db and pay call parks until the scheduler picks it. A schedule is therefore just the list
 * of picks, and trying other picks covers the timings that a load test only hits by luck.
 */
import { PRICE, SCENARIOS, SEAT, SEAT_KEY, type Call, type Scenario } from "./scenarios";
import type { CrowdReport, Handler, Report, RuleId, ScenarioReport, Step } from "./types";

export const ENGINE_VERSION = 1;
export const CROWD_SIZE = 100;
const MAX_ORDERINGS = 4000;
const MAX_STEPS = 120;
const CROWD_MAX_STEPS = 6000;
const TICKS_AFTER_STEP = 12;
const MAX_TICKS = 3000;

type Pending = {
  call: number;
  kind: Step["kind"];
  run: () => Promise<{ value?: unknown; error?: unknown; text: string }> | { value?: unknown; error?: unknown; text: string };
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

type Outcome = { done: boolean; ok: boolean; error?: string };
type Charge = { id: string; buyer: string; amount: number; refunded: boolean };

const clone = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const row = value as Record<string, unknown>;
  return `{${Object.keys(row).filter((k) => row[k] !== undefined).sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(row[k])}`).join(",")}}`;
}

function show(value: unknown): string {
  if (value === undefined || value === null) return "nothing";
  if (typeof value === "object" && !Array.isArray(value)) {
    const row = value as Record<string, unknown>;
    if (typeof row.status === "string") {
      return row.buyer ? `${row.status}, ${String(row.buyer)}` : row.status;
    }
  }
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 48 ? `${text.slice(0, 45)}...` : text;
}

/** One world: a tiny database, a payment provider and the calls running against them. */
class World {
  rows = new Map<string, unknown>([[SEAT_KEY, { status: "free", buyer: null }]]);
  charges: Charge[] = [];
  keys = new Map<string, Charge>();
  pending: Pending[] = [];
  outcomes: Outcome[] = [];
  steps: Step[] = [];
  calls: Call[] = [];
  private clock = 1_800_000_000_000;
  private seed = 7;
  private handler: Handler;
  private record: boolean;

  constructor(handler: Handler, record: boolean) {
    this.handler = handler;
    this.record = record;
  }

  log(call: number, kind: Step["kind"], text: string) {
    if (this.record) this.steps.push({ call, who: this.calls[call].buyer, kind, text: text.slice(0, 160) });
  }

  start(input: Call) {
    const call = this.calls.push(input) - 1;
    const outcome: Outcome = { done: false, ok: false };
    this.outcomes.push(outcome);
    const finish = (ok: boolean, error?: string) => {
      outcome.done = true;
      outcome.ok = ok;
      outcome.error = error;
      this.log(call, "answer", ok ? "Told: the seat is yours" : `Told: no seat${error ? ` (${error})` : ""}`);
    };
    let answer: Promise<unknown>;
    try {
      answer = Promise.resolve(this.handler(this.context(call, input)));
    } catch (error) {
      answer = Promise.reject(error);
    }
    answer.then(
      (value) => {
        const ok = Boolean(value && typeof value === "object" && (value as { ok?: unknown }).ok === true);
        const reason = value && typeof value === "object" ? (value as { reason?: unknown }).reason : undefined;
        finish(ok, ok || typeof reason !== "string" ? undefined : reason.slice(0, 60));
      },
      (error) => finish(false, message(error)),
    );
  }

  private context(call: number, input: Call) {
    // While a transaction is open its owner's calls run at once, because nobody else may move.
    let inTransaction = false;
    const park = (kind: Step["kind"], run: Pending["run"]) =>
      new Promise<unknown>((resolve, reject) => {
        const item: Pending = { call, kind, run, resolve, reject };
        if (inTransaction) void this.execute(item);
        else this.pending.push(item);
      });

    const read = (key: string) => clone(this.rows.get(String(key)) ?? null);
    const db = {
      get: (key: string) =>
        park("read", () => {
          const value = read(key);
          return { value, text: `Reads ${key}: ${show(value)}` };
        }),
      set: (key: string, value: unknown) =>
        park("write", () => {
          this.rows.set(String(key), clone(value));
          return { text: `Writes ${key}: ${show(value)}` };
        }),
      compareAndSet: (key: string, expected: unknown, next: unknown) =>
        park("write", () => {
          const current = read(key);
          if (!same(current, expected ?? null)) {
            return { value: false, text: `Tries to write ${key}, but it changed: ${show(current)}` };
          }
          this.rows.set(String(key), clone(next));
          return { value: true, text: `Writes ${key} if unchanged: ${show(next)}` };
        }),
      transaction: (fn: (tx: unknown) => unknown) =>
        park("transaction", async () => {
          const before = new Map(this.rows);
          const seen: string[] = [];
          inTransaction = true;
          try {
            const value = await fn({
              get: async (key: string) => {
                const row = read(key);
                seen.push(`reads ${key}: ${show(row)}`);
                return row;
              },
              set: async (key: string, row: unknown) => {
                this.rows.set(String(key), clone(row));
                seen.push(`writes ${show(row)}`);
              },
            });
            return { value, text: `In one step ${seen.join(", then ") || "does nothing"}` };
          } catch (error) {
            this.rows = before;
            return { error, text: `Transaction undone: ${message(error)}` };
          } finally {
            inTransaction = false;
          }
        }),
    };

    const pay = {
      charge: (options?: { amount?: number; idempotencyKey?: string }) =>
        park("charge", () => {
          const amount = Number(options?.amount ?? PRICE);
          const key = options?.idempotencyKey === undefined ? null : String(options.idempotencyKey);
          if (input.declines) {
            return { error: new Error("card_declined"), text: `Card declined for $${amount}` };
          }
          const earlier = key === null ? undefined : this.keys.get(key);
          if (earlier) {
            return { value: { id: earlier.id }, text: `Same payment as before, not charged again` };
          }
          const charge = { id: `ch_${this.charges.length + 1}`, buyer: input.buyer, amount, refunded: false };
          this.charges.push(charge);
          if (key !== null) this.keys.set(key, charge);
          return { value: { id: charge.id }, text: `Card charged $${amount}` };
        }),
      refund: (id: unknown) =>
        park("refund", () => {
          const wanted = id && typeof id === "object" ? (id as { id?: unknown }).id : id;
          const charge = this.charges.find((c) => c.id === wanted);
          if (!charge) return { error: new Error("no_such_charge"), text: "Refund failed: no such charge" };
          charge.refunded = true;
          return { value: { ok: true }, text: `Refunded $${charge.amount}` };
        }),
    };

    const sleep = (ms?: number) => park("wait", () => ({ text: `Waits ${Number(ms) || 0} ms` }));
    return {
      db, pay, buyer: input.buyer, seat: SEAT, price: PRICE, requestId: input.requestId,
      // Stand-ins for the globals a pasted checkout may use, so every run repeats exactly.
      __globals: {
        setTimeout: (fn: () => void, ms?: number) => { void sleep(ms).then(() => fn()); return 0; },
        now: () => (this.clock += 1),
        random: () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647,
      },
    };
  }

  async execute(item: Pending) {
    const result = await item.run();
    this.log(item.call, item.kind, result.text);
    if ("error" in result) item.reject(result.error);
    else item.resolve(result.value);
  }

  get running() {
    return this.outcomes.some((o) => !o.done);
  }

  /** Lets the checkouts run until each one is parked or finished. False means one is stuck elsewhere. */
  async settle(): Promise<boolean> {
    for (let tick = 0; tick < MAX_TICKS; tick++) {
      await Promise.resolve();
      if (tick < TICKS_AFTER_STEP) continue;
      if (this.outcomes.every((o, i) => o.done || this.pending.some((p) => p.call === i))) return true;
    }
    return false;
  }

  kept(buyer: string) {
    return this.charges.filter((c) => c.buyer === buyer && !c.refunded).reduce((sum, c) => sum + c.amount, 0);
  }

  owners() {
    return [...new Set(this.calls.filter((_, i) => this.outcomes[i].ok).map((c) => c.buyer))];
  }
}

function message(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text.slice(0, 80);
}

type Choice = { options: number[]; callOf: number[]; picked: number; previous: number | null };
type Run = { world: World; choices: Choice[]; rule: RuleId | null; finding: string | null };

/** Runs one ordering: follow `prefix`, then let whoever moved last keep going. */
async function runOrdering(handler: Handler, scenario: Scenario, prefix: number[], record: boolean): Promise<Run> {
  const world = new World(handler, record);
  for (const call of scenario.calls) world.start(call);
  const choices: Choice[] = [];
  let previous: number | null = null;

  const drive = async (free: boolean): Promise<boolean> => {
    while (true) {
      if (!(await world.settle())) return false;
      if (!world.running && world.pending.length === 0) return true;
      if (choices.length >= MAX_STEPS) return false;
      const callOf = world.pending.map((p) => p.call);
      const planned: number | undefined = free ? prefix[choices.length] : undefined;
      const keep = callOf.indexOf(previous ?? -1);
      const picked: number = planned ?? (keep >= 0 ? keep : 0);
      choices.push({ options: free ? callOf.map((_, i) => i) : [picked], callOf, picked, previous });
      const [item] = world.pending.splice(picked, 1);
      previous = item.call;
      await world.execute(item);
    }
  };

  let finished = await drive(true);
  const retry = scenario.retry;
  if (finished && retry && !world.owners().includes(retry.buyer)) {
    world.start(retry);
    finished = await drive(false);
  }
  return { world, choices, ...judge(world, scenario, finished) };
}

/** The verdict. Plain arithmetic over who was told yes and who paid. */
function judge(world: World, scenario: Scenario, finished: boolean): { rule: RuleId | null; finding: string | null } {
  if (!finished) return { rule: "never-finished", finding: "The checkout never gave an answer." };
  const owners = world.owners();
  const buyers = [...new Set(world.calls.map((c) => c.buyer))];
  if (owners.length > 1) {
    return { rule: "sold-twice", finding: `${owners.join(" and ")} were both told seat ${SEAT} is theirs.` };
  }
  for (const buyer of buyers) {
    const kept = world.kept(buyer);
    if (kept > PRICE) return { rule: "charged-twice", finding: `${buyer} paid $${kept} for a $${PRICE} seat.` };
    if (kept > 0 && !owners.includes(buyer)) {
      return { rule: "charged-no-seat", finding: `${buyer} paid $${kept} and was told there is no seat.` };
    }
    if (kept < PRICE && owners.includes(buyer)) {
      return { rule: "seat-not-paid", finding: `${buyer} got the seat but paid $${kept} of $${PRICE}.` };
    }
  }
  if (owners.length === 0) {
    const last = scenario.retry?.buyer;
    return {
      rule: "seat-stuck",
      finding: last
        ? `Nobody has the seat, and ${last} still can't buy it.`
        : "Nobody got the seat, though it was free and the cards worked.",
    };
  }
  return { rule: null, finding: null };
}

/**
 * Tries orderings with the fewest interruptions first, so the first failure found is also the
 * easiest one to read. Each ordering is run exactly once.
 */
async function examine(handler: Handler, scenario: Scenario): Promise<ScenarioReport> {
  const queue: number[][][] = [[[]]];
  let tried = 0;
  let broken = 0;
  let first: { prefix: number[]; rule: RuleId; finding: string } | null = null;

  for (let cost = 0; cost < queue.length && tried < MAX_ORDERINGS; cost++) {
    const level = queue[cost] ?? [];
    for (let at = 0; at < level.length && tried < MAX_ORDERINGS; at++) {
      const prefix = level[at];
      level[at] = [];
      const run = await runOrdering(handler, scenario, prefix, false);
      tried++;
      if (run.rule) {
        broken++;
        first ??= { prefix, rule: run.rule, finding: run.finding! };
      }
      const picks = run.choices.map((c) => c.picked);
      for (let i = prefix.length; i < run.choices.length; i++) {
        const { options, callOf, picked, previous } = run.choices[i];
        for (const option of options) {
          if (option === picked) continue;
          const interrupts = previous !== null && callOf.includes(previous) && callOf[option] !== previous;
          (queue[cost + (interrupts ? 1 : 0)] ??= []).push([...picks.slice(0, i), option]);
        }
      }
    }
  }

  const left = queue.some((level) => level?.some((p) => p.length > 0));
  const shown = await runOrdering(handler, scenario, first?.prefix ?? [], true);
  return {
    id: scenario.id,
    tried,
    broken,
    complete: !left,
    rule: first?.rule ?? null,
    finding: first?.finding ?? null,
    steps: shown.world.steps.slice(0, 60),
  };
}

const NAMES = ["Ana", "Ben", "Chloe", "Dae", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jun", "Kai", "Lena", "Milo", "Nora", "Omar", "Pia", "Quinn", "Ravi", "Sora", "Tess"];

/** A hundred buyers in a seeded random order. The picture on the front page comes from here. */
async function sendCrowd(handler: Handler, seed: number): Promise<CrowdReport> {
  const world = new World(handler, false);
  for (let i = 0; i < CROWD_SIZE; i++) {
    const buyer = `${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`;
    world.start({ buyer, requestId: `crowd-${i}` });
  }
  let state = seed;
  let finished = false;
  for (let step = 0; step < CROWD_MAX_STEPS; step++) {
    if (!(await world.settle())) break;
    if (world.pending.length === 0) {
      finished = !world.running;
      break;
    }
    state = (state * 48271) % 2147483647;
    const [item] = world.pending.splice(state % world.pending.length, 1);
    await world.execute(item);
  }
  const buyers = world.calls.map((c) => c.buyer);
  const winners = world.owners();
  return {
    buyers: CROWD_SIZE,
    winners,
    paid: buyers.filter((b) => world.kept(b) > 0).length,
    taken: buyers.reduce((sum, b) => sum + world.kept(b), 0),
    finished,
  };
}

export async function runExam(handler: Handler): Promise<Report> {
  const scenarios: ScenarioReport[] = [];
  for (const scenario of SCENARIOS) scenarios.push(await examine(handler, scenario));
  const crowd = await sendCrowd(handler, 20261231);
  return {
    engine: ENGINE_VERSION,
    passed: scenarios.every((s) => s.rule === null) && crowd.winners.length === 1 && crowd.finished,
    scenarios,
    crowd,
  };
}
