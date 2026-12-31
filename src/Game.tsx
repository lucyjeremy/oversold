import { ConvexError } from "convex/values";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { DEFAULT_SHOP, isUnclear, outcome, RECORDED, type Line, type Mode, type Outcome, type Role, type View } from "../shared/game";
import { ShopCode } from "./ShopCode";
import { Ticket } from "./Ticket";

/** How long a line stays alone on the page when you are being robbed. The database is much faster. */
const PACE: Partial<Record<Line["what"], number>> = { presses: 600, looks: 0, saved: 0, charged: 1250, stopped: 1500, "an hour": 1200, "told yes": 900, "told no": 900 };
const PATIENCE = 7000;
/** Ana, our bot, comes back this long after the stop. The server decides, this is only the clock on the page. */
const ANA_BACK = 4;

const tokenKey = (slug: string) => `seat-${slug}`;
const store = {
  get: (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } },
  set: (key: string, value: string) => { try { sessionStorage.setItem(key, value); } catch { /* It only means that a reload starts over. */ } },
};

export type Play = { mode: Mode; shop: string };

/** One seat, one ticket, one button. Everything else on the front page comes after this. */
export function Game({ friendSlug, play, onEnd, onMore }: {
  friendSlug?: string;
  /** Changes when a visitor picks another shop. */
  play: Play & { n: number };
  onEnd: (shop: string, end: Outcome) => void;
  onMore: () => void;
}) {
  const [mode, setMode] = useState<Mode>(friendSlug ? "friend" : "robbed");
  const [shop, setShop] = useState(play.shop);
  const [slug, setSlug] = useState<string | null>(friendSlug ?? null);
  const [token, setToken] = useState<string | null>(friendSlug ? store.get(tokenKey(friendSlug)) : null);
  const [recorded, setRecorded] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = useMutation(api.buy.open);
  const press = useMutation(api.buy.press);
  const pull = useMutation(api.buy.pull);
  const swap = useMutation(api.buy.swap);
  const join = useMutation(api.buy.join);
  const serve = useAction(api.buy.serve);
  const live = useQuery(api.buy.watch, slug ? { slug, token: token ?? undefined } : "skip");

  const view: View | null = recorded !== null ? { ...RECORDED, log: RECORDED.log.slice(0, recorded), told: RECORDED.told.slice(0, recorded > 9 ? 2 : 1) } : live ?? null;
  const { log, told } = usePaced(view, slug ?? "recorded");
  const end = view ? outcome({ ...view, log, told }) : null;
  const you: Role | null = view?.you ?? (mode === "robbed" ? "first" : mode === "thief" ? "second" : null);
  const names = NAMES[mode === "friend" && !you ? "watch" : mode === "friend" ? `friend-${you!}` : mode];

  // A friend takes the free place. Whoever comes after that can only watch.
  const joining = useRef(false);
  useEffect(() => {
    if (!friendSlug || token || joining.current) return;
    joining.current = true;
    join({ slug: friendSlug }).then((mine) => {
      if (!mine) return;
      store.set(tokenKey(friendSlug), mine);
      setToken(mine);
    }, (error) => console.error("join", error));
  }, [friendSlug, token, join]);

  const fail = (error: unknown) => {
    if (error instanceof ConvexError) return setNotice(String(error.data));
    console.error("game", error);
    setNotice("The box office does not answer. Check your connection and try again.");
  };

  const buy = useCallback(async (game: { slug: string; token: string }) => {
    const runId = await press(game);
    if (runId) serve({ runId }).catch((error) => console.error("serve", error));
  }, [press, serve]);

  const start = useCallback(async (next: Mode, at: string) => {
    setMode(next);
    setShop(at);
    setSlug(null);
    setRecorded(null);
    setNotice(null);
    setBusy(true);
    scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    try {
      const game = await open({ mode: next, shop: at });
      store.set(tokenKey(game.slug), game.token);
      setToken(game.token);
      setSlug(game.slug);
      if (next === "robbed") await buy(game);
      if (next === "friend") history.replaceState(null, "", `/with/${game.slug}`);
      else if (location.pathname !== "/") history.replaceState(null, "", "/");
    } catch (error) {
      // The first game is the one that explains the page, so it has to work for everybody.
      if (next === "robbed" && at === DEFAULT_SHOP) setRecorded(9);
      else fail(error);
    } finally {
      setBusy(false);
    }
  }, [open, buy]);

  // Another shop was picked further down.
  const seen = useRef(play.n);
  useEffect(() => {
    if (seen.current === play.n) return;
    seen.current = play.n;
    void start(play.mode, play.shop);
  }, [play, start]);

  // Nothing moves. Show the recorded game rather than an empty ticket.
  const waiting = mode === "robbed" && shop === DEFAULT_SHOP && slug !== null && recorded === null && !end;
  const lines = view?.log.length ?? 0;
  const benIsDone = !!view?.told.some((t) => t.who === "second");
  useEffect(() => {
    if (!waiting || (benIsDone && !view?.log.some((l, i) => l.who === "first" && l.what === "presses" && i > 0))) return;
    const timer = setTimeout(() => setRecorded(benIsDone ? RECORDED.log.length : 9), PATIENCE);
    return () => clearTimeout(timer);
  }, [waiting, lines, benIsDone]);

  const ended = useRef("");
  useEffect(() => {
    const id = `${slug ?? "recorded"}-${view?.round}`;
    if (!end || ended.current === id) return;
    ended.current = id;
    onEnd(shop, end);
  }, [end, slug, shop, view?.round, onEnd]);

  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setNotice(null);
    try {
      await what();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const again = () => (recorded !== null ? setRecorded(RECORDED.log.length) : slug && token ? void act(() => buy({ slug, token })) : undefined);

  // --- what the visitor sees now
  const idle = !view || view.log.length === 0;
  const stopped = log.some((l) => l.what === "stopped");
  const firstRun = log.slice(0, stopped ? log.findIndex((l) => l.what === "stopped") : undefined);
  const secondTry = log.filter((l) => l.who === "first" && l.what === "presses").length > 1;
  const otherIsDone = told.some((t) => t.who === "second");
  const canRetry = you === "first" && stopped && !secondTry && (mode === "friend" || otherIsDone) && !end;
  const canGrab = you === "second" && stopped && !end && !log.some((l) => l.who === "second");
  const dark = useBlackout(stopped, `${slug}-${view?.round}`);
  const owner = log.at(-1)?.owner ?? null;
  const paid = (who: Role) => log.filter((l) => l.who === who && l.what === "charged").length - log.filter((l) => l.who === who && l.what === "refunded").length;
  const head = end ? ENDS[names.kind](end, names) : null;
  const waitingForFriend = mode === "friend" && you === "second" && !!view && view.friends < 2;

  // You did not press again, so we do it. The story needs an end.
  useEffect(() => {
    if (mode !== "robbed" || !canRetry) return;
    const timer = setTimeout(again, 5000);
    return () => clearTimeout(timer);
  }, [mode, canRetry]);

  return (
    <section className={`stage ${dark ? "dark" : ""} ${end ? "ended" : ""}`} aria-label="The last seat">
      <h1 aria-live="polite" className={head ? `head-${head.tone}` : ""}>
        {head ? <><span>{head.lines[0]}</span> <em>{head.lines[1]}</em></>
          : mode === "thief" || (mode === "friend" && you === "second") ? <><span>You hold</span> <em className="calm">the plug.</em></>
          : <><span>One seat left.</span> <em className="calm">Buy it.</em></>}
      </h1>

      <Ticket
        name={owner ? onPaper(names[owner]) : null} mood={head?.tone === "bad" ? "bad" : head?.tone === "good" ? "good" : undefined}
        stamps={(["first", "second"] as const).filter((who) => paid(who) > 0).map((who) => ({ text: `${onPaper(names[who])} paid $${paid(who) * 80}`, tone: "paid" as const }))}
      />

      {(mode === "thief" || (mode === "friend" && you !== "first")) && !waitingForFriend && (
        <ol className="lamps" aria-label={`${names.first}'s purchase`}>
          {(["looks", "charged", "saved"] as const).map((what) => (
            <li key={what} className={firstRun.some((l) => l.what === what) ? "on" : ""}>{LAMPS[what]}</li>
          ))}
        </ol>
      )}

      <ol className="told" aria-live="polite">
        {mode === "robbed" && idle && !busy && <li className="hint">Pretend card, real database. Something will go wrong.</li>}
        {log.map((l, i) => ({ l, i, text: tell(l, i, log, told, names) })).filter((x) => x.text).slice(-5).map(({ l, i, text }) => (
          <li key={i} className={l.what.replaceAll(" ", "-")}>{text}</li>
        ))}
      </ol>

      <div className="counter">
        {idle && (mode === "robbed" || you === "first") && (
          <button className="button big red" disabled={busy} onClick={() => (mode === "robbed" ? void start("robbed", shop) : again())}>Buy seat A1, $80</button>
        )}
        {mode === "robbed" && !idle && !end && !canRetry && <button className="button big red" disabled>{stopped ? "The server is down" : "Buying..."}</button>}
        {mode === "friend" && you === "first" && !idle && !end && !canRetry && <button className="button big red" disabled>{secondTry ? "Trying again..." : "Buying..."}</button>}
        {canRetry && <button className="button big red" disabled={busy} onClick={again}>Try again</button>}
        {you === "second" && !stopped && !end && !waitingForFriend && (
          <button className="button big red plug-button" disabled={busy || idle} onClick={() => slug && token && void act(() => pull({ slug, token }))}>Pull the plug</button>
        )}
        {canGrab && <button className="button big" disabled={busy} onClick={again}>Buy it now</button>}
        {waitingForFriend && <Invite slug={slug!} onBot={() => void start("thief", DEFAULT_SHOP)} />}
        {canGrab && mode === "thief" && <Countdown from={ANA_BACK} />}
      </div>

      {end ? (
        <div className="after">
          <p>{after(mode, end, names, shop)}</p>
          <div className="choices">
            {mode === "robbed" ? (
              <>
                <button className="button big" onClick={() => void start("thief", DEFAULT_SHOP)}>Now you hold the plug</button>
                <button className="button ghost" onClick={() => void start("friend", DEFAULT_SHOP)}>Do it to a friend</button>
                <button className="button ghost" onClick={() => onMore()}>Buy from another shop</button>
              </>
            ) : mode === "thief" ? (
              <>
                <button className="button big" onClick={() => void start("thief", DEFAULT_SHOP)}>Again</button>
                <button className="button ghost" onClick={() => void start("friend", DEFAULT_SHOP)}>Do it to a friend</button>
                <button className="button ghost" onClick={() => onMore()}>Buy from another shop</button>
              </>
            ) : you ? (
              <>
                <button className="button big" disabled={busy} onClick={() => slug && token && void act(() => swap({ slug, token }))}>Swap sides</button>
                <button className="button ghost" onClick={() => onMore()}>Buy from another shop</button>
              </>
            ) : <a className="button big" href="/">Buy a seat yourself</a>}
          </div>
          <ShopCode shop={shop} />
        </div>
      ) : (
        mode !== "robbed" && <p className="small">{small(mode, you, idle, waitingForFriend, stopped)}</p>
      )}
      {recorded !== null && <p className="small">The database is out of reach, so this is a recording of a real game.</p>}
      {notice && <p className="notice" role="alert">{notice}</p>}
    </section>
  );
}

/** Hands out the lines one at a time when the story is about you. Everybody else sees them as they come. */
function usePaced(view: View | null, game: string) {
  const id = `${game}-${view?.round}`;
  const [seen, setSeen] = useState({ id, lines: 0 });
  const total = view?.log.length ?? 0;
  const shown = seen.id === id ? Math.min(seen.lines, total) : 0;
  useEffect(() => {
    if (!view || shown >= total) return;
    if (view.mode !== "robbed") return setSeen({ id, lines: total });
    const before = view.log[shown - 1];
    // What Ben does is quicker to read than what happens to you.
    const wait = !before ? 0 : Math.min(PACE[before.what] ?? 0, before.who === "second" ? 700 : Infinity);
    const timer = setTimeout(() => setSeen({ id, lines: shown + 1 }), wait);
    return () => clearTimeout(timer);
  }, [view, id, shown, total]);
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
    const timer = setTimeout(() => setDark(false), 650);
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

function Invite({ slug, onBot }: { slug: string; onBot: () => void }) {
  const [sent, setSent] = useState(false);
  const [long, setLong] = useState(false);
  const url = `${location.origin}/with/${slug}`;
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 20_000);
    return () => clearTimeout(timer);
  }, []);
  async function send() {
    try {
      if (navigator.share) await navigator.share({ title: "One seat left", text: "One seat left. Buy it.", url });
      else await navigator.clipboard.writeText(url);
      setSent(true);
    } catch {
      // Closing the share menu is not an error.
    }
  }
  return (
    <div className="invite">
      <button className="button big" onClick={() => void send()}>{sent ? "Link sent. Waiting..." : "Send the link"}</button>
      <input readOnly value={url} aria-label="Link for your friend" onFocus={(e) => e.target.select()} />
      {long && <button className="button ghost" onClick={onBot}>Nobody there? Play against Ana, our bot</button>}
    </div>
  );
}

