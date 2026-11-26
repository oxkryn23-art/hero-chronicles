// The bake's own Vite server, rooted in this folder: the page that paints
// (page.html) reads the app where it lies, through aliases, and writes nothing
// into web/. Started and stopped by bake.ts; port 5191, strict - a port that
// is taken is somebody's server, and the bake stops rather than wander.
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const WEB = path.join(REPO, "web");

export default {
  root: HERE,
  cacheDir: path.join(HERE, ".vite"),
  publicDir: path.join(WEB, "public"),
  resolve: {
    alias: { "@web": path.join(WEB, "src"), "@game": path.join(REPO, "src") },
  },
  server: {
    port: Number(process.env.BAKE_PORT || 5191),
    strictPort: true,
    host: "127.0.0.1",
    fs: { strict: false },
    watch: { ignored: ["**/*"] },
  },
  logLevel: "warn",
};
