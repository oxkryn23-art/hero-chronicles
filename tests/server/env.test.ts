/**
 * The dependency-free `.env` loader: parses KEY=VALUE (skipping comments/blanks,
 * stripping quotes, keeping `=` in values) and applies WITHOUT overriding vars
 * that are already set (real env always wins).
 */

import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv, applyEnv, loadEnvFile } from "../../src/server/env";

describe("parseEnv", () => {
  it("parses keys, skips comments/blanks, strips quotes, keeps '=' in values", () => {
    const parsed = parseEnv(
      [
        "# a comment",
        "",
        "API_TOKEN=123:abc",
        'BOT_USERNAME="heroes_bot"',
        "  DEV_TOOLS = 1 ",
        "URL=https://x.y/z?a=b&c=d",
        "noequalsline",
      ].join("\n"),
    );
    expect(parsed).toEqual({
      API_TOKEN: "123:abc",
      BOT_USERNAME: "heroes_bot",
      DEV_TOOLS: "1",
      URL: "https://x.y/z?a=b&c=d",
    });
  });
});

describe("applyEnv", () => {
  it("sets new keys but NEVER overrides an already-set var", () => {
    const target: NodeJS.ProcessEnv = { EXISTING: "real" };
    applyEnv({ EXISTING: "from-file", FRESH: "from-file" }, target);
    expect(target.EXISTING).toBe("real"); // real env wins
    expect(target.FRESH).toBe("from-file");
  });
});

describe("loadEnvFile", () => {
  const withEnvFile = (body: string, run: (dir: string, file: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "dotenv-"));
    const file = join(dir, ".env");
    writeFileSync(file, body);
    try { run(dir, file); } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it("loads the file into the env it is given", () => {
    withEnvFile("DEV_TOOLS=1\n", (_dir, file) => {
      const env: NodeJS.ProcessEnv = {};
      loadEnvFile(file, env);
      expect(env.DEV_TOOLS).toBe("1");
    });
  });

  it("loads nothing when SKIP_DOTENV=1", () => {
    withEnvFile("DEV_TOOLS=1\n", (_dir, file) => {
      const env: NodeJS.ProcessEnv = { SKIP_DOTENV: "1" };
      loadEnvFile(file, env);
      expect(env.DEV_TOOLS).toBeUndefined();
    });
  });

  // The test run itself: a developer's .env in the working directory, loaded
  // the way world.ts loads it, must not reach process.env.
  it("never reaches a test - the run sets SKIP_DOTENV (vitest.config.ts)", () => {
    withEnvFile("DOTENV_LEAK_PROBE=from-file\n", (dir) => {
      const cwd = process.cwd();
      process.chdir(dir);
      try { loadEnvFile(); } finally { process.chdir(cwd); }
      expect(process.env.DOTENV_LEAK_PROBE).toBeUndefined();
    });
  });
});
