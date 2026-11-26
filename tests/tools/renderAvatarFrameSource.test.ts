/**
 * `--frame-source`: WHICH PAIR the overlay's and the retouch's frame check is
 * measured against.
 *
 * WHY IT EXISTS. The check compares the mask just rendered with the mask the
 * hand-drawn layer was drawn over, found by convention as
 * mask_edits/<id>_source/mask.png. ryass's trial angles (2026-09-29) are drawn
 * over pairs in mask_edits/ryass_source_yaw/, at a camera that is not his
 * <id>_source's, so the only way through was `--mask-edit-tolerance 0` - the
 * check switched OFF rather than pointed at the right frame.
 *
 * WHAT THIS GUARDS. It runs inside Blender, which `npm test` does not; it was
 * verified there (absent: dagerna's overlay and retouch report the same offsets
 * against the same pair as before; given: ryass +15 passes at 0,0 against its
 * own pair and STOPS against +25's, and a folder with no mask.png stops before
 * anything renders). This keeps the shape that made that true.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(process.cwd(), "tools/blender/render_avatar.py"), "utf8");

describe("render_avatar.py --frame-source", () => {
  it("is absent unless given, and absent is the old convention, name for name", () => {
    expect(SRC).toMatch(/FRAME_SOURCE = opt\("--frame-source", ""\)/);
    // the default path and the label every message printed before
    expect(SRC).toMatch(/p = os\.path\.join\(os\.path\.dirname\(os\.path\.abspath\(__file__\)\), "mask_edits", f"\{hero\}_source", "mask\.png"\)\s*\n\s*return p, f"mask_edits\/\{hero\}_source\/mask\.png"/);
  });

  it("is used by BOTH frame checks - the mask overlay's and the colour retouch's", () => {
    expect(SRC.match(/frame_source_mask\(_hero\)/g) ?? []).toHaveLength(2);
    expect(SRC).toMatch(/_source_mask, _source_label = frame_source_mask\(_hero\)/);
    expect(SRC).toMatch(/_src, _src_label = frame_source_mask\(_hero\)/);
    // and no check builds the old path on its own any more
    expect(SRC).not.toMatch(/"mask_edits", f"\{_hero\}_source", "mask\.png"/);
  });

  it("stops at once when a named folder holds no mask.png", () => {
    // Named outright, a missing pair is a mistake. Only the CONVENTION may be
    // absent (an unpainted character), and that case is untouched.
    expect(SRC).toMatch(/if FRAME_SOURCE and not os\.path\.exists\(os\.path\.join\(os\.path\.abspath\(FRAME_SOURCE\), "mask\.png"\)\):\s*\n\s*raise SystemExit/);
  });

  it("is recorded in the report", () => {
    expect(SRC).toMatch(/"frame_source": FRAME_SOURCE or None/);
  });
});
