/**
 * arena_fixture.ts - the Arena maps' places as the whole screen DREW them, for arenaPlacement.test.ts.
 *
 *   npx tsx tools/battle_viewport/arena_fixture.ts RUN.json [pc-1920x1080] > web/src/lib/combat/arenaPlacement.fixture.json
 *   npx tsx tools/battle_viewport/arena_fixture.ts --pve RUN.json [pc-1920x1080] > web/src/lib/combat/dungeonPlacement.fixture.json
 *
 * --pve reads pve_scenes.cjs's run instead: the dungeons' scenes, one per wave, as published (no
 * arenaFormation), a figure drawn in a wave's boss layout (`.boss`) marked `boss`, and a wave's
 * figure without a spot of its own left out.
 *
 * RUN.json is pvp_scenes.cjs's output from a whole-screen run (the commit before the fight moved into
 * the map's rectangle, eea0376f, at 1920x1080). Every figure it measured is given its scene slot - the
 * slot whose place across the picture the layout functions predict nearest it, within 0.3 % of the
 * picture's width or the tool stops - and the fixture keeps the x the renderer measured, not the
 * prediction (its feet's y carries each character's own foot offset, so y and size are left to the
 * test's whole-screen reference), with the slot's
 * world spot beside it so a test can tell a republished scene from a moved figure. The picture's
 * shape is the measured one too (the drawn picture keeps the map's own aspect).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { arenaFormation, type OfficialScene } from "../../web/src/lib/officialScene";
import { figureOnPicture } from "../../web/src/lib/combat/onPicture";

const argv = process.argv.slice(2);
const pve = argv[0] === "--pve";
const [runFile, tag = "pc-1920x1080"] = pve ? argv.slice(1) : argv;
if (!runFile) throw new Error("RUN.json is needed");
const run = JSON.parse(readFileSync(runFile, "utf8"))[tag];
if (!run) throw new Error(`no ${tag} in ${runFile}`);
const doc = JSON.parse(readFileSync(fileURLToPath(new URL("../../content/officialScenes.json", import.meta.url)), "utf8"));
const all: Record<string, OfficialScene> = doc.officialScenes ?? doc;
const [w, h] = tag.replace(/^\w+-/, "").split("x").map(Number) as [number, number];

const out: Record<string, unknown> = {};
for (const [key, m] of Object.entries(run.scenes as Record<string, any>)) {
  if (!m || m.port) throw new Error(`${key}: not a whole-screen measurement`);
  const raw = (all[key] as unknown as { scene?: OfficialScene }).scene ?? all[key]!;
  const scene = pve ? raw : arenaFormation(raw);
  const mapAspect = m.pic.w / m.pic.h;
  const figures: unknown[] = [];
  for (const side of ["ally", "enemy"] as const) {
    const spots = side === "ally" ? scene.heroes : scene.enemies;
    const measured = (m.figs as any[]).filter((f) => f.side === side);
    if (!pve && measured.length !== spots.length) throw new Error(`${key} ${side}: ${measured.length} figures measured, ${spots.length} spots`);
    const free = new Set(measured.map((_, i) => i));
    for (const f of [...spots].sort((a, b) => a.slot - b.slot)) {
      const want = figureOnPicture(scene, f, side === "ally" || !pve ? "hero" : "monster", mapAspect, { w, h, port: false });
      let best = -1, d = Infinity;
      for (const i of free) { const e = Math.abs(measured[i].x - want.x); if (e < d) { d = e; best = i; } }
      if (d > 0.003) {
        // a dungeon wave may field fewer enemies than its scene has spots
        if (pve && measured.length < spots.length) continue;
        throw new Error(`${key} ${side} slot ${f.slot}: nearest measured figure ${(d * 100).toFixed(2)} % of the picture away`);
      }
      free.delete(best);
      const g = measured[best];
      figures.push({ side, slot: f.slot, spot: [f.x, f.y], x: +g.x.toFixed(5), ...(pve && g.boss ? { boss: true } : {}) });
    }
  }
  out[key] = { mapAspect: +mapAspect.toFixed(5), figures };
}
process.stdout.write(JSON.stringify({ source: `${runFile.replace(/\\/g, "/").split("/").pop()} ${tag}, eea0376f whole screen`, scenes: out }, null, 1) + "\n");
