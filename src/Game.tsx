import { ConvexError } from "convex/values";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { DEFAULT_SHOP, hadSafeParts, isUnclear, outcome, RECORDED, REPAIRED_SHOP, winnerOf, type Line, type Mode, type Outcome, type Role, type View } from "../shared/game";
import { OWN_PROMPT } from "./copy";
import { CopyButton } from "./CopyButton";
import { Invite } from "./Invite";
import { ShopCode } from "./ShopCode";
import { play as sound } from "./sound";
import { keep, recall, tokenKey } from "./store";
import { Ticket } from "./Ticket";

/** How long a line stays alone on the page when you are being robbed. The database is much faster. */
const PACE: Partial<Record<Line["what"], number>> = { presses: 600, looks: 0, saved: 0, charged: 1250, stopped: 1500, "an hour": 1200, "told yes": 900, "told no": 900 };
const PATIENCE = 6000;
/** Ana, our bot, comes back this long after the stop. The server decides, this is only the clock on the page. */
const ANA_BACK = 4;

export type Play = { mode: Mode; shop: string; n: number };

/** One seat, one ticket, one button. Everything else on the front page comes after this. */
export function Game({ friendSlug, play, onEnd, onMore }: {
  friendSlug?: string;
  /** Changes when the visitor picks a game further down the page. */
  play: Play;
  onEnd: (shop: string, end: Outcome) => void;
  onMore: (where: "shops" | "cure") => void;
}) {
  const [mode, setMode] = useState<Mode>(friendSlug ? "friend" : "robbed");
  const [shop, setShop] = useState(play.shop);
  const [slug, setSlug] = useState<string | null>(friendSlug ?? null);
  const [token, setToken] = useState<string | null>(friendSlug ? recall(tokenKey(friendSlug)) : null);
  const [recorded, setRecorded] = useState<{ lines: number; why: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Pressed, but the database has not answered yet. */
  const [pressed, setPressed] = useState<{ id: string; before: number } | null>(null);
  const [ben, setBen] = useState({ you: 0, ben: 0 });
  const open = useMutation(api.buy.open);
  const press = useMutation(api.buy.press);
  const pull = useMutation(api.buy.pull);
  const swap = useMutation(api.buy.swap);
  const join = useMutation(api.buy.join);
  const serve = useAction(api.buy.serve);
  const live = useQuery(api.buy.watch, slug ? { slug, token: token ?? undefined } : "skip");
  const counter = useRef<HTMLDivElement>(null);

  const view: View | null = recorded
    ? { ...RECORDED, log: RECORDED.log.slice(0, recorded.lines), told: RECORDED.told.slice(0, recorded.lines > 9 ? 2 : 1) }
    : live ?? null;
  const { log, told } = usePaced(view, slug ?? "recorded");
  const end = view ? outcome({ ...view, log, told, paid: paidIn(log) }) : null;
  const you: Role | null = view?.you ?? (mode === "friend" ? null : mode === "thief" ? "second" : "first");
  const names = NAMES[mode === "friend" ? (you ? `friend-${you}` : "watch") : mode];

  // --- a friend takes the free place, and whoever comes too late can only watch
  const joining = useRef(false);
  const stranger = live?.you === null;
  useEffect(() => {
    if (!friendSlug || joining.current || (token && !live)) return;
    joining.current = true; // Once for each time that the page is opened, or two tabs would fight for the place.
    if (token && !stranger) return;
    join({ slug: friendSlug }).then((mine) => {
      if (!mine) return;
      // A friend may close the tab and tap the link again. The host may want to try both sides in two tabs.
      keep(tokenKey(friendSlug), mine, true);
      setToken(mine);
    }, (error) => console.error("join", error));
  }, [friendSlug, token, join, live, stranger]);

  const fail = (error: unknown) => {
    if (error instanceof ConvexError) return setNotice(String(error.data));
    console.error("game", error);
    setNotice("The box office does not answer. Check your connection and try again.");
  };
  const buy = useCallback(async (game: { slug: string; token: string }) => {
    const runId = await press(game);
    if (runId) serve({ runId }).catch((error) => console.error("serve", error));
  }, [press, serve]);

  const turn = useRef(0);
  const start = useCallback(async (next: Mode, at: string) => {
    const mine = ++turn.current;
    setMode(next);
    setShop(at);
    setSlug(null);
    setRecorded(null);
    setNotice(null);
    setPressed(null);
    setBusy(true);
    scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    try {
      // Without a connection a mutation waits for ever, so don't.
      const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), PATIENCE));
      const game = await Promise.race([open({ mode: next, shop: at }), late]);
      if (mine !== turn.current) return;
      keep(tokenKey(game.slug), game.token);
      setToken(game.token);
      setSlug(game.slug);
      if (next === "robbed" || next === "race") await buy(game);
      if (next === "friend") history.replaceState(null, "", `/with/${game.slug}`);
      else if (location.pathname !== "/") history.replaceState(null, "", "/");
    } catch (error) {
      if (mine !== turn.current) return;
      // The first game is the one that explains the page, so it has to work for everybody.
      if (next === "robbed" && at === DEFAULT_SHOP) {
        setRecorded({ lines: 9, why: error instanceof ConvexError ? "Many people are buying right now" : "The database is out of reach" });
      } else {
        // Back to the start, where there is a button.
        if (next !== "robbed") { setMode("robbed"); setShop(DEFAULT_SHOP); }
        fail(error);
      }
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [open, buy]);

  // Another game was picked further down.
  const seen = useRef(play.n);
  useEffect(() => {
    if (seen.current === play.n) return;
    seen.current = play.n;
    void start(play.mode, play.shop);
  }, [play, start]);

  // --- what the visitor sees now
  // In the games that start with your own press, an empty log means that the press is on its way.
  const idle = (!view || view.log.length === 0) && !(slug && (mode === "robbed" || mode === "race"));
  const stopAt = log.findIndex((l) => l.what === "stopped");
  const stopped = stopAt >= 0;
  const firstRun = stopped ? log.slice(0, stopAt) : log;
  const presses = view?.log.filter((l) => l.who === you && l.what === "presses").length ?? 0;
  const id = `${slug ?? "recorded"}-${view?.round}`;
  const waiting = pressed?.id === id && presses <= pressed.before;
  const otherIsDone = told.some((t) => t.who === "second");
  const dark = useBlackout(stopped, id);
  const myTurn = !end && stopped && !dark && !waiting;
  const canRetry = you === "first" && myTurn && presses < 2 && (mode !== "robbed" || otherIsDone);
  const sold = firstRun.some((l) => l.what === "saved");
  const watching = mode === "friend" && !!live && !you;
  const canGrab = you === "second" && myTurn && !sold && presses < 1;
  const ready = idle && !busy && !waiting;
  const paid = paidIn(log);
  const owner = log.at(-1)?.owner ?? null;
  const head = end ? ENDS[names.kind](end, names, mode) : null;
  const alone = mode === "friend" && you === "second" && !!view && view.friends < 2;
  const gone = mode === "friend" && live === null;
  const opening = mode === "friend" && live === undefined;

  // Nothing moves. Show the recorded game rather than an empty ticket.
  const lines = view?.log.length ?? 0;
  const stuckFirst = mode === "robbed" && shop === DEFAULT_SHOP && slug !== null && !recorded && !end && !canRetry;
  useEffect(() => {
    if (!stuckFirst) return;
    const timer = setTimeout(() => setRecorded({ lines: otherIsDone ? RECORDED.log.length : 9, why: "The database is slow right now" }), PATIENCE + 2000);
    return () => clearTimeout(timer);
  }, [stuckFirst, lines, otherIsDone]);

  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setNotice(null);
    try {
      await what();
    } catch (error) {
      setPressed(null);
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  /** One press, one purchase, however often somebody taps. */
  const again = () => {
    if (recorded) return setRecorded({ ...recorded, lines: RECORDED.log.length });
    if (!slug || !token || waiting) return;
    setPressed({ id, before: presses });
    void act(() => buy({ slug, token }));
  };

  // --- a link that does not open, and a game in which nothing happens any more
  const [lost, setLost] = useState(false);
  useEffect(() => {
    setLost(false);
    if (!opening || !friendSlug) return;
    const timer = setTimeout(() => setLost(true), PATIENCE);
    return () => clearTimeout(timer);
  }, [opening, friendSlug]);
  const [stalled, setStalled] = useState(false);
  const running = !!slug && !idle && !end && !canRetry && !canGrab;
  useEffect(() => {
    setStalled(false);
    if (!running) return;
    const timer = setTimeout(() => setStalled(true), 15_000);
    return () => clearTimeout(timer);
  }, [running, lines, id]);

  // You did not press again, so we do it. The story needs an end.
  useEffect(() => {
    if (mode !== "robbed" || !canRetry) return;
    const timer = setTimeout(again, 5000);
    return () => clearTimeout(timer);
  }, [mode, canRetry]);

  // --- a score against Ben, and a sound for what the eye may miss
  const counted = useRef("");
  useEffect(() => {
    if (!end) return;
    if (counted.current === id) return;
    counted.current = id;
    sound(head?.tone === "good" || head?.tone === "win" ? "win" : "lose");
    if (mode === "robbed") onEnd(shop, end);
    if (mode === "race") setBen((b) => (winnerOf(end) === "first" ? { ...b, you: b.you + 1 } : { ...b, ben: b.ben + 1 }));
  }, [end, id, mode, head?.tone, shop, onEnd]);
  const stamps = log.filter((l) => l.what === "charged").length;
  useEffect(() => { if (stamps) sound("stamp"); }, [stamps]);
  useEffect(() => { if (stopped) sound("down"); }, [stopped]);

  // The button under the finger changes all the time. Keep the keyboard where the action is.
  const stage = end ? "end" : canRetry ? "retry" : canGrab ? "grab" : idle ? "idle" : "run";
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current || (document.activeElement !== document.body && !document.activeElement?.closest(".stage, .doors"))) return;
    counter.current?.querySelector<HTMLElement>("button:not(:disabled), a")?.focus({ preventScroll: true });
  }, [stage]);

  const total = mode === "friend" && view?.wins ? view.wins.map((n, i) => n + (end && winnerOf(end) === (i === 0 ? you : you === "first" ? "second" : "first") ? 1 : 0)) : null;
  const score = mode === "race" && ben.you + ben.ben > 0 ? `You ${ben.you}, Ben ${ben.ben}` : total && total[0] + total[1] > 0 ? `You ${total[0]}, your friend ${total[1]}` : null;
  // When it is over, one line stays: what somebody was told, or else the last thing that happened.
  const lastWord = Math.max(log.map((l) => l.what === "told yes" || l.what === "told no").lastIndexOf(true), stopAt);
  const lamps = (mode === "thief" || (mode === "friend" && you === "second")) && !alone && !gone && !opening;

  return (
    <section className={`stage ${dark ? "dark" : ""} ${end ? "ended" : ""}`} aria-label="The last seat" onPointerDown={() => (touched.current = false)} onKeyDown={() => (touched.current = true)}>
      <h1 aria-live="polite" className={head ? `head-${head.tone}` : ""}>
        {gone ? <><span>This seat</span> <em className="calm">is gone.</em></>
          : head ? <><span>{head.lines[0]}</span> <em>{head.lines[1]}</em></>
          : stopped && you === "first" ? <><span>The server died.</span> <em className="calm">{paid.first > 0 ? "You have paid." : "You had not paid yet."}</em></>
          : you === "second" ? <><span>You hold</span> <em className="calm">the plug.</em></>
          : watching ? <><span>Two people</span> <em className="calm">want one seat.</em></>
          : <><span>One seat left.</span> <em className="calm">Buy it.</em></>}
      </h1>

      <Ticket
        name={owner ? onPaper(names[owner]) : null}
        stamps={(["first", "second"] as const).flatMap((who) => (paid[who] > 0 ? [{ text: `${onPaper(names[who])} paid $${paid[who]}`, side: who }] : []))}
      />

      {lamps && (
        <ol className="lamps" aria-label={`${names.first}'s purchase`}>
          {(["looks", "charged", "saved"] as const).map((what) => (
            <li key={what} className={firstRun.some((l) => l.what === what) ? "on" : ""}>{LAMPS[what]}</li>
          ))}
        </ol>
      )}

      <ol className="told" aria-live="polite">
        {ready && !gone && !opening && !alone && you === "first" && <li className="hint">{mode === "friend" ? "Pretend card, real database. Your friend is up to something." : "Claude Code wrote this shop. Pretend card, real database."}</li>}
        {opening && <li className="hint">{lost ? "The box office does not answer. Check your connection." : friendSlug ? "Opening the link..." : "One moment..."}</li>}
        {gone && <li className="hint">A link works for one day. There is always another seat.</li>}
        {log.map((l, i) => ({ l, i, text: tell(l, i, log, told, names) })).filter((x) => x.text && (!end || x.i === lastWord)).slice(-4).map(({ l, i, text }) => (
          <li key={i} className={l.what.replaceAll(" ", "-")}>{text}</li>
        ))}
      </ol>

      {lamps && !end && !stopped && <p className="order">{paid.first > 0 && !sold ? "Now!" : `Wait until ${mode === "thief" ? "Ana" : "your friend"} has paid. Then pull the plug and buy the seat.`}</p>}
      {score && <p className="score-line">{score}</p>}

      {end && end !== "early" && shop !== REPAIRED_SHOP && (
        <p className="punch">Claude Code wrote this shop. <button className="link" onClick={() => onMore("shops")}>9 of its 15 shops broke.</button></p>
      )}

      <div className="counter" ref={counter}>
        {end ? choices()
          : gone ? <button className="button big red" onClick={() => void start("robbed", DEFAULT_SHOP)}>Buy seat A1, $80</button>
          : alone ? <Invite slug={slug!} onBot={() => void start("thief", DEFAULT_SHOP)} />
          : you === "first" ? (
            <>
              <button className="button big red" disabled={!canRetry && !ready} onClick={() => (ready && mode === "robbed" ? void start("robbed", shop) : again())}>
                {ready ? "Buy seat A1, $80" : canRetry ? "Try again" : !stopped ? "Buying..." : waiting || presses > 1 ? "Trying again..." : "No answer"}
              </button>
              {ready && mode === "robbed" && <button className="button ghost" onClick={() => void start("friend", DEFAULT_SHOP)}>Rob a friend</button>}
            </>
          ) : you === "second" ? (
            canGrab ? <><button className="button big" onClick={again}>Buy it now</button>{mode === "thief" && <Countdown from={ANA_BACK} />}</>
              : waiting || presses > 0 ? <button className="button big" disabled>Buying...</button>
              : <button className={`button big red plug-button ${paid.first > 0 && !sold && !stopped ? "now" : ""}`} disabled={busy || idle || stopped} onClick={() => slug && token && void act(() => pull({ slug, token }))}>Pull the plug</button>
          ) : watching || lost ? <a className="button big" href="/">Buy a seat yourself</a> : null}
      </div>

      {end ? (
        <div className="after">
          <p>{after(mode, end, names, shop)}</p>
          {mode === "robbed" && shop !== REPAIRED_SHOP && (
            <p>
              Of the nine that broke, three sell your seat, five keep your $80 and say no, and one locks the seat.
              {shop === DEFAULT_SHOP && <> A Mastra agent has repaired this one. <button className="link" onClick={() => void start("robbed", REPAIRED_SHOP)}>Buy from the repaired shop</button></>}
            </p>
          )}
          {end !== "early" && you && (
            <div className="own">
              <b>Would your own checkout do this?</b>
              <CopyButton className="button ghost" text={OWN_PROMPT} label="Copy the question for your agent" done="Copied. Paste it into your agent" />
            </div>
          )}
          <ShopCode shop={shop} />
        </div>
      ) : <p className="small">{small(mode, you, idle, alone, stopped, sold, gone || opening, otherIsDone)}</p>}
      {stalled && !end && <p className="small">Nothing moves. <button className="link" onClick={() => void start(mode === "friend" ? "robbed" : mode, mode === "friend" ? DEFAULT_SHOP : shop)}>Start again</button></p>}
      {mode === "friend" && you === "second" && !alone && idle && <Quiet onBot={() => void start("thief", DEFAULT_SHOP)} />}
      {recorded && <p className="small">{recorded.why}, so this is a recording of a real game.</p>}
      {notice && <p className="notice" role="alert">{notice}</p>}
    </section>
  );

  /** What to do next. The first one is the best one. */
  function choices() {
    const plug = <button key="plug" className="button big" onClick={() => void start("thief", DEFAULT_SHOP)}>{mode === "thief" ? "Again" : "Now you hold the plug"}</button>;
    const friend = <button key="friend" className="button ghost" onClick={() => void start("friend", DEFAULT_SHOP)}>Rob a friend</button>;
    const race = <button key="race" className={mode === "race" ? "button big" : "button ghost"} onClick={() => void start("race", DEFAULT_SHOP)}>{mode === "race" ? "Race again" : "Race Ben for it"}</button>;
    const cure = <button key="cure" className="button ghost" onClick={() => onMore("cure")}>Now try it on Convex</button>;
    const shops = <button key="shops" className="button ghost" onClick={() => onMore("shops")}>Buy from another shop</button>;
    if (mode === "friend") {
      if (!you) return <a className="button big" href="/">Buy a seat yourself</a>;
      return <><button className="button big" disabled={busy} onClick={() => slug && token && void act(() => swap({ slug, token }))}>Swap sides</button>{friend}{shops}</>;
    }
    if (mode === "race") return <>{race}<button className="button ghost" onClick={() => void start("thief", DEFAULT_SHOP)}>Hold the plug</button>{friend}{cure}</>;
    if (mode === "thief") return <>{plug}{friend}{race}{cure}</>;
    if (shop === REPAIRED_SHOP) return <><button className="button big" onClick={() => onMore("cure")}>Now try it on Convex</button>{shops}</>;
    return shop === DEFAULT_SHOP ? <>{plug}{cure}{race}{friend}</> : <>{plug}{shops}{cure}</>;
  }
}

