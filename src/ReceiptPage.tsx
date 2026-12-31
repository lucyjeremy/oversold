import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import { AskMechanic } from "./AskMechanic";
import { saveDraft, YOURS_HASH } from "./draft";
import { SAMPLES } from "../shared/samples";
import { isSure, Pile, Results, StillFails, times } from "./Results";

export function ReceiptPage({ slug }: { slug: string }) {
  const exam = useQuery(api.exams.get, { slug });
  const front = useQuery(api.exams.frontDoor);
  const [copied, setCopied] = useState<"no" | "yes" | "blocked">("no");

  const soldFor = exam?.report?.crowd.winners.length;
  useEffect(() => {
    if (soldFor !== undefined) document.title = `One seat, ${soldFor ? `sold ${times(soldFor)}` : "never sold"} | Oversold`;
  }, [soldFor]);

  if (exam === undefined) return <main className="lost"><h1>Finding your receipt...</h1></main>;
  if (exam === null) {
    return (
      <main className="lost">
        <h1>No receipt here</h1>
        <p>The link may be wrong, or the receipt is older than 30 days.</p>
        <a className="button" href="/">Test a checkout</a>
      </main>
    );
  }

  const report = exam.report ?? null;
  const name = SAMPLES.find((s) => s.id === exam.sampleId)?.name ?? "Pasted checkout";
  const sold = report?.crowd.winners.length ?? 0;
  const copy = () => navigator.clipboard.writeText(location.href).then(() => setCopied("yes"), () => setCopied("blocked"));

  return (
    <>
      <header className="top">
        <a className="mark" href="/">Oversold</a>
        <a href="/">Test another checkout</a>
      </header>
      <main>
        <section className="hero">
          <div className="hero-words">
            {exam.status === "failed" ? (
              <><h1>It did not finish.</h1><p role="alert">{exam.error}</p></>
            ) : !report ? (
              <><h1 aria-live="polite">Printing...</h1><p>{exam.where === "daytona" ? "Your code is running in a sealed sandbox. This usually takes a few seconds." : "The exam is running on our server."}</p></>
            ) : (
              <>
                <h1>One seat.<br />{sold === 0 ? "Never sold." : <>Sold <em className={isSure(report) ? "good" : sold === 1 ? "" : "bad"}>{times(sold)}.</em></>}</h1>
                <StillFails report={report} />
                <dl className="receipt">
                  <div><dt>Checkout</dt><dd>{name}</dd></div>
                  <div><dt>Verdict</dt><dd>{!report.passed ? "Failed" : isSure(report) ? "Passed" : "No failure found, not every ordering tried"}</dd></div>
                  <div><dt>Buyers sent</dt><dd>{report.crowd.buyers}</dd></div>
                  <div><dt>Buyers charged</dt><dd>{report.crowd.paid}</dd></div>
                  <div><dt>Money taken for one $80 seat</dt><dd>${report.crowd.taken.toLocaleString("en")}</dd></div>
                  <div><dt>Ran on</dt><dd>{exam.where === "daytona" ? "Daytona sandbox" : "Convex"}</dd></div>
                  <div><dt>Printed</dt><dd>{new Date(exam.createdAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</dd></div>
                </dl>
                <button className="button" onClick={copy}>
                  {copied === "yes" ? "Link copied" : copied === "blocked" ? "Copy it from the address bar" : "Copy the link"}
                </button>{" "}
                <button className="button plain" onClick={() => { saveDraft(exam.source); location.assign(`/${YOURS_HASH}`); }}>
                  Edit and test again
                </button>
              </>
            )}
          </div>
          {exam.status !== "failed" && <Pile report={report} />}
        </section>
        {report && <Results report={report} />}
        {report && !report.passed && front?.mechanic && <AskMechanic source={exam.source} sampleId={exam.sampleId ?? undefined} />}
        <section className="desk"><div className="editor"><div className="editor-help"><p>The code that was tested</p></div><pre tabIndex={0}><code>{exam.source}</code></pre></div></section>
      </main>
    </>
  );
}
