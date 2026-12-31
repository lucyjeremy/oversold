import { readFileSync } from "node:fs";
import { PROMPT } from "../src/copy";
import { expect, test } from "vitest";
import { compile } from "../shared/compile";
import { runExam } from "../shared/engine";
import { describeFailure, fitsTheTest, readAnswer } from "../shared/mechanic";
import { SAMPLES, sampleHandler, sampleSource } from "../shared/samples";

test("reads the code and one plain sentence from an AI's answer", () => {
  expect(readAnswer("Sure!\n```js\nasync function buy() {}\n```\n\n**Now** it claims the seat first.\nMore text.")).toEqual({
    code: "async function buy() {}",
    note: "Now it claims the seat first.",
  });
  expect(readAnswer("async function buy() {}")).toEqual({ code: "async function buy() {}", note: null });
  expect(readAnswer("```js\nx\n```\n" + "a".repeat(500)).note).toHaveLength(240);
  const quoted = "<think>```js\nno\n```</think>Before:\n```js\nasync function buy({ a }) {}\n```\nAfter:\n```js\nasync function buy({ b }) {}\n```\nWhat I changed:\nIt uses b.";
  expect(readAnswer(quoted)).toEqual({ code: "async function buy({ b }) {}", note: "It uses b." });
  expect(readAnswer("```js\nasync function buy({ cut").code).toBe("async function buy({ cut");
});

test("knows which pasted code already fits the test, without running it", () => {
  for (const { id } of SAMPLES) expect(fitsTheTest(sampleSource(id))).toBe(true);
  expect(fitsTheTest("export const buy = async ({ db }) => ({ ok: false })")).toBe(true);
  expect(fitsTheTest("app.post('/buy', async (req, res) => {})")).toBe(false);
  expect(fitsTheTest("async function buy(userId, seatId) {}")).toBe(false);
  expect(fitsTheTest("def buy(seat): pass")).toBe(false);
});

test("the mechanic is told what broke and in which order", async () => {
  const text = describeFailure(await runExam(sampleHandler("nearly-right")));
  expect(text).toContain("Ben and Chloe were both told seat A1 is theirs.");
  expect(text).toContain("- Ana, click 2: Card declined for $80");
  expect(text).toContain("- Chloe, later: Told: the seat is yours");
  expect(text).not.toContain("Two buyers, one seat");
});

test("a checkout that only fails the crowd still gets a description", async () => {
  const report = await runExam(compile(sampleSource("box-office")));
  const crowd = { ...report.crowd, winners: ["Ana 1", "Ben 1"] };
  expect(describeFailure({ ...report, passed: false, crowd })).toContain("2 were told the seat is theirs");
});

test("the README shows the prompt that the button copies", () => {
  expect(readFileSync("README.md", "utf8")).toContain(PROMPT);
});
