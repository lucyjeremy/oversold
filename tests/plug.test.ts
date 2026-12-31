import { expect, test } from "vitest";
import { act, ending, newLane, rehearsal, type Lane } from "../shared/plug";

const play = (steps: ReturnType<typeof rehearsal>["plain"]): Lane => steps.reduce(act, newLane());

test("the version that runs in the browser ends the same way as the database", () => {
  const ends = [1, 2, 3, 4].map((stop) => {
    const { plain, flow } = rehearsal(stop);
    return [ending(play(plain)).text, ending(play(flow)).text];
  });
  expect(ends).toEqual([
    ["You got lucky. Nobody lost money, and Ben has the seat.", "Ana paid once. The seat is hers."],
    ["Ana paid $80. Ben has her seat.", "Ana paid once. The seat is hers."],
    ["Ana paid $80. The seat is in her name, and she is told it is taken.", "Ana paid once. The seat is hers."],
    ["Nothing broke. Try an earlier moment.", "Nothing broke. Try an earlier moment."],
  ]);
});
