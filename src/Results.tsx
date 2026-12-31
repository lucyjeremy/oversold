import { useEffect, useRef, useState, type ReactNode } from "react";
import { explain, SCENARIOS, SEAT } from "../shared/scenarios";
import { laneName } from "../shared/mechanic";
import type { Report, RuleId, ScenarioId, ScenarioReport } from "../shared/types";

export const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** Passed, and with nothing left to try. */
export const isSure = (report: Report) => report.passed && report.scenarios.every((s) => s.complete);

const HEADLINES: Record<RuleId, string> = {
  "sold-twice": "Sold twice.",
  "charged-twice": "Ana paid twice.",
  "charged-no-seat": "Ana paid. No seat.",
  "seat-not-paid": "Seat given away.",
  "seat-stuck": "Seat locked.",
  "never-finished": "Never finished.",
};

/** What happened, in the biggest letters. The crowd comes first, then the exam that broke it. */
export function Headline({ report }: { report: Report }) {
  const sold = report.crowd.winners.length;
  const rule = report.scenarios.find((s) => s.rule)?.rule;
  if (sold === 1 && rule) return <>One seat.<br /><em className="bad">{HEADLINES[rule]}</em></>;
  if (sold === 0) return <>One seat.<br />Never sold.</>;
  return <>One seat.<br />Sold <em className={sold > 1 ? "bad" : isSure(report) ? "good" : ""}>{times(sold)}.</em></>;
}

/** Selling the seat once is not enough to pass, so say what else went wrong right away. */
export function StillFails({ report }: { report: Report }) {
  const bad = report.scenarios.find((s) => s.rule);
  const why = bad && explain(report, bad);
  if (report.crowd.winners.length > 1 && !why) {
    return <p className="still-fails">Only the crowd broke it. It takes more buyers than the exams below send.</p>;
  }
  if (report.crowd.winners.length !== 1 || !why) return null;
  const about = SCENARIOS.find((s) => s.id === bad.id)!;
  return <p className="still-fails">100 buyers at once were fine. {about.title} was not: {why.name.toLowerCase()}.</p>;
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
  if (s.broken) return `Breaks in ${s.broken.toLocaleString("en")} of ${s.tried.toLocaleString("en")} ways it can go${s.complete ? "" : " that we tried"}`;
  return s.complete
    ? `Holds in all ${s.tried.toLocaleString("en")} ways it can go`
    : `No failure in the first ${s.tried.toLocaleString("en")} ways it can go. There are more`;
}

/**
 * `play` starts the replay by itself each time the number changes. `about` says whose code this is.
 * The first broken exam opens, or `lead` when nothing broke.
 */
export function Results({ report, play = 0, about: whose, lead }: { report: Report; play?: number; about?: ReactNode; lead?: ScenarioId }) {
  const broken = report.scenarios.findIndex((s) => s.rule);
  const firstBad = Math.max(0, broken >= 0 ? broken : report.scenarios.findIndex((s) => s.id === lead));
  const [open, setOpen] = useState(firstBad);
  useEffect(() => setOpen(firstBad), [report, firstBad]);
  const scenario = report.scenarios[open];
  const about = SCENARIOS.find((s) => s.id === scenario.id)!;
  const why = explain(report, scenario);

  return (
    <section className="results" aria-label="Exam results">
      {whose}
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
            <p>
              {orderings(scenario)}.{" "}
              {scenario.steps.some((s) => s.kind === "crash")
                ? "In this one the server stops while Ana is buying, and her second try puts it right."
                : "This is one that we tried."}
            </p>
          )}
        </div>
        <Replay key={`${scenario.id}-${scenario.tried}-${scenario.finding}-${play}`} scenario={scenario} start={play > 0 && open === firstBad} />
      </div>
    </section>
  );
}

function Replay({ scenario, start }: { scenario: ScenarioReport; start: boolean }) {
  const { steps } = scenario;
  const [at, setAt] = useState(start ? 0 : steps.length);
  const [playing, setPlaying] = useState(start);
  const now = useRef<HTMLLIElement>(null);
  // The steps run off the screen, so follow them, until the visitor wants to look somewhere else.
  const follow = useRef(true);
  useEffect(() => {
    if (playing && follow.current) now.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [playing, at]);
  useEffect(() => {
    const letGo = () => void (follow.current = false);
    const events = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    for (const e of events) addEventListener(e, letGo, { passive: true });
    return () => events.forEach((e) => removeEventListener(e, letGo));
  }, []);
  const calls = [...new Set(steps.map((s) => s.call))].sort();
  const lanes = calls.map((call) => laneName(scenario, steps.find((s) => s.call === call)!));

  useEffect(() => {
    if (!playing) return;
    if (at >= steps.length) return setPlaying(false);
    const timer = setTimeout(() => setAt(at + 1), 700);
    return () => clearTimeout(timer);
  }, [playing, at, steps.length]);

  return (
    <div className="lanes-wrap">
      <div className="lanes-bar">
        <button className="button small" onClick={() => { follow.current = true; if (playing) setPlaying(false); else { if (at >= steps.length) setAt(0); setPlaying(true); } }}>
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
            key={i} ref={i === at - 1 ? now : undefined} data-who={lanes[calls.indexOf(s.call)]} className={`step ${s.kind} ${i < at ? "" : "later"} ${i === at - 1 && playing ? "now" : ""}`}
            style={{ gridColumn: calls.indexOf(s.call) + 1, gridRow: i + 2 }}
          >
            {s.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
