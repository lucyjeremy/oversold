import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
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
  // The sale takes less than a second, so a new one is shown slower than it happened.
  const SHOW = 3000;
  const [part, setPart] = useState(1);
  const seen = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!roundId || seen.current === roundId) return;
    const first = seen.current === undefined;
    seen.current = roundId;
    if (first) return;
    const from = performance.now();
    setPart(0);
    const timer = setInterval(() => {
      const done = Math.min(1, (performance.now() - from) / SHOW);
      setPart(done);
      if (done === 1) clearInterval(timer);
    }, 100);
    return () => clearInterval(timer);
  }, [roundId]);
  const slow = (side?: Side): Side | undefined => {
    if (!side || part === 1) return side;
    const upTo = Math.floor(part * (round?.buyers ?? 30));
    return { answered: Math.min(side.answered, upTo), sold: side.sold.filter((n) => n <= upTo) };
  };
  const selling = part < 1 || !late && !!round && round.careless.answered + round.careful.answered < round.buyers * 2;

  async function go() {
    setStarting(true);
    setNotice(null);
    try {
      await start();
    } catch (error) {
      if (error instanceof ConvexError) setNotice(String(error.data));
      else {
        console.error("live round", error);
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
          The exams above are a simulation. This is not. It sends 30 buyers at a seat in the Convex database behind
          this page, in two ways. Everyone here sees the same sale, slower than it happened.
        </p>
        <button className="button" onClick={go} disabled={starting || selling}>
          {selling ? "Selling..." : "Open the sale"}
        </button>
        {notice && <p className="notice" role="alert">{notice}</p>}
      </div>
      <Door title="Read, then write" note="Two transactions with a gap in between" side={slow(round?.careless)} buyers={round?.buyers ?? 30} />
      <Door title="One mutation" note="Convex runs it again if the seat changed" side={slow(round?.careful)} buyers={round?.buyers ?? 30} />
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
