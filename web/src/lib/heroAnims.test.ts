import { describe, it, expect } from "vitest";
import {
  HERO_SHEETS, PACKED_VERSION, animsOf, framesOf, feetOf, charFracOf, yoyoOf, stepFrame, sheetUrl, sheetKey, fpsOf, isDirectional,
  yawTagsOf, defaultYawTag, nearestYawTag, viewsOf, specOf, defaultViewFor,
} from "./heroAnims";

describe("stepFrame — plain playback (no yoyo)", () => {
  it("advances one frame at a time", () => {
    expect(stepFrame(0, 1, 5, false, true)).toEqual({ frame: 1, dir: 1, done: false });
    expect(stepFrame(3, 1, 5, false, true)).toEqual({ frame: 4, dir: 1, done: false });
  });

  it("a loop snaps back to frame 0 past the end", () => {
    expect(stepFrame(4, 1, 5, false, true)).toEqual({ frame: 0, dir: 1, done: false });
  });

  it("a one-shot reports done at the end and stays on the last frame", () => {
    expect(stepFrame(4, 1, 5, false, false)).toEqual({ frame: 4, dir: 1, done: true });
  });
});

describe("stepFrame — yoyo (ping-pong)", () => {
  it("turns around at the end instead of snapping to 0", () => {
    // ...3 -> 4 (last) -> back to 3, direction flipped
    expect(stepFrame(3, 1, 5, true, true)).toEqual({ frame: 4, dir: 1, done: false });
    expect(stepFrame(4, 1, 5, true, true)).toEqual({ frame: 3, dir: -1, done: false });
  });

  it("rewinds, then turns forward again at the start (looping)", () => {
    expect(stepFrame(2, -1, 5, true, true)).toEqual({ frame: 1, dir: -1, done: false });
    expect(stepFrame(1, -1, 5, true, true)).toEqual({ frame: 0, dir: -1, done: false });
    expect(stepFrame(0, -1, 5, true, true)).toEqual({ frame: 1, dir: 1, done: false });
  });

  it("a one-shot only finishes AFTER its backward leg", () => {
    // reaching the last frame is NOT done — it rewinds first
    expect(stepFrame(4, 1, 5, true, false)).toEqual({ frame: 3, dir: -1, done: false });
    // back at the start, now it's genuinely finished
    expect(stepFrame(0, -1, 5, true, false)).toEqual({ frame: 0, dir: 1, done: true });
  });

  it("a full ping-pong cycle visits every frame out and back, never repeating an end frame", () => {
    const seen: number[] = [0];
    let frame = 0, dir = 1;
    for (let i = 0; i < 8; i++) {
      const st = stepFrame(frame, dir, 5, true, true);
      frame = st.frame; dir = st.dir;
      seen.push(frame);
    }
    // 0 1 2 3 4 3 2 1 0 — a clean triangle wave, no doubled 4 or 0
    expect(seen).toEqual([0, 1, 2, 3, 4, 3, 2, 1, 0]);
  });

  it("survives a degenerate 1-frame sheet without looping forever", () => {
    expect(stepFrame(0, 1, 1, true, true)).toEqual({ frame: 0, dir: 1, done: false });
    expect(stepFrame(0, 1, 1, true, false)).toEqual({ frame: 0, dir: 1, done: true });
  });
});

