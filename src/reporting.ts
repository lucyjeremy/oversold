/**
 * Error reports go to Sentry when VITE_SENTRY_DSN is set at build time. They carry the error and
 * nothing else: no pasted code, no receipt links, no request data.
 */
type SentryModule = typeof import("@sentry/browser");
let sentry: SentryModule | null = null;

const hideReceipt = (text: string) => text.replace(/\/r\/[a-z0-9]+/g, "/r/[receipt]");

export function startReporting() {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;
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

export function report(error: unknown, where: string) {
  console.error(where, error);
  sentry?.captureException(error, { tags: { where } });
}
