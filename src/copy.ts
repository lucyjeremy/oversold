import { FIT_RULES, INTERFACE } from "../shared/mechanic";

export const REPO = "https://github.com/lucyjeremy/oversold";

export const PROMPT = `Rewrite the checkout in this project as one plain JavaScript function so I can test it for race conditions at Oversold. ${FIT_RULES}

${INTERFACE}

Use only what is listed here: no imports, no fetch, no types. Reply with the function only.`;

/** What a visitor can take home from "Pull the plug". */
export const WORKFLOW_PROMPT = `Rebuild the checkout in this project so that it survives a server that stops in the middle of a purchase. I use Convex. Use the @convex-dev/workflow component and read its README in node_modules first.

Keep this order:
1. Hold the seat in one mutation, only if it is free, and store the requestId in the hold.
2. Charge the card in an action, with retries, and send the requestId as the idempotency key. A retry must not be a second charge.
3. If the payment is declined or never works, cancel it and release the hold. Nobody may be left holding the seat.
4. Save the sale in a mutation.
5. Tell the buyer. If the buyer asks again, look at the seat first, and answer yes when it is already theirs.

This is the shape of it:

import { defineWorkflow } from "@convex-dev/workflow";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";

const purchase = { seatId: v.id("seats"), buyer: v.string(), requestId: v.string() };

export const buySeat = defineWorkflow(components.workflow, { args: purchase }).handler(async (step, args): Promise<void> => {
  const held = await step.runMutation(internal.seats.hold, args);
  if (!held) return;
  try {
    await step.runAction(internal.payments.charge, args, { retry: true });
  } catch {
    await step.runAction(internal.payments.cancel, args, { retry: true });
    await step.runMutation(internal.seats.release, args);
    return;
  }
  await step.runMutation(internal.seats.save, args);
});

Then test it with convex-test: let each step fail once, and let the payment fail every time. Check that the buyer paid at most once, and that nobody is left holding the seat.`;

/** The exams know code that is gone after a stop. A durable workflow carries on, so they can't judge it. */
export const isWorkflow = (source: string) => /defineWorkflow|WorkflowManager|convex-dev\/workflow/.test(source);
