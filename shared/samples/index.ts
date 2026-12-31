import { buy as checkThenSell } from "./check-then-sell.js";
import { buy as claimThenCharge } from "./claim-then-charge.js";
import { buy as holdAndHope } from "./hold-and-hope.js";
import { buy as boxOffice } from "./box-office.js";
import type { Handler } from "../types";
import { SOURCES } from "./sources.generated";

export type SampleId = keyof typeof SOURCES;

const HANDLERS: Record<SampleId, unknown> = {
  "check-then-sell": checkThenSell,
  "claim-then-charge": claimThenCharge,
  "hold-and-hope": holdAndHope,
  "box-office": boxOffice,
};

export const SAMPLES: { id: SampleId; name: string; note: string }[] = [
  { id: "check-then-sell", name: "Check, then sell", note: "Reads the seat, charges the card, saves the sale. Looks fine." },
  { id: "claim-then-charge", name: "Claim it first", note: "Fixes the race with a transaction. Then somebody double-clicks." },
  { id: "hold-and-hope", name: "Hold and hope", note: "Handles the double click too. Then a card is declined." },
  { id: "box-office", name: "The one that holds", note: "Claims, charges once and lets go when the payment fails." },
];

export const isSample = (id: string): id is SampleId => Object.hasOwn(SOURCES, id);
export const sampleHandler = (id: SampleId) => HANDLERS[id] as Handler;
export const sampleSource = (id: SampleId): string => SOURCES[id];
