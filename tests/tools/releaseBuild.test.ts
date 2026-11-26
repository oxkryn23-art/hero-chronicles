/**
 * tools/release_build/check.mjs runs the web build the Dockerfile runs - read out of the Dockerfile, never copied -
 * and then checks the output. The build itself takes ~30 s and is run by hand; this proves the command it would run
 * comes from the Dockerfile and web/package.json, and that its checks catch what they are there for.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error - plain .mjs tool, no types
import * as check from "../../tools/release_build/check.mjs";

const { dockerBuildScript, packageScript, serverLikeEnv, verifyDist } = check as {
  dockerBuildScript(s: string): string;
  packageScript(pkg: string, name: string): string;
  serverLikeEnv(e: Record<string, string>): Record<string, string>;
  verifyDist(dir: string): string[];
};

const REPO = resolve(__dirname, "..", "..");
const root = mkdtempSync(join(tmpdir(), "hc-release-check-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the command is the Dockerfile's", () => {
  it("reads the script name from the Dockerfile, and that script from web/package.json builds in release mode", () => {
    const name = dockerBuildScript(readFileSync(join(REPO, "Dockerfile"), "utf8"));
    expect(name).toBe("build:release");
    expect(packageScript(readFileSync(join(REPO, "web", "package.json"), "utf8"), name)).toMatch(/vite build --mode release/);
  });

  it("follows the Dockerfile when it changes - a name only that file could have given", () => {
    expect(dockerBuildScript("FROM x\nRUN npm --prefix web run build:zz-only-here\n")).toBe("build:zz-only-here");
  });

  it("refuses a Dockerfile with no web build, or two", () => {
    expect(() => dockerBuildScript("RUN npm ci\n")).toThrow(/found 0/);
    expect(() => dockerBuildScript("RUN npm --prefix web run a\nRUN npm --prefix web run b\n")).toThrow(/found 2/);
  });

  it("refuses a package script that is not a release build", () => {
    expect(() => packageScript(JSON.stringify({ scripts: { "build:release": "vite build" } }), "build:release")).toThrow(/not a --mode release/);
    expect(() => packageScript(JSON.stringify({ scripts: {} }), "build:release")).toThrow(/no script/);
  });

  it("drops the caller's VITE_* and NODE_ENV, keeps the rest", () => {
    expect(serverLikeEnv({ PATH: "p", NODE_ENV: "development", VITE_API: "x", vite_lower: "y", HOME: "h" })).toEqual({ PATH: "p", HOME: "h" });
  });
});

describe("the output checks", () => {
  it("passes a dist with index.html and real files", () => {
    const d = join(root, "ok");
    mkdirSync(join(d, "assets"), { recursive: true });
    writeFileSync(join(d, "index.html"), "<!doctype html>");
    writeFileSync(join(d, "assets", "a.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(verifyDist(d)).toEqual([]);
  });

  it("names a missing index.html and an LFS pointer where a picture should be", () => {
    const d = join(root, "bad");
    mkdirSync(join(d, "img"), { recursive: true });
    writeFileSync(join(d, "img", "x.png"), "version https://git-lfs.github.com/spec/v1\noid sha256:00\nsize 12\n");
    const p = verifyDist(d);
    expect(p[0]).toBe("index.html missing");
    expect(p[1]).toMatch(/^1 LFS pointer stub\(s\), the first: .*x\.png$/);
  });
});
