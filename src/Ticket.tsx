import type { Role } from "../shared/game";

/** The seat. Its name and its stamps are what the database says, nothing else. */
export function Ticket({ name, stamps, mood }: {
  name: string | null;
  /** Everybody has a place for their stamp, so that nothing jumps when a second one comes. */
  stamps: { text: string; side: Role }[];
  mood?: "good";
}) {
  return (
    <div className={`ticket-wrap ${mood ?? ""}`}>
      <div className="seat-ticket" role="img" aria-label={`Ticket for seat A1. ${name ? `The name on it is ${name}.` : "No name on it yet."} ${stamps.map((s) => s.text).join(". ")}`}>
        <div className="seat-main">
          <span className="seat-top"><i>Admit one</i></span>
          <span className="seat-row">
            <b className="seat-no">A1</b>
            <span className="seat-name">
              <i>Name</i>
              <strong key={name ?? "none"} className={name ? "" : "blank"}>{name ?? "\u00a0"}</strong>
            </span>
          </span>
          <span className="seat-top"><i>Row A, seat 1</i><i>No refunds</i></span>
        </div>
        <div className="seat-stub"><b>$80</b><span className="bars" /></div>
        {stamps.map((s) => <span key={s.text} className={`stamp ${s.side}`}>{s.text}</span>)}
      </div>
    </div>
  );
}
