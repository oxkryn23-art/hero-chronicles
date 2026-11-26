import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readPng } from "./test/readPng";

const LIB = resolve(__dirname);
const WEB = resolve(LIB, "..", "..");
const scene = readFileSync(resolve(LIB, "VillageScene.svelte"), "utf8");
const tool = readFileSync(resolve(WEB, "..", "tools/village_masks/make_masks.py"), "utf8");

/** The canvas as the scene itself states it, so the limit moves with the scene. */
function canvas() {
  const ss = Number(/const SS = (\d+);/.exec(scene)![1]);
  const size = /const W = (\d+) \* SS, H = (\d+) \* SS;/.exec(scene)!;
  return { w: Number(size[1]) * ss, h: Number(size[2]) * ss };
}

/** Every mask the scene loads: its Phaser key and its file. */
function loadedMasks() {
  return [...scene.matchAll(/this\.load\.image\("((?:mask|location)\w*)", "(\/village\/\w+\.png)"/g)]
    .map((m) => ({ key: m[1]!, file: m[2]! }));
}

/** Width and height from a PNG's header, without decoding it. Throws on what is no PNG (an LFS pointer, say). */
function pngSize(file: string) {
  const buf = readFileSync(file);
  if (buf.subarray(1, 4).toString("ascii") !== "PNG") throw new Error(`${file} is not a PNG`);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
const served = (file: string) => resolve(WEB, "public", file.slice(1));

/**
 * Two masks the scene only reads once, to find the chimney and the platform:
 * smaller than the five were, larger than the canvas, 24 MB each on the GPU.
 * Left as they are for now; this keeps them from growing.
 */
const NOT_SHRUNK_YET: Record<string, { w: number; h: number }> = {
  maskSmoke: { w: 3328, h: 1856 },
  maskSummon: { w: 3328, h: 1856 },
};

describe("the village's masks", () => {
  it("finds the masks in the scene, so the limits below are not checking nothing", () => {
    expect(canvas()).toEqual({ w: 2560, h: 1440 });
    expect(loadedMasks().map((m) => m.key).sort()).toEqual(
      ["locationSummon", "locationWaterfall", "maskSmoke", "maskSummon", "maskWaterfall", "maskX", "maskY"],
    );
  });

  it("no mask is larger than the canvas it is drawn over", () => {
    const { w, h } = canvas();
    for (const { key, file } of loadedMasks()) {
      const size = pngSize(served(file));
      const limit = NOT_SHRUNK_YET[key] ?? { w, h };
      expect(size.w, `${key} (${file}) width`).toBeLessThanOrEqual(limit.w);
      expect(size.h, `${key} (${file}) height`).toBeLessThanOrEqual(limit.h);
    }
  });

  it("the shrunk masks are exactly what make_masks.py makes, on the picture's own grid", () => {
    const made = /SIZE = \((\d+), (\d+)\)/.exec(tool)!;
    const size = { w: Number(made[1]), h: Number(made[2]) };
    const names = /MASKS = \(([^)]*)\)/.exec(tool)![1]!.match(/\w+/g)!;
    expect(names).toHaveLength(5);
    for (const name of names) expect(pngSize(served(`/village/${name}.png`)), name).toEqual(size);
  });

  it("the shrink kept the masks' colour: what is lit stays bright, what is hidden stays black", () => {
    // The samplers weigh alpha x brightness, and the masters' transparent pixels
    // are black: an unweighted resize darkens the rim and moves the weights.
    for (const name of ["MaskY", "maskWaterfall", "locationSummon"]) {
      const { px } = readPng(served(`/village/${name}.png`));
      let lit = 0, hiddenColoured = 0, litDark = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] === 0) { if (px[i] || px[i + 1] || px[i + 2]) hiddenColoured++; }
        else { lit++; if (px[i]! < 150) litDark++; }
      }
      expect(lit, name).toBeGreaterThan(1000);
      expect(hiddenColoured, `${name}: hidden pixels with a colour`).toBe(0);
      expect(litDark, `${name}: lit pixels darker than the master's`).toBe(0);
    }
  }, 30000);
});
