import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { CURE_CODE } from "../shared/cureCode.generated";
import { REPO, WORKFLOW_PROMPT } from "./copy";
import { CopyButton } from "./CopyButton";
import { play as sound } from "./sound";
import { Ticket } from "./Ticket";

const MAX_STOPS = 8;
const TEXT: Record<string, string> = {
  presses: "You press Buy.", held: "The seat is held for you.", charged: "Your card is charged $80.", stopped: "The server stops.",
  back: "The workflow starts it again.", "same payment": "Same payment as before. No second charge.", saved: "The sale is saved.",
  told: "You get the seat.", cancelled: "The payment is cancelled.", "given back": "The seat is free again.",
  ben: "Ben gets the seat.", "ben refused": "Ben presses Buy. The shop tells him: “The seat is held”",
};

/** The same seat in a shop that survives. The visitor may stop its server, and Ben tries to get in. */
export function Cure() {
  const [cureId, setCureId] = useState<Id<"cures"> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const open = useMutation(api.cure.open);
  const pull = useMutation(api.cure.pull);
  const cure = useQuery(api.cure.watch, cureId ? { cureId } : "skip");
  const done = !!cure?.log.includes("told");
  const lines = cure?.log.length ?? 0;

  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    setStuck(false);
    if (!cureId || done) return;
    const timer = setTimeout(() => setStuck(true), 15_000);
    return () => clearTimeout(timer);
  }, [cureId, lines, done]);

  const [busy, setBusy] = useState(false);
  async function start() {
    setNotice(null);
    setCureId(null);
    setBusy(true);
    try {
      const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 6000));
      setCureId(await Promise.race([open(), late]));
    } catch (error) {
      if (error instanceof ConvexError) return setNotice(String(error.data));
      console.error("cure", error);
      setNotice("The box office does not answer. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const last = cure?.log.at(-1);
  useEffect(() => {
    if (last === "stopped") sound("down");
    if (last === "charged") sound("stamp");
    if (last === "told") sound("win");
  }, [last, lines]);

  // Buy turns into the plug. The keyboard stays on it.
  const counter = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const stage = done ? "done" : cure ? "plug" : "buy";
  useEffect(() => {
    if (touched.current && document.activeElement === document.body) counter.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [stage]);

  return (
    <section className="cure" id="cure" onPointerDown={() => (touched.current = false)} onKeyDown={() => (touched.current = true)}>
      <div className="cure-words">
        <h2 aria-live="polite">{!done ? "Now try to break this one." : cure!.stops === 0 ? <>You never pulled the plug. <em>You paid once.</em></> : <>You stopped it {cure!.stops === 1 ? "once" : `${cure!.stops} times`}. <em>You paid once.</em></>}</h2>
        <p>
          The same seat, but this shop is a Convex workflow. It holds the seat first, so Ben can't get in, and it carries on after every stop.
          Buy, and pull the plug up to eight times.
        </p>
        <p className="small">
          Here a stop is an error inside the function, so the workflow is back within two seconds. After a dead machine, Convex picks the
          job up by itself, but that takes minutes. The seat stays held.
        </p>
        <div className="counter" ref={counter}>
          {done && <CopyButton className="button big" text={WORKFLOW_PROMPT} label="Copy it for your app" done="Copied for your agent" />}
          {!cureId || done || stuck
            ? <button className={done ? "button ghost" : "button big"} disabled={busy} onClick={() => void start()}>{busy ? "Buying..." : done || stuck ? "Again" : "Buy in this shop, $80"}</button>
            : <button className="button big red plug-button" disabled={!cure || cure.stops >= MAX_STOPS} onClick={() => void pull({ cureId })}>
                {cure && cure.stops >= MAX_STOPS ? "The plug needs a rest" : "Pull the plug"}
              </button>}
        </div>
        {done && <p className="small">A prompt for your coding agent, with this workflow in it. Or <a href="/test">test your own checkout</a> first.</p>}
        {notice && <p className="notice" role="alert">{notice}</p>}
        {stuck && !done && <p className="small">Our free server is busy. Your purchase is still in the workflow, and it goes on when there is room.</p>}
        <details className="see-code">
          <summary>See the workflow</summary>
          <p>This is the code that runs here, word for word. <a href={`${REPO}/blob/main/convex/cure.ts`}>The whole file</a></p>
          <pre tabIndex={0}><code>{CURE_CODE}</code></pre>
        </details>
      </div>
      <div>
        <Ticket
          name={cure?.owner === "ben" ? "Ben" : cure?.owner ? "You" : null} mood={done ? "good" : undefined}
          stamps={cure && cure.payments > 0 ? [{ text: `You paid $${cure.payments * 80}`, side: "first" as const }] : []}
        />
        <ol className="told" aria-live="polite">
          {(cure?.log ?? []).slice(-5).map((what, i, all) => (
            <li key={lines - all.length + i} className={what.replaceAll(" ", "-")}>{TEXT[what]}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}
