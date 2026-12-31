import { useEffect, useState } from "react";
import { explain, SCENARIOS, SEAT } from "../shared/scenarios";
import type { Report, ScenarioReport } from "../shared/types";

export const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** Passed, and with nothing left to try. */
export const isSure = (report: Report) => report.passed && report.scenarios.every((s) => s.complete);

/** Selling the seat once is not enough to pass, so say what else went wrong right away. */
export function StillFails({ report }: { report: Report }) {
  const bad = report.scenarios.find((s) => s.rule);
  const why = bad && explain(report, bad);
  if (report.crowd.winners.length > 1 && !why) {
    return <p className="still-fails">Only the crowd broke it. It takes more buyers than the exams below send.</p>;
  }
  if (report.crowd.winners.length !== 1 || !why) return null;
  const about = SCENARIOS.find((s) => s.id === bad.id)!;
  return <p className="still-fails">It still fails. {about.title}: {why.name.toLowerCase()}.</p>;
}

/** Every ticket in the pile is one buyer who was really told "the seat is yours". */
export function Pile({ report }: { report: Report | null }) {
  const winners = report?.crowd.winners ?? [];
  const shown = winners.slice(0, 16);
  return (
    <div className={`pile ${report && isSure(report) ? "sure" : ""}`} role="img" aria-label={report ? `${winners.length} tickets printed for seat ${SEAT}` : "No tickets yet"}>
      {shown.map((name, i) => {
        const fromTop = shown.length - 1 - i;
        const turn = shown.length === 1 ? -3 : ((i * 47) % 25) - 12;
        return (
          <div
            className="ticket"
            key={`${name}-${i}`}
            style={{
              transform: `translate(${((i * 31) % 70) - 35}px, ${fromTop * -13 + 60}px) rotate(${turn}deg)`,
              animationDelay: `${i * 45}ms`,
            }}
          >
            <div className="ticket-main">
              <span>Admit one</span>
              <strong>{name}</strong>
              <span>Row A, seat 1</span>
            </div>
            <div className="ticket-stub">{SEAT}</div>
          </div>
        );
      })}
      {report && winners.length === 0 && <p className="pile-empty">Nobody got the seat.</p>}
    </div>
  );
}

function orderings(s: ScenarioReport) {
  if (s.broken) return `Breaks in ${s.broken} of ${s.tried.toLocaleString("en")} orderings${s.complete ? "" : " tried"}`;
  return s.complete
    ? `Holds in all ${s.tried.toLocaleString("en")} possible orderings`
    : `No failure in the first ${s.tried.toLocaleString("en")} orderings. There are more`;
}

export function Results({ report }: { report: Report }) {
  const firstBad = Math.max(0, report.scenarios.findIndex((s) => s.rule));
  const [open, setOpen] = useState(firstBad);
  useEffect(() => setOpen(firstBad), [report, firstBad]);
  const scenario = report.scenarios[open];
  const about = SCENARIOS.find((s) => s.id === scenario.id)!;
  const why = explain(report, scenario);

  return (
    <section className="results" aria-label="Exam results">
      <div className="exams" role="group" aria-label="Exams">
        {report.scenarios.map((s, i) => {
          const info = SCENARIOS.find((x) => x.id === s.id)!;
          return (
            <button
              key={s.id} aria-pressed={i === open}
              className={`exam ${s.rule ? "bad" : s.complete ? "good" : ""}`} onClick={() => setOpen(i)}
            >
              <span className="exam-title">{info.title}</span>
              <span className="exam-verdict">{explain(report, s)?.name ?? (s.complete ? "Holds" : "No failure yet")}</span>
              <span className="exam-count">{orderings(s)}</span>
            </button>
          );
        })}
      </div>

      <div className="replay">
        <div className="replay-words">
          <h2>{scenario.finding ?? about.question}</h2>
          {why ? (
            <p><b>How to fix it.</b> {why.fix}</p>
          ) : (
            <p>{orderings(scenario)}. This is one that we tried.</p>
          )}
        </div>
        <Replay key={`${scenario.id}-${scenario.tried}-${scenario.finding}`} scenario={scenario} />
      </div>
    </section>
  );
}

function Replay({ scenario }: { scenario: ScenarioReport }) {
  const { steps } = scenario;
  const [at, setAt] = useState(steps.length);
  const [playing, setPlaying] = useState(false);
  const calls = [...new Set(steps.map((s) => s.call))].sort();
  const lanes = calls.map((call) => {
    const who = steps.find((s) => s.call === call)!.who;
    const nth = calls.filter((c) => c < call && steps.find((s) => s.call === c)!.who === who).length;
    const clicks = SCENARIOS.find((s) => s.id === scenario.id)!.calls.filter((c) => c.buyer === who).length;
    if (clicks > 1) return `${who}, click ${nth + 1}`;
    return call >= SCENARIOS.find((s) => s.id === scenario.id)!.calls.length ? `${who}, later` : who;
  });

  useEffect(() => {
    if (!playing) return;
    if (at >= steps.length) return setPlaying(false);
    const timer = setTimeout(() => setAt(at + 1), 700);
    return () => clearTimeout(timer);
  }, [playing, at, steps.length]);

  return (
    <div className="lanes-wrap">
      <div className="lanes-bar">
        <button className="button small" onClick={() => { if (playing) setPlaying(false); else { if (at >= steps.length) setAt(0); setPlaying(true); } }}>
          {playing ? "Pause" : "Play it back"}
        </button>
        <input
          type="range" min={0} max={steps.length} value={at} aria-label="Step"
          onChange={(e) => { setPlaying(false); setAt(Number(e.target.value)); }}
        />
        <span>{at} / {steps.length}</span>
      </div>
      <ol className={`lanes ${calls.length > 2 ? "many" : ""}`} style={{ gridTemplateColumns: `repeat(${calls.length}, minmax(0, 1fr))` }}>
        {lanes.map((name, i) => <li className="lane-name" key={name} style={{ gridColumn: i + 1 }}>{name}</li>)}
        {steps.map((s, i) => (
          <li
            key={i} data-who={lanes[calls.indexOf(s.call)]} className={`step ${s.kind} ${i < at ? "" : "later"} ${i === at - 1 && playing ? "now" : ""}`}
            style={{ gridColumn: calls.indexOf(s.call) + 1, gridRow: i + 2 }}
          >
            {s.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
