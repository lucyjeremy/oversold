import type { Handler } from "./types";

export const MAX_SOURCE = 8000;

/**
 * Turns pasted code into a checkout. Only call this in a Web Worker with the visitor's own code,
 * or inside the sandbox. It is not a security boundary.
 */
export function compile(source: string): Handler {
  const body = source.replace(/^\s*export\s+(default\s+)?(?=(async\s+)?function|const|let)/gm, "");
  const make = new Function(
    "setTimeout", "Date", "Math", "fetch",
    `"use strict";\n${body}\n;return typeof buy === "function" ? buy : null;`,
  );
  const probe = make(undefined, Date, Math, undefined);
  if (typeof probe !== "function") throw new Error("No function named buy was found.");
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
    return make(__globals.setTimeout, FixedDate, fixedMath, noFetch)(given);
  };
}
