import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { EVIDENCE } from "../shared/evidence.generated";
import { act, ending, newLane, rehearsal, STOPS, type Lane } from "../shared/plug";

/** The two moments that hurt last longer, so that most people hit one. */
const LINGER = [700, 1700, 1700, 700];
/** How long nothing may happen before the page stops waiting for the database. */
const PATIENCE = 7000;
const STEPS = ["Ana presses Buy", "Card charged", "Sale saved", "Ana is told"];
const lostMoney = EVIDENCE.filter((e) => !e.unclear && e.failed.some((f) => f.rule === "charged-no-seat")).length;
type Pair = { plain: Lane; durable: Lane };
const fresh = (): Pair => ({ plain: newLane(), durable: newLane() });
const isOver = (p: Pair) => p.plain.over && p.durable.anaTold === true;

/** The first thing on the page: stop two real purchases at the moment you choose. */
export function Plug({ onNine, onMine }: { onNine: () => void; onMine: () => void }) {
  const [moment, setMoment] = useState(1);
  const [pulled, setPulled] = useState<number | null>(null);
  const [ids, setIds] = useState<{ plain: Id<"plugs">; durable: Id<"plugs"> } | null>(null);
  const [local, setLocal] = useState<Pair | null>(null);
  const [why, setWhy] = useState("");
  const pull = useMutation(api.plug.pull);
  const live = useQuery(api.plug.watch, ids ?? "skip");
  const totals = useQuery(api.plug.totals);
  const round = useRef(0);
  const sides = useRef<HTMLDivElement>(null);

  // Ana's purchase runs in a loop until somebody pulls the plug.
  useEffect(() => {
    if (pulled !== null) return;
    const timer = setTimeout(() => setMoment((moment % STOPS.length) + 1), LINGER[moment - 1]);
    return () => clearTimeout(timer);
  }, [pulled, moment]);

  const shown = local ?? live ?? fresh();
  const over = pulled !== null && isOver(shown);

  function rehearse(stop: number, reason: string) {
    const mine = round.current;
    const steps = rehearsal(stop);
    const pair = fresh();
    setWhy(reason);
    setLocal(pair);
    let i = 0;
    const timer = setInterval(() => {
      if (mine !== round.current || i >= Math.max(steps.plain.length, steps.flow.length)) return clearInterval(timer);
      if (steps.plain[i]) pair.plain = act(pair.plain, steps.plain[i]);
      if (steps.flow[i]) pair.durable = act(pair.durable, steps.flow[i]);
      i++;
      setLocal({ ...pair });
    }, 550);
  }

  // A visitor must always see how it ends, also when the database is out of reach.
  const lines = shown.plain.log.length + shown.durable.log.length;
  useEffect(() => {
    if (pulled === null || over || local) return;
    const timer = setTimeout(() => rehearse(pulled, "The database took too long, so this ran in your browser."), PATIENCE);
    return () => clearTimeout(timer);
  }, [pulled, over, local, lines]);

  async function go(stop: number) {
    const mine = ++round.current;
    setPulled(stop);
    setMoment(stop);
    // On a phone the two purchases are below the button.
    requestAnimationFrame(() => sides.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    setIds(null);
    setLocal(null);
    setWhy("");
    try {
      const answer = await pull({ stop });
      if (mine === round.current) setIds(answer);
    } catch (error) {
      if (!(error instanceof ConvexError)) console.error("pull the plug", error);
      if (mine === round.current) rehearse(stop, "Many plugs are being pulled right now, so this ran in your browser.");
    }
  }

  function again() {
    round.current++;
    setPulled(null);
    setIds(null);
    setLocal(null);
  }

  return (
    <section className="plug">
      <div className="plug-words">
        <h1><span>Ana paid $80.</span> <em className="bad">Ben got her seat.</em></h1>
        <p>
          {lostMoney} of the {EVIDENCE.length} AI checkouts we tested do this when the server stops at the wrong moment.
          Pick the moment yourself.
        </p>
        <div className="plug-more">
          <button className="button plain" onClick={onNine}>See the nine that broke</button>
          <button className="button plain" onClick={onMine}>Test your own checkout</button>
        </div>
      </div>

      <div className="socket">
        <ol className={`track ${pulled === null ? "on" : "cut"}`} aria-label="Ana's purchase">
          {STEPS.map((name, i) => (
            <li key={name} className={`${i < moment ? "done" : ""} ${i === moment - 1 ? "at" : ""}`}>
              <span>{name}</span>
              <button
                onClick={() => go(i + 1)} disabled={pulled !== null && !over}
                aria-label={`Stop the server: ${STOPS[i].name}`} title={`Stop here: ${STOPS[i].name}`}
              />
            </li>
          ))}
        </ol>
        <div className="pull">
          {pulled !== null && over ? (
            <button className="button big" onClick={again}>Plug it back in</button>
          ) : (
            <button className="button big red" onClick={() => go(moment)} disabled={pulled !== null}>
              {pulled === null ? "Pull the plug" : "The server is down"}
            </button>
          )}
          <p aria-live="polite">{pulled === null ? "Ana is buying. Right now: " : "Stopped here: "}<b>{STOPS[moment - 1].name}</b></p>
        </div>
        <div className="sides" ref={sides}>
          <Side title="Charge, then save" note="How two of the fifteen AI checkouts do it" lane={shown.plain} over={shown.plain.over} idle={pulled === null} />
          <Side title="A Convex workflow" note="Holds the seat, and carries on after the stop" lane={shown.durable} over={shown.durable.anaTold === true} idle={pulled === null} />
        </div>
        <p className="fine">
          {local ? why : "The database is real. The card is not. The stop is an error that we throw at that moment."}
          {totals && totals.pulled > 0 && ` Plugs pulled so far: ${totals.pulled.toLocaleString("en")}. Purchases where Ana lost her money: ${totals.lost.toLocaleString("en")}.`}
        </p>
      </div>
    </section>
  );
}

function Side({ title, note, lane, over, idle }: { title: string; note: string; lane: Lane; over: boolean; idle: boolean }) {
  const end = ending(lane);
  return (
    <div className="side">
      <h2>{title}</h2>
      <p>{note}</p>
      <ol aria-live="polite">
        {lane.log.map((l, i) => <li key={i} className={l.tone}>{l.text}</li>)}
        {idle && <li className="wait">Waiting for you</li>}
      </ol>
      {over && <strong className={end.tone}>{end.text}</strong>}
    </div>
  );
}
