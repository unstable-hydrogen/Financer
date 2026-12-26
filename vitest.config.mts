import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    // Each database file starts its own in-memory Postgres.
    hookTimeout: 60_000,
    testTimeout: 20_000,
    maxWorkers: 4,
  },
});
