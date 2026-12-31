import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Report, RuleId } from "../shared/types";
import { AskMechanic } from "./AskMechanic";
import { saveDraft, YOURS_HASH } from "./draft";
import { isSure, Results } from "./Results";

function ago(time: number) {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 2) return "The AI worked on it just now";
  return `The AI worked on it ${minutes < 90 ? `${minutes} minutes` : `${minutes < 2880 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`}`} ago`;
}

const SHORT: Record<RuleId, string> = {
  "sold-twice": "Seat sold twice",
  "charged-twice": "Ana paid twice",
  "charged-no-seat": "Ana paid, no seat",
  "seat-not-paid": "Seat given away",
  "seat-stuck": "Seat locked for good",
  "never-finished": "Never finished",
};

/** The first thing that went wrong, in words that need no exam. */
function outcome(report: Report) {
  const bad = report.scenarios.find((s) => s.rule);
  if (bad) return SHORT[bad.rule!];
  if (!report.passed) return "Fails the crowd";
  return isSure(report) ? "Holds" : "No failure yet";
}

function where(report: Report) {
  const bad = report.scenarios.filter((s) => s.rule);
  return bad.length ? `Broke ${bad.length} of ${report.scenarios.length} exams` : `Took all ${report.scenarios.length} exams`;
}

export function FixPage({ slug }: { slug: string }) {
  const repair = useQuery(api.repairs.get, { slug });
  const front = useQuery(api.exams.frontDoor);
  const [picked, setPicked] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const count = repair?.attempts.length ?? 0;
  // Follow the newest version while the mechanic works.
  useEffect(() => setPicked(null), [count]);

  if (repair === undefined) return <main className="lost"><h1>Opening the workshop...</h1></main>;
  if (repair === null) {
    return (
      <main className="lost">
        <h1>Nothing on this bench</h1>
        <p>The link may be wrong, or the repair is older than 30 days.</p>
        <a className="button" href="/">Test a checkout</a>
      </main>
    );
  }

  const { attempts, status, stage, maxTries } = repair;
  const working = status === "waiting" || status === "running";
  const last = attempts.at(-1);
  const fixed = !working && !!last?.report?.passed;
  const sure = fixed && isSure(last!.report!);
  const tries = attempts.length - 1;
  const ran = attempts.slice(1).some((a) => a.report);
  const at = Math.min(picked ?? attempts.length - 1, attempts.length - 1);
  const shown = attempts[at];

  return (
    <>
      <header className="top">
        <a className="mark" href="/">Oversold</a>
        <a href="/">Test another checkout</a>
      </header>
      <main>
        <section className="bench">
          <h1 aria-live="polite">
            {working
              ? attempts.length === 0 ? "Checking the original." : stage === "writing" ? "The AI is writing." : "The exam is running."
              : status === "failed" ? "The work stopped."
              : fixed ? tries === 0 ? "Nothing to fix." : sure ? <>Fixed on <em className="good">try {tries}.</em></> : <>Unbroken on try {tries}.</>
              : <>Still broken <em className="bad">after {tries}.</em></>}
          </h1>
          <p>Oversold crash-tests checkouts. This one {tries === 0 && fixed ? "passed, so there was nothing to do" : "failed, so an AI gets three tries to fix it"}.</p>
          {status === "failed" && <p role="alert">{repair.error}</p>}
          {fixed && tries > 1 && <p>{tries === 2 ? "Its first answer failed as well." : "Its first two answers failed as well."} Each time it got the replay of what broke and tried again.</p>}
          {fixed && tries === 1 && <p>The AI got the replay of what went wrong, and its first answer {sure ? "took every exam" : "has not broken so far"}.</p>}
          {fixed && !sure && tries > 0 && <p>At least one exam can go more ways than we try, so this is not a proof.</p>}
          {!working && !fixed && status === "done" && !ran && <p>None of its answers could be run. Pick a version to see why.</p>}
          {!working && !fixed && status === "done" && ran && <p>The AI saw exactly what went wrong each time and still left a gap. Pick a version to see which one.</p>}

          <ol className="tries">
            {attempts.map((a, i) => {
              return (
                <li key={i}>
                  <button className={`try ${!a.report?.passed ? "bad" : isSure(a.report) ? "good" : ""}`} aria-pressed={i === at} onClick={() => setPicked(i)}>
                    <span>{i === 0 ? "The original" : `AI, try ${i}`}</span>
                    <strong>{a.report ? outcome(a.report) : "Did not run"}</strong>
                    <span>{a.error ?? (a.report ? where(a.report) : "")}</span>
                    {i > 0 && <small>Written by a Mastra agent. Marked in a Daytona sandbox.</small>}
                    {a.report && (
                      <span className="dots" aria-hidden="true">{a.report.scenarios.map((s) => <i key={s.id} className={s.rule ? "bad" : s.complete ? "" : "open"} />)}</span>
                    )}
                  </button>
                </li>
              );
            })}
            {working && (
              <li>
                <div className="try busy">
                  <span>{attempts.length === 0 ? "The original" : `AI, try ${attempts.length} of ${maxTries}`}</span>
                  <strong>{attempts.length === 0 || stage === "testing" ? "In the exam" : "Writing"}</strong>
                  <span>{attempts.length === 0 || stage === "testing" ? "Running in a sealed Daytona sandbox." : "It has the code and the replay of what broke."}</span>
                </div>
              </li>
            )}
          </ol>
          {!working && repair.sampleId && <p className="age">This is one of our samples. {ago(repair.createdAt)}{fixed ? ", and everybody sees the same repair." : "."}</p>}
          {!working && (
            <button className="button" onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => {})}>
              {copied ? "Link copied" : "Copy the link"}
            </button>
          )}
        </section>

        {shown?.note && (
          <details className="said">
            <summary>What the AI says it changed on try {at}</summary>
            <p>{shown.note}</p>
          </details>
        )}
        {shown?.report && <Results report={shown.report} />}
        {shown && (
          <section className="desk" aria-label="This version of the code">
            <div className="editor">
              <div className="editor-help">
                <p>{at === 0 ? "The original" : `What the AI wrote on try ${at}`}</p>
                <button className="button small" onClick={() => { saveDraft(shown.code); location.assign(`/${YOURS_HASH}`); }}>Edit and test it</button>
              </div>
              <pre tabIndex={0}><code>{shown.code}</code></pre>
            </div>
          </section>
        )}
        {!working && !(fixed && tries === 0) && front?.mechanic && (
          <AskMechanic source={repair.source} sampleId={repair.sampleId ?? undefined} again />
        )}
      </main>
    </>
  );
}
