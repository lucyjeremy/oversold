import { useState } from "react";
import { behind, DOORS, isUnclear, type Outcome } from "../shared/game";
import { REPO } from "./copy";

const LABEL: Partial<Record<Outcome, string>> = {
  robbed: "Paid. Seat gone.", refused: "Paid. Turned away.", locked: "Locked. Unpaid.", yours: "Paid once. Yours.",
};
const red = DOORS.filter((d) => behind(d) !== "yours").length;

/** Fifteen shops that look the same from outside. A door shows its colour after somebody has bought there. */
export function Doors({ opened, onPick }: { opened: string[]; onPick: (shop: string) => void }) {
  const [all, setAll] = useState(false);
  return (
    <section className="doors" id="shops">
      <h2>15 shops. Which one would you trust?</h2>
      <p>Claude Code wrote all of them. Pick one and buy. The server will die.</p>
      <div className="street">
        {DOORS.map((shop, i) => {
          const known = all || opened.includes(shop);
          const end = behind(shop);
          const kind = !known ? "" : isUnclear(shop) ? "unclear" : end === "yours" ? "good" : "bad";
          return (
            <button key={shop} className={`door-way ${kind}`} onClick={() => onPick(shop)} aria-label={`Buy in shop ${i + 1}${known ? `. ${isUnclear(shop) ? "Unclear" : LABEL[end]}` : ""}`}>
              <b>{i + 1}</b>
              <span>{known ? (isUnclear(shop) ? "Unclear, because of our question" : LABEL[end]) : "Buy here"}</span>
            </button>
          );
        })}
      </div>
      <p className="score">
        {all
          ? <><b>{red} of {DOORS.length} broke when the server stopped.</b> If you never come back, every one of them can keep somebody's money or lock the seat.</>
          : <button className="link" onClick={() => setAll(true)}>Open them all</button>}
        {" "}<a href={`${REPO}/tree/main/evidence`}>How we asked and tested</a>
      </p>
    </section>
  );
}
