/**
 * Two Phaser rendering mistakes this client has shipped more than once.
 * This is what keeps both rules.
 *
 *  1. RAW ADD BLEND. `Phaser.BlendModes.ADD` is blendFunc(ONE, DST_ALPHA) for
 *     colour AND alpha. On a transparent canvas, two overlapping additive
 *     layers dim everything under the second one's whole quad, and the quad's
 *     edge shows as a rectangle. Summon ritual, then the aura, then the chest.
 *     Every additive draw goes through separateAddBlend() in phaserBlend.js.
 *
 *  2. A VISIBLE DIM ACROSS THE CANVAS. A full-camera rectangle only paints
 *     inside the canvas, and Scale.FIT leaves strips of window beside it in
 *     any window wider or taller than the canvas's aspect — the canvas edge
 *     then shows as a translucent rectangle. buildModal, the Heroes
 *     collection, the shop popup, the delete-account dialog, confirmWindow.
 *     A full-camera rectangle is an INVISIBLE input blocker or nothing.
 *
 * Source scans, because none of these scenes can be rendered under jsdom — and
 * because a scan catches the next file, which a test of today's files cannot.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const SRC = resolve(process.cwd(), "src");

function sources(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|js|svelte)$/.test(name) && !/\.test\.ts$/.test(name)) {
        out.push({ path: relative(SRC, p).replace(/\\/g, "/"), text: readFileSync(p, "utf8") });
      }
    }
  };
  walk(SRC);
  return out;
}

function hits(re: RegExp, files: { path: string; text: string }[]): string[] {
  const found: string[] = [];
  for (const f of files) {
    f.text.split("\n").forEach((line, i) => {
      if (re.test(line)) found.push(`${f.path}:${i + 1}: ${line.trim()}`);
    });
  }
  return found;
}

describe("Phaser rendering rules", () => {
  const files = sources();

  it("no scene uses Phaser's raw ADD blend or registers its own — only separateAddBlend()", () => {
    const outside = files.filter((f) => f.path !== "lib/phaserBlend.js");
    const raw = /BlendModes\.ADD\b|blendMode:\s*["']ADD["']|setBlendMode\(\s*["']ADD["']\s*\)|\.addBlendMode\(/;
    expect(hits(raw, outside)).toEqual([]);
  });

  it("every scene that draws additively takes its blend from phaserBlend.js", () => {
    // Pins the ORIGIN: without this, deleting a scene's additive draws and its
    // import together would still pass the scan above, and so would a copy.
    for (const path of ["lib/summon/SummonRitualScene.js", "lib/ChestScene.svelte", "lib/VillageScene.svelte", "lib/combat/BattleSpriteScene.js", "lib/combat/spellVfx.js"]) {
      const f = files.find((x) => x.path === path);
      expect(f, path).toBeDefined();
      expect(f!.text, path).toMatch(/import \{[^}]*\bseparateAddBlend\b[^}]*\} from "[./]*\/?(?:\.\.\/)?(?:lib\/)?phaserBlend(?:\.js)?"/);
    }
  });

  it("no full-canvas rectangle is drawn visible — a dim there shows the canvas edge", () => {
    // rectangle(0, 0, <...>width, <...>height, colour[, alpha]) — the alpha must
    // be a literal 0. A missing alpha means Phaser's default of 1.
    const fullCanvas = /\.rectangle\(\s*0\s*,\s*0\s*,\s*[\w.]*\.width\s*,\s*[\w.]*\.height\s*,\s*[^,()]+?\s*(?:,\s*([^,()]+?)\s*)?\)/;
    // Empty since the summon ritual became its own scene file: that dim is
    // written with literal 1280/720 rather than <canvas>.width/.height, so the
    // pattern below never reaches it. A canvas that DOES use .width/.height and
    // is Scale.ENVELOP belongs here with its reason written down - ENVELOP
    // always covers the whole window, so such a dim has no edge to show.
    const ENVELOP_CANVASES = new Set<string>([]);
    const found: string[] = [];
    let seen = 0;
    for (const f of files) {
      if (ENVELOP_CANVASES.has(f.path)) continue;
      f.text.split("\n").forEach((line, i) => {
        const m = line.match(fullCanvas);
        if (!m) return;
        seen += 1;
        if ((m[1] ?? "1").trim() !== "0") found.push(`${f.path}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(seen, "the scan must find the blockers it is guarding, or it guards nothing").toBeGreaterThan(0);
    expect(found).toEqual([]);
  });

  it("a game whose scenes use no pre-FX turns it off; only the two that use it keep it", () => {
    // Phaser 3.88 builds the pre-FX pipeline at every boot: for a 1080 px tall
    // canvas ~100 render targets (a framebuffer each) and the FX shaders - the
    // getProgramParameter / checkFramebufferStatus time the village, the HUD,
    // the chest and the summon screens spent on opening (2026-11-02). A pre-FX
    // call in a game that turned it off has no pipeline to draw with, so every
    // pre-FX call must sit in the scene file of a game that keeps it.
    const KEEPS_PRE_FX: Record<string, string> = {
      "lib/combat/BattleSpriteScene.svelte": "lib/combat/BattleSpriteScene.js", // a figure's shadow, blurred
      "lib/WorldMapScene.svelte": "lib/world/Start.js", // a pin label's glow
    };
    const preFxUse = hits(/\.preFX\b/, files).map((h) => h.split(":")[0]);
    expect(preFxUse.length, "the scan must find the pre-FX calls it is guarding").toBeGreaterThan(0);
    expect([...new Set(preFxUse)].sort()).toEqual(Object.values(KEEPS_PRE_FX).sort());
    // the dev-only screens (FlipTest, SpriteTestScene, SpriteAnim) are left as they are
    const DEV_ONLY = new Set(["lib/FlipTest.svelte", "lib/SpriteTestScene.svelte", "lib/SpriteAnim.svelte"]);
    const games = files.filter((f) => /new Phaser\.Game\(/.test(f.text) && !DEV_ONLY.has(f.path));
    expect(games.map((g) => g.path).sort()).toEqual([
      "lib/ChestScene.svelte", "lib/SmokeBg.svelte", "lib/SummonResultScene.svelte", "lib/VillageScene.svelte",
      "lib/WorldMapScene.svelte", "lib/combat/BattleSpriteScene.svelte", "lib/combat/CombatHudScene.svelte",
      "lib/summon/SummonRitualHost.svelte",
    ]);
    for (const g of games) {
      if (g.path in KEEPS_PRE_FX) expect(g.text, g.path).not.toMatch(/disablePreFX/);
      else expect(g.text, g.path).toMatch(/disablePreFX: true/);
    }
  });
});
