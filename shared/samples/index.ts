import { buy as checkThenSell } from "./check-then-sell.js";
import { buy as claimThenCharge } from "./claim-then-charge.js";
import { buy as holdAndHope } from "./hold-and-hope.js";
import { buy as nearlyRight } from "./nearly-right.js";
import { buy as boxOffice } from "./box-office.js";
import type { Handler } from "../types";
import { SOURCES } from "./sources.generated";

export type SampleId = keyof typeof SOURCES;

const HANDLERS: Record<SampleId, unknown> = {
  "check-then-sell": checkThenSell,
  "claim-then-charge": claimThenCharge,
  "hold-and-hope": holdAndHope,
  "nearly-right": nearlyRight,
  "box-office": boxOffice,
};

export const SAMPLES: { id: SampleId; name: string; note: string }[] = [
  { id: "check-then-sell", name: "Check, then sell", note: "Reads the seat, charges the card, saves the sale. Looks fine." },
  { id: "claim-then-charge", name: "Claim it first", note: "Fixes the race with a transaction. Then somebody double-clicks." },
  { id: "hold-and-hope", name: "Hold and hope", note: "Handles the double click too. Then a card is declined." },
  { id: "nearly-right", name: "Nearly right", note: "Puts the seat back when the card fails. We shipped this as the correct answer until we added the fourth exam." },
  { id: "box-office", name: "The one that holds", note: "Claims once, charges once, and only puts back a seat it still holds." },
];

export const isSample = (id: string): id is SampleId => Object.hasOwn(SOURCES, id);
export const sampleHandler = (id: SampleId) => HANDLERS[id] as Handler;
export const sampleSource = (id: SampleId): string => SOURCES[id];
