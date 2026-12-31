import { lazy, Suspense, useEffect, useRef, useState } from "react";

const Qr = lazy(() => import("./Qr"));

/** The link for a friend. It says what really happened: sent, or only copied. */
export function Invite({ slug, onBot }: { slug: string; onBot: () => void }) {
  const [state, setState] = useState<"new" | "sent" | "copied" | "failed">("new");
  const [long, setLong] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const url = `${location.origin}/with/${slug}`;
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 20_000);
    return () => clearTimeout(timer);
  }, []);

  async function send() {
    if (navigator.share) {
      // Closing the share menu is not an error.
      return navigator.share({ title: "One seat left", text: "One seat left. Buy it.", url }).then(() => setState("sent"), () => {});
    }
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
      field.current?.select();
    }
  }

  return (
    <div className="invite">
      <button className="button big" onClick={() => void send()}>
        {state === "sent" ? "Link sent. Waiting..." : state === "copied" ? "Copied. Now send it" : "Send the link"}
      </button>
      <input ref={field} readOnly value={url} aria-label="Link for your friend" onFocus={(e) => e.target.select()} />
      <div className="scan"><Suspense fallback={null}><Qr url={url} /></Suspense><p>Nobody around? Scan it, and be your own friend on your phone.</p></div>
      {state === "failed" && <p className="small">Copy the link above and send it to a friend.</p>}
      {long && <button className="button ghost" onClick={onBot}>Nobody there? Play against Ana, our bot</button>}
    </div>
  );
}
