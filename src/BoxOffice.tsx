import { ConvexError } from "convex/values";
import { useAction, useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { MAX_SOURCE } from "../shared/compile";
import { fitsTheTest } from "../shared/mechanic";
import { SAMPLES, sampleSource, type SampleId } from "../shared/samples";
import { PROMPT, REPO } from "./copy";
import { LiveSeat } from "./LiveSeat";
import { AskMechanic } from "./AskMechanic";
import { report } from "./reporting";
import { isSure, Pile, Results, StillFails, times } from "./Results";
import { Fifteen } from "./Fifteen";
import { useBrowserExam } from "./useBrowserExam";
import { loadDraft, saveDraft, YOURS_HASH } from "./draft";

const START: SampleId = "check-then-sell";

export function BoxOffice() {
  const [tab, setTab] = useState<SampleId | "yours">(location.hash === YOURS_HASH ? "yours" : START);
  const [yours, setYours] = useState(loadDraft);
  const desk = useRef<HTMLElement>(null);
  const rewriteJob = useRef(0);
  const tabNow = useRef(tab);
  tabNow.current = tab;
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [fitting, setFitting] = useState(false);
  const [fitted, setFitted] = useState<{ before: string; note: string | null } | null>(null);
  const { exam, run, clear } = useBrowserExam(tab !== "yours" ? sampleSource(tab) : yours.trim() ? yours : null);
  const front = useQuery(api.exams.frontDoor);
  const startSample = useMutation(api.exams.startSample);
  const startCustom = useMutation(api.exams.startCustom);
  const fit = useAction(api.mechanic.fit);

  const source = tab === "yours" ? yours : sampleSource(tab);
  const result = exam.state === "done" ? exam.report : null;
  const sold = result?.crowd.winners.length;
  const stale = exam.state === "done" && exam.source !== source;

  function pick(id: SampleId | "yours") {
    setTab(id);
    setNotice(null);
    if (id !== "yours") run(sampleSource(id));
    else if (yours.trim()) run(yours);
    else clear();
  }

  function testYours() {
    pick("yours");
    desk.current?.scrollIntoView({ block: "start" });
    // The box is drawn after this event, so focus it on the next frame.
    requestAnimationFrame(() => desk.current?.querySelector("textarea")?.focus({ preventScroll: true }));
  }

  function openCode(code: string) {
    // A rewrite that is still running belongs to code that is no longer in the box.
    rewriteJob.current++;
    setFitting(false);
    setTab("yours");
    setFitted(null);
    setNotice(null);
    edit(code);
    run(code);
    desk.current?.scrollIntoView({ block: "start" });
  }

  function edit(code: string) {
    setYours(code);
    saveDraft(code);
  }

  async function print() {
    setPrinting(true);
    setNotice(null);
    try {
      const slug = tab === "yours" ? await startCustom({ source: yours }) : await startSample({ sampleId: tab });
      location.assign(`/r/${slug}`);
    } catch (error) {
      setPrinting(false);
      if (error instanceof ConvexError) return setNotice(String(error.data));
      report(error, "print receipt");
      setNotice("The receipt did not print. Check your connection and try again.");
    }
  }

  async function rewrite() {
    const job = ++rewriteJob.current;
    const dropped = () => job !== rewriteJob.current;
    setFitting(true);
    setNotice(null);
    try {
      const answer = await fit({ source: yours });
      if (dropped()) return;
      if ("error" in answer) return setNotice(answer.error);
      setFitted({ before: yours, note: answer.note });
      edit(answer.code);
      // The visitor may be looking at a sample by now. Don't put this result under it.
      if (tabNow.current === "yours") run(answer.code);
    } catch (error) {
      if (dropped()) return;
      if (error instanceof ConvexError) return setNotice(String(error.data));
      report(error, "fit");
      setNotice("The AI did not answer. Check your connection and try again.");
    } finally {
      if (!dropped()) setFitting(false);
    }
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(PROMPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotice("Your browser blocked the copy. The same prompt is in the README on GitHub.");
    }
  }

  const tooLong = tab === "yours" && yours.length > MAX_SOURCE;
  const needsFit = tab === "yours" && !!yours.trim() && !fitsTheTest(yours);
  const canFit = needsFit && front?.mechanic === true;
  const noSandbox = tab === "yours" && front?.sandbox === false;

  return (
    <>
      <header className="top">
        <a className="mark" href="/">Oversold</a>
        <a href={REPO}>Code on GitHub</a>
      </header>
      <main>
        <section className="hero">
          <div className="hero-words">
            <h1 aria-live="polite">
              One seat.<br />
              {exam.state === "running" ? "Selling..." : exam.state === "idle" ? "Your turn." : sold === undefined ? "No sale." : sold === 0 ? "Never sold." : <>Sold <em className={result && isSure(result) ? "good" : sold === 1 ? "" : "bad"}>{times(sold)}.</em></>}
            </h1>
            {result && <StillFails report={result} />}
            <p>
              Paste the checkout your AI wrote. Oversold sends 100 buyers at one seat, tries the orders their
              clicks could land in, stops the server halfway, and shows you the moment it breaks.
            </p>
            {tab !== "yours" && <button className="button" onClick={testYours}>Test your own checkout</button>}
          </div>
          <Pile report={result} />
        </section>

        <section className="desk" aria-label="The checkout" ref={desk}>
          <div className="tabs" role="group" aria-label="Choose a checkout">
            {SAMPLES.map((s) => (
              <button key={s.id} aria-pressed={tab === s.id} onClick={() => pick(s.id)}>{s.name}</button>
            ))}
            <button aria-pressed={tab === "yours"} onClick={() => pick("yours")}>Your code</button>
          </div>
          <div className="editor">
            {tab === "yours" ? (
              <>
                <div className="editor-help">
                  <p>{front?.mechanic ? "Paste any checkout, in any language. An AI can rewrite it to fit this test, or your own agent can." : "Ask your coding agent to fit your checkout to this test, then paste what it gives you."}</p>
                  <button className="button small" onClick={copyPrompt}>{copied ? "Prompt copied" : "Copy the prompt"}</button>
                </div>
                {fitted && (
                  <p className="notice fitted">
                    An AI rewrote this to fit the test{fitted.note ? `. It says: “${fitted.note}”` : "."} Check that your logic is still
                    the same, because the verdict is about this version.{" "}
                    <button className="link" onClick={() => { edit(fitted.before); setFitted(null); clear(); }}>Go back to mine</button>
                  </p>
                )}
                <textarea
                  value={yours} onChange={(e) => edit(e.target.value)} readOnly={fitting} spellCheck={false}
                  autoCapitalize="off" autoCorrect="off" aria-label="Your checkout code"
                  placeholder={"async function buy({ db, pay, buyer, seat, price, requestId }) {\n  // paste your checkout here\n}"}
                />
              </>
            ) : (
              <>
                <div className="editor-help"><p>{SAMPLES.find((s) => s.id === tab)!.note}</p></div>
                <pre tabIndex={0} aria-label="Sample code"><code>{source}</code></pre>
              </>
            )}
          </div>
          <div className="desk-actions">
            {tab === "yours" && (
              <>
              {canFit && <button className="button" disabled={fitting || tooLong} onClick={rewrite}>{fitting ? "Rewriting..." : "Rewrite it to fit the test"}</button>}
              <button className={`button ${canFit ? "plain" : ""}`} disabled={!yours.trim() || fitting || tooLong || exam.state === "running"} onClick={() => run(yours)}>
                Send 100 buyers
              </button>
              </>
            )}
            <button className={`button ${tab === "yours" ? "plain" : ""}`} disabled={printing || fitting || !source.trim() || noSandbox || needsFit || tooLong} onClick={print}>
              {printing ? "Printing..." : "Print a receipt to share"}
            </button>
            <p>
              {noSandbox
                ? "This runs on your own computer. Shareable receipts for pasted code are off right now, because the sandbox is not connected."
                : canFit
                  ? "This is not in the test's form yet. An AI service gets your code and changes only how it talks to the database and the card. It is told to keep your mistakes."
                : tab === "yours"
                  ? "Sending buyers runs on your own computer. A receipt runs your code again in a sealed sandbox. Anyone with its link can see your code for 30 days."
                  : "The receipt runs the same exam again on our server and gives you a link."}
            </p>
          </div>
          {tooLong && (
            <p className="notice" role="alert">
              This is {yours.length.toLocaleString("en")} characters. Paste only the checkout, up to {MAX_SOURCE.toLocaleString("en")}.
            </p>
          )}
          {notice && <p className="notice" role="alert">{notice}</p>}
        </section>

        {exam.state === "error" && (
          <section className="notice big" role="alert"><b>It did not run.</b> {exam.error}</section>
        )}
        {result && (
          <>
            {stale && <p className="notice">You changed the code. Send the buyers again to see the new result.</p>}
            <Results report={result} />
            {!result.passed && !stale && front?.mechanic && exam.state === "done" && (
              <AskMechanic source={exam.source} sampleId={tab === "yours" ? undefined : tab} />
            )}
          </>
        )}

        <Fifteen open={openCode} />
        <LiveSeat />
      </main>
      <footer>
        {front && front.exams > 0 && (
          <p>{front.exams.toLocaleString("en")} receipts printed. {front.failed.toLocaleString("en")} checkouts failed.</p>
        )}
        <p>
          Built on <a href="https://convex.dev">Convex</a>, <a href="https://daytona.io">Daytona</a> and <a href="https://mastra.ai">Mastra</a> for <a href="https://buildbreak.sh">Build Break</a>. No real cards, seats or buyers.
        </p>
      </footer>
    </>
  );
}
