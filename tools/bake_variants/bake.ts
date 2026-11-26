/**
 * bake.ts - paint every hero's avatars, full body and summon-platform picture,
 * and every monster's avatars (`monsters/<id>/`, since 2026-10-03), into
 * web/public/heroes/baked/, through the game's own painter, in a browser.
 *
 *   npm run bake:variants              # repaint what is missing or stale
 *   npm run bake:variants -- --all     # repaint everything
 *   npm run bake:variants -- --check   # say what is stale, paint nothing (exit 1 if any)
 *
 * WHAT STALE MEANS: a file whose inputs - the hero's row, its masks and art,
 * the painter's code - hash differently from what manifest.json recorded when
 * it was painted (fingerprint.ts). web/src/lib/bakedArt.test.ts fails on the
 * same comparison, so a change to any of those is a red test until this runs.
 *
 * A REPAINT THAT IS ONLY NOISE IS NOT WRITTEN (2026-10-04): when the new
 * picture differs from the file on disk by no more than noise.ts's NOISE, the
 * old bytes stay and only the fingerprint is renewed, so a full bake leaves
 * git untouched where nothing really changed.
 *
 * It starts its own Vite (vite.config.mjs, port 5191) and its own headless
 * Chrome (tools/cdp/cdp.cjs, a throwaway profile), and stops both.
 * Never the developer's 5173 or 8787.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { REPO, BAKED_DIR, bakedKeyOf, MANIFEST, expectedFiles, bakedHeroIds, bakedMonsterIds, revOf, fileSha, type Manifest } from "./fingerprint";
import { onlyNoise } from "./noise";
import { decodePng } from "../../web/src/lib/test/readPng";

const require = createRequire(import.meta.url);
const { launch } = require("../cdp/cdp.cjs") as {
  launch: (o: { width: number; height: number; port: number }) => Promise<{
    goto: (url: string, settleMs?: number) => Promise<void>;
    waitFor: (expr: string, timeoutMs?: number) => Promise<boolean>;
    eval: (expr: string) => Promise<unknown>;
    close: () => Promise<void>;
  }>;
};

const args = process.argv.slice(2);
const ALL = args.includes("--all"), CHECK = args.includes("--check");
const PORT = Number(process.env.BAKE_PORT || 5191);
const BASE = `http://127.0.0.1:${PORT}`;
/** Heroes painted per page load: small enough that one failure costs little. */
const CHUNK = 3;

const readManifest = (): Manifest =>
  existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) as Manifest : { files: {} };

/**
 * Write a text file the bake owns - but not at all when its text is what is
 * there already, and with the line endings the file already has. A checkout
 * on Windows has them as CRLF and the bake writes LF: rewriting an unchanged
 * manifest showed it modified in `git status` after every full bake.
 */
function writeText(path: string, text: string): void {
  const old = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (old !== null && old.replace(/\r\n/g, "\n") === text) return;
  writeFileSync(path, old?.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text);
}

function writeRev(m: Manifest): string {
  const rev = revOf(m);
  writeText(resolve(REPO, "web", "src", "lib", "bakedRev.ts"),
    "// WRITTEN BY tools/bake_variants/bake.ts - do not edit by hand.\n"
    + "// The revision of web/public/heroes/baked/, sent as ?v= on every baked url so a\n"
    + "// repainted file is never served from a stale cache. bakedArt.test.ts holds it\n"
    + "// equal to the manifest.\n"
    + `export const BAKED_REV = "${rev}";\n`);
  return rev;
}

