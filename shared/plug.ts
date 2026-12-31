/**
 * The world of "Pull the plug": one seat, Ana, Ben and a payment provider that remembers keys.
 * Every change is one call of `act`, so Convex can run each in a transaction. The page uses the same
 * function when the database is busy, and says so.
 */
export const STOPS = [
  { at: 1, name: "before the payment" },
  { at: 2, name: "paid, sale not saved yet" },
  { at: 3, name: "sale saved, Ana not told yet" },
  { at: 4, name: "Ana is told" },
] as const;

export type What = "press" | "hold" | "charge" | "save" | "tell" | "stop" | "resume" | "ben" | "back";
export type Tone = "plain" | "paid" | "stop" | "good" | "bad";
export type Lane = {
  seat: "free" | "held" | "sold";
  owner: "Ana" | "Ben" | null;
  payments: { who: "Ana" | "Ben"; key: string }[];
  anaTold: boolean | null;
  stopped: boolean;
  over: boolean;
  log: { text: string; tone: Tone }[];
};

export const newLane = (): Lane => ({
  seat: "free", owner: null, payments: [], anaTold: null, stopped: false, over: false, log: [],
});

/** One step, all or nothing. */
export function act(before: Lane, what: What): Lane {
  const lane = structuredClone(before);
  const say = (text: string, tone: Tone = "plain") => lane.log.push({ text, tone });
  switch (what) {
    case "press":
      say("Ana presses Buy");
      break;
    case "hold":
      if (lane.seat === "free") Object.assign(lane, { seat: "held", owner: "Ana" });
      say("The seat is held for Ana");
      break;
    case "charge":
      if (lane.payments.some((p) => p.who === "Ana")) say("Same payment as before. Not charged again");
      else {
        lane.payments.push({ who: "Ana", key: "ana-1" });
        say("Ana's card is charged $80", "paid");
      }
      break;
    case "save":
      Object.assign(lane, { seat: "sold", owner: "Ana" });
      say("The sale is saved");
      break;
    case "tell":
      lane.anaTold = true;
      say("Ana is told: the seat is yours", "good");
      break;
    case "stop":
      lane.stopped = true;
      say("The server stops", "stop");
      break;
    case "resume":
      say("The workflow tries that step again");
      break;
    case "ben":
      if (lane.seat === "free") {
        Object.assign(lane, { seat: "sold", owner: "Ben" });
        lane.payments.push({ who: "Ben", key: "ben-1" });
        say("Ben buys the seat");
      } else say("Ben is told: taken");
      break;
    case "back":
      if (!lane.anaTold) {
        lane.anaTold = false;
        say("Ana tries again and is told: taken", "bad");
      }
      lane.over = true;
      break;
  }
  return lane;
}

export const anaPaid = (lane: Lane) => lane.payments.filter((p) => p.who === "Ana").length * 80;
/** Paid, and either the seat is somebody else's or she is told so. */
export const anaLost = (lane: Lane) => anaPaid(lane) > 0 && !(lane.owner === "Ana" && lane.anaTold);

export function ending(lane: Lane): { text: string; tone: "good" | "bad" | "plain" } {
  if (lane.owner === "Ana" && lane.anaTold) {
    return lane.stopped
      ? { text: "Ana paid once. The seat is hers.", tone: "good" }
      : { text: "Nothing broke. Try an earlier moment.", tone: "plain" };
  }
  if (anaPaid(lane) === 0) return { text: "You got lucky. Nobody lost money, and Ben has the seat.", tone: "plain" };
  if (lane.owner === "Ben") return { text: "Ana paid $80. Ben has her seat.", tone: "bad" };
  return { text: "Ana paid $80. The seat is in her name, and she is told it is taken.", tone: "bad" };
}

/** The order of steps on each side, for the page when it has to play without the database. */
export function rehearsal(stop: number): { plain: What[]; flow: What[] } {
  const steps: What[] = ["charge", "save", "tell"];
  const plain: What[] = ["press"];
  const flow: What[] = ["press", "hold"];
  steps.forEach((step, i) => {
    if (stop > i) plain.push(step);
    // The same moment: before the payment, after it, and before the answer.
    if (stop === 1 && step === "charge") flow.push("stop", "resume");
    if (stop === 3 && step === "tell") flow.push("stop", "resume");
    flow.push(step);
    if (stop === 2 && step === "charge") flow.push("stop", "resume", "charge");
  });
  const done = stop - 1;
  const cut = plain.slice(0, 1 + done);
  return { plain: [...(stop <= 3 ? [...cut, "stop" as const] : plain), "ben", "back"], flow: [...flow, "ben", "back"] };
}
