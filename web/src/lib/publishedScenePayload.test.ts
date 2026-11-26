/**
 * A PUBLISHED SCENE IS GEOMETRY. NO ART TRAVELS WITH IT.
 *
 * `bake()` used to attach each figure's baked 512px render as a `data:` URL.
 * Nothing read it — not the battle, not the Spells bench, not the server, not
 * even the Sprite Lab's own Test Official, which resolves art from this
 * browser's saved renders. What it did do was make the scene unpublishable:
 * POST /api/official-scenes caps the body, and past two figures every publish
 * came back 413. Any scene that did squeeze through would then be mirrored
 * into every client's localStorage by seedOfficialCache() and silently blow
 * its quota.
 *
 * Since round 4 a publish is a patch (src/game/official-scene-patch.ts) and
 * its figures are built by spriteLabPublish.ts's `figure`, sent to POST
 * /api/official-scenes/patch; "bake()" below means that builder.
 *
 * So there are two things to hold, and neither can be a fixture:
 *
 *   1. that `bake()` does not put art in — asserted against the real source,
 *      because bake() lives in SpriteLab.svelte's instance scope and there is
 *      no other way to reach it (publishReport.test.ts carries the same note);
 *   2. that what it produces fits with room to spare — measured on a scene
 *      built from the FIELDS BAKE ACTUALLY PUSHES, read out of that same
 *      source, against the cap read out of the SERVER. Write the fields down
 *      here and the size test measures this file instead of the program;
 *      write the cap down here and it goes on agreeing with a number that no
 *      longer exists the day someone changes it.
 *
 * Then the counterfactual, which is what makes the numbers mean anything: the
 * same 4+4 scene with this pipeline's REAL 512px exports attached must blow
 * straight past the cap. Those bytes come off disk; a fixture could not have
 * produced them.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HAS_DEV_MODELS } from "./test/pipelineSources";
import type { OfficialFigure, OfficialScene } from "./officialScene";

// From the working directory, not import.meta.url: vitest does not hand this
// file a file:// URL (the same note phaserRendering.test.ts carries).
const WEB = process.cwd();
const REPO = resolve(WEB, "..");

// --- the server's own cap, parsed out of the server -------------------------
const serverSrc = readFileSync(resolve(REPO, "src", "server", "index.ts"), "utf8");
const capLine = serverSrc.match(/"\/api\/official-scenes\/patch":\s*([^,\n]+),/);
const CAP = capLine ? Function(`"use strict"; return (${capLine[1]});`)() as number : NaN;

// --- this pipeline's own 512px exports, as resolveSpriteSrc served them -----
// The same thing renderEntityToPNG produces. Read off disk, so the size of a
// baked figure is a measurement and not a number somebody typed.
const SPRITES_2D = join(WEB, "public", "sprites2d");
const EXPORTS = existsSync(SPRITES_2D) ? readdirSync(SPRITES_2D).filter((f) => f.endsWith(".png")) : [];
const DATA_URLS = EXPORTS.map((f) => `data:image/png;base64,${readFileSync(join(SPRITES_2D, f)).toString("base64")}`);

// --- what bake() actually pushes, read out of bake() ------------------------
const lab = readFileSync(join(WEB, "src", "lib", "spriteLabPublish.ts"), "utf8");
const bakeAt = lab.indexOf("const figure = (");
const BAKE = bakeAt < 0 ? "" : lab.slice(bakeAt, lab.indexOf(";", bakeAt));
const PUSHED = BAKE.slice(BAKE.indexOf("f ? {"));

/**
 * A figure exactly as the publish path builds one.
 *
 * The KEYS come from bake()'s own push literal; only the values are supplied
 * here, and each is the value that call site would really have produced — an
 * art field gets a real 512px export, because that is what `resolveSpriteSrc`
 * returns for a figure the developer has rendered. So this scene grows and
 * shrinks with the program: put art back in bake() and every size assertion
 * below moves with it.
 */
