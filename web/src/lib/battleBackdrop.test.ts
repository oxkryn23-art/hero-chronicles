/**
 * THE MAP A BATTLE IS FOUGHT ON, when nothing is published for it.
 *
 * Three ways this goes wrong quietly, which is why each has a test rather than
 * a comment:
 *   - an empty pool draws no background at all and reports nothing;
 *   - a url that names a file which is not there is answered by a dev server
 *     with 200 and the page's own HTML, so the "image" loads and is a 2x2
 *     placeholder;
 *   - picking with Math.random() looks fine until a battle re-renders and the
 *     ground changes underneath the fighters.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sourceFiles } from "./test/sourceFiles";
import index from "../../public/bg/official/index.json";
import {
  OFFICIAL_BACKDROPS, BATTLE_BACKDROPS, backdropFor, firstBackdrop, hashKey, encodeBackdropPath, pickerBackdrops,
} from "./battleBackdrop";

// From the working directory, not import.meta.url: vitest does not hand this
// file a file:// URL (the same note phaserRendering.test.ts carries).
const PUBLIC = resolve(process.cwd(), "public");

describe("the fallback pool", () => {
  it("is not empty", () => {
    // Every assertion below is vacuous over an empty list, and an empty pool is
    // itself the bug: the battle would draw no background and say nothing.
    expect(OFFICIAL_BACKDROPS.length).toBeGreaterThan(0);
  });

  it("names a real file for every entry", () => {
    const missing: string[] = [];
    for (const b of OFFICIAL_BACKDROPS) {
      // the url is an encoded, root-relative path; decode it back to a name
      const rel = decodeURIComponent(b.url).replace(/^\//, "");
      if (!existsSync(join(PUBLIC, rel))) missing.push(b.url);
    }
    expect(missing).toEqual([]);
  });

  it("has no unencoded space in any url", () => {
    // Both copiers that fill this folder put the file's own name into the url
    // verbatim, so the next map dropped there may carry one.
    const bad = OFFICIAL_BACKDROPS.filter((b) => /\s/.test(b.url)).map((b) => b.url);
    expect(bad).toEqual([]);
  });

  it("encodes a path and leaves its separators alone", () => {
    expect(encodeBackdropPath("/bg/official/my map.jpg")).toBe("/bg/official/my%20map.jpg");
    expect(encodeBackdropPath("/bg/official/plain.jpg")).toBe("/bg/official/plain.jpg");
    // encodeURIComponent would have eaten the slashes; this must not
    expect(encodeBackdropPath("/bg/official/a b.jpg").startsWith("/bg/official/")).toBe(true);
  });

  it("answers with the first map when nothing is keyed on", () => {
    expect(firstBackdrop()).toBe(BATTLE_BACKDROPS[0]!.url);
  });
});

describe("which map a battle gets", () => {
  it("is the same every time for the same battle", () => {
    // What Math.random() would break: a battle re-renders constantly.
    const id = "battle-7c9650cd5a15";
    const first = backdropFor(id);
    for (let i = 0; i < 50; i++) expect(backdropFor(id)).toBe(first);
  });

  it("is one of the pool's own urls", () => {
    const urls = new Set(BATTLE_BACKDROPS.map((b) => b.url));
    for (let i = 0; i < 200; i++) {
      expect(urls.has(backdropFor(`battle-${i}`)!), `battle-${i}`).toBe(true);
    }
  });

  it("is not the same map for every battle", () => {
    // A hash that collapses - or an index that ignores its key - would pass
    // every check above and still put every fight on one map.
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) seen.add(backdropFor(`battle-${i}`)!);
    expect(seen.size).toBeGreaterThan(1);
    // and it should reach all of them, over enough battles
    expect(seen.size).toBe(BATTLE_BACKDROPS.length);
  });

  it("falls back to the first map with no id at all", () => {
    expect(backdropFor(null)).toBe(BATTLE_BACKDROPS[0]!.url);
    expect(backdropFor(undefined)).toBe(BATTLE_BACKDROPS[0]!.url);
  });

  it("hashes stably and spreads", () => {
    expect(hashKey("abc")).toBe(hashKey("abc"));
    expect(hashKey("abc")).not.toBe(hashKey("abd"));
    expect(hashKey("")).toBe(2166136261);
  });
});

describe("the parked maps are named nowhere the code can reach", () => {
  // git mv put five files in web/_legacy_prerepack/bg/. A leftover reference to
  // one of them is a 200 + HTML from the dev server and a 2x2 chequer in the
  // scene, which this client has already shipped once.
  const PARKED = ["/dungeons/graveyard-1.jpg", "/dungeons/graveyard-2.jpg",
    "/dungeons/graveyard-3.jpg", "/dungeons3d/graveyard-3d.jpg", "/bg/flat-gray.png"];

  it("no source file mentions one", () => {
    const hits: string[] = [];
    for (const { name, text } of sourceFiles(resolve(process.cwd(), "src"))) {
      // tests are skipped: the list of parked names has to be written down
      // somewhere, and this file is where.
      if (/\.test\.ts$/.test(name)) continue;
      for (const parked of PARKED) {
        if (text.includes(parked)) hits.push(`${name}: ${parked}`);
      }
      // the templated form the battle used to build
      if (/dungeons\/graveyard-\$\{/.test(text)) hits.push(`${name}: templated graveyard path`);
    }
    expect(hits).toEqual([]);
  });
});

describe("the draft maps are pickable, not fought on (the developer, 2026-10-09)", () => {
  // read off the raw index file: the flag is the index's, not a list kept here
  const raw = index as { url: string; pool?: boolean; folder?: boolean }[];
  // a map synced in from the developer's folder comes in out of the pool too; it is not one of the drafts
  const drafts = raw.filter((e) => e.pool === false && e.folder !== true).map((e) => encodeBackdropPath(e.url));

  it("every map is offered to a tool that picks one, the drafts with them", () => {
    expect(drafts.length).toBeGreaterThan(0);
    const listed = new Set(OFFICIAL_BACKDROPS.map((b) => b.url));
    for (const d of drafts) expect(listed.has(d), d).toBe(true);
    expect(OFFICIAL_BACKDROPS.length).toBe(raw.length);
  });

  it("no battle lands on a draft: the pool is the developer's own maps only", () => {
    expect(BATTLE_BACKDROPS.map((b) => b.url)).toEqual(raw.filter((e) => e.pool !== false).map((e) => encodeBackdropPath(e.url)));
    expect(BATTLE_BACKDROPS.every((b) => b.url.startsWith("/bg/official/map_"))).toBe(true);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) seen.add(backdropFor(`battle-${i}`)!);
    for (const d of drafts) expect(seen.has(d), d).toBe(false);
    expect(firstBackdrop()).toBe(BATTLE_BACKDROPS[0]!.url);
  });
});

describe("Sprite Lab's picker is the developer's folder only (2026-10-12)", () => {
  it("leaves out every map that says picker: false, and nothing else", () => {
    const list = [
      { label: "Old", url: "/bg/official/old.jpg", picker: false },
      { label: "New", url: "/bg/official/New map (1).jpg", pool: false, folder: true },
    ];
    expect(pickerBackdrops(list)).toEqual([{ label: "New", url: "/bg/official/New%20map%20(1).jpg" }]);
  });

  it("encodes a raw url once and an encoded one not again, so the live and the built-in list agree", () => {
    const rawUrl = "/bg/official/a b.jpg";
    expect(pickerBackdrops([{ label: "x", url: rawUrl }])).toEqual(pickerBackdrops([{ label: "x", url: encodeBackdropPath(rawUrl) }]));
  });

  it("takes no map that was there before out of the battles", () => {
    // every map listed before the folder moved is out of the picker - and the battle pool is still the four
    // filtered on the raw index: OFFICIAL_BACKDROPS drops "folder", so filtering it
    // kept every folder map and failed as soon as one was committed
    expect(pickerBackdrops((index as { url: string; picker?: boolean; folder?: boolean }[]).filter((b) => !b.folder))).toEqual([]);
    expect(BATTLE_BACKDROPS.length).toBe(4);
  });
});
