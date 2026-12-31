/**
 * The examiner. It runs a checkout under a scheduler that decides, step by step, whose database
 * call happens next. Nothing here is random except the seeded crowd, so any result can be replayed.
 *
 * Every db and pay call parks until the scheduler picks it. A schedule is therefore just the list
 * of picks, and trying other picks covers the timings that a load test only hits by luck.
 */
import { judge, passes } from "../convex/lib/judge";
import { PRICE, SCENARIOS, SEAT, SEAT_KEY, type Call, type Scenario } from "./scenarios";
import type { CrowdReport, Handler, Report, RuleId, ScenarioReport, Step } from "./types";

export const ENGINE_VERSION = 8;
export const CROWD_SIZE = 100;
const MAX_ORDERINGS = 20_000;
/** Steps in one exam, all orderings together. Keeps a very long checkout from running for minutes. */
const MAX_WORK = 400_000;
const MAX_ENDLESS = 60;
/** Steps where more than one call could move. Waiting alone is cheap, so it has its own, higher limit. */
const MAX_CHOICES = 120;
const MAX_STEPS = 3000;
const CROWD_MAX_STEPS = 6000;
const TICKS_AFTER_STEP = 12;
const MAX_TICKS = 3000;
/** Picks that stop the first call's server: between two steps, or just before a transaction is saved. */
const STOP = -1;
const STOP_IN_TRANSACTION = -2;