const fig = (id: string, slot: number, seed: number): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  // `{ id, slot: i, x: t.x, ... }` — shorthand and `key: value` alike. The
  // trailing delimiter is a lookahead so the comma between two keys is left to
  // serve as the next match's leading one.
  for (const [, key] of PUSHED.matchAll(/[{,]\s*([A-Za-z_]\w*)\s*(?=[:,}])/g)) {
    out[key!] =
      key === "id" ? id
      : key === "slot" ? slot
      : key === "x" ? 0.13 + slot
      : key === "y" ? -1.42
      : key === "scaleMult" ? 1.05
      : key === "rotDeg" ? -12
      : DATA_URLS.length ? DATA_URLS[seed % DATA_URLS.length]! // an art field → a real render
      : null;
  }
  out.slot = slot; // the patch's key; the server stores it on the figure
  return out;
};
const scene4x4 = (): OfficialScene => ({
  bg: "/bg/official/Sn%C3%ADmek%20obrazovky%202026-07-19%20214431.jpg",
  cam: { zoom: 1.18, panX: 0.02, panY: -0.05 },
  ground: { groundTop: 1.9, groundBottom: -4.6, scaleFar: 0.8, scaleNear: 1 },
  shadow: { opacity: 0.45, size: 1.1 },
  heroes: [0, 1, 2, 3].map((i) => fig(`hero${i}`, i, i)),
  enemies: [0, 1, 2, 3].map((i) => fig(`enemy${i}`, i, i + 2)),
  savedAt: 1758000000000,
}) as unknown as OfficialScene;
const bytesOf = (o: unknown) => Buffer.byteLength(JSON.stringify(o), "utf8");

// The exported type is referenced above so that a required field added back to
// OfficialFigure has to be dealt with here too, rather than slipping past.
const _shape: OfficialFigure = { id: "a", slot: 0, x: 0, y: 0, scaleMult: 1, rotDeg: 0 };

describe("the cap this is measured against", () => {
  it("is read from the server's limit table, not written down here", () => {
    // Every size assertion below is meaningless if this did not parse.
    expect(capLine, "BODY_LIMIT_BY_PATH entry for /api/official-scenes/patch").not.toBeNull();
    expect(Number.isFinite(CAP)).toBe(true);
    expect(CAP).toBeGreaterThan(0);
  });
});

describe("bake() puts no art in a published scene", () => {
  it("has a bake() to read", () => {
    // Without this every assertion in this file passes over an empty string,
    // and the scene above is built from no fields at all.
    expect(bakeAt).toBeGreaterThan(-1);
    expect(BAKE).toContain("f.id");
    expect(PUSHED).toContain("f ? {");
    expect(Object.keys(fig("x", 0, 0)).length).toBeGreaterThanOrEqual(6);
  });

  it("does not resolve a sprite source", () => {
    // resolveSpriteSrc is what returned the `data:` URL. It still exists for
    // Test Official — it just must not be reachable from the publish path.
    expect(BAKE).not.toContain("resolveSpriteSrc");
  });

  it("pushes a figure with no art field", () => {
    expect(PUSHED).not.toMatch(/\bsprite\b/);
    // and it is still the transform it always was
    for (const field of ["id", "x:", "y:", "scaleMult", "rotDeg"]) {
      expect(PUSHED, field).toContain(field);
    }
  });

  it("and the scene type has no art field either", () => {
    const contract = readFileSync(join(WEB, "src", "lib", "officialScene.ts"), "utf8");
    const type = contract.slice(contract.indexOf("export type OfficialFigure"), contract.indexOf("export type OfficialScene"));
    expect(type).not.toMatch(/^\s*sprite\s*[?:]/m);
  });
});

describe("what gets posted", () => {
  it("carries no data: URL anywhere in it", () => {
    expect(JSON.stringify(scene4x4())).not.toContain("data:");
  });

  it("is under a tenth of the cap with 4+4 figures", () => {
    const n = bytesOf(scene4x4());
    expect(n, `${n} B of a ${CAP} B cap`).toBeLessThan(CAP * 0.1);
  });
});

describe.skipIf(!HAS_DEV_MODELS)("the art that used to be in there", () => {
  // The counterfactual, in real bytes: the same 4+4 scene with each figure's
  // render attached the way bake() attached it.
  const withArt = () => {
    const s = scene4x4();
    return {
      ...s,
      heroes: s.heroes.map((f, i) => ({ ...f, sprite: DATA_URLS[i % DATA_URLS.length] })),
      enemies: s.enemies.map((f, i) => ({ ...f, sprite: DATA_URLS[(i + 2) % DATA_URLS.length] })),
    };
  };

  it("is really on disk to measure", () => {
    expect(EXPORTS.length, `no 512px exports in ${SPRITES_2D}`).toBeGreaterThan(0);
  });

  it("would not have fit — by a multiple, not a margin", () => {
    const n = bytesOf(withArt());
    expect(n, `${n} B of a ${CAP} B cap`).toBeGreaterThan(CAP * 2);
  });

  it("was practically the whole payload", () => {
    const share = (bytesOf(withArt()) - bytesOf(scene4x4())) / bytesOf(withArt());
    expect(share).toBeGreaterThan(0.99);
  });
});