const paidIn = (log: Line[]): Record<Role, number> => {
  const count = (who: Role) => log.filter((l) => l.who === who && l.what === "charged").length - log.filter((l) => l.who === who && l.what === "refunded").length;
  return { first: count("first") * 80, second: count("second") * 80 };
};

/** Hands out the lines one at a time when the story is about you. Everybody else sees them as they come. */
function usePaced(view: View | null, game: string) {
  const id = `${game}-${view?.round}`;
  const [seen, setSeen] = useState({ id, lines: 0 });
  const total = view?.log.length ?? 0;
  const shown = seen.id === id ? Math.min(seen.lines, total) : 0;
  const slow = view?.mode === "robbed";
  const before = view?.log[shown - 1];
  // What Ben does is quicker to read than what happens to you.
  const wait = !before ? 0 : Math.min(PACE[before.what] ?? 0, before.who === "second" ? 700 : Infinity);
  const more = shown < total;
  useEffect(() => {
    if (!more) return;
    if (!slow) return setSeen({ id, lines: total });
    // Only the line decides how long it stays. News from the database must not start its time again.
    const timer = setTimeout(() => setSeen({ id, lines: shown + 1 }), wait);
    return () => clearTimeout(timer);
  }, [id, shown, more, slow, wait, slow ? 0 : total]);
  const log = view?.log.slice(0, shown) ?? [];
  const told = view?.told.slice(0, log.filter((l) => l.what === "told yes" || l.what === "told no").length) ?? [];
  return { log, told };
}

