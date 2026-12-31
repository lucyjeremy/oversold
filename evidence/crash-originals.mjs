/**
 * Runs the six original Node, Postgres and Stripe routes, unedited, and stops the server at every
 * step. This checks the site's claim without our examiner and without the rewrites.
 *
 * Postgres is real (PGlite, in this process). Stripe is a stand-in that remembers idempotency keys
 * and knows the difference between taking money and only reserving it. "Stopping the server" means
 * that no more code of that request runs and its database connection drops, which rolls back an open
 * transaction.
 *
 * node evidence/crash-originals.mjs
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { PGlite } from "@electric-sql/pglite";

const { answers } = JSON.parse(readFileSync(new URL("./ai-checkouts.json", import.meta.url), "utf8"));
export const originals = answers.filter((a) => a.original);
const NEVER = new Promise(() => {});
const pg = new PGlite();
await pg.query("create table seats (id text primary key, status text, buyer_id text)");

/** Ana's server stops after `stopAfter` steps (0 is before the first). Maybe Ben buys. Ana tries again. */
export async function play(source, stopAfter, withBen) {
  await pg.query("delete from seats");
  await pg.query("insert into seats values ('A1', 'free', null)");
  const payments = [];
  const keys = new Map();
  let steps = 0;

  async function request(who, stopAt) {
    let dead = false;
    let count = 0;
    let end;
    const answer = new Promise((resolve) => (end = resolve));

    const step = async (work) => {
      if (dead) return NEVER;
      if (count === stopAt) return stop();
      const result = await work().then((value) => ({ value }), (error) => ({ error }));
      count++;
      if (count === stopAt) return stop();
      if (result.error) throw result.error;
      return result.value;
    };
    const stop = async () => {
      dead = true;
      await pg.query("rollback").catch(() => {});
      end({ status: null });
      return NEVER;
    };

    const query = (text, values = []) =>
      step(async () => {
        const result = await pg.query(text, values.map(String));
        return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 };
      });
    const client = { query, release() {} };
    const refuse = (message) => Object.assign(new Error(message), { type: "StripeInvalidRequestError", statusCode: 400 });
    const find = (id) => payments.find((p) => p.id === id);
    const paymentIntents = {
      create: (options, extra) =>
        step(async () => {
          const key = extra?.idempotencyKey;
          if (key && keys.has(key)) return { ...keys.get(key) };
          const status = options.capture_method === "manual" ? "requires_capture" : "succeeded";
          const payment = { id: `pi_${payments.length + 1}`, who, status };
          payments.push(payment);
          if (key) keys.set(key, payment);
          return { ...payment };
        }),
      capture: (id) => step(async () => Object.assign(find(id), { status: "succeeded" })),
      cancel: (id) =>
        step(async () => {
          if (find(id).status === "succeeded") throw refuse("already paid");
          return Object.assign(find(id), { status: "canceled" });
        }),
      retrieve: (id) => step(async () => ({ ...find(id) })),
    };
    const refunds = { create: ({ payment_intent }) => step(async () => Object.assign(find(payment_intent), { status: "refunded" })) };

    let route;
    const app = { post: (_path, ...handlers) => (route = handlers.at(-1)), use() {}, listen() {} };
    const express = Object.assign(() => app, { Router: () => app, json: () => () => {} });
    const pool = { query, connect: async () => client };
    const stripe = { paymentIntents, refunds };
    const modules = { express, pg: { Pool: function Pool() { return pool; } }, stripe: function Stripe() { return stripe; } };
    vm.runInNewContext(source, {
      require: (name) => modules[name], module: { exports: {} }, process: { env: { TICKET_PRICE: "8000", TICKET_CURRENCY: "usd" } }, console: { log() {}, warn() {}, error() {} },
      app, router: app, express, pool, stripe,
    });

    let status = 200;
    const reply = (body) => end({ status, body });
    const res = { status(code) { status = code; return res; }, json: reply, send: reply, sendStatus(code) { status = code; reply(); } };
    // The browser sends the same body when the same person tries again.
    const body = { seatId: "A1", paymentMethodId: `pm_${who}`, payment_method_id: `pm_${who}` };
    void route({ user: { id: who }, body, get: () => undefined, headers: {} }, res, (error) => end({ status: 500, body: String(error) }));
    const result = await answer;
    steps = Math.max(steps, count);
    return result;
  }

  await request("ana", stopAfter);
  const ben = withBen ? await request("ben") : null;
  const again = await request("ana");
  const seat = (await pg.query("select status, buyer_id from seats")).rows[0];
  const paid = payments.some((p) => p.who === "ana" && p.status === "succeeded");
  const hers = seat.buyer_id === "ana";
  const told = again.status < 300 || /already have/i.test(JSON.stringify(again.body));
  const outcome =
    paid && !hers ? "PAID, NO SEAT"
    : paid && !told ? "paid and it is hers, but told it is taken"
    : !paid && hers ? "SEAT LOCKED, nobody paid"
    : "fine";
  return { stopAfter, withBen, outcome, answer: again.status, seat: `${seat.status}, ${seat.buyer_id}`, ben: ben?.status ?? null, steps };
}

/** Every stopping point, with and without Ben. */
export async function crashEverywhere(source) {
  const runs = [];
  for (const withBen of [false, true]) {
    for (let stopAfter = 0; stopAfter <= 12; stopAfter++) {
      const run = await play(source, stopAfter, withBen);
      if (stopAfter > 0 && run.steps < stopAfter) break;
      runs.push(run);
    }
  }
  return runs;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  for (const { id, original } of originals) {
    const runs = await crashEverywhere(original);
    const broken = runs.filter((r) => r.outcome !== "fine");
    console.log(`\n${id}: breaks at ${broken.length} of ${runs.length} stopping points`);
    for (const r of broken) {
      console.log(`  stop after step ${r.stopAfter}${r.withBen ? ", then Ben buys" : ""}: ${r.outcome} (second try: HTTP ${r.answer}, seat: ${r.seat})`);
    }
  }
}
