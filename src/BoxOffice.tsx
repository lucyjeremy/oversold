import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { MAX_SOURCE } from "../shared/compile";
import { SAMPLES, sampleSource, type SampleId } from "../shared/samples";
import { PROMPT, REPO } from "./copy";
import { LiveSeat } from "./LiveSeat";
import { report } from "./reporting";
import { isSure, Pile, Results, StillFails, times } from "./Results";
import { useBrowserExam } from "./useBrowserExam";
import { loadDraft, saveDraft, YOURS_HASH } from "./draft";

const START: SampleId = "check-then-sell";

export function BoxOffice() {
  const [tab, setTab] = useState<SampleId | "yours">(location.hash === YOURS_HASH ? "yours" : START);
  const [yours, setYours] = useState(loadDraft);
  const desk = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const { exam, run, clear } = useBrowserExam(tab !== "yours" ? sampleSource(tab) : yours.trim() ? yours : null);
  const front = useQuery(api.exams.frontDoor);
  const startSample = useMutation(api.exams.startSample);
  const startCustom = useMutation(api.exams.startCustom);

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

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(PROMPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotice("Your browser blocked the copy. The same prompt is in the README on GitHub.");
    }
  }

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
              Paste the checkout your AI wrote. Oversold sends 100 buyers at one seat, then tries the orders
              their clicks could land in and shows you the one that breaks it.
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
                  <p>Ask your coding agent to fit your checkout to this test, then paste what it gives you.</p>
                  <button className="button small" onClick={copyPrompt}>{copied ? "Prompt copied" : "Copy the prompt"}</button>
                </div>
                <textarea
                  value={yours} onChange={(e) => edit(e.target.value)} maxLength={MAX_SOURCE} spellCheck={false}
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
              <button className="button" disabled={!yours.trim() || exam.state === "running"} onClick={() => run(yours)}>
                Send 100 buyers
              </button>
            )}
            <button className={`button ${tab === "yours" ? "plain" : ""}`} disabled={printing || !source.trim() || noSandbox} onClick={print}>
              {printing ? "Printing..." : "Print a receipt to share"}
            </button>
            <p>
              {noSandbox
                ? "This runs on your own computer. Shareable receipts for pasted code are off right now, because the sandbox is not connected."
                : tab === "yours"
                  ? "Sending buyers runs on your own computer. A receipt runs your code again in a sealed sandbox. Anyone with its link can see your code for 30 days."
                  : "The receipt runs the same exam again on our server and gives you a link."}
            </p>
          </div>
          {notice && <p className="notice" role="alert">{notice}</p>}
        </section>

        {exam.state === "error" && (
          <section className="notice big" role="alert"><b>It did not run.</b> {exam.error}</section>
        )}
        {result && (
          <>
            {stale && <p className="notice">You changed the code. Send the buyers again to see the new result.</p>}
            <Results report={result} />
          </>
        )}

        <LiveSeat />
      </main>
      <footer>
        {front && front.exams > 0 && (
          <p>{front.exams.toLocaleString("en")} receipts printed. {front.failed.toLocaleString("en")} checkouts failed.</p>
        )}
        <p>
          Built on <a href="https://convex.dev">Convex</a> and <a href="https://daytona.io">Daytona</a> for <a href="https://buildbreak.sh">Build Break</a>. No real cards, seats or buyers.
        </p>
      </footer>
    </>
  );
}
