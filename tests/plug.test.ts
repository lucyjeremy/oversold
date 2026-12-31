import { expect, test } from "vitest";
import { act, anaPaid, ending, newLane, PLUG_KEY, rehearsal, type What } from "../shared/plug";
import { PLUG_CODE } from "../shared/plugCode.generated";

const play = (steps: What[], key: string | null) => steps.reduce((lane, what) => act(lane, what, key).lane, newLane());

test("the version that runs in the browser ends the same way as the database", () => {
  const ends = [1, 2, 3].map((stop) => {
    const { plain, flow } = rehearsal(stop);
    return [ending(play(plain, null)).text, ending(play(flow, PLUG_KEY)).text];
  });
  expect(ends).toEqual([
    ["You got lucky. Nobody lost money, and Ben has the seat.", "Ana paid once. The seat is hers."],
    ["Ana paid $80. Ben has her seat.", "Ana paid once. The seat is hers."],
    ["Ana paid $80. The seat is in her name, and she is told it is taken.", "Ana paid once. The seat is hers."],
  ]);
});

test("only the payment key prevents the second charge", () => {
  expect(anaPaid(play(["charge", "charge"], PLUG_KEY))).toBe(80);
  expect(anaPaid(play(["charge", "charge"], null))).toBe(160);
});

test("the page shows both functions, each with the line where the server stops", () => {
  for (const stop of [1, 2, 3]) expect(PLUG_CODE.plain).toContain(`stop === ${stop})`);
  expect(PLUG_CODE.durable).toContain("internal.plug.charge,");
  expect(PLUG_CODE.durable).toContain("internal.plug.tell,");
  expect(PLUG_CODE.durable.trimEnd().endsWith("});")).toBe(true);
});