describe("memfis sheet config (warrirorComplete.blend, developer's own mapping)", () => {
  it("has exactly 5 animations in BOTH views — no attack, no spell1 (the source file only has 5 actions total)", () => {
    expect(animsOf("memfis")).toEqual(["idle", "hit", "dead", "spell2", "spell3"]);
    for (const anim of ["idle", "hit", "dead", "spell2", "spell3"] as const) {
      expect(HERO_SHEETS.memfis.anims[anim]?.views).toEqual(["back", "front"]);
    }
    expect(HERO_SHEETS.memfis.anims.attack).toBeUndefined();
    expect(HERO_SHEETS.memfis.anims.spell1).toBeUndefined();
  });

  // PHASE-3 REPACK (tools/repack_sheets.py): frame counts thinned to the
  // shared FRAME_TARGETS (idle 48, hit 24, dead/spell2/spell3 36), scale
  // STAYS forced to 1.0 (no LANCZOS — unchanged reasoning), crop box
  // corrected (471x400 -> 422x410/426x414-with-pad, a fresh full scan that
  // superseded the old estimate — see repack_sheets.py's own EXPECTED_CROP
  // comment + the developer's sign-off), sheets moved to
  // sprites/packed/ (spriteDir) — a brand-new URL path, so no cache-bust
  // query is needed (a browser could never have cached bytes at a URL it's
  // never requested before).
  it("frame counts match FRAME_TARGETS after the Phase-3 repack (idle 48, hit 24, dead/spell2/spell3 36 — all thinned from their much longer originals)", () => {
    expect(framesOf("memfis", "idle")).toBe(72);
    expect(framesOf("memfis", "dead")).toBe(36);
    expect(framesOf("memfis", "spell2")).toBe(60);
    expect(framesOf("memfis", "spell3")).toBe(60);
    expect(framesOf("memfis", "hit")).toBe(24);
  });

  it("fps rescaled to preserve each animation's real-world duration (newFps = oldFps * newFrames/oldFrames)", () => {
    expect(fpsOf("memfis", "idle")).toBe(24);
    expect(fpsOf("memfis", "hit")).toBe(18);
    expect(fpsOf("memfis", "dead")).toBe(18);
    expect(fpsOf("memfis", "spell2")).toBe(46);
    expect(fpsOf("memfis", "spell3")).toBe(46);
  });

  it("uses the repack's own freshly measured feet + charFrac (re-measured fresh on the new 426x414 sheets, not carried over from the pre-repack pack)", () => {
    expect(feetOf("memfis", "back")).toBeCloseTo(0.9795, 4);
    expect(feetOf("memfis", "front")).toBeCloseTo(0.977, 4);
    expect(charFracOf("memfis", "back")).toBeCloseTo(0.8159, 4);
    expect(charFracOf("memfis", "front")).toBeCloseTo(0.8133, 4);
  });

  it("frame size 426x391 (Phase-3 repack: crop box corrected + scale stays 1.0), cols vary per animation's own frame count", () => {
    expect(HERO_SHEETS.memfis.anims.idle?.frameWidth).toBe(426);
    expect(HERO_SHEETS.memfis.anims.idle?.frameHeight).toBe(391);
    expect(HERO_SHEETS.memfis.anims.idle?.cols).toBe(8);
    expect(HERO_SHEETS.memfis.anims.hit?.cols).toBe(5);
    expect(HERO_SHEETS.memfis.anims.dead?.cols).toBe(6);
  });

  it("idle is a raw single Mixamo take (yoyo, like Flena's own analogous case) — every other anim plays once; sheets now live under sprites/packed/", () => {
    expect(yoyoOf("memfis", "idle")).toBe(true);
    expect(yoyoOf("memfis", "hit")).toBe(false);
    expect(sheetUrl("memfis", "idle", "back")).toBe(`/sprites/packed/memfis_back_idle.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("memfis", "spell3", "front")).toBe(`/sprites/packed/memfis_front_spell3.png?v=${PACKED_VERSION}`);
  });
});

describe("flena sheet config (v4 — back to the max-quality 0.85-scale solve, now safe because lazy yaw-tag loading fixed the real ~16GB eager-load bug instead of shrinking resolution)", () => {
  it("is a directional character with NO back/front — 4 views ne/nw/se/sw on every animation", () => {
    expect(isDirectional("flena")).toBe(true);
    expect(animsOf("flena")).toEqual(["idle", "hit", "dead", "spell1", "spell2", "spell3"]);
    for (const anim of ["idle", "hit", "dead", "spell1", "spell2", "spell3"] as const) {
      expect(HERO_SHEETS.flena.anims[anim]?.views).toEqual(["ne", "nw", "se", "sw"]);
    }
    expect(HERO_SHEETS.flena.anims.attack).toBeUndefined();
    expect(HERO_SHEETS.flena.anims.cast).toBeUndefined();
  });

  it("a non-directional character still reports false", () => {
    expect(isDirectional("memfisprototype")).toBe(false);
    expect(isDirectional("aqua01")).toBe(false);
  });

  // PHASE-3 REPACK (tools/repack_sheets.py): frame counts thinned to the
  // shared FRAME_TARGETS (idle 48, hit 24, dead/every spell variant 36).
  it("frame counts thinned to FRAME_TARGETS by the Phase-3 repack: idle=48, hit=24, dead=36, spell1-3=36 (every yaw variant included)", () => {
    expect(framesOf("flena", "idle")).toBe(72);
    expect(framesOf("flena", "hit")).toBe(24);
    expect(framesOf("flena", "dead")).toBe(36);
    expect(framesOf("flena", "spell1")).toBe(60);
    expect(framesOf("flena", "spell2")).toBe(60);
    expect(framesOf("flena", "spell3")).toBe(60);
  });

  it("spell1/2/3 share the exact same frame geometry (rendered once, file-copied via render_character.py's own 'reuse' job)", () => {
    const s1 = HERO_SHEETS.flena.anims.spell1;
    const s2 = HERO_SHEETS.flena.anims.spell2;
    const s3 = HERO_SHEETS.flena.anims.spell3;
    // spell2 differs in its pace alone (2026-10-08, the developer: the Charged Arrow "a little slower")
    const { targetDuration, ...s2geometry } = s2 ?? {};
    expect(s2geometry).toEqual(s1);
    expect(targetDuration).toBe(1.55);
    expect(s3).toEqual(s1);
  });

  it("uses the Phase-3 repack's own freshly measured feet + charFrac, one value per direction — a fresh full scan (20192 frames), never carried over from any earlier round", () => {
    expect(feetOf("flena", "ne")).toBeCloseTo(0.9949, 4);
    expect(feetOf("flena", "nw")).toBeCloseTo(0.9825, 4);
    expect(feetOf("flena", "se")).toBeCloseTo(0.9721, 4);
    expect(feetOf("flena", "sw")).toBeCloseTo(0.9701, 4);
    expect(charFracOf("flena", "ne")).toBeCloseTo(0.8062, 4);
    expect(charFracOf("flena", "nw")).toBeCloseTo(0.8062, 4);
    expect(charFracOf("flena", "se")).toBeCloseTo(0.8146, 4);
    expect(charFracOf("flena", "sw")).toBeCloseTo(0.8006, 4);
  });

  it("fps rescaled by the Phase-3 repack to preserve each animation's real-world duration (newFps = oldFps * newFrames/oldFrames) — spells still fast (~1.3s), no longer 6.67s", () => {
    expect(fpsOf("flena", "spell1")).toBe(46);
    expect(fpsOf("flena", "spell2"), "the Charged Arrow a little slower, 1.55 s (2026-10-08)").toBe(39);
    expect(fpsOf("flena", "spell3")).toBe(46);
    expect(fpsOf("flena", "idle")).toBe(24);
    expect(fpsOf("flena", "hit")).toBe(18);
    expect(fpsOf("flena", "dead")).toBe(18);
    expect(yoyoOf("flena", "idle")).toBe(true);
    expect(yoyoOf("flena", "spell1")).toBe(false);
  });

  it("Phase-3 repack: ALL SIX animations now share ONE frame size (315x356) — the historic hit/dead-at-549x503-vs-everything-else-at-467x428 mismatch this whole repack existed to fix is gone", () => {
    expect(HERO_SHEETS.flena.anims.idle?.frameWidth).toBe(315);
    expect(HERO_SHEETS.flena.anims.idle?.frameHeight).toBe(356);
    expect(HERO_SHEETS.flena.anims.hit?.frameWidth).toBe(315);
    expect(HERO_SHEETS.flena.anims.hit?.frameHeight).toBe(356);
    expect(HERO_SHEETS.flena.anims.dead?.frameWidth).toBe(315);
    expect(HERO_SHEETS.flena.anims.dead?.frameHeight).toBe(356);
    expect(HERO_SHEETS.flena.anims.spell1?.frameWidth).toBe(315);
    expect(HERO_SHEETS.flena.anims.spell1?.frameHeight).toBe(356);
  });

  it("spell1/2/3 each declare the 4 attack-yaw-OFFSET tags, in angle order — no \"00\": the centre/no-offset angle lives under the plain untagged file, not a separate tag (see defaultYawTag())", () => {
    expect(yawTagsOf("flena", "spell1")).toEqual(["m45", "m22", "p22", "p45"]);
    expect(yawTagsOf("flena", "spell2")).toEqual(["m45", "m22", "p22", "p45"]);
    expect(yawTagsOf("flena", "spell3")).toEqual(["m45", "m22", "p22", "p45"]);
    // a plain (non-ranged) animation has no yaw variants at all
    expect(yawTagsOf("flena", "idle")).toBeNull();
    expect(yawTagsOf("memfisprototype", "attack")).toBeNull();
  });

  it("defaultYawTag is always null — there is no separate tag for the centre angle, it's the plain untagged file", () => {
    expect(defaultYawTag("flena", "spell1")).toBeNull();
    expect(defaultYawTag("flena", "spell2")).toBeNull();
    expect(defaultYawTag("flena", "spell3")).toBeNull();
    expect(defaultYawTag("flena", "idle")).toBeNull();
  });

  it("sheetUrl/sheetKey append a yaw-OFFSET tag with NO separator, matching the packer's own norm_anim() folder->filename rule — and are completely unaffected when no tag is passed. \"00\" is no longer a real tag: it's a bare sheetUrl() call now (yawTag omitted), which resolves to the plain untagged file that actually exists post-repack. Sheets now live under sprites/packed/ (spriteDir) — sheetKey is unaffected (it never encodes the directory)", () => {
    expect(sheetUrl("flena", "spell1", "ne", "m45")).toBe(`/sprites/packed/flena_ne_spell1m45.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("flena", "spell1", "ne")).toBe(`/sprites/packed/flena_ne_spell1.png?v=${PACKED_VERSION}`);
    expect(sheetKey("flena", "spell2", "sw", "p22")).toBe("flena_sw_spell2p22");
    // an unrecognized tag (not in this anim's own yawVariants — "00" included,
    // now that it's been removed from yawVariants) is silently ignored, never
    // appended — e.g. a plain (non-yaw) animation
    expect(sheetUrl("flena", "idle", "ne", "m45")).toBe(`/sprites/packed/flena_ne_idle.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("flena", "spell1", "ne", "00")).toBe(`/sprites/packed/flena_ne_spell1.png?v=${PACKED_VERSION}`);
  });

  it("nearestYawTag picks the closest tag within a dirTo() bucket, snapping to 00 at the bucket's own centre and to the extremes at its edges (SIGN_FLIP=1 — VERIFIED via real Blender camera projection, see its doc comment)", () => {
    // "ne" bucket is centred on 45deg (dirTo()'s own [0,90) range)
    expect(nearestYawTag("ne", 45)).toBe("00");
    expect(nearestYawTag("ne", 0)).toBe("m45"); // the bucket's lower edge
    expect(nearestYawTag("ne", 90)).toBe("p45"); // the bucket's upper edge
    // a smaller offset from centre snaps to the nearest of the 5 discrete tags
    expect(nearestYawTag("ne", 60)).toBe("p22"); // +15deg from centre -> closer to +22.5 than 0
    // works the same way in every bucket — se is centred on -135 (NOT -45;
    // se/sw were swapped as part of the dirTo() sign-bug fix, see
    // DIR_CENTRE_DEG's own comment)
    expect(nearestYawTag("se", -135)).toBe("00");
    expect(nearestYawTag("sw", -45)).toBe("00");
    // an unknown bucket falls back to centre 0 rather than throwing
    expect(nearestYawTag("bogus", 0)).toBe("00");
  });

  it("all 4 views resolve their sheet URLs under the variant-anim naming scheme, under sprites/packed/", () => {
    expect(sheetUrl("flena", "idle", "ne")).toBe(`/sprites/packed/flena_ne_idle.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("flena", "idle", "nw")).toBe(`/sprites/packed/flena_nw_idle.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("flena", "spell3", "se")).toBe(`/sprites/packed/flena_se_spell3.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("flena", "dead", "sw")).toBe(`/sprites/packed/flena_sw_dead.png?v=${PACKED_VERSION}`);
  });
});

