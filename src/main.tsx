import "@fontsource/big-shoulders-display/latin-800.css";
import "@fontsource/big-shoulders-display/latin-900.css";
import "@fontsource/martian-mono/latin-400.css";
import "@fontsource/martian-mono/latin-700.css";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BoxOffice } from "./BoxOffice";
import { ErrorPage } from "./ErrorPage";
import { FixPage } from "./FixPage";
import { ReceiptPage } from "./ReceiptPage";
import "./styles.css";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);
const [, page, slug] = location.pathname.match(/^\/(r|fix)\/([a-z0-9]+)\/?$/) ?? [];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorPage>
      <ConvexProvider client={convex}>{page === "r" ? <ReceiptPage slug={slug} /> : page === "fix" ? <FixPage slug={slug} /> : <BoxOffice />}</ConvexProvider>
    </ErrorPage>
  </StrictMode>,
);
