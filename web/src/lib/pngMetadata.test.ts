/**
 * PNG text metadata out of a release build (web/pngMetadata.ts).
 *
 * The real proof is a release build: no PNG in web/dist names a local path.
 * These pin the parts a build cannot show: that only the text chunks go, that
 * every other chunk is kept byte for byte, and that the plugin acts only in
 * release mode.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { pngChunkTypes, stripPngTextIn, stripPngTextInRelease, withoutPngText } from "../../pngMetadata";

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  // the CRC is not checked by the stripper; a fixed value marks it as copied
  return Buffer.concat([head, data, Buffer.from([1, 2, 3, 4])]);
}

/** A 1x1 RGBA PNG with a path in a tEXt chunk before and an iTXt after the pixels. */
function pngWithText(): { png: Buffer; ihdr: Buffer; idat: Buffer; iend: Buffer } {
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(1, 0);
  ihdrData.writeUInt32BE(1, 4);
  ihdrData[8] = 8;
  ihdrData[9] = 6;
  const ihdr = chunk("IHDR", ihdrData);
  const idat = chunk("IDAT", deflateSync(Buffer.from([0, 200, 100, 50, 255])));
  const iend = chunk("IEND", Buffer.alloc(0));
  const text = chunk("tEXt", Buffer.from("File\0C:\\Users\\someone\\AppData\\Local\\Temp\\x.png", "latin1"));
  const itxt = chunk("iTXt", Buffer.from("Comment\0\0\0\0\0made on D:\\work", "latin1"));
  return { png: Buffer.concat([SIG, ihdr, text, idat, itxt, iend]), ihdr, idat, iend };
}

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "png-meta-"));
  dirs.push(d);
  return d;
}

describe("PNG text chunks out of a release build", () => {
  it("drops the text chunks and keeps every other chunk byte for byte", () => {
    const { png, ihdr, idat, iend } = pngWithText();
    const out = withoutPngText(png);
    expect(out.equals(Buffer.concat([SIG, ihdr, idat, iend]))).toBe(true);
    expect(out.toString("latin1")).not.toMatch(/Users|AppData|D:\\/);
  });

  it("reads the chunk types from the headers, and a PNG without text is left alone", () => {
    const dir = tempDir();
    const { png } = pngWithText();
    mkdirSync(join(dir, "a", "b"), { recursive: true });
    writeFileSync(join(dir, "a", "b", "leaky.png"), png);
    const clean = withoutPngText(png);
    writeFileSync(join(dir, "clean.png"), clean);
    writeFileSync(join(dir, "notes.txt"), "C:\\Users\\someone");

    expect(pngChunkTypes(join(dir, "a", "b", "leaky.png"))).toEqual(["IHDR", "tEXt", "IDAT", "iTXt", "IEND"]);
    const changed = stripPngTextIn(dir);
    expect(changed).toEqual([join(dir, "a", "b", "leaky.png")]);
    expect(pngChunkTypes(join(dir, "a", "b", "leaky.png"))).toEqual(["IHDR", "IDAT", "IEND"]);
    expect(readFileSync(join(dir, "a", "b", "leaky.png")).equals(clean)).toBe(true);
    // not a PNG: untouched
    expect(readFileSync(join(dir, "notes.txt"), "utf8")).toBe("C:\\Users\\someone");
  });

  it("acts in release mode only", () => {
    for (const [mode, expectText] of [["production", true], ["release", false]] as const) {
      const dir = tempDir();
      writeFileSync(join(dir, "x.png"), pngWithText().png);
      const plugin = stripPngTextInRelease();
      plugin.configResolved({ mode, root: dir, build: { outDir: "." } });
      plugin.closeBundle();
      expect(pngChunkTypes(resolve(dir, "x.png")).includes("tEXt")).toBe(expectText);
    }
  });
});
