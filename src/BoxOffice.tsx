import { ConvexError } from "convex/values";
import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { MAX_SOURCE } from "../shared/compile";
import { EXAMPLE } from "../shared/example";
import { EXAMPLE_FIT } from "../shared/exampleFit";
import { fitsTheTest } from "../shared/mechanic";
import { SAMPLES, sampleSource, type SampleId } from "../shared/samples";
import { isWorkflow, PROMPT, REPO } from "./copy";
import { LiveSeat } from "./LiveSeat";
import { AskMechanic } from "./AskMechanic";
import { Plug } from "./Plug";
import { Headline, Pile, Results, StillFails } from "./Results";
import { Fifteen, loadTile, type Tile } from "./Fifteen";
import { useBrowserExam } from "./useBrowserExam";
import { loadDraft, saveDraft, YOURS_HASH } from "./draft";

const START: SampleId = "check-then-sell";

export function BoxOffice() {
  const [tab, setTab] = useState<SampleId | "yours">(location.hash === YOURS_HASH ? "yours" : START);
  const [yours, setYours] = useState(loadDraft);
  const desk = useRef<HTMLElement>(null);
  const [tile, setTile] = useState<Tile | null>(null);
  const [play, setPlay] = useState(0);
  const landing = useRef(false);
  /** What the visitor had in the box before a tile was opened. */
  const mine = useRef("");
  const rewriteJob = useRef(0);
  const tabNow = useRef(tab);
  tabNow.current = tab;
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [fitting, setFitting] = useState(false);
  const [fitted, setFitted] = useState<{ before: string; note: string | null; early: boolean } | null>(null);
  const { exam, run, clear } = useBrowserExam(tab !== "yours" ? sampleSource(tab) : yours.trim() ? yours : null);
  const front = useQuery(api.exams.frontDoor);
  const startSample = useMutation(api.exams.startSample);
  const startCustom = useMutation(api.exams.startCustom);
  const fit = useAction(api.mechanic.fit);

  const source = tab === "yours" ? yours : sampleSource(tab);
  const result = exam.state === "done" ? exam.report : null;
  const stale = exam.state === "done" && exam.source !== source;

  function pick(id: SampleId | "yours") {
    setTab(id);
    setNotice(null);
    if (id !== "yours") return run(sampleSource(id));
    // The box may still hold the code of a tile. Give visitors back what was theirs.
    const code = tile ? mine.current : yours;
    if (tile) {
      leaveTile();
      setFitted(null);
      setYours(code);
    }
    if (code.trim()) run(code);
    else clear();
  }

  // Somebody who pressed a tile wants to see what happened, not the code.
  useEffect(() => {
    if (!landing.current || exam.state === "running") return;
    landing.current = false;
    setPlay((n) => n + 1);
    requestAnimationFrame(() => document.querySelector(".results")?.scrollIntoView({ block: "start" }));
  }, [exam]);

  // The address can name one of the fifteen, or the visitor's own code. Back brings them here again.
  useEffect(() => {
    if (location.hash === YOURS_HASH) return showDesk();
    const id = location.hash.slice(1);
    if (id) openTile(id).catch((error) => console.error("open evidence", error));
  }, []);

  function showDesk() {
    desk.current?.scrollIntoView({ block: "start" });
    // The box is drawn after this event, so focus it on the next frame.
    requestAnimationFrame(() => desk.current?.querySelector("textarea")?.focus({ preventScroll: true }));
  }

  function leaveTile() {
    setTile(null);
    history.replaceState(null, "", location.pathname);
  }

  function testYours() {
    pick("yours");
    showDesk();
  }

  async function openTile(id: string) {
    const next = await loadTile(id);
    if (!next) return;
    // A rewrite that is still running belongs to code that is no longer in the box.
    rewriteJob.current++;
    setFitting(false);
    setTab("yours");
    setFitted(null);
    setNotice(null);
    if (!tile) mine.current = yours;
    setYours(next.code);
    setTile(next);
    history.replaceState(null, "", `#${id}`);
    landing.current = true;
    run(next.code);
  }

  function edit(code: string) {
    if (tile) leaveTile();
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
      console.error("print receipt", error);
      setNotice("The receipt did not print. Check your connection and try again.");
    }
  }

  async function rewrite() {
    const job = ++rewriteJob.current;
    const dropped = () => job !== rewriteJob.current;
    setFitting(true);
    setNotice(null);
    try {
      // The example is always the same, so its rewrite was made once, with the same AI.
      const early = yours.trim() === EXAMPLE.trim();
      const answer = early ? EXAMPLE_FIT : await fit({ source: yours });
      if (dropped()) return;
      if ("error" in answer) return setNotice(answer.error);
      setFitted({ before: yours, note: answer.note, early });
      edit(answer.code);
      // The visitor may be looking at a sample by now. Don't put this result under it.
      if (tabNow.current === "yours") run(answer.code);
    } catch (error) {
      if (dropped()) return;
      if (error instanceof ConvexError) return setNotice(String(error.data));
      console.error("fit", error);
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
  const failedToRun = exam.state === "error" && tab === "yours";
  const needsFit = tab === "yours" && !!yours.trim() && (!fitsTheTest(yours) || failedToRun);
  const durable = tab === "yours" && isWorkflow(yours);
  const canFit = needsFit && !durable && front?.mechanic === true;
  const noSandbox = tab === "yours" && front?.sandbox === false;

  return (
    <>
      <header className="top">
        <a className="mark" href="/">Oversold</a>
        <a href={REPO}>Code on GitHub</a>
      </header>
      <main>
        <Plug onNine={() => document.querySelector(".fifteen")?.scrollIntoView({ block: "start" })} onMine={testYours} />
        <Fifteen open={openTile} opened={tile?.id ?? null} />

        <section className="hero" aria-label="The result">
          <div className="hero-words">
            <p className="kicker">
              {tab === "yours"
                ? tile ? `${tile.name}, written by Claude Code` : "Your checkout"
                : tab === START ? "The classic bug, without any crash. AI no longer makes it, so we wrote this one ourselves" : "One of ours, written to show a bug or its fix"}
            </p>
            <h2 className="huge" aria-live="polite">
              {exam.state === "running" ? <>One seat.<br />Selling...</> : exam.state === "idle" ? <>One seat.<br />Your turn.</> : result ? <Headline report={result} /> : <>One seat.<br />Not tested.</>}
            </h2>
            {result && <StillFails report={result} />}
            <p>
              We send 100 buyers at one seat. Then we try the ways their clicks can land, cut the server off between
              any two steps, and show you the simplest way it goes wrong.
            </p>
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
                  <p>{front?.mechanic ? "Paste a checkout as it is. An AI can rewrite TypeScript, Python and other languages to fit this test, or your own agent can." : "Ask your coding agent to fit your checkout to this test, then paste what it gives you."}</p>
                  {!yours.trim() && <button className="button small" onClick={() => edit(EXAMPLE)}>No checkout at hand? Use this one</button>}
                  <button className="button small" onClick={copyPrompt}>{copied ? "Copied" : "Copy a prompt for your own agent"}</button>
                </div>
                {fitted && (
                  <p className="notice fitted">
                    {fitted.early ? "The same AI rewrote this example earlier" : "An AI rewrote this to fit the test"}{fitted.note ? `. It says: “${fitted.note}”` : "."} Check that your logic is still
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
              <button className={`button ${canFit ? "plain" : ""}`} disabled={!yours.trim() || fitting || tooLong || durable || exam.state === "running"} onClick={() => run(yours)}>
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
          {durable && (
            <p className="notice" role="alert">
              <b>This is a durable workflow.</b> It carries on after a stop, and these exams only know code that does not.
              They would fail it for no reason. <b>Pull the plug</b>, at the top of this page, shows how a workflow behaves.
            </p>
          )}
          {notice && <p className="notice" role="alert">{notice}</p>}
        </section>

        {exam.state === "error" && (
          <section className="notice big" role="alert">
            {canFit
              ? <><b>This is not in the test's form yet, so nothing was sold.</b> Press Rewrite it to fit the test. The error was: {exam.error}</>
              : <><b>It did not run.</b> {exam.error}</>}
          </section>
        )}
        {result && (
          <>
            {stale && <p className="notice">You changed the code. Send the buyers again to see the new result.</p>}
            <Results
              report={result} play={tile ? play : 0} lead={tile ? "crash" : undefined}
              about={tile && (
                <div className="whose">
                  <p>
                    <b>{tile.name}, written by Claude Code</b>
                    <button className="link" onClick={() => document.querySelector(".fifteen")?.scrollIntoView({ block: "start" })}>Back to all fifteen</button>
                    <button className="link" onClick={() => desk.current?.scrollIntoView({ block: "start" })}>See its code</button>
                  </p>
                  {tile.unclear && <p><b>We don't count this one.</b> {tile.unclear}</p>}
                </div>
              )}
            />
            {!result.passed && !stale && front?.mechanic && exam.state === "done" && (
              <AskMechanic source={exam.source} sampleId={tab === "yours" ? tile?.id : tab} />
            )}
          </>
        )}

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
