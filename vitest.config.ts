import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // A developer's own .env must not reach the tests (src/server/env.ts).
    env: { SKIP_DOTENV: "1" },
  },
});
