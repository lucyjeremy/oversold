import type { Handler } from "./types";

export const MAX_SOURCE = 8000;

/**
 * Turns pasted code into a checkout. Only call this in a Web Worker with the visitor's own code,
 * or inside the sandbox. It is not a security boundary.
 */
export function compile(source: string): Handler {
  // Agents often answer with a code fence and some prose around it.
  const code = source.match(/```[\w-]*\r?\n([\s\S]*?)```/)?.[1] ?? source;
  const body = code
    .replace(/^\s*(export\s+default\s+buy|export\s*\{[^}]*\}|module\.exports\s*=[^\n]*)\s*;?\s*$/gm, "")
    .replace(/^\s*export\s+(default\s+)?(?=(async\s+)?function|const|let)/gm, "");
  const make = new Function(
    "setTimeout", "Date", "Math", "fetch", "crypto",
    `"use strict";\n${body}\n;return typeof buy === "function" ? buy : null;`,
  );
  const probe = make(undefined, Date, Math, undefined, undefined);
  if (typeof probe !== "function") throw new Error("No function named buy was found. Your code has to be rewritten to fit the test first.");
  return (ctx) => {
    const { __globals, ...given } = ctx as { __globals: { setTimeout: unknown; now: () => number; random: () => number } };
    class FixedDate extends Date {
      constructor(...args: unknown[]) {
        super(...((args.length ? args : [__globals.now()]) as [number]));
      }
      static now() { return __globals.now(); }
    }
    const fixedMath = Object.create(Math, { random: { value: __globals.random } });
    const noFetch = () => { throw new Error("fetch is not available here. Use db and pay."); };
    const byte = () => Math.floor(__globals.random() * 256);
    const fixedCrypto = {
      getRandomValues: (list: Uint8Array) => {
        for (let i = 0; i < list.length; i++) list[i] = byte();
        return list;
      },
      randomUUID: () =>
        "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
          (Number(c) ^ (byte() & (15 >> (Number(c) / 4)))).toString(16)),
    };
    return make(__globals.setTimeout, FixedDate, fixedMath, noFetch, fixedCrypto)(given);
  };
}