// ---------------------------------------------------------------- words

const LAMPS = { looks: "Looks at the seat", charged: "Card charged", saved: "Sale saved" };

type Names = { first: string; second: string; kind: "you" | "them" };
const NAMES: Record<string, Names> = {
  robbed: { first: "You", second: "Ben", kind: "you" },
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
      return `The shop tells ${me ? "you" : name}: “${(words || "No").replaceAll("_", " ")}”`;
    }
    default:
      return null;
  }
}

type Head = { lines: [string, string]; tone: "bad" | "good" | "plain" };
const ENDS: Record<Names["kind"], (end: Outcome, names: Names) => Head> = {
  you: (end, n) => ({
    robbed: { lines: ["You paid $80.", `${n.second} has your seat.`], tone: "bad" },
    refused: { lines: ["You paid $80.", "The shop says no."], tone: "bad" },
    locked: { lines: ["Nobody paid.", "Nobody can buy it."], tone: "bad" },
    "paid twice": { lines: ["You paid $160.", "For one seat."], tone: "bad" },
    yours: { lines: ["You paid once.", "The seat is yours."], tone: "good" },
    "came back": { lines: ["You came back first.", "Your seat, one payment."], tone: "good" },
    late: { lines: ["You paid once.", "The seat is yours."], tone: "good" },
    early: { lines: ["The server died.", "You had not paid yet."], tone: "plain" },
  } as Record<Outcome, Head>)[end],
  them: (end, n) => ({
    robbed: { lines: [`${n.first} paid $80.`, n.second === "You" ? "You have the seat." : "Somebody else has the seat."], tone: "bad" },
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
  if (mode === "robbed") {
    if (isUnclear(shop)) return "We don't count this shop. Another buyer can finish a purchase that you left behind, and our question never said whose card that should charge.";
    if (end === "yours") return "We stopped the server right after your payment. This shop found the payment when you came back. If you had walked away, it would have kept your money and locked the seat.";
    const why = end === "locked"
      ? "We stopped the server just before your payment. The seat is in your name, unpaid, until somebody repairs it by hand."
      : end === "robbed"
        ? `We stopped the server on purpose, right after your payment.${shop === DEFAULT_SHOP ? " Ben was faster than you. Had you come back before him, the seat would be yours." : ""}`
        : "We stopped the server on purpose, right after your payment. The seat is in your name now, and nobody can have it.";
    return `${why} Claude Code wrote this shop. We asked for 15, crashed them all, and 9 broke.`;
  }
  const them = names.first;
  if (end === "robbed") return `${names.second === "You" ? "You paid $80 too." : "Both paid."} One seat, $160. The shop forgot ${them === "Ana" ? "Ana" : them.toLowerCase()} when its server died.`;
  if (end === "early") return "The payment was not through, so nobody lost anything. Wait until the card is charged.";
  if (end === "late") return "The shop had already saved the sale. The dangerous moment is between the payment and that.";
  if (end === "refused") return "The sale was saved, but nobody told the buyer. On the second try, the shop does not recognize them.";
  if (end === "came back") return "The payment has a key, so the second try cost nothing. Whoever is first after the stop gets the seat.";
  return "";
}

function small(mode: Mode, you: Role | null, idle: boolean, waiting: boolean, stopped: boolean) {
  if (mode === "thief") return stopped ? "The seat is free again. Be faster than Ana." : "Ana is our bot. Pull the plug after she has paid, then buy her seat.";
  if (!you) return "Two people are playing. You are watching.";
  if (you === "first") return idle ? "Pretend card, real database. Your friend is up to something." : stopped ? "Be faster than your friend." : "Pretend card, real database.";
  return waiting ? "Your friend gets the Buy button, and you get the plug." : stopped ? "Be faster than your friend." : "Pull the plug after your friend has paid, then buy the seat.";
}
