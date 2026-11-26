import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { refuseDevOnlyModules } from "./devOnlyModules";
import { stripPngTextInRelease } from "./pngMetadata";
import { dropNotesInRelease } from "./releaseDocs";
import { viteCacheDir } from "./viteCacheDir";
import { appCssAfterSplash, bootMistEntry } from "./bootMistEntry";

export default defineConfig({
  // refuseDevOnlyModules: a release build (`--mode release`) fails if a dev-only
  // screen is still in the bundle (devOnlyModules.ts). Other modes: no-op.
  // stripPngTextInRelease: a release build's PNGs lose their text chunks, which
  // name local paths (pngMetadata.ts). Other modes: no-op.
  // dropNotesInRelease: a release build leaves out the Markdown notes and
  // .gitkeep files web/public carries (releaseDocs.ts). Other modes: no-op.
  // bootMistEntry: the boot splash's WebGL mist as a small script of its own, apart from the game's bundle;
  // appCssAfterSplash: the build's stylesheet after the splash, so it does not hold the splash's first paint back
  // (bootMistEntry.ts).
  plugins: [svelte(), refuseDevOnlyModules(), stripPngTextInRelease(), dropNotesInRelease(), bootMistEntry(), appCssAfterSplash()],
  // The pre-bundled deps (phaser.js & co.) are never shared between two dev
  // servers - viteCacheDir.ts says what sharing them broke.
  cacheDir: viteCacheDir(process.env),
  server: {
    // Both of these are env-overridable so a SECOND, throwaway stack can be
    // run beside the one the developer is playing on — its own API port, its
    // own DATA_DIR (see src/server/world.ts) and its own dev server. Without
    // that, verifying anything that writes scenes means writing into the
    // developer's own running server. The defaults are exactly what they were.
    port: Number(process.env.VITE_DEV_PORT ?? 5173),
    // Sprite Lab's "Add maps from folder" rewrites the map index, and
    // battleBackdrop.ts imports it - watched, every sync that changed it
    // hot-swapped Sprite Lab and threw away what was on it (2026-10-12). Sprite
    // Lab reads the index live, so it does not need the import refreshed; a
    // battle's map pool takes a change at the next dev-server start.
    watch: { ignored: ["**/public/bg/official/index.json"] },
    // Bind all interfaces (IPv4 + IPv6) so the browser reaches it on 127.0.0.1 too
    // (default Vite binds [::1]-only, which Chrome-on-Windows can fail to connect to).
    host: true,
    // Proxy API to the Hono server. Use 127.0.0.1 (NOT "localhost") so Node never
    // resolves it to IPv6 [::1] and gets ECONNREFUSED while the API is on IPv4.
    proxy: {
      "/api": process.env.VITE_API_TARGET ?? "http://127.0.0.1:8787",
    },
  },
});
