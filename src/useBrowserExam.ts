import { useCallback, useEffect, useRef, useState } from "react";
import type { Report } from "../shared/types";
import ExamWorker from "./examWorker?worker";

export type BrowserExam =
  | { state: "idle" }
  | { state: "running" }
  | { state: "done"; report: Report; source: string }
  | { state: "error"; error: string };

const TIME_LIMIT = 30_000;

/** Runs the visitor's own code in a worker on their own machine, with a hard stop. */
export function useBrowserExam(first: string | null) {
  const [exam, setExam] = useState<BrowserExam>({ state: first === null ? "idle" : "running" });
  const stop = useRef(() => {});

  const run = useCallback((source: string) => {
    stop.current();
    setExam({ state: "running" });
    const worker = new ExamWorker();
    const end = (result: BrowserExam) => {
      stop.current();
      setExam(result);
    };
    const timer = setTimeout(
      () => end({ state: "error", error: "This ran for 30 seconds without an answer. Look for a loop with no await in it." }),
      TIME_LIMIT,
    );
    stop.current = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    worker.onmessage = ({ data }: MessageEvent<{ report?: Report; error?: string }>) =>
      end(data.report ? { state: "done", report: data.report, source } : { state: "error", error: data.error ?? "It did not run." });
    worker.onerror = (event) => end({ state: "error", error: event.message || "It did not run." });
    worker.postMessage(source);
  }, []);

  const clear = useCallback(() => {
    stop.current();
    setExam({ state: "idle" });
  }, []);

  useEffect(() => {
    if (first !== null) run(first);
    return () => stop.current();
    // Only the first checkout runs by itself.
  }, []);

  return { exam, run, clear };
}