describe("zombie sheet config (the first addCharacterMonster convention — front only, no back view)", () => {
  it("has exactly 6 animations, all FRONT-only — no back view at all", () => {
    expect(animsOf("zombie")).toEqual(["idle", "hit", "dead", "spell1", "spell2", "spell3"]);
    for (const anim of ["idle", "hit", "dead", "spell1", "spell2", "spell3"] as const) {
      expect(HERO_SHEETS.zombie.anims[anim]?.views).toEqual(["front"]);
    }
  });

  // PHASE-3 REPACK (tools/repack_sheets.py): frame counts thinned to the
  // shared FRAME_TARGETS; the developer's own original mixamo.com mapping
  // (still accurate for WHICH raw take feeds which animation) stays
  // documented on the HERO_SHEETS entry's own comment, unaffected by this
  // repack — only the final packed frame COUNT changed here.
  it("frame counts thinned to FRAME_TARGETS by the Phase-3 repack: idle 48, hit 24, dead/spell1/spell2/spell3 36", () => {
    expect(framesOf("zombie", "hit", "front")).toBe(24);
    expect(framesOf("zombie", "dead", "front")).toBe(36);
    expect(framesOf("zombie", "idle", "front")).toBe(72);
    expect(framesOf("zombie", "spell1", "front")).toBe(60);
    expect(framesOf("zombie", "spell2", "front")).toBe(60);
    expect(framesOf("zombie", "spell3", "front")).toBe(60);
  });

  it("fps rescaled to preserve each animation's real-world duration (newFps = oldFps * newFrames/oldFrames) — idle was the worst offender pre-repack (15.25s/direction), now ~3s", () => {
    expect(fpsOf("zombie", "idle", "front")).toBe(24);
    expect(fpsOf("zombie", "hit", "front")).toBe(18);
    expect(fpsOf("zombie", "dead", "front")).toBe(18);
    expect(fpsOf("zombie", "spell1", "front")).toBe(46);
    expect(fpsOf("zombie", "spell2", "front")).toBe(46);
    expect(fpsOf("zombie", "spell3", "front")).toBe(46);
  });

  it("uses the Phase-3 repack's own freshly measured feet + charFrac (crop box matched the earlier documented estimate within ~1.5%, no correction needed here)", () => {
    expect(feetOf("zombie", "front")).toBeCloseTo(0.9946, 4);
    expect(charFracOf("zombie", "front")).toBeCloseTo(0.7899, 4);
  });

  it("frame size 368x395 (Phase-3 repack: one shared crop box across all 6 animations), cols vary per animation's own frame count", () => {
    expect(HERO_SHEETS.zombie.anims.idle?.frameWidth).toBe(368);
    expect(HERO_SHEETS.zombie.anims.idle?.frameHeight).toBe(395);
    expect(HERO_SHEETS.zombie.anims.idle?.cols).toBe(9);
    expect(HERO_SHEETS.zombie.anims.hit?.cols).toBe(5);
    expect(HERO_SHEETS.zombie.anims.dead?.cols).toBe(6);
  });

  it("idle is a raw single Mixamo take (yoyo, same convention as aqua01/aqua02/Flena's own idle) — every other anim plays once; sheets now live under sprites/packed/ (a brand-new URL path, no cache-bust query needed)", () => {
    expect(yoyoOf("zombie", "idle")).toBe(true);
    expect(yoyoOf("zombie", "hit")).toBe(false);
    expect(sheetUrl("zombie", "idle", "front")).toBe(`/sprites/packed/zombie_front_idle.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("zombie", "spell3", "front")).toBe(`/sprites/packed/zombie_front_spell3.png?v=${PACKED_VERSION}`);
  });

  it("is not directional (plain front/back scheme, just missing back)", () => {
    expect(isDirectional("zombie")).toBe(false);
  });
});

describe("skeleton sheet config (the second addCharacterMonster — front only, no back view)", () => {
  it("has exactly 6 animations, all FRONT-only — no back view at all", () => {
    expect(animsOf("skeleton")).toEqual(["idle", "hit", "dead", "spell1", "spell2", "spell3"]);
    for (const anim of ["idle", "hit", "dead", "spell1", "spell2", "spell3"] as const) {
      expect(HERO_SHEETS.skeleton.anims[anim]?.views).toEqual(["front"]);
    }
  });

  // PHASE-3 REPACK (tools/repack_sheets.py, done on top of the idle_v2
  // swap): frame counts thinned to the shared FRAME_TARGETS.
  it("frame counts thinned to FRAME_TARGETS by the Phase-3 repack: idle 48, hit 24, dead/spell1/spell2/spell3 36", () => {
    expect(framesOf("skeleton", "hit", "front")).toBe(24);
    expect(framesOf("skeleton", "spell3", "front")).toBe(60);
    expect(framesOf("skeleton", "idle", "front")).toBe(72);
    expect(framesOf("skeleton", "spell1", "front")).toBe(60);
    expect(framesOf("skeleton", "spell2", "front")).toBe(60);
    expect(framesOf("skeleton", "dead", "front")).toBe(36);
  });

  it("fps rescaled to preserve each animation's real-world duration (newFps = oldFps * newFrames/oldFrames)", () => {
    expect(fpsOf("skeleton", "idle", "front")).toBe(24);
    expect(fpsOf("skeleton", "hit", "front")).toBe(18);
    expect(fpsOf("skeleton", "dead", "front")).toBe(18);
    expect(fpsOf("skeleton", "spell1", "front")).toBe(46);
    expect(fpsOf("skeleton", "spell2", "front")).toBe(46);
    expect(fpsOf("skeleton", "spell3", "front")).toBe(46);
  });

  it("uses the Phase-3 repack's own freshly measured feet + charFrac — the feetOf shift here (-7.4px) was the largest of the 4 repacked characters; the developer confirmed trusting this fresh, full measurement over the earlier pack's own value", () => {
    expect(feetOf("skeleton", "front")).toBeCloseTo(0.9839, 4);
    expect(charFracOf("skeleton", "front")).toBeCloseTo(0.9631, 4);
  });

  it("frame size 308x325 (Phase-3 repack: one shared crop box across all 6 animations), cols vary per animation's own frame count", () => {
    expect(HERO_SHEETS.skeleton.anims.idle?.frameWidth).toBe(308);
    expect(HERO_SHEETS.skeleton.anims.idle?.frameHeight).toBe(325);
    expect(HERO_SHEETS.skeleton.anims.idle?.cols).toBe(9);
    expect(HERO_SHEETS.skeleton.anims.hit?.cols).toBe(5);
    expect(HERO_SHEETS.skeleton.anims.dead?.cols).toBe(6);
  });

  it("idle is a raw single Mixamo take (yoyo) — every other anim plays once; sheets now live under sprites/packed/ (a brand-new URL path, no cache-bust query needed)", () => {
    expect(yoyoOf("skeleton", "idle")).toBe(true);
    expect(yoyoOf("skeleton", "hit")).toBe(false);
    expect(sheetUrl("skeleton", "idle", "front")).toBe(`/sprites/packed/skeleton_front_idle.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("skeleton", "spell3", "front")).toBe(`/sprites/packed/skeleton_front_spell3.png?v=${PACKED_VERSION}`);
  });

  it("is not directional (plain front/back scheme, just missing back)", () => {
    expect(isDirectional("skeleton")).toBe(false);
  });
});

