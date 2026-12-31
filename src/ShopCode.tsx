import { useState } from "react";
import { DEFAULT_SHOP, REPAIRED_SHOP, stopsAfter } from "../shared/game";
import { REPO } from "./copy";

/** The code is loaded when somebody asks for it, because all fifteen together are large. */
export async function loadShop(id: string) {
  const { default: evidence } = await import("../evidence/ai-checkouts.json");
  return evidence.answers.find((a) => a.id === id)!;
}

async function codeOf(shop: string) {
  if (shop !== REPAIRED_SHOP) return (await loadShop(shop)).code;
  const { default: repairs } = await import("../evidence/repairs.json");
  return repairs.runs.find((r) => r.id === DEFAULT_SHOP)!.tries.at(-1)!.code;
}

/** The shop's own code, with the call after which the server died. */
export function ShopCode({ shop }: { shop: string }) {
  const [code, setCode] = useState<{ id: string; text: string } | null>(null);
  const open = (shown: boolean) => {
    if (shown && code?.id !== shop) codeOf(shop).then((text) => setCode({ id: shop, text }), (e) => console.error("shop code", e));
  };
  const cut = stopsAfter(shop) === "charged" ? /pay\.charge\(/ : /compareAndSet\(/;
  let marked = false;
  return (
    <details className="see-code" onToggle={(e) => open(e.currentTarget.open)} key={shop}>
      <summary>See the shop's code</summary>
      <p>
        {shop === REPAIRED_SHOP
          ? "This is the third answer of our Mastra agent, word for word. "
          : shop.startsWith("stack-")
          ? "We asked for an ordinary Node, Postgres and Stripe route. An AI fitted it to this page and kept the mistakes. "
          : "This is the answer word for word. "}
        {shop.startsWith("stack-") && shop !== REPAIRED_SHOP ? <>The original breaks too, on Postgres. <a href={`${REPO}/tree/main/evidence`}>All fifteen, with every question</a></> : <a href={`${REPO}/tree/main/evidence`}>All fifteen, with every question</a>}
      </p>
      <pre tabIndex={0}>
        <code>
          {(code?.id === shop ? code.text : "Loading...").split("\n").map((line, i) => {
            const here = !marked && cut.test(line);
            if (here) marked = true;
            return <span key={i} className={here ? "cut-here" : undefined}>{line}{"\n"}</span>;
          })}
        </code>
      </pre>
    </details>
  );
}
