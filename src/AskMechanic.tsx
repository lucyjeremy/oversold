import { ConvexError } from "convex/values";
import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import { report } from "./reporting";

/** Sends a failing checkout to the mechanic and moves on to its page. */
export function AskMechanic({ source, sampleId, again }: { source: string; sampleId?: string; again?: boolean }) {
  const start = useMutation(api.repairs.start);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setNotice(null);
    try {
      location.assign(`/fix/${await start({ source, sampleId, again })}`);
    } catch (error) {
      setBusy(false);
      if (error instanceof ConvexError) return setNotice(String(error.data));
      report(error, "ask mechanic");
      setNotice("The mechanic did not answer. Check your connection and try again.");
    }
  }

  return (
    <section className="mechanic">
      <div>
        <h2>{again ? "Have it try again" : "Can an AI fix it?"}</h2>
        <p>
          {again
            ? "It starts over from the original, and may find another way."
            : "It gets three tries. Each new version takes the same exams, and the exams decide, not the AI. Anyone with the link can watch."}
          {!sampleId && " Your code is sent to an AI service for this."}
        </p>
      </div>
      <button className="button" onClick={go} disabled={busy}>{busy ? "Opening the workshop..." : again ? "Start over" : "Let the AI try"}</button>
      {notice && <p className="notice" role="alert">{notice}</p>}
    </section>
  );
}
