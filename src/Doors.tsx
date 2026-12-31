import { useState } from "react";
import { behind, clue, DEFAULT_SHOP, DOORS, hadSafeParts, isUnclear, type Outcome } from "../shared/game";
import { REPO } from "./copy";

const LABEL: Partial<Record<Outcome, string>> = {
  robbed: "Paid. Seat gone.", refused: "Paid. Turned away.", locked: "Locked. Unpaid.", yours: "Paid once. Yours.",
};
const broke = (shop: string) => behind(shop) !== "yours";
const red = DOORS.filter(broke).length;
const [safe, own] = [DOORS.filter(hadSafeParts), DOORS.filter((d) => !hadSafeParts(d))];

/** Fifteen shops. A door says who was asked and how, and shows its colour after somebody has bought there. */
export function Doors({ opened, onPick }: { opened: string[]; onPick: (shop: string) => void }) {
  const [all, setAll] = useState(false);
  // The first shop was our choice, the others are the visitor's. One shop does not count for either side.
  const trusted = opened.filter((d) => d !== DEFAULT_SHOP && !isUnclear(d));
  const right = trusted.filter((d) => !broke(d)).length;
  return (
    <section className="doors" id="shops">
      <h2>15 shops. Which one would you trust?</h2>
      <p>Claude Code wrote all of them. The door says how big the model was, how we asked, and who built the till. Buy where you feel safe, and the server will die.</p>
      <div className="street">
        {DOORS.map((shop, i) => {
          const known = all || opened.includes(shop);
          const end = behind(shop);
          const kind = !known ? "" : isUnclear(shop) ? "unclear" : broke(shop) ? "bad" : "good";
          const { model, asked, parts } = clue(shop);
          const label = isUnclear(shop) ? "Yours, with a catch" : LABEL[end];
          return (
            <button key={shop} className={`door-way ${kind}`} onClick={() => onPick(shop)} aria-label={`Buy in shop ${i + 1}. ${model}. ${asked}. ${parts}.${known ? ` ${label}` : ""}`}>
              <b>{i + 1}</b>
              {known ? <strong>{label}</strong> : null}
              <span>{model}</span><span>{asked}</span><span>{parts}</span>
            </button>
          );
        })}
      </div>
      <p className="score" aria-live="polite">
        {trusted.length > 0 && <><b>You trusted {trusted.length === 1 ? "one shop" : `${trusted.length} shops`}. {right === trusted.length ? (right === 1 ? "It" : "All of them") : right === 0 ? (trusted.length === 1 ? "It did not" : "None of them") : `${right}`} {right === 0 && trusted.length === 1 ? "deserve it" : "deserved it"}.</b>{" "}</>}
        {(all || trusted.length > 1)
          ? <><b>{red} of {DOORS.length} broke.</b> All {own.filter(broke).length} that built their own till, with Postgres and Stripe, did. Of the {safe.length} that got a safe database and payment ready-made, {safe.filter(broke).length} did. The questions were not the same either, so take that as a hint. If you never come back, every one of them can take somebody's money for nothing, or lock the seat. None of the 15 came with a payment webhook or a clean-up job. Either one could have saved you.{!all && <> <button className="link" onClick={() => setAll(true)}>Open them all</button></>}</>
          : <button className="link" onClick={() => setAll(true)}>Open them all</button>}
        {" "}<a href={`${REPO}/tree/main/evidence`}>How we asked and tested</a>
      </p>
    </section>
  );
}