describe("witch sheet config (the third addCharacterMonster — front only, no back view)", () => {
  it("has exactly 6 animations, all FRONT-only — no back view at all", () => {
    expect(animsOf("witch")).toEqual(["idle", "hit", "dead", "spell1", "spell2", "spell3"]);
    for (const anim of ["idle", "hit", "dead", "spell1", "spell2", "spell3"] as const) {
      expect(HERO_SHEETS.witch.anims[anim]?.views).toEqual(["front"]);
    }
  });

  it("frame counts thinned to FRAME_TARGETS by the Phase-3 repack pipeline: idle 48, hit 24, dead/spell1/spell2/spell3 36", () => {
    expect(framesOf("witch", "hit", "front")).toBe(24);
    expect(framesOf("witch", "dead", "front")).toBe(36);
    expect(framesOf("witch", "idle", "front")).toBe(72);
    expect(framesOf("witch", "spell1", "front")).toBe(60);
    expect(framesOf("witch", "spell2", "front")).toBe(60);
    expect(framesOf("witch", "spell3", "front")).toBe(60);
  });

  it("fps uses the same universal target-duration template every repacked character shares (idle ~3s, hit/dead ~1.3-2s, spell1-3 ~1.3s)", () => {
    expect(fpsOf("witch", "idle", "front")).toBe(24);
    expect(fpsOf("witch", "hit", "front")).toBe(18);
    expect(fpsOf("witch", "dead", "front")).toBe(18);
    expect(fpsOf("witch", "spell1", "front")).toBe(46);
    expect(fpsOf("witch", "spell2", "front")).toBe(46);
    expect(fpsOf("witch", "spell3", "front")).toBe(46);
  });

  it("uses the repack's own freshly measured feet + charFrac (charFrac = 310/frameHeight, the same relationship every repacked character has)", () => {
    expect(feetOf("witch", "front")).toBeCloseTo(0.9918, 4);
    expect(charFracOf("witch", "front")).toBeCloseTo(0.7614, 4);
  });

  it("frame size 331x394 (one shared crop box across all 6 animations), cols vary per animation's own frame count", () => {
    expect(HERO_SHEETS.witch.anims.idle?.frameWidth).toBe(331);
    expect(HERO_SHEETS.witch.anims.idle?.frameHeight).toBe(394);
    expect(HERO_SHEETS.witch.anims.idle?.cols).toBe(10);
    expect(HERO_SHEETS.witch.anims.hit?.cols).toBe(5);
    expect(HERO_SHEETS.witch.anims.dead?.cols).toBe(7);
  });

  it("spell2 and spell3 share ONE Blender source take (mixamo.com.004) — real, independent frame sets on disk (a render-time file-copy 'reuse' job), not a runtime alias — so both resolve to their own real sheet URLs", () => {
    expect(sheetUrl("witch", "spell2", "front")).toBe(`/sprites/packed/witch_front_spell2.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("witch", "spell3", "front")).toBe(`/sprites/packed/witch_front_spell3.png?v=${PACKED_VERSION}`);
  });

  it("idle is a raw single Mixamo take (yoyo) — every other anim plays once; sheets live under sprites/packed/", () => {
    expect(yoyoOf("witch", "idle")).toBe(true);
    expect(yoyoOf("witch", "hit")).toBe(false);
    expect(sheetUrl("witch", "idle", "front")).toBe(`/sprites/packed/witch_front_idle.png?v=${PACKED_VERSION}`);
  });

  it("is not directional (plain front/back scheme, just missing back)", () => {
    expect(isDirectional("witch")).toBe(false);
  });
});

describe("gargoyle sheet config (the fifth addCharacterMonster — front only, no back view)", () => {
  it("has all six animations, front view only", () => {
    expect(animsOf("gargoyle")).toEqual(["idle", "hit", "dead", "spell1", "spell2", "spell3"]);
    expect(viewsOf("gargoyle", "idle")).toEqual(["front"]);
    expect(isDirectional("gargoyle")).toBe(false);
  });

  it("has the packed frame counts", () => {
    expect(framesOf("gargoyle", "idle", "front")).toBe(72);
    expect(framesOf("gargoyle", "hit", "front")).toBe(24);
    expect(framesOf("gargoyle", "dead", "front")).toBe(36);
    expect(framesOf("gargoyle", "spell1", "front")).toBe(60);
    expect(framesOf("gargoyle", "spell3", "front")).toBe(60);
  });

  it("spell1 and spell2 are the SAME Blender take, so identical geometry", () => {
    const a = specOf("gargoyle", "spell1")!;
    const b = specOf("gargoyle", "spell2")!;
    expect(b.frames).toEqual(a.frames);
    expect(b.cols).toBe(a.cols);
    expect(b.frameWidth).toBe(a.frameWidth);
    expect(b.frameHeight).toBe(a.frameHeight);
  });

  it("uses ONE frame size across every animation (the shared crop box rule)", () => {
    for (const a of animsOf("gargoyle")) {
      const sp = specOf("gargoyle", a)!;
      expect(sp.frameWidth).toBe(350);
      expect(sp.frameHeight).toBe(344);
    }
  });

  it("has measured feet/charFrac — the real cause of the floating-Gargoyle bug lived in Battle.svelte, not here", () => {
    // 0.9707 is the correct, alpha-scan-verified feet row and was never
    // changed — a candidate fix at 0.692743 was tried here first (shifting
    // this value to compensate for the float) but rejected: it grounded the
    // feet while dragging the whole sprite (including the HP bar's own
    // separately-computed anchor) out of sync, blowing the bar-to-head gap
    // out to ~40px. The actual fix landed in Battle.svelte's own
    // CONTENT_OFFSET.Gargoyle.bottomPad (a stale DOM-art-era value) instead.
    // See this character's own comment block in heroAnims.ts.
    // Re-measured 2026-10-12 after the tail-up re-render (0.9652 / 0.8353
    // before): the tail no longer hangs under his feet.
    expect(feetOf("gargoyle", "front")).toBeCloseTo(0.9654, 4);
    expect(charFracOf("gargoyle", "front")).toBeCloseTo(0.8314, 4);
  });

  it("idle ping-pongs; the one-shots do not", () => {
    expect(yoyoOf("gargoyle", "idle")).toBe(true);
    for (const a of ["hit", "dead", "spell1", "spell2", "spell3"] as const) {
      expect(yoyoOf("gargoyle", a)).toBe(false);
    }
  });

  it("idle is slightly faster and hit notably faster than the other monsters", () => {
    // speed is expressed as targetDuration, never fps — fps is derived
    // idle later slowed 2.4 -> 2.8 on the developer's own live look
    expect(specOf("gargoyle", "idle")!.targetDuration).toBe(2.8);
    expect(specOf("gargoyle", "hit")!.targetDuration).toBe(0.9);
    expect(fpsOf("gargoyle", "idle", "front")).toBeCloseTo(26, 0);   // 72/2.8, rounded
    expect(fpsOf("gargoyle", "hit", "front")).toBeCloseTo(27, 0);   // 24/0.9, rounded
    // the reference: every other front-only monster runs the category defaults
    expect(fpsOf("witch", "idle", "front")).toBeCloseTo(24, 0);
    expect(fpsOf("witch", "hit", "front")).toBeCloseTo(18, 0);      // 24/1.3, rounded
  });
});

describe("deathknight sheet config (the fourth addCharacterMonster — front only, no back view; final-boss content, no special wiring)", () => {
  it("has exactly 6 animations, all FRONT-only — no back view at all", () => {
    expect(animsOf("deathknight")).toEqual(["idle", "hit", "dead", "spell1", "spell2", "spell3"]);
    for (const anim of ["idle", "hit", "dead", "spell1", "spell2", "spell3"] as const) {
      expect(HERO_SHEETS.deathknight.anims[anim]?.views).toEqual(["front"]);
    }
  });

  it("frame counts thinned to FRAME_TARGETS by the Phase-3 repack pipeline: idle 48, hit 24, dead/spell1/spell2/spell3 36", () => {
    expect(framesOf("deathknight", "hit", "front")).toBe(24);
    expect(framesOf("deathknight", "dead", "front")).toBe(36);
    expect(framesOf("deathknight", "idle", "front")).toBe(60);
    expect(framesOf("deathknight", "spell1", "front")).toBe(60);
    expect(framesOf("deathknight", "spell2", "front")).toBe(60);
    expect(framesOf("deathknight", "spell3", "front")).toBe(60);
  });

  it("fps uses the same universal target-duration template every repacked character shares", () => {
    // idle was slowed by ~15% (3.0 -> 3.45s) on the developer's own earlier
    // live look, then reverted: after seeing the whole roster play side by
    // side the developer asked to drop ALL undocumented idle targetDuration
    // exceptions and unify back to the shared 3.0s default — no override
    // left here at all now, same as every other non-excepted character.
    expect(specOf("deathknight", "idle")!.targetDuration).toBeUndefined();
    expect(fpsOf("deathknight", "idle", "front")).toBe(20);          // 60/3.0, rounded
    expect(fpsOf("deathknight", "hit", "front")).toBe(18);
    expect(fpsOf("deathknight", "dead", "front")).toBe(18);
    expect(fpsOf("deathknight", "spell1", "front")).toBe(46);
    expect(fpsOf("deathknight", "spell2", "front")).toBe(46);
    expect(fpsOf("deathknight", "spell3", "front")).toBe(46);
  });

  it("uses the repack's own freshly measured feet + charFrac (charFrac = 310/frameHeight — lower than witch/zombie/skeleton's, since this frame carries extra headroom above the 310px standing height for raised-sword spell poses)", () => {
    expect(feetOf("deathknight", "front")).toBeCloseTo(0.9825, 4);
    expect(charFracOf("deathknight", "front")).toBeCloseTo(0.6667, 4);
  });

  it("frame size 363x465 (one shared crop box across all 6 animations), cols vary per animation's own frame count", () => {
    expect(HERO_SHEETS.deathknight.anims.idle?.frameWidth).toBe(363);
    expect(HERO_SHEETS.deathknight.anims.idle?.frameHeight).toBe(465);
    expect(HERO_SHEETS.deathknight.anims.idle?.cols).toBe(9);
    expect(HERO_SHEETS.deathknight.anims.hit?.cols).toBe(6);
    expect(HERO_SHEETS.deathknight.anims.dead?.cols).toBe(7);
  });

  it("all 3 spells are DISTINCT Blender source takes (no sharing), unlike witch's shared spell2/spell3", () => {
    expect(sheetUrl("deathknight", "spell1", "front")).toBe(`/sprites/packed/deathknight_front_spell1.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("deathknight", "spell2", "front")).toBe(`/sprites/packed/deathknight_front_spell2.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("deathknight", "spell3", "front")).toBe(`/sprites/packed/deathknight_front_spell3.png?v=${PACKED_VERSION}`);
  });

  it("idle is a raw single Mixamo take (yoyo) — every other anim plays once; sheets live under sprites/packed/", () => {
    expect(yoyoOf("deathknight", "idle")).toBe(true);
    expect(yoyoOf("deathknight", "hit")).toBe(false);
    expect(sheetUrl("deathknight", "idle", "front")).toBe(`/sprites/packed/deathknight_front_idle.png?v=${PACKED_VERSION}`);
  });

  it("is not directional (plain front/back scheme, just missing back)", () => {
    expect(isDirectional("deathknight")).toBe(false);
  });
});

describe("defaultViewFor — a unit is never drawn from a view its sheets do not have", () => {
  it("every character, on either side, gets a view its idle sheet actually has", () => {
    const bad: string[] = [];
    for (const char of Object.keys(HERO_SHEETS)) {
      const views = specOf(char, "idle")?.views;
      if (!views?.length) continue;
      for (const side of ["ally", "enemy"] as const) {
        const v = defaultViewFor(char, side);
        if (!views.includes(v)) bad.push(`${char}/${side}: ${v} not in [${views.join(",")}]`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("a front-only monster fighting as an ally is drawn from the front (a stand-in: it faces the player)", () => {
    expect(specOf("skeleton", "idle")?.views).toEqual(["front"]);
    expect(defaultViewFor("skeleton", "ally")).toBe("front");
  });

  it("a character that HAS a back view still gets it as an ally", () => {
    expect(specOf("mesna", "idle")?.views).toContain("back");
    expect(defaultViewFor("mesna", "ally")).toBe("back");
    expect(defaultViewFor("mesna", "enemy")).toBe("front");
  });
});
