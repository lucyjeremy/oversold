import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import { MAX_SOURCE } from "../shared/compile";
import { fitsTheTest, outOfReach } from "../shared/mechanic";
import { SAMPLES, sampleSource, type SampleId } from "../shared/samples";
import { AskMechanic } from "./AskMechanic";
import { PROMPT, REPO } from "./copy";
import { loadDraft, saveDraft } from "./draft";
import { Headline, Pile, Results, StillFails } from "./Results";
import { useBrowserExam } from "./useBrowserExam";

/** The laboratory behind the shops: five exams for a checkout in the shape that they need. */
export function TestPage() {
  const [yours, setYours] = useState(loadDraft);
  const [tab, setTab] = useState<SampleId | "yours">(yours.trim() ? "yours" : SAMPLES[0].id);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const { exam, run, clear } = useBrowserExam(null);
  const front = useQuery(api.exams.frontDoor);
  const startSample = useMutation(api.exams.startSample);
  const startCustom = useMutation(api.exams.startCustom);

  const source = tab === "yours" ? yours : sampleSource(tab);
  const beyond = tab === "yours" ? outOfReach(yours) : null;
  const shapeless = tab === "yours" && !!yours.trim() && !beyond && !fitsTheTest(yours);
  const tooLong = yours.length > MAX_SOURCE;
  const ready = !!source.trim() && !beyond && !shapeless && !(tab === "yours" && tooLong);
  const result = exam.state === "done" && exam.source === source ? exam.report : null;
  const noSandbox = tab === "yours" && front?.sandbox === false;

  // An empty form says nothing. Start with a checkout that sells the seat twice.
  useEffect(() => { if (tab !== "yours") run(sampleSource(tab)); }, []);

  function pick(id: SampleId | "yours") {
    setTab(id);
    setNotice(null);
    if (id === "yours") clear();
    else run(sampleSource(id));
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

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(PROMPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotice("Your browser blocked the copy. The same prompt is in the README on GitHub.");
    }
  }

  return (
    <>
      <header className="top">
        <a className="mark" href="/">Oversold</a>
        <a href={REPO}>Code on GitHub</a>
      </header>
      <main>
        <section className="lab">
          <h1>Test your own checkout</h1>
          <p>
            This page is for code in the shape shown below. We send 100 buyers at one seat, try the ways their clicks can land,
            and stop the server between any two steps. Your own coding agent can bring your checkout into this shape.
          </p>
          <button className="button" onClick={copyPrompt}>{copied ? "Copied" : "Copy a prompt for your own agent"}</button>
        </section>

        <section className="desk" aria-label="The checkout">
          <div className="tabs" role="group" aria-label="Choose a checkout">
            <button aria-pressed={tab === "yours"} onClick={() => pick("yours")}>Your code</button>
            {SAMPLES.map((s) => <button key={s.id} aria-pressed={tab === s.id} onClick={() => pick(s.id)}>{s.name}</button>)}
          </div>
          <div className="editor">
            {tab === "yours" ? (
              <textarea
                value={yours} onChange={(e) => { setYours(e.target.value); saveDraft(e.target.value); }} spellCheck={false}
                autoCapitalize="off" autoCorrect="off" aria-label="Your checkout code"
                placeholder={"async function buy({ db, pay, buyer, seat, price, requestId }) {\n  const row = await db.get(\"seats/\" + seat);\n  // ...\n  await pay.charge({ amount: price, idempotencyKey: requestId });\n  await db.set(\"seats/\" + seat, { status: \"sold\", buyer });\n  return { ok: true };\n}"}
              />
            ) : (
              <>
                <div className="editor-help"><p>{SAMPLES.find((s) => s.id === tab)!.note}</p></div>
                <pre tabIndex={0} aria-label="Sample code"><code>{source}</code></pre>
              </>
            )}
          </div>
          <div className="desk-actions">
            {tab === "yours" && <button className="button" disabled={!ready || exam.state === "running"} onClick={() => run(yours)}>Send 100 buyers</button>}
            <button className={`button ${tab === "yours" ? "plain" : ""}`} disabled={!ready || printing || noSandbox} onClick={print}>
              {printing ? "Printing..." : "Print a receipt to share"}
            </button>
            <p>
              {tab !== "yours"
                ? "We wrote these five ourselves, to show a bug or its fix."
                : noSandbox
                  ? "This runs on your own computer. Receipts for pasted code are off right now, because the sandbox is not connected."
                  : "Sending buyers runs on your own computer. A receipt runs your code again in a sealed sandbox. Anyone with its link can see your code for 30 days."}
            </p>
          </div>
          {beyond && <p className="notice" role="status"><b>We can't judge this one.</b> {beyond}</p>}
          {shapeless && <p className="notice" role="status"><b>This is not in the shape of this test yet.</b> It needs one function called buy, as in the example. The prompt above explains it to your agent.</p>}
          {tab === "yours" && tooLong && <p className="notice" role="alert">This is {yours.length.toLocaleString("en")} characters. Paste only the checkout, up to {MAX_SOURCE.toLocaleString("en")}.</p>}
          {notice && <p className="notice" role="alert">{notice}</p>}
        </section>

        {exam.state === "running" && <p className="notice">100 buyers are on their way...</p>}
        {exam.state === "error" && <section className="notice big" role="alert"><b>It did not run.</b> {exam.error}</section>}
        {result && (
          <>
            <section className="hero" aria-label="The result">
              <div className="hero-words">
                <h2 className="huge" aria-live="polite"><Headline report={result} /></h2>
                <StillFails report={result} />
              </div>
              <Pile report={result} />
            </section>
            <Results report={result} />
            {!result.passed && front?.mechanic && <AskMechanic source={source} sampleId={tab === "yours" ? undefined : tab} />}
          </>
        )}
      </main>
      <footer>
        <p><a href="/">Back to the last seat</a></p>
      </footer>
    </>
  );
}
