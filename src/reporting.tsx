/**
 * Error reports go to Sentry when SENTRY_DSN is set on the Convex deployment. They carry the error
 * and nothing else: no pasted code, no receipt links, no request data.
 */
import { useQuery } from "convex/react";
import { useEffect } from "react";
import { api } from "../convex/_generated/api";

type SentryModule = typeof import("@sentry/browser");
let sentry: SentryModule | null = null;
let started = false;

const hideReceipt = (text: string) => text.replace(/\/(r|fix)\/[a-z0-9]+/g, "/$1/[receipt]");

function start(dsn: string) {
  if (started) return;
  started = true;
  void import("@sentry/browser").then((module) => {
    module.init({
      dsn,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, frameContextLines: 0 },
      beforeBreadcrumb: () => null,
      beforeSend(event) {
        delete event.user;
        delete event.extra;
        if (event.request) event.request = { url: hideReceipt(event.request.url ?? "") };
        return event;
      },
    });
    sentry = module;
  });
}

export function Reporting() {
  const dsn = useQuery(api.exams.frontDoor)?.sentryDsn;
  useEffect(() => {
    if (dsn) start(dsn);
  }, [dsn]);
  return null;
}

export function report(error: unknown, where: string) {
  console.error(where, error);
  sentry?.captureException(error, { tags: { where } });
}
