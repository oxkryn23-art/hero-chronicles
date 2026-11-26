/**
 * What is drawn ROUND a cut is kept close to it; the cut itself is not touched (2026-10-12, the developer: "the
 * impact of the slashes - Memfis and everyone with cuts - is too wide and spills over: make the area of the effect
 * round the wound smaller, keep the cuts themselves"). Before: the element's band laid along the stroke was the
 * full CUT_BAND_WIDTH (0.85 of a body for a big cut) and its bits - Memfis's and Mesna's burning rocks - 22 px, shed
 * the band's whole width either side at 60 px/s.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx } from "./spellFx";
import { CUT_AROUND, CUT_BAND_WIDTH, PUFF_SIZE, PUFF_SCALE } from "./elementFx";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { _resetPainted, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";

afterEach(() => _resetPainted());

const PX = 256;
function withPainted(names: PaintedName[]) {
  const f = fakeFxScene();
  for (const n of names) f.textures.add(paintedKey(n));
  const scene = {
    ...f.scene,
    textures: { exists: (k: string) => f.textures.has(k), get: () => ({ getSourceImage: () => ({ width: PX, height: PX }), add() {} }) },
  };
  registerPainted(scene, names.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
  return { ...f, scene, fx: new SpellFx(scene as never, 1) };
}

describe("round a cut, the element stays close to the wound", () => {
  it("Memfis's earth: the band and its rocks are smaller and fly less far; the cut is as big as it was", () => {
    const f = withPainted(["slash_diag", "band_earth", "puff_earth"]);
    f.fx.el.cut(SLOT, "diag", 0xffffff, { size: "l", element: "earth", power: 0.7 });
    const cut = f.drawn.find((d) => d.key === paintedKey("slash_diag"))!;
    expect(Math.abs(cut.sx!) * PX, "the cut itself: 1.25 of a body, as before").toBeCloseTo(SLOT.bodyH * 1.25, 3);
    const band = f.drawn.find((d) => d.type === "rope")!;
    const across = band.sx! * PX;
    expect(across, "the band along it").toBeCloseTo(SLOT.bodyH * CUT_BAND_WIDTH.l * CUT_AROUND.band, 3);
    expect(across, "under half a body - it was 0.85 of one").toBeLessThan(SLOT.bodyH * 0.45);
    const bits = f.drawn.find((d) => d.type === "particles" && d.key === paintedKey("puff_earth"))!;
    const sc = (bits.config!.scale as { start: number }).start;
    expect(sc * PX, "a rock").toBeCloseTo(CUT_AROUND.bitsPx * PUFF_SIZE * (PUFF_SCALE.earth ?? 1) * SLOT.k, 3);
    expect(CUT_AROUND.bitsPx, "it was 22 px").toBeLessThan(15);
    expect((bits.config!.speedX as { max: number }).max, "how fast they fly off - it was 60").toBeLessThanOrEqual(30 * SLOT.k);
  });
});