type Pending = {
  call: number;
  kind: Step["kind"];
  run: () => Promise<Result> | Result;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

/** No `text` means that there is nothing to show in the replay. */
type Result = { value?: unknown; error?: unknown; text?: string };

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
  /** Set when the checkout uses the test wrongly. That is not a race, so it ends the exam. */
  private fault: string | null = null;
  /** While true, a transaction runs but is never saved. Payments made inside it still count. */
  private stopping = false;
  private paidInside = false;
  stopped = false;
  /** What had happened to the first buyer when the server stopped. */
  paidAtStop = false;
  answeredAtStop = false;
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

  start(input: Call, canStop = false) {
    const call = this.calls.push(input) - 1;
    const outcome: Outcome = { done: false, ok: false };
    this.outcomes.push(outcome);
    const finish = (ok: boolean, error?: string) => {
      // If the server can stop, sending the answer is a step of its own. The answer can get lost.
      if (canStop) this.pending.push({ call, kind: "answer", run: () => (tell(ok, error), {}), resolve: () => {}, reject: () => {} });
      else tell(ok, error);
    };
    const tell = (ok: boolean, error?: string) => {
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
        const said = value && typeof value === "object" ? (value as { ok?: unknown }).ok : undefined;
        if (typeof said !== "boolean") this.fault = "Your checkout has to return { ok: true } or { ok: false, reason }.";
        const ok = said === true;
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
        if (inTransaction && (kind === "read" || kind === "write" || kind === "transaction")) {
          this.fault = "Inside db.transaction, use tx.get and tx.set. Calls on db are not part of the transaction.";
          reject(new Error(this.fault));
        } else if (inTransaction) {
          if (kind !== "wait") this.paidInside = true;
          void this.execute(item);
        }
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
            return { value: false, text: `Tries to write ${key}, but the row is ${show(current)}` };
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
            if (this.stopping) this.rows = before;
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
          if (amount !== PRICE) this.fault = `pay.charge got the amount ${amount}. Pass price unchanged, which is ${PRICE}.`;
          const key = options?.idempotencyKey === undefined ? null : String(options.idempotencyKey);
          const earlier = key === null ? undefined : this.keys.get(key);
          if (earlier) {
            return { value: { id: earlier.id }, text: `Same payment as before, not charged again` };
          }
          if (input.declines) {
            // The same marks that Stripe puts on a decline, because checkouts look for them.
            const declined = Object.assign(new Error("card_declined"), { code: "card_declined", type: "card_error" });
            return { error: declined, text: `Card declined for $${amount}` };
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

    const sleep = (ms?: number) =>
      park("wait", () => {
        this.pass(Number(ms) || 0);
        return { text: `Waits ${Number(ms) || 0} ms` };
      });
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
    if (result.text !== undefined) this.log(item.call, item.kind, result.text);
    if ("error" in result) item.reject(result.error);
    else item.resolve(result.value);
  }

  /** Stops the first call's server for good. False means this stop is no different from an earlier one. */
  async stop(inTransaction: boolean): Promise<boolean> {
    if (inTransaction) {
      const item = this.pending.find((p) => p.call === 0 && p.kind === "transaction")!;
      this.stopping = true;
      this.paidInside = false;
      await item.run();
      this.stopping = false;
      if (!this.paidInside) return false;
    }
    this.stopped = true;
    this.pending = this.pending.filter((p) => p.call !== 0);
    const answered = this.outcomes[0].done;
    this.paidAtStop = this.kept(this.calls[0].buyer) > 0;
    this.answeredAtStop = answered;
    this.outcomes[0].done = true;
    this.log(0, "crash", answered ? "The server stops" : inTransaction ? "The server stops before the transaction is saved. The payment stays" : "The server stops. No answer");
    return true;
  }

  /** Moves the clock, so that holds with a time limit can run out. */
  pass(ms: number) {
    this.clock += Math.max(0, ms);
  }

  get running() {
    return this.outcomes.some((o) => !o.done);
  }

  /** Lets the checkouts run until each one is parked or finished. False means one is stuck elsewhere. */
  async settle(): Promise<boolean> {
    const settled = await this.untilParked();
    if (this.fault) throw new Error(this.fault);
    return settled;
  }

  private async untilParked(): Promise<boolean> {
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

  buyers() {
    return [...new Set(this.calls.map((c) => c.buyer))];
  }

  owners() {
    return [...new Set(this.calls.filter((_, i) => this.outcomes[i].ok).map((c) => c.buyer))];
  }
}

function message(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text.slice(0, 80);
}

type Choice = { options: number[]; callOf: number[]; picked: number; previous: number | null; waited: boolean };
type Run = { world: World; choices: Choice[]; repeat: boolean; rule: RuleId | null; finding: string | null };

/**
 * Runs one ordering: follow `prefix`, then let whoever moved last keep going. Someone who has just
 * waited lets the others go first, or a checkout that waits its turn would seem to wait forever.
 */
async function runOrdering(handler: Handler, scenario: Scenario, prefix: number[], record: boolean): Promise<Run> {
  const world = new World(handler, record);
  scenario.calls.forEach((call, i) => world.start(call, scenario.crash === true && i === 0));
  const choices: Choice[] = [];
  let stopped = !scenario.crash;
  let repeat = false;
  let forks = 0;
  let previous: number | null = null;
  let waited = false;

  const drive = async (free: boolean): Promise<boolean> => {
    while (true) {
      if (!(await world.settle())) return false;
      if (!world.running && world.pending.length === 0) return true;
      if (choices.length >= MAX_STEPS || forks >= MAX_CHOICES) return false;
      const callOf = world.pending.map((p) => p.call);
      const planned: number | undefined = free ? prefix[choices.length] : undefined;
      const keep = callOf.indexOf(previous ?? -1);
      const other = callOf.findIndex((c) => c !== previous);
      const picked: number = planned ?? (waited && other >= 0 ? other : Math.max(0, keep));
      const stops: number[] = [];
      if (free && !stopped && callOf.includes(0)) {
        stops.push(STOP);
        if (world.pending.some((p) => p.call === 0 && p.kind === "transaction")) stops.push(STOP_IN_TRANSACTION);
      }
      if (new Set(callOf).size > 1 || stops.length) forks++;
      choices.push({ options: free ? [...callOf.map((_, i) => i), ...stops] : [picked], callOf, picked, previous, waited });
      if (picked < 0) {
        stopped = true;
        previous = null;
        waited = false;
        repeat = !(await world.stop(picked === STOP_IN_TRANSACTION));
        if (repeat) return true;
        continue;
      }
      const [item] = world.pending.splice(picked, 1);
      previous = item.call;
      waited = item.kind === "wait";
      await world.execute(item);
    }
  };

  let finished = await drive(true);
  const retry = scenario.retry;
  if (repeat) return { world, choices, repeat, rule: null, finding: null };
  const arrive = async (call: Call) => {
    world.pass(60 * 60 * 1000);
    world.start(call);
    finished = await drive(false);
  };
  if (finished && scenario.crash) {
    // An hour later Ana tries again and Chloe wants the seat too. After a stop, either may be first.
    let chloeFirst = false;
    if (world.stopped) {
      const planned = prefix[choices.length] ?? 0;
      choices.push({ options: [0, 1], callOf: [0, 0], picked: planned, previous: null, waited: false });
      chloeFirst = planned === 1;
    }
    const others = scenario.others ?? [];
    if (chloeFirst) for (const call of others) if (finished) await arrive(call);
    if (finished && retry && !world.owners().includes(retry.buyer)) await arrive(retry);
    // Ana may have cancelled and got her money back. Then the seat has to be on sale again.
    if (!chloeFirst || world.owners().length === 0) {
      for (const call of others) {
        if (finished) await arrive(chloeFirst ? { ...call, requestId: `${call.requestId}-again` } : call);
      }
    }
  } else if (finished && retry && !world.owners().includes(retry.buyer)) await arrive(retry);
  const verdict = () => judge({ buyers: world.buyers(), owners: world.owners(), kept: (b) => world.kept(b), finished }, scenario);
  // Everything went well. Now the same buyer presses Buy again, long after.
  if (scenario.again && !verdict().rule) await arrive(scenario.again);
  return { world, choices, repeat, ...verdict() };
}

/**
 * Runs every ordering once, the ones with the fewest interruptions first, and shows each to `visit`.
 * False means that it stopped before the end.
 */
export async function everyOrdering(handler: Handler, scenario: Scenario, visit: (run: Run, prefix: number[]) => void) {
  const queue: number[][][] = [[[]]];
  let tried = 0;
  let endless = 0;
  let work = 0;

  // A checkout that never answers is slow to run and already has its verdict, so a sample is enough.
  const more = () => tried < MAX_ORDERINGS && work < MAX_WORK && endless < MAX_ENDLESS;
  for (let cost = 0; cost < queue.length && more(); cost++) {
    const level = queue[cost] ?? [];
    for (let at = 0; at < level.length && more(); at++) {
      const prefix = level[at];
      level[at] = [];
      const run = await runOrdering(handler, scenario, prefix, false);
      work += run.choices.length;
      if (run.repeat) continue;
      tried++;
      if (run.rule === "never-finished") endless++;
      visit(run, prefix);
      const picks = run.choices.map((c) => c.picked);
      for (let i = prefix.length; i < run.choices.length; i++) {
        const { options, callOf, picked, previous, waited } = run.choices[i];
        const couldStay = previous !== null && callOf.includes(previous);
        for (const option of options) {
          if (option === picked) continue;
          // After a wait the longest-parked call is next in line. Jumping that queue is an interruption
          // too. Otherwise two waiting calls could pass the turn back and forth for free, forever.
          const natural = waited ? option === callOf.findIndex((c) => c !== previous) : callOf[option] === previous;
          const interrupts = option < 0 || (couldStay && !natural);
          (queue[cost + (interrupts ? 1 : 0)] ??= []).push([...picks.slice(0, i), option]);
        }
      }
    }
  }

  return !queue.some((level) => level?.some((p) => p.length > 0));
}

type Seen = { cast: Scenario; prefix: number[]; rule: RuleId | null; finding: string | null; clarity: number };

/**
 * Picks the replay. The first ordering found is the easiest one to read, but in the crash exam it has
 * to show a stop. For a checkout that holds, that is a stop after the payment that Ana recovers from.
 */
function clearer(scenario: Scenario, before: Seen | undefined, seen: Seen & { world: World }): Seen {
  const { world, ...rest } = seen;
  let clarity = 0;
  if (scenario.crash && world.stopped) {
    const recovered = !rest.rule && world.paidAtStop && !world.answeredAtStop && world.owners().includes("Ana");
    clarity = recovered ? 2 : 1;
  }
  return before && before.clarity >= clarity ? before : { ...rest, clarity };
}

/** What the report says about one exam. */
async function examine(handler: Handler, scenario: Scenario): Promise<ScenarioReport> {
  let tried = 0;
  let broken = 0;
  let complete = true;
  const best: { failure?: Seen; success?: Seen } = {};
  for (const calls of [scenario.calls, ...(scenario.orCalls ? [scenario.orCalls] : [])]) {
    const cast = { ...scenario, calls };
    const whole = await everyOrdering(handler, cast, ({ rule, finding, world }, prefix) => {
      tried++;
      if (rule) broken++;
      const seen = { cast, prefix, rule, finding, world, clarity: 0 };
      if (rule) best.failure = clearer(scenario, best.failure, seen);
      else best.success = clearer(scenario, best.success, seen);
    });
    complete &&= whole;
  }
  const { failure } = best;
  const replay = failure ?? best.success;
  const shown = await runOrdering(handler, replay?.cast ?? scenario, replay?.prefix ?? [], true);
  // Leave the late buyer out of the replay when the failure has nothing to do with them.
  const { calls, steps } = shown.world;
  const last = calls.length - 1;
  const idle = !!failure && failure.rule !== "seat-stuck" && last >= scenario.calls.length && !failure.finding!.includes(calls[last].buyer);
  return {
    id: scenario.id,
    tried,
    broken,
    complete,
    rule: failure?.rule ?? null,
    finding: failure?.finding ?? null,
    steps: shorten(steps.filter((s) => !(idle && s.call === last))),
  };
}

/** Folds "look, wait, look, wait" into one line, and keeps both ends of a replay that is still long. */
function shorten(steps: Step[]): Step[] {
  const kept: Step[] = [];
  const looked = new Map<number, { step: Step; text: string; again: number }>();
  const waits = new Map<number, Step>();
  for (const step of steps) {
    if (step.kind === "wait") {
      waits.set(step.call, step);
      continue;
    }
    const wait = waits.get(step.call);
    const before = looked.get(step.call);
    waits.delete(step.call);
    if (wait && before?.text === step.text) {
      before.again++;
      before.step.text = `${before.text}. Waits and tries again${before.again > 1 ? `, ${before.again} times` : ""}`;
      continue;
    }
    if (wait) kept.push(wait);
    const copy = { ...step };
    kept.push(copy);
    looked.set(step.call, { step: copy, text: step.text, again: 0 });
  }
  return kept.length <= 60 ? kept : [...kept.slice(0, 30), ...kept.slice(-30)];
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
    // Waiting buyers go last, so a queue for a lock drains instead of spinning.
    const ready = world.pending.flatMap((p, i) => (p.kind === "wait" ? [] : [i]));
    const at = ready.length ? ready[state % ready.length] : state % world.pending.length;
    const [item] = world.pending.splice(at, 1);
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
    passed: passes({ scenarios, crowd }),
    scenarios,
    crowd,
  };
}
