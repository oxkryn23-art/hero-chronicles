/**
 * The region's box comes FROM pcMapRect: with that one function answering a rectangle nothing else
 * could produce, the box, the map behind it and the camera's target all follow it.
 */
import { describe, expect, it, vi } from "vitest";

const ODD = { left: 333, top: 111, width: 1001, height: 601 };
vi.mock("../pcLayout", async (real) => ({ ...(await real<typeof import("../pcLayout")>()), pcMapRect: () => ODD }));

const { isleBoxFrame, regionBox, regionFree } = await import("./isleFrame");

describe("from the map's own function", () => {
  it("the box is what pcMapRect says", () => {
    expect(regionBox(1920, 1080).rect).toBe(ODD);
  });
  it("the free space and the map's frame stand on it", () => {
    const f = regionFree(1920, 1080);
    expect(f.cx - f.w / 2).toBeCloseTo(ODD.left, 6);
    expect(f.cy).toBeCloseTo(ODD.top + ODD.height / 2, 6);
    const frame = isleBoxFrame(1920, 1080, 0.5);
    expect(frame.left + 0.5 * frame.mw).toBeCloseTo(f.cx, 6);
  });
});
