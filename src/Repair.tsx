import { AskMechanic } from "./AskMechanic";

/** The recorded repair of the first shop. evidence/repairs.json has every try. */
const TRIES = [
  { n: 1, text: "Locked the seat.", good: false },
  { n: 2, text: "Gave a seat away for free.", good: false },
  { n: 3, text: "Passed all five exams.", good: true },
];

export function Repair({ shop, number }: { shop: string; number: number }) {
  return (
    <section className="repair">
      <h2>An AI got three tries to fix shop 1.</h2>
      <ol className="tickets">
        {TRIES.map((t) => <li key={t.n} className={t.good ? "good" : "bad"}><i>Try {t.n}</i><b>{t.text}</b></li>)}
      </ol>
      <p>
        A Mastra agent writes, a sealed Daytona sandbox runs it, and plain code decides. We gave it all nine broken shops. It fixed five.
      </p>
      <div className="choices">
        <a className="button" href="/fix/3ku8k8h9ik4n">Watch the recording</a>
        <AskMechanic source="" sampleId={shop} label={`Let the AI try shop ${number}`} />
      </div>
    </section>
  );
}
