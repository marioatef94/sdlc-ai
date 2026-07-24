import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Tests copy the framework tree into isolated temp repos; never
    // run against the implementation repo itself.
    pool: "threads",
  },
});
