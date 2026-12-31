import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "engine", testTimeout: 30_000, include: ["tests/engine.test.ts", "tests/mechanic.test.ts", "tests/evidence.test.ts", "tests/plug.test.ts"], environment: "node" } },
      { test: { name: "convex", include: ["tests/convex.test.ts"], environment: "edge-runtime" } },
    ],
  },
});
