import { EVIDENCE } from "./evidence.generated";

/** The purchase that gets cut off is the first. The other person at the counter is the second. */
export type Role = "first" | "second";
/** Robbed: you buy. Race: you buy, and you can be back before Ben. Thief: you hold the plug against Ana, our bot. Friend: two people with a link. */
export type Mode = "robbed" | "race" | "thief" | "friend";
export type What =
  | "presses" | "looks" | "saved" | "charged" | "same payment" | "refunded" | "told yes" | "told no" | "stopped" | "an hour";
/** What the database saw, and whose name was on the seat after it. */
export type Line = { who: Role; what: What; owner: Role | null };
export type View = {
  shop: string; mode: Mode; round: number; friends: number; you: Role | null; owner: Role | null; wins: number[] | null;
  paid: Record<Role, number>; log: Line[]; told: { who: Role; ok: boolean; words: string }[];
};

/** The first door that everybody walks through. An ordinary route: it charges inside a transaction. */
export const DEFAULT_SHOP = "stack-small-plain";
/** The same shop after a Mastra agent had three tries. A Daytona sandbox failed the first two. */
export const REPAIRED_SHOP = "stack-small-plain-repaired";
/** This one gives a hold five minutes, so Ben has to come an hour later. */
export const isStuckForAnHour = (shop: string) => shop === "blocks-medium-production";
/** This one tells a returning buyer that the seat is already theirs, so only a stop before the payment hurts. */
export const stopsAfter = (shop: string): "charged" | "saved" => (shop === "stack-large-plain" ? "saved" : "charged");

/** Fifteen doors in an order that says nothing about what is behind them. The default shop is No. 1. */
const others = EVIDENCE.filter((e) => e.id !== DEFAULT_SHOP).map((e) => e.id);
export const DOORS = [DEFAULT_SHOP, ...[3, 8, 0, 10, 6, 13, 1, 4, 11, 7, 12, 2, 9, 5].map((i) => others[i])];

export type Outcome =
  | "yours" | "robbed" | "refunded" | "refused" | "locked" | "paid twice" // for the first buyer
  | "early" | "late" | "came back"; // for whoever holds the plug

/** How a game ended, read from what the database says and nothing else. Null while it is going on. */
export function outcome({ mode, log, told, paid, owner }: View): Outcome | null {
  const last = (who: Role) => told.filter((t) => t.who === who).at(-1);
  const stopped = log.findIndex((l) => l.what === "stopped");
  const first = last("first");
  const second = last("second");
  if (stopped < 0) return !first ? null : first.ok ? (mode === "thief" || mode === "friend" ? "late" : "yours") : "refused";

  if (mode === "thief" || mode === "friend") {
    const charged = log.slice(0, stopped).some((l) => l.what === "charged");
    if (!charged) return "early";
    if (second?.ok) return "robbed";
  }
  if (!first) return null;
  if (first.ok) return paid.first > 80 ? "paid twice" : mode === "robbed" ? "yours" : "came back";
  if (second?.ok) return paid.first > 0 ? "robbed" : log.some((l) => l.who === "first" && l.what === "refunded") ? "refunded" : "refused";
  if (paid.first > 0) return "refused";
  return owner ? "locked" : "refused";
}

/** Who has the better of it. Nobody, when nobody could win. */
export function winnerOf(end: Outcome): Role | null {
  if (end === "robbed") return "second";
  return end === "came back" || end === "late" || end === "yours" ? "first" : null;
}

/** Six shops were asked for an ordinary Postgres and Stripe route. The others got a safe database and payment to build with. */
export const hadSafeParts = (shop: string) => shop.startsWith("blocks-");

/** What a visitor may know before the door opens: who was asked, and how. */
export function clue(shop: string) {
  const [, model, asked] = shop.split("-");
  return {
    model: `${model[0].toUpperCase()}${model.slice(1)} model`,
    asked: asked === "hurry" ? "“Keep it short”" : asked === "production" ? "“Production-ready”" : "Plain question",
    parts: hadSafeParts(shop) ? "Safe parts given" : "Own Postgres, Stripe",
  };
}

/** What is behind each door. tests/convex.test.ts buys in all fifteen shops and compares. */
export function behind(shop: string): Outcome {
  const mark = EVIDENCE.find((e) => e.id === shop)!;
  if (shop === "stack-large-plain") return "locked";
  if (mark.unclear || !mark.failed.length) return "yours";
  return mark.failed[0].rule === "charged-no-seat" ? "robbed" : "refused";
}
export const isUnclear = (shop: string) => EVIDENCE.some((e) => e.id === shop && e.unclear);

/** The first game as it really went, for a visitor who can't reach the database. */
export const RECORDED: View = {
  shop: DEFAULT_SHOP, mode: "robbed", round: 1, friends: 1, you: "first", wins: [0, 0], owner: "second", paid: { first: 80, second: 80 },
  told: [{ who: "second", ok: true, words: "" }, { who: "first", ok: false, words: "Seat is already sold" }],
  log: [
    { who: "first", what: "presses", owner: null }, { who: "first", what: "looks", owner: null },
    { who: "first", what: "charged", owner: null }, { who: "first", what: "stopped", owner: null },
    { who: "second", what: "presses", owner: null }, { who: "second", what: "looks", owner: null },
    { who: "second", what: "charged", owner: null }, { who: "second", what: "saved", owner: "second" },
    { who: "second", what: "told yes", owner: "second" }, { who: "first", what: "presses", owner: "second" },
    { who: "first", what: "looks", owner: "second" }, { who: "first", what: "told no", owner: "second" },
  ],
};
