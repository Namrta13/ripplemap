import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // The type check of a full generated workspace takes a few seconds.
    testTimeout: 60_000,
  },
});
