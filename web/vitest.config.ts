import { configDefaults, defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  plugins: [svelte({ hot: false })],
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.ts"],
    // reads src once for the "no source file still does X" guards (src/lib/test/sourceFiles.ts)
    globalSetup: ["./vitest.globalSetup.ts"],
    // round 9: the retired effect code and its old tests are kept, never run (src/lib/combat/not_used)
    exclude: [...configDefaults.exclude, "src/lib/combat/not_used/**"],
  },
  // Resolve Svelte to its browser/client build under jsdom.
  resolve: { conditions: ["browser"] },
});
