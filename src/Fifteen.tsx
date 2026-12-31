import { useState } from "react";
import { EVIDENCE } from "../shared/evidence.generated";
import { REPO } from "./copy";

const WORDS = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const word = (n: number) => WORDS[n] ?? String(n);
const broke = EVIDENCE.filter((e) => e.failed.length > 0 && !e.unclear);
const count = (rule: string) => broke.filter((e) => e.failed.some((f) => f.rule === rule)).length;
const onlyCrash = EVIDENCE.every((e) => e.failed.every((f) => f.exam === "crash"));
const GROUPS = [
  { id: "stack", name: "Asked for an ordinary Node, Postgres and Stripe route", short: "Ordinary route", how: "An AI fitted them to the test and kept the mistakes. " },
  { id: "blocks", name: "Asked with the safe parts explained, such as a transaction", short: "Safe parts", how: "" },
];

export type Tile = { id: string; name: string; code: string; unclear: string | null };

const nameOf = (id: string) => {
  const group = GROUPS.find((g) => id.startsWith(`${g.id}-`))!;
  return `${group.short} No. ${EVIDENCE.filter((e) => e.group === group.id).findIndex((e) => e.id === id) + 1}`;
};

/** The code is loaded when somebody asks for it, because all fifteen together are large. */
export async function loadTile(id: string): Promise<Tile | null> {
  if (!EVIDENCE.some((e) => e.id === id)) return null;
  const { default: evidence } = await import("../evidence/ai-checkouts.json");
  const answer = evidence.answers.find((a) => a.id === id)!;
  return { id, name: nameOf(id), code: answer.code, unclear: "unclear" in answer ? String(answer.unclear) : null };
}

function label(e: (typeof EVIDENCE)[number]) {
  if (e.unclear) return "Unclear";
  return e.failed[0]?.name ?? (e.complete ? "Holds" : "No failure yet");
}

/** What happened when we asked an AI. The marks are made by the examiner at build time. */
export function Fifteen({ open, opened }: { open: (id: string) => Promise<void>; opened: string | null }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function show(id: string) {
    setBusy(id);
    try {
      await open(id);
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
          <b>{word(broke.length)} of the {EVIDENCE.length} broke.</b> Eight of them can take Ana's $80 and turn her away, and{" "}
          {word(count("charged-no-seat")).toLowerCase()} of those sell her seat to somebody else. {word(count("seat-stuck"))} can leave the seat locked
          with nobody paid. One more is unclear, because our question was.
        </p>
        <p>
          Green means that it recovers when Ana tries again. If she never comes back, every one of them can lock the seat or
          keep her money, and so can our own answer. The simplest cure is a workflow, like the one above.
        </p>
        <p>
          We also ran the six ordinary routes exactly as they were written, on Postgres and without our examiner. All six broke there
          too. It is a small sample from one day. Six of the questions were in a hurry, and no session could run its code. <a href={`${REPO}/tree/main/evidence`}>Every question, answer and check</a>
        </p>
        <p>
          <b>Can an AI repair them?</b> We gave the nine to another one, with three tries each. It fixed five. In five of the nine, a
          try that fixed the crash gave a seat away for free. <a href="/fix/3ku8k8h9ik4n">Watch one</a>
        </p>
      </div>
      <div className="fifteen-groups">
        {GROUPS.map((g) => {
          const mine = EVIDENCE.filter((e) => e.group === g.id);
          return (
            <div key={g.id}>
              <h3>{g.name}</h3>
              <p>{mine.filter((e) => broke.includes(e)).length} of {mine.length} broke. {g.how}Press one to see how it goes wrong.</p>
              <div className="cells">
                {mine.map((e, i) => (
                  <button
                    key={e.id} className={e.unclear ? "unclear" : e.failed.length ? "bad" : "good"} aria-pressed={opened === e.id}
                    disabled={busy !== null} onClick={() => show(e.id)}
                  >
                    <span>No. {i + 1}</span>
                    {label(e)}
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
