/**
 * The world of "Pull the plug": one seat, Ana, Ben and a payment provider that remembers keys.
 * Every change is one call of `act`, so Convex can run each in a transaction. What the two purchases
 * do with it is in convex/plug.ts. The page uses `rehearsal` when the database is busy, and says so.
 */
export const STOPS = [
  { at: 1, name: "before the payment" },
  { at: 2, name: "paid, sale not saved yet" },
  { at: 3, name: "sale saved, Ana not told yet" },
] as const;

export type What =
  | "press" | "check" | "hold" | "charge" | "save" | "tell" | "refuse" | "release"
  | "stop" | "resume" | "ben" | "back";
export type Tone = "plain" | "paid" | "stop" | "good" | "bad";
export type Lane = {
  seat: "free" | "held" | "sold";
  owner: "Ana" | "Ben" | null;
  payments: { who: "Ana" | "Ben"; key: string | null; refunded?: boolean }[];
  anaTold: boolean | null;
  stopped: boolean;
  over: boolean;
  log: { text: string; tone: Tone }[];
};

export const newLane = (): Lane => ({
  seat: "free", owner: null, payments: [], anaTold: null, stopped: false, over: false, log: [],
});

/** One step, all or nothing. `ok` is false when the seat was not there to be had. */
export function act(before: Lane, what: What, key: string | null = null): { lane: Lane; ok: boolean } {
  const lane = structuredClone(before);
  const say = (text: string, tone: Tone = "plain") => lane.log.push({ text, tone });
  let ok = true;
  switch (what) {
    case "press":
      say("Ana presses Buy");
      break;
    case "check":
      ok = lane.seat === "free";
      if (ok) say("The seat is free");
      break;
    case "hold":
      ok = lane.seat === "free";
      if (!ok) break;
      Object.assign(lane, { seat: "held", owner: "Ana" });
      say("The seat is held for Ana");
      break;
    case "charge":
      if (key !== null && lane.payments.some((p) => p.key === key)) say("Same payment key. Not charged again");
      else {
        lane.payments.push({ who: "Ana", key });
        say("Ana's card is charged $80", "paid");
      }
      break;
    case "save":
      Object.assign(lane, { seat: "sold", owner: "Ana" });
      say("The sale is saved");
      break;
    case "tell":
      Object.assign(lane, { anaTold: true, over: true });
      say("Ana is told: the seat is yours", "good");
      break;
    case "refuse":
      Object.assign(lane, { anaTold: false, over: true });
      say("Ana is told: taken", "bad");
      break;
    case "release": {
      const paid = lane.payments.filter((p) => p.who === "Ana" && !p.refunded);
      for (const p of paid) p.refunded = true;
      Object.assign(lane, { seat: "free", owner: null, anaTold: false, over: true });
      say(`The payment never worked. ${paid.length ? "Ana gets her money back, and the" : "The"} seat is free again`);
      break;
    }
    case "stop":
      lane.stopped = true;
      say("The server stops", "stop");
      break;
    case "resume":
      say("The workflow tries that step again");
      break;
    case "ben":
      ok = lane.seat === "free";
      if (ok) {
        Object.assign(lane, { seat: "sold", owner: "Ben" });
        lane.payments.push({ who: "Ben", key: null });
      }
      say(ok ? "Ben buys the seat" : "Ben is told: taken");
      break;
    case "back":
      say("Ana presses Buy again");
      break;
  }
  return { lane, ok };
}

export const anaPaid = (lane: Lane) => lane.payments.filter((p) => p.who === "Ana" && !p.refunded).length * 80;
/** Paid, and either the seat is somebody else's or she is told so. */
export const anaLost = (lane: Lane) => anaPaid(lane) > 0 && !(lane.owner === "Ana" && lane.anaTold);

export function ending(lane: Lane): { text: string; tone: "good" | "bad" | "plain" } {
  if (lane.owner === "Ana" && lane.anaTold) return { text: "Ana paid once. The seat is hers.", tone: "good" };
  if (anaPaid(lane) === 0) {
    return { text: lane.owner === "Ben" ? "You got lucky. Nobody lost money, and Ben has the seat." : "Nobody paid, and the seat is free.", tone: "plain" };
  }
  if (lane.owner === "Ben") return { text: "Ana paid $80. Ben has her seat.", tone: "bad" };
  return { text: "Ana paid $80. The seat is in her name, and she is told it is taken.", tone: "bad" };
}

/** The steps in the order in which convex/plug.ts takes them, for a page that can't reach the database. */
export function rehearsal(stop: number): { plain: What[]; flow: What[] } {
  const plain: What[] = ["press", "check", "charge", "save"];
  const flow: Record<number, What[]> = {
    1: ["stop", "resume", "charge", "save", "ben", "tell"],
    2: ["charge", "stop", "resume", "ben", "charge", "save", "tell"],
    3: ["charge", "save", "stop", "ben", "resume", "tell"],
  };
  return { plain: [...plain.slice(0, 1 + stop), "stop", "ben", "back", "check", "refuse"], flow: ["press", "hold", ...flow[stop]] };
}

export const PLUG_KEY = "ana-1";
