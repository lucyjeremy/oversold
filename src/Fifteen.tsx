import { useState } from "react";
import { EVIDENCE } from "../shared/evidence.generated";
import { REPO } from "./copy";

const WORDS = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const word = (n: number) => WORDS[n] ?? String(n);
const broke = EVIDENCE.filter((e) => e.failed.length > 0 && !e.unclear);
const count = (rule: string) => broke.filter((e) => e.failed.some((f) => f.rule === rule)).length;

const unclear = EVIDENCE.filter((e) => e.unclear).length;
const onlyCrash = EVIDENCE.every((e) => e.failed.every((f) => f.exam === "crash"));
const GROUPS = [
  { id: "stack", name: "Asked for an ordinary Node, Postgres and Stripe route", short: "Ordinary route", how: "Rewritten to fit the test, mistakes included. " },
  { id: "blocks", name: "Asked with safe building blocks laid out for it", short: "Safe blocks", how: "" },
];

/** What happened when we asked an AI. The marks are made by the examiner at build time. */
export function Fifteen({ open }: { open: (code: string, id: string, name: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function show(id: string, name: string) {
    setBusy(id);
    try {
      const { default: evidence } = await import("../evidence/ai-checkouts.json");
      open(evidence.answers.find((a) => a.id === id)!.code, id, name);
    } catch (error) {
      console.error("open evidence", error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="fifteen">
      <div>
        <h2>We asked Claude Code for {EVIDENCE.length} checkouts</h2>
        <p>
          {onlyCrash && "All of them survived two buyers at once, the double click and the declined card. Then we cut each one off in the middle of a purchase, in simulation. "}
          <b>{word(broke.length)} of the {EVIDENCE.length} broke.</b> {word(count("charged-no-seat"))} took Ana's money and sold her seat to somebody else.{" "}
          {word(count("seat-stuck"))} left the seat locked until somebody repairs it by hand.
          {unclear > 0 && ` ${word(unclear)} more is unclear, because our question was.`}
        </p>
        <p>
          The green ones count on Ana coming back. If she never does, all {EVIDENCE.length} leave the seat locked or keep
          somebody's money, and so does our own answer. That takes a workflow or a clean-up job.
        </p>
        <p>
          The six ordinary routes break the same way as they were written, on Postgres and without our examiner. This is a small
          sample from one day. <a href={`${REPO}/tree/main/evidence`}>Every question, answer and check</a>
        </p>
        <p>
          Can an AI repair one? Given the first ordinary route, it needed three tries. The second fixed the crash and gave a seat away for free.{" "}
          <a href="/fix/3ku8k8h9ik4n">Watch what it wrote</a>
        </p>
      </div>
      <div className="fifteen-groups">
        {GROUPS.map((g) => {
          const mine = EVIDENCE.filter((e) => e.group === g.id);
          return (
            <div key={g.id}>
              <h3>{g.name}</h3>
              <p>{mine.filter((e) => broke.includes(e)).length} of {mine.length} broke. {g.how}Press one to test it yourself.</p>
              <div className="cells">
                {mine.map((e, i) => (
                  <button key={e.id} className={e.unclear ? "unclear" : e.failed.length ? "bad" : "good"} disabled={busy !== null} onClick={() => show(e.id, `${g.short} No. ${i + 1}`)}>
                    <span>No. {i + 1}</span>
                    {e.unclear ? "Unclear" : e.failed[0]?.name ?? "Holds"}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