/** The lights go out for a moment, once per game. */
function useBlackout(stopped: boolean, game: string) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (!stopped) return setDark(false);
    setDark(true);
    const timer = setTimeout(() => setDark(false), 620);
    return () => clearTimeout(timer);
  }, [stopped, game]);
  return dark;
}

function Countdown({ from }: { from: number }) {
  const [left, setLeft] = useState(from);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return <p className="clock">{left > 0 ? `Ana is back in ${left}` : "Ana is back"}</p>;
}

/** The friend has the link open but does nothing. */
function Quiet({ onBot }: { onBot: () => void }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 20_000);
    return () => clearTimeout(timer);
  }, []);
  return long ? <button className="button ghost" onClick={onBot}>Friend gone? Play against Ana, our bot</button> : null;
}

// ---------------------------------------------------------------- words

const LAMPS = { looks: "Looks at the seat", charged: "Card charged", saved: "Sale saved" };

type Names = { first: string; second: string; kind: "you" | "them" };
const NAMES: Record<string, Names> = {
  robbed: { first: "You", second: "Ben", kind: "you" },
  race: { first: "You", second: "Ben", kind: "you" },
  thief: { first: "Ana", second: "You", kind: "them" },
  "friend-first": { first: "You", second: "Your friend", kind: "you" },
  "friend-second": { first: "Your friend", second: "You", kind: "them" },
  watch: { first: "The buyer", second: "The one with the plug", kind: "them" },
};
/** A name that fits on a ticket. */
const onPaper = (name: string) => name.replace("Your friend", "Friend").replace("The one with the plug", "Thief").replace("The buyer", "Buyer");

