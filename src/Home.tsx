import { useCallback, useState } from "react";
import { behind, DEFAULT_SHOP, DOORS, REPAIRED_SHOP, type Outcome } from "../shared/game";
import { REPO } from "./copy";
import { Cure } from "./Cure";
import { Doors } from "./Doors";
import { Game, type Play } from "./Game";
import { Repair } from "./Repair";
import { isOn, toggle } from "./sound";
import { keep, recall } from "./store";
import "./game.css";

const KEY = "oversold-doors";
const remembered = (): string[] => {
  try {
    return (JSON.parse(recall(KEY) ?? "[]") as string[]).filter((d) => DOORS.includes(d));
  } catch {
    return [];
  }
};
const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

export function Home({ friendSlug }: { friendSlug?: string }) {
  const [opened, setOpened] = useState(remembered);
  const [play, setPlay] = useState<Play>({ mode: "robbed", shop: DEFAULT_SHOP, n: 0 });
  const [loud, setLoud] = useState(isOn);

  const onEnd = useCallback((shop: string, end: Outcome) => {
    if (end === "early" || !DOORS.includes(shop)) return;
    setOpened((before) => {
      const next = before.includes(shop) ? before : [...before, shop];
      keep(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const pick = (shop: string) => setPlay((p) => ({ mode: "robbed", shop, n: p.n + 1 }));
  // The repair is offered for the last broken shop that the visitor bought from.
  const broken = opened.filter((d) => behind(d) !== "yours").at(-1) ?? DEFAULT_SHOP;

  return (
    <div className="house">
      <header className="top">
        <a className="mark" href="/">Oversold</a>
        <span>
          <button className="link" aria-pressed={loud} onClick={() => setLoud(toggle())}>Sound {loud ? "on" : "off"}</button>
          <a href={REPO}>Code<i> on GitHub</i></a>
        </span>
      </header>
      <main>
        <Game friendSlug={friendSlug} play={play} onEnd={onEnd} onMore={(where) => document.getElementById(where)?.scrollIntoView({ behavior: smooth() })} />
        <Doors opened={opened} onPick={pick} />
        <Cure />
        <Repair shop={broken} number={DOORS.indexOf(broken) + 1} onBuy={() => pick(REPAIRED_SHOP)} />
      </main>
      <footer>
        <p>
          Fifteen answers from one product on one day are a small sample. Six of the questions were in a hurry, and no answer could be
          tried out first. The card is pretend, and every stop is ours.
        </p>
        <p>
          <a href="/test">Test your own checkout</a>. Built on{" "}
          <a href="https://convex.dev">Convex</a>, <a href="https://daytona.io">Daytona</a> and <a href="https://mastra.ai">Mastra</a> for{" "}
          <a href="https://buildbreak.sh">Build Break</a>.
        </p>
      </footer>
    </div>
  );
}
