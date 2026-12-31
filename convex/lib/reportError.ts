"use node";

import * as Sentry from "@sentry/node";
import { env } from "../_generated/server";

/**
 * Tells Sentry when a partner service lets a visitor down, such as a sandbox that never started or
 * an AI that is out of quota. Sends the error only: no pasted code, no prompt, no receipt link.
 */
export async function reportError(error: unknown, where: "sandbox" | "mechanic" | "fit") {
  console.error(`${where} failed`, error);
  if (!env.SENTRY_DSN) return;
  try {
    if (!Sentry.getClient()) {
      Sentry.init({
        dsn: env.SENTRY_DSN,
        defaultIntegrations: false,
        dataCollection: { userInfo: false, httpBodies: [], stackFrameVariables: false },
        beforeSend(event) {
          for (const e of event.exception?.values ?? []) e.value = e.value?.slice(0, 200);
          return { ...event, extra: undefined, user: undefined, request: undefined };
        },
      });
    }
    Sentry.captureException(error, { tags: { where, side: "convex" } });
    await Sentry.flush(2000);
  } catch (problem) {
    console.warn("Sentry report failed", problem);
  }
}
