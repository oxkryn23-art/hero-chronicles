/**
 * content/roster.csv AND content/README.md ARE GENERATED, AND THIS SAYS SO
 * OUT LOUD WHEN THEY DRIFT.
 *
 * Nothing in the game reads either file — `scripts/roster-table.ts` writes
 * them out of the real modules and the designer reads them. That is exactly
 * why they rot: a change to the roster, to SUMMONABLE, to a `blocked` field or
 * to a dungeon's wave table moves what the sheet SHOULD say, and nothing
 * anywhere notices that it still says the old thing. It had drifted for six
 * days and across three separate pieces of work before anyone looked: five
 * variants still marked BLOCKED after they shipped, six characters missing
 * altogether, and five monsters fielded in a dungeon the sheet had never heard
 * of.
 *
 * So the check is the obvious one: run the generator and compare. It is a
 * freshness test, not a content test — it asserts nothing about what the sheet
 * says, only that it says what the generator would write today. That keeps it
 * from becoming a second copy of the roster needing its own maintenance.
 *
 * ONE SUBPROCESS, because the generator is a script with a top-level side
 * effect: importing it WRITES both files. `--stdout-all` prints the CSV, a NUL
 * byte and the README instead, so one run covers both and nothing is written.
 * Measured at 0.23-0.25 s through this path - node plus tsx's own entry. Going
 * through `npx` instead costs 1.33 s, almost all of it npx's own startup,
 * which is the other reason not to shell out to it.
 */
import { describe, expect, it, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "scripts", "roster-table.ts");
const HOW = "npx tsx scripts/roster-table.ts";

/**
 * LINE ENDINGS ARE NORMALISED ON BOTH SIDES, and this is the whole reason the
 * comparison is not a plain `toBe`.
 *
 * The generator writes "\n". Git on Windows converts to CRLF on checkout
 * (`git diff` says so on every touch of this file: "LF will be replaced by
 * CRLF"), so the copy ON DISK after a fresh clone holds "\r\n" while the
 * generator's output in memory holds "\n". Comparing those raw fails on
 * Windows for a reason that has nothing to do with the roster being stale —
 * which would make this test noise, and a noisy test gets deleted.
 *
 * So both sides are normalised, and the test then means "the same lines",
 * which is the fact worth asserting. The byte-order mark is deliberately NOT
 * stripped: the generator emits it on purpose (Excel needs it beside the
 * `sep=,` line), so it is content and a missing one should fail.
 */
const lines = (s: string) => s.replace(/\r\n/g, "\n");

let freshCsv = "";
let freshReadme = "";

beforeAll(() => {
  // node + tsx's own entry, never `npx`: on Windows `npx` is a .cmd and
  // execFileSync cannot run it without a shell, and a shell here would be one
  // more thing to get wrong on one platform.
  const out = execFileSync(
    process.execPath,
    [join(ROOT, "node_modules", "tsx", "dist", "cli.mjs"), SCRIPT, "--stdout-all"],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const cut = out.indexOf("\0");
  expect(cut, "--stdout-all must separate the two files with a NUL").toBeGreaterThan(0);
  freshCsv = out.slice(0, cut);
  freshReadme = out.slice(cut + 1);
}, 120_000);

/** The first place the two differ, as a line number and both texts — because
 *  "a 41-row CSV differs" is not something anyone can act on. */
function firstDifference(stored: string, fresh: string): string {
  const a = lines(stored).split("\n");
  const b = lines(fresh).split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    return `line ${i + 1}:\n  stored:    ${a[i] ?? "(end of file)"}\n  generated: ${b[i] ?? "(end of file)"}`;
  }
  return "no line differs — the files differ only in line endings, which lines() should have normalised";
}

const stale = (name: string, stored: string, fresh: string) =>
  `${name} is STALE — it does not match what scripts/roster-table.ts writes today.\n`
  + `Regenerate it and commit the result:\n\n    ${HOW}\n\n`
  + `Do NOT edit it by hand; it is generated and the next run would overwrite the edit.\n`
  + `First difference — ${firstDifference(stored, fresh)}`;

describe("the generated roster sheet is up to date", () => {
  it("content/roster.csv matches the generator", () => {
    const stored = readFileSync(join(ROOT, "content", "roster.csv"), "utf8");
    expect(lines(stored), stale("content/roster.csv", stored, freshCsv)).toBe(lines(freshCsv));
  });

  it("content/README.md matches the generator", () => {
    // Written by the same run and just as easy to forget: it describes the
    // columns, so a new column silently gains no description.
    const stored = readFileSync(join(ROOT, "content", "README.md"), "utf8");
    expect(lines(stored), stale("content/README.md", stored, freshReadme)).toBe(lines(freshReadme));
  });

  it("really did run the generator, rather than comparing nothing to nothing", () => {
    // The failure this guards: a spawn that produced an empty string would
    // make both tests above pass against empty files, or fail for a reason
    // that reads like staleness. Cheap, and it is the premise everything here
    // rests on.
    expect(freshCsv.length, "the generator produced no CSV").toBeGreaterThan(1000);
    expect(freshReadme.length, "the generator produced no README").toBeGreaterThan(200);
    expect(freshCsv.startsWith("﻿"), "the CSV keeps its byte-order mark").toBe(true);
    expect(freshCsv).toContain("sep=,");
  });

  it("normalising line endings does not hide a real difference", () => {
    // Inverse of what `lines()` is for. It must collapse CRLF and NOTHING
    // else: a test that normalised too much would pass on a genuinely stale
    // file. So: the same text with different endings is equal, and text that
    // differs by one character is not.
    expect(lines("a\r\nb")).toBe(lines("a\nb"));
    expect(lines("a\r\nb")).not.toBe(lines("a\nc"));
    // and a stray lone \r is left alone — it is not a line ending git makes
    expect(lines("a\rb")).toBe("a\rb");
  });
});
