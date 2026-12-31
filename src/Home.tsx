import { useQuery } from "convex/react";
import { useCallback, useState } from "react";
import { api } from "../convex/_generated/api";
import { behind, DEFAULT_SHOP, DOORS, type Outcome } from "../shared/game";
import { REPO } from "./copy";
import { Cure } from "./Cure";
import { Doors } from "./Doors";
import { Game, type Play } from "./Game";
import { Repair } from "./Repair";
import "./game.css";

const KEY = "oversold-doors";
const remembered = (): string[] => {
  try {
    return (JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as string[]).filter((d) => DOORS.includes(d));
  } catch {
    return [];
  }
};
const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

export function Home({ friendSlug }: { friendSlug?: string }) {
  const [opened, setOpened] = useState(remembered);
  const [play, setPlay] = useState<Play & { n: number }>({ mode: "robbed", shop: DEFAULT_SHOP, n: 0 });
  const counts = useQuery(api.exams.frontDoor);

  const onEnd = useCallback((shop: string, end: Outcome) => {
    if (end === "early" || end === "late" || end === "came back") return;
    setOpened((before) => {
      const next = before.includes(shop) ? before : [...before, shop];
      try {
        sessionStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // The doors just close again after a reload.
      }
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
        <a href={REPO}>Code on GitHub</a>
      </header>
      <main>
        <Game friendSlug={friendSlug} play={play} onEnd={onEnd} onMore={(where) => document.getElementById(where)?.scrollIntoView({ behavior: smooth() })} />
        <Doors opened={opened} onPick={pick} />
        <Cure />
        <Repair shop={broken} number={DOORS.indexOf(broken) + 1} />
      </main>
      <footer>
        <p>
          Fifteen answers from one product on one day are a small sample. Six of the questions were in a hurry, and no answer could be
          tried out first. The card is pretend, and every stop is ours.
        </p>
        <p>
          <a href="/test">Test your own checkout</a>{counts && counts.failed > 0 && ` (${counts.failed} of ${counts.exams} failed so far)`}. Built on{" "}
          <a href="https://convex.dev">Convex</a>, <a href="https://daytona.io">Daytona</a> and <a href="https://mastra.ai">Mastra</a> for{" "}
          <a href="https://buildbreak.sh">Build Break</a>.
        </p>
      </footer>
    </div>
  );
}
