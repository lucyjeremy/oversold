import { AskMechanic } from "./AskMechanic";

/** The recorded repair of the first shop. evidence/repairs.json has every try. */
const TRIES = [
  { n: 1, text: "Locked the seat.", good: false },
  { n: 2, text: "Gave a seat away for free.", good: false },
  { n: 3, text: "No failure found.", good: true },
];

export function Repair({ shop, number, onBuy }: { shop: string; number: number; onBuy: () => void }) {
  return (
    <section className="repair">
      <h2>An AI got three tries to fix shop 1.</h2>
      <ol className="tickets">
        {TRIES.map((t) => <li key={t.n} className={t.good ? "good" : "bad"}><i>Try {t.n}</i><b>{t.text}</b></li>)}
      </ol>
      <p>
        A Mastra agent writes, a sealed Daytona sandbox runs it, and plain code decides. We gave it all nine broken shops, and five passed in the end.
      </p>
      <div className="choices">
        <button className="button" onClick={onBuy}>Buy from the repaired shop</button>
        <a className="button ghost" href="/fix/3ku8k8h9ik4n">See all three tries</a>
        <AskMechanic source="" sampleId={shop} label={`Let the AI try shop ${number}`} />
      </div>
    </section>
  );
}
