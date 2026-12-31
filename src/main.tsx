import "@fontsource/big-shoulders-display/latin-800.css";
import "@fontsource/big-shoulders-display/latin-900.css";
import "@fontsource/martian-mono/latin-400.css";
import "@fontsource/martian-mono/latin-700.css";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { ErrorPage } from "./ErrorPage";
import { Home } from "./Home";
import "./styles.css";

// The laboratory is only loaded by people who go there.
const FixPage = lazy(() => import("./FixPage").then((m) => ({ default: m.FixPage })));
const ReceiptPage = lazy(() => import("./ReceiptPage").then((m) => ({ default: m.ReceiptPage })));
const TestPage = lazy(() => import("./TestPage").then((m) => ({ default: m.TestPage })));

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);
const [, page, slug] = location.pathname.match(/^\/(r|fix|with|test)(?:\/([a-z0-9]+))?\/?$/) ?? [];

function Page() {
  if (page === "test") return <TestPage />;
  if (page === "r" && slug) return <ReceiptPage slug={slug} />;
  if (page === "fix" && slug) return <FixPage slug={slug} />;
  return <Home friendSlug={page === "with" ? slug : undefined} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorPage>
      <ConvexProvider client={convex}>
        <Suspense fallback={null}><Page /></Suspense>
      </ConvexProvider>
    </ErrorPage>
  </StrictMode>,
);