async function waitForHttp(url: string, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${url} did not answer in ${ms} ms`);
}

async function main(): Promise<void> {
  const expected = expectedFiles();
  const manifest = readManifest();
  const stale = [...expected].filter(([path, fp]) =>
    ALL || manifest.files[path]?.fp !== fp || !existsSync(resolve(BAKED_DIR, `${path}.png`)));
  const gone = Object.keys(manifest.files).filter((p) => !expected.has(p));
  console.log(`${expected.size} files for ${bakedHeroIds().length} heroes and ${bakedMonsterIds().length} monsters: ${stale.length} to paint, ${gone.length} to remove`);
  if (CHECK) {
    for (const [p] of stale.slice(0, 40)) console.log("  stale:", p);
    process.exit(stale.length || gone.length ? 1 : 0);
  }
  for (const p of gone) {
    rmSync(resolve(BAKED_DIR, `${p}.png`), { force: true });
    delete manifest.files[p];
  }

  if (stale.length) {
    // what each hero needs repainted: its avatars, its body (and platform), or
    // both - or, for a monster, its monster avatars
    const need = new Map<string, Set<string>>();
    for (const [p] of stale) {
      const [kind, id] = p.split("/") as [string, string];
      const what = kind === "avatars" || kind === "monsters" ? kind : "bodies";
      (need.get(id) ?? need.set(id, new Set()).get(id)!).add(what);
    }
    const vite = spawn(process.execPath, [resolve(REPO, "web", "node_modules", "vite", "bin", "vite.js"), "--config",
      resolve(REPO, "tools", "bake_variants", "vite.config.mjs")], { cwd: REPO, stdio: ["ignore", "inherit", "inherit"] });
    let chrome: Awaited<ReturnType<typeof launch>> | null = null;
    try {
      await waitForHttp(`${BASE}/page.html`, 60000);
      chrome = await launch({ width: 1300, height: 1000, port: Number(process.env.BAKE_CDP_PORT || 9351) });
      const groups = new Map<string, string[]>();
      for (const [id, what] of need) {
        const key = [...what].sort().join(",");
        (groups.get(key) ?? groups.set(key, []).get(key)!).push(id);
      }
      let done = 0, kept = 0;
      for (const [what, ids] of groups) {
        for (let i = 0; i < ids.length; i += CHUNK) {
          const chunk = ids.slice(i, i + CHUNK);
          await chrome.goto(`${BASE}/page.html?ids=${chunk.join(",")}&what=${what}`, 200);
          if (!await chrome.waitFor("window.__bake", 600000)) throw new Error(`${chunk.join(",")}: the page never reported`);
          const r = await chrome.eval("({ok: window.__bake.ok, error: window.__bake.error, keys: Object.keys(window.__bake.out || {})})") as
            { ok: boolean; error?: string; keys: string[] };
          if (!r.ok) throw new Error(`${chunk.join(",")}: ${r.error}`);
          for (const path of r.keys) {
            const data = await chrome.eval(`window.__bake.out[${JSON.stringify(path)}]`) as string;
            const abs = resolve(BAKED_DIR, `${path}.png`);
            const bytes = Buffer.from(data.replace(/^data:image\/png;base64,/, ""), "base64");
            if (existsSync(abs) && onlyNoise(decodePng(readFileSync(abs), abs), decodePng(bytes, path))) {
              kept++; // only noise: the old bytes stay, the fingerprint below is renewed
            } else {
              mkdirSync(dirname(abs), { recursive: true });
              writeFileSync(abs, bytes);
            }
            manifest.files[path] = { fp: expected.get(path)!, sha: fileSha(abs) };
          }
          done += chunk.length;
          process.stdout.write(`\r  painted ${done}/${need.size} heroes and monsters`);
        }
      }
      process.stdout.write("\n");
      if (kept) console.log(`  ${kept} repainted files differed from the old ones by noise only - kept as they were`);
    } finally {
      await chrome?.close();
      vite.kill();
    }
  }

  // keep the manifest in a stable order, so a rebake diffs cleanly
  const sorted: Manifest = { files: Object.fromEntries(Object.keys(manifest.files).sort().map((k) => [k, manifest.files[k]!])) };
  writeText(MANIFEST, JSON.stringify(sorted, null, 1) + "\n");
  const rev = writeRev(sorted);
  // nothing on disk the manifest does not name
  const stray: string[] = [];
  const walk = (d: string) => { if (!existsSync(d)) return; for (const f of readdirSync(d, { withFileTypes: true })) {
    const abs = resolve(d, f.name);
    if (f.isDirectory()) walk(abs);
    else if (!sorted.files[bakedKeyOf(relative(BAKED_DIR, abs).split("\\").join("/"))]) stray.push(abs);
  } };
  walk(BAKED_DIR);
  for (const f of stray) rmSync(f);
  console.log(`baked: ${Object.keys(sorted.files).length} files, rev ${rev}${stray.length ? `, ${stray.length} stray removed` : ""}`);
}

main().catch((e) => { console.error("BAKE FAILED:", e instanceof Error ? e.message : e); process.exit(1); });
