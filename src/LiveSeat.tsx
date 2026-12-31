import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import { report } from "./reporting";
import { times } from "./Results";

type Side = { answered: number; sold: number[] };

export function LiveSeat() {
  const round = useQuery(api.live.latest);
  const start = useMutation(api.live.start);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // A buyer can get lost, for example in a deploy. Don't keep the doors shut for everybody after that.
  const [late, setLate] = useState(false);
  const roundId = round?.roundId;
  useEffect(() => {
    setLate(false);
    const timer = setTimeout(() => setLate(true), 10_000);
    return () => clearTimeout(timer);
  }, [roundId]);
  const selling = !late && !!round && round.careless.answered + round.careful.answered < round.buyers * 2;

  async function go() {
    setStarting(true);
    setNotice(null);
    try {
      await start();
    } catch (error) {
      if (error instanceof ConvexError) setNotice(String(error.data));
      else {
        report(error, "live round");
        setNotice("The buyers did not arrive. Check your connection and try again.");
      }
    } finally {
      setStarting(false);
    }
  }

  return (
    <section className="live">
      <div className="live-words">
        <h2>Now on a real database</h2>
        <p>
          The exam above is a simulation. This is not. It sends 30 buyers at a seat in the Convex database behind
          this page, in two ways. Everyone here sees the same sale.
        </p>
        <button className="button" onClick={go} disabled={starting || selling}>
          {selling ? "Selling..." : "Open the sale"}
        </button>
        {notice && <p className="notice" role="alert">{notice}</p>}
      </div>
      <Door title="Read, then write" note="Two transactions with a gap in between" side={round?.careless} buyers={round?.buyers ?? 30} />
      <Door title="One mutation" note="Convex runs it again if the seat changed" side={round?.careful} buyers={round?.buyers ?? 30} />
    </section>
  );
}

function Door({ title, note, side, buyers }: { title: string; note: string; side?: Side; buyers: number }) {
  const sold = side?.sold.length ?? 0;
  return (
    <div className="door">
      <h3>{title}</h3>
      <p>{note}</p>
      <div className="queue" aria-hidden="true">
        {Array.from({ length: buyers }, (_, i) => {
          const won = side?.sold.includes(i + 1);
          return <i key={i} className={won ? "won" : i < (side?.answered ?? 0) ? "seen" : ""} />;
        })}
      </div>
      <p className={`door-count ${sold > 1 ? "bad" : sold === 1 ? "good" : ""}`}>
        {!side ? "Not open yet" : sold === 0 ? "On sale" : `Sold ${times(sold)}`}
      </p>
    </div>
  );
}