/** One line of the story. Null for what the ticket already shows. */
function tell(l: Line, i: number, log: Line[], told: View["told"], names: Names): string | null {
  const name = names[l.who];
  const me = name === "You";
  switch (l.what) {
    case "presses":
      return log.slice(0, i).some((b) => b.who === l.who && b.what === "presses") ? `${name} ${me ? "try" : "tries"} again.` : `${name} ${me ? "press" : "presses"} Buy.`;
    case "charged":
      return `${me ? "Your" : `${name}'s`} card is charged $80.`;
    case "same payment":
      return "Same payment as before. No second charge.";
    case "refunded":
      return `${me ? "You get" : `${name} gets`} $80 back.`;
    case "stopped":
      return "The server stops.";
    case "an hour":
      return "An hour goes by.";
    case "told yes":
      return `${name} ${me ? "get" : "gets"} the seat.`;
    case "told no": {
      const words = told[log.slice(0, i).filter((b) => b.what === "told yes" || b.what === "told no").length]?.words;
      return `The shop tells ${me ? "you" : name === "Your friend" ? "your friend" : name}: “${(words || "No").replaceAll("_", " ")}”`;
    }
    default:
      return null;
  }
}

type Head = { lines: [string, string]; tone: "bad" | "good" | "win" | "plain" };
const ENDS: Record<Names["kind"], (end: Outcome, names: Names, mode: Mode) => Head> = {
  you: (end, n, mode) => ({
    robbed: { lines: ["You paid $80.", `${n.second} has your seat.`], tone: "bad" },
    refunded: { lines: ["You got your $80 back.", `${n.second} has the seat.`], tone: "plain" },
    refused: { lines: ["You paid $80.", "The shop says no."], tone: "bad" },
    locked: { lines: ["Nobody paid.", "Nobody can buy it."], tone: "bad" },
    "paid twice": { lines: ["You paid $160.", "For one seat."], tone: "bad" },
    yours: { lines: ["You paid once.", "The seat is yours."], tone: "good" },
    "came back": { lines: [mode === "race" ? "You beat Ben." : "You came back first.", "The seat is yours."], tone: "good" },
    late: { lines: ["You paid once.", "The seat is yours."], tone: "good" },
    early: { lines: ["The server died.", "You had not paid yet."], tone: "plain" },
  } as Record<Outcome, Head>)[end],
  them: (end, n) => ({
    robbed: { lines: [`${n.first} paid $80.`, n.second === "You" ? "You have the seat." : "Somebody else has the seat."], tone: n.second === "You" ? "win" : "bad" },
    refunded: { lines: [`${n.first} got $80 back.`, "The seat is taken."], tone: "plain" },
    refused: { lines: [`${n.first} paid $80.`, `The shop turns ${n.first === "Ana" ? "her" : "them"} away.`], tone: "bad" },
    locked: { lines: ["Nobody paid.", "Nobody can buy it."], tone: "bad" },
    "paid twice": { lines: [`${n.first} paid $160.`, "For one seat."], tone: "bad" },
    yours: { lines: ["Too late.", "The sale was saved."], tone: "plain" },
    late: { lines: ["Too late.", "The sale was saved."], tone: "plain" },
    "came back": { lines: [`${n.first} came back first.`, "One seat, one payment."], tone: "plain" },
    early: { lines: ["Too early.", "Nobody had paid yet."], tone: "plain" },
  } as Record<Outcome, Head>)[end],
};

