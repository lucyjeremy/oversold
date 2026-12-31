import { useState } from "react";

/** Copies a text, and says so. If the browser blocks it, the text appears, ready to be selected. */
export function CopyButton({ text, label, done, className = "button" }: { text: string; label: string; done: string; className?: string }) {
  const [state, setState] = useState<"new" | "copied" | "blocked">("new");
  return (
    <>
      <button className={className} onClick={() => navigator.clipboard.writeText(text).then(() => setState("copied"), () => setState("blocked"))}>
        {state === "copied" ? done : label}
      </button>
      {state === "blocked" && <textarea className="copy-me" readOnly value={text} aria-label={label} onFocus={(e) => e.target.select()} autoFocus />}
    </>
  );
}
