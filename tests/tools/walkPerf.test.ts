/**
 * The walk's smoothness record (`walk.cjs --perf`, perf.cjs): what the page
 * recorded, cut into the tutorial's steps. The recording needs a browser; how
 * it is read is checked here.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
type Seg = { step: string; worstFrame: number; over50: number; over100: number; longTasks100: number; requests: number; wireKB: number };
const perf = require("../../tools/tutorial_walk/perf.cjs") as {
  segments: (doc: unknown) => Seg[];
  duplicates: (doc: unknown) => string[];
  apiCalls: (doc: unknown) => string[];
  summarize: (docs: unknown[]) => { docs: Array<{ label: string; requests: number; fromCache: number; apiCalls: number }>; steps: Seg[] };
};
const { parseArgs } = require("../../tools/tutorial_walk/walk.cjs") as { parseArgs: (a: string[]) => { perf: string | null; profile: string | null } };

/** One document: steps marked at 1000 and 5000 ms. Resources: [url, wire bytes, body bytes, start, duration, kind]. */
const doc = {
  label: "tutorial", ready: 300, covers: [[10, "up"], [300, "gone"]], fcp: 50, nav: null,
  marks: [["app:ready", 300], ["step:intro", 1000], ["step:open-shop", 5000]],
  late: [[200, 400], [1200, 40], [5100, 120], [5300, 60]],
  long: [[150, 380], [5090, 110], [5290, 55]],
  res: [
    ["/assets/index.js", 400 * 1024, 1200 * 1024, 20, 100, "script"],
    ["/bg/village.jpg", 600 * 1024, 600 * 1024, 120, 50, "img"],
    ["/api/account", 9 * 1024, 9 * 1024, 1100, 5, "fetch"],
    ["/api/account", 9 * 1024, 9 * 1024, 1500, 5, "fetch"],
    ["/ui/shop.png", 100 * 1024, 100 * 1024, 5050, 10, "img"],
    ["/ui/shop.png", 100 * 1024, 100 * 1024, 5400, 10, "img"],
    ["/ui/glow.png", 0, 2048, 5500, 1, "img"],
  ],
};

describe("perf.cjs", () => {
  it("cuts the record at the step marks: frames, long tasks and bytes land in the step they happened in", () => {
    const s = perf.segments(doc);
    expect(s.map((x) => x.step)).toEqual(["load", "intro", "open-shop"]);
    expect(s[0]).toMatchObject({ worstFrame: 400, over50: 1, over100: 1, longTasks100: 1, requests: 2, wireKB: 1000 });
    expect(s[1]).toMatchObject({ worstFrame: 40, over50: 0, longTasks100: 0, requests: 2, wireKB: 18 });
    expect(s[2]).toMatchObject({ worstFrame: 120, over50: 2, over100: 1, longTasks100: 1, requests: 3, wireKB: 200 });
  });

  it("names a file fetched over the wire twice, never an API call or a cache hit", () => {
    expect(perf.duplicates(doc)).toEqual(["2x /ui/shop.png"]);
  });

  it("lists a document's API calls in the order they started, query left out - a route asked twice is seen", () => {
    const d = { ...doc, res: [...doc.res, ["/api/chat?channel=village&since=0", 1024, 1024, 1200, 5, "fetch"]] };
    expect(perf.apiCalls(d)).toEqual(["/api/account @1100", "/api/chat @1200", "/api/account @1500"]);
    expect((perf.summarize([d]).docs[0] as unknown as { api: string[] }).api).toEqual(perf.apiCalls(d));
  });

  it("counts a document's cache hits and API calls", () => {
    expect(perf.summarize([doc]).docs[0]).toMatchObject({ label: "tutorial", requests: 7, fromCache: 1, apiCalls: 2 });
  });

  it("--perf and --profile take their files", () => {
    expect(parseArgs(["--stack", "--perf", "p.json", "--profile", "c.cpuprofile"])).toMatchObject({ perf: "p.json", profile: "c.cpuprofile" });
    expect(parseArgs(["--stack"])).toMatchObject({ perf: null, profile: null });
  });
});