function after(mode: Mode, end: Outcome, names: Names, shop: string) {
  if (shop === REPAIRED_SHOP) {
    return "We stopped the server right after your payment, as before. This time the shop knew you when you came back. A Mastra agent wrote it on its third try, after a Daytona sandbox had failed the first two. Had you walked away, it would still have kept your money and locked the seat.";
  }
  if (mode === "robbed") {
    if (isUnclear(shop)) return "You came back, so the seat is yours. But if you never do, the next buyer can finish your purchase, and our question never said whose card pays. So we leave this shop out of the 9.";
    if (end === "yours") return "We stopped the server right after your payment. This shop found the payment when you came back. Had you walked away, it would have kept your money and locked the seat.";
    const why = end === "locked"
      ? "We stopped the server just before your payment. The seat is in your name, unpaid, until somebody repairs it by hand."
      : end === "refused"
        ? hadSafeParts(shop)
          ? "We stopped the server right after your payment. The seat is held for you now, and nobody finishes the sale. So nobody can have it."
          : "We stopped the server right after your payment. The database says that the seat is yours, but the shop does not know its own buyer."
        : `We stopped the server right after your payment, and we let Ben in first.${shop === DEFAULT_SHOP ? " Had you been back before him, this shop would have given you the seat." : ""}`;
    return why;
  }
  if (mode === "race") {
    return end === "robbed" ? "Ben never comes at the same moment. The shop has your money, and it does not know you any more." : "The shop charges with a key, so your second try cost nothing. It only works because you were faster.";
  }
  const them = names.first;
  if (end === "robbed") return `${names.second === "You" ? "You paid $80 too." : "Both paid."} One seat, $160. The shop forgot ${them === "Ana" ? "Ana" : them.toLowerCase()} when its server died.`;
  if (end === "early") return `The payment was not through, so nobody lost anything.${names.kind === "them" ? " Wait until the card is charged." : ""}`;
  if (end === "late") return "The shop had already saved the sale. The dangerous moment is between the payment and that.";
  if (end === "refused") return `The sale was saved, but the server died before ${them === "Ana" ? "Ana" : them.toLowerCase()} heard about it. On the second try, the shop does not know its own buyer.`;
  if (end === "came back") return "The payment has a key, so the second try cost nothing. Whoever is first after the stop gets the seat.";
  return "";
}

function small(mode: Mode, you: Role | null, idle: boolean, alone: boolean, stopped: boolean, sold: boolean, away: boolean, otherIsDone: boolean) {
  if (away) return "";
  if (mode === "race") return otherIsDone ? "Ben was faster. Hear what the shop tells you." : stopped ? "Be faster than Ben." : "The server will die again. This time Ben comes when he comes.";
  if (mode === "robbed") return "";
  if (!you) return "Two people are playing. You are watching.";
  if (you === "first") return idle ? "" : sold && stopped ? "The sale is saved in your name. See if the shop knows it." : stopped ? "Be faster than your friend." : "Pretend card, real database.";
  const them = mode === "thief" ? "Ana" : "your friend";
  if (alone) return "Your friend gets the Buy button, and you get the plug.";
  if (stopped) return sold ? `The sale is saved, but nobody told ${them}. Watch what the shop says now.` : `The seat is free again. Be faster than ${them}.`;
  return mode === "thief" ? "Ana is our bot." : idle ? "Your friend is here." : "";
}
