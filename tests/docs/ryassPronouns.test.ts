/**
 * RYASS IS A MAN: "he", "his", "him" - never "she" or "her".
 *
 * The variant rows called Ryass "he" while the fixture, the spell looks, the
 * effects and three test names once called him "her", sometimes both in one
 * comment block, so the repo could not say which was right. This keeps it to
 * one.
 *
 * WHAT IS SCANNED. Every source, test and tool file in src, web/src, tests
 * and tools.
 *
 * WHO A PRONOUN IS ABOUT. Text is cut into paragraphs (at blank lines) and
 * sentences. A "she/her/hers/herself" is about the characters named before it
 * in its own sentence; with none there, about those of the nearest earlier
 * sentence of the paragraph that names any. It fails only when every one of
 * them is Ryass: "lena and ryass ... Hers is", or a list of the reference team
 * followed by someone else's "her", cannot be told apart and must not fail the
 * build for another character. A character is any id or
 * name in the hero registry (bases, variants, monsters) plus the retired
 * roster; Ryass is `ryass` and every one of his eight variants, read from
 * ELEMENTAL_VARIANTS, so a ninth row is covered without an edit here.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { ELEMENTAL_VARIANTS } from "../../src/game/variants";

const REPO = resolve(__dirname, "..", "..");
const ROOTS = ["src", "web/src", "tests", "tools"];
const EXTENSIONS = /\.(ts|js|mjs|cjs|svelte|py|json)$/;
const SKIP_DIRS = new Set(["node_modules", "dist", "out"]);
/** This file quotes the mistake on purpose, to prove the scan catches it. */
const SELF = "tests/docs/ryassPronouns.test.ts";

/** Ryass and his variants, ids and names, lower case. */
export function ryassFamily(): Set<string> {
  const out = new Set(["ryass"]);
  for (const v of ELEMENTAL_VARIANTS) {
    if (v.base !== "ryass") continue;
    out.add(v.id.toLowerCase());
    out.add(v.name.toLowerCase());
  }
  return out;
}

/**
 * Every character name a pronoun could belong to. Class words (a retired hero's
 * id was `mage`, `cleric`, ...) are left out: "Ryass, the mage, ... his" must
 * still read as Ryass.
 */
function characterNames(): Set<string> {
  const generic = new Set(["mage", "cleric", "rogue", "knight", "hunter", "warrior"]);
  const out = new Set<string>();
  for (const [id, t] of Object.entries(DEFAULT_CONFIG.heroes)) {
    out.add(id.toLowerCase());
    for (const word of t.name.toLowerCase().split(/\s+/)) out.add(word);
  }
  // The retired roster and the parked placeholders.
  for (const n of ["aqua", "zephyr", "cinder", "thorus", "goblin", "orc", "shaman", "ogre", "ceina", "grov", "magmar"]) {
    out.add(n);
  }
  for (const g of generic) out.delete(g);
  // Multi-word monster names split above; "bone", "grave", "golem", "digger"
  // as plain words are not names.
  for (const w of ["bone", "golem", "grave", "digger"]) out.delete(w);
  return out;
}

const PRONOUN = /\b(she|her|hers|herself)\b/gi;
const QUOTES = /["'`“”‘’]/;
const WORD = /[A-Za-z]+/g;

/** The character named by each word of `text`, in order, with its offset. */
function namesIn(text: string, names: Set<string>): { name: string; at: number }[] {
  const out: { name: string; at: number }[] = [];
  for (const m of text.matchAll(WORD)) {
    const w = m[0].toLowerCase();
    if (names.has(w)) out.push({ name: w, at: m.index! });
  }
  return out;
}

export type Finding = { line: number; text: string };

/** A line of prose inside code: a comment, or a doc comment's body. */
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|#|<!--)/;
/**
 * A line that starts an item of its own, after any comment marker: a bullet,
 * a table row, a numbered item, or a key column ("pinch   Ryass 3 ...").
 */
const ITEM_LINE = /^\s*(?:(?:\/\/|\/\*|\*|#)\s*)?(?:[-*•|]\s|\d+[.)]\s|\(?\w+\s{2,}\S)/;

/**
 * Every "she/her" in `source` that belongs to Ryass (see the header). In code
 * (`prose` false) a line that is not a comment is a sentence of its own: code
 * has no full stops, and without this a comment would share a "sentence" with
 * every name in the code above it. In both, an item of a list or a table
 * starts a new sentence, for the same reason.
 */
export function ryassShePronouns(source: string, family: Set<string>, names: Set<string>, prose = true): Finding[] {
  const all = new Set([...names, ...family]);
  const findings: Finding[] = [];
  const lines = source.split(/\r?\n/);
  // Paragraphs: runs of non-blank lines, with each line's starting offset.
  let para: { text: string; starts: number[]; first: number; cuts: number[] } | null = null;
  const flush = () => {
    if (!para) return;
    const { text, starts, first, cuts } = para;
    // Sentences end at . ! ? followed by white space (so `ryass.frost-spark`
    // is one word, not two sentences), and around every code line.
    const bounds = new Set<number>([0, ...cuts]);
    for (const m of text.matchAll(/[.!?]["')\]]*\s+/g)) bounds.add(m.index! + m[0].length);
    bounds.add(text.length);
    const sorted = [...bounds].sort((a, b) => a - b);
    const sentences = sorted.slice(0, -1).map((s, i) => ({ s, e: sorted[i + 1]!, names: namesIn(text.slice(s, sorted[i + 1]!), all) }));
    for (const p of text.matchAll(PRONOUN)) {
      const at = p.index!;
      // A pronoun in quotes is mentioned, not used: 'said "her"', `"she"/"her"`.
      if (QUOTES.test(text[at - 1] ?? "") && QUOTES.test(text[at + p[0].length] ?? "")) continue;
      const si = sentences.findIndex((x) => at >= x.s && at < x.e);
      const own = sentences[si]!;
      // The characters this pronoun could be about: those named before it in
      // its own sentence, or else those of the nearest earlier sentence that
      // names any. It counts only when every one of them is Ryass.
      let named = own.names.filter((n) => own.s + n.at < at);
      for (let k = si - 1; k >= 0 && named.length === 0; k--) named = sentences[k]!.names;
      if (named.length === 0 || !named.every((n) => family.has(n.name))) continue;
      let li = 0;
      while (li + 1 < starts.length && starts[li + 1]! <= at) li++;
      const line = first + li + 1;
      if (findings.at(-1)?.line !== line) findings.push({ line, text: lines[first + li]!.trim() });
    }
    para = null;
  };
  lines.forEach((line, i) => {
    if (!line.trim()) return flush();
    if (!para) para = { text: "", starts: [], first: i, cuts: [] };
    para.starts.push(para.text.length);
    const code = !prose && !COMMENT_LINE.test(line);
    if (code || ITEM_LINE.test(line)) para.cuts.push(para.text.length);
    para.text += line + "\n";
    if (code) para.cuts.push(para.text.length);
  });
  flush();
  return findings;
}

function filesUnder(rel: string): string[] {
  const out: string[] = [];
  const walk = (abs: string) => {
    for (const name of readdirSync(abs)) {
      if (SKIP_DIRS.has(name)) continue;
      const p = join(abs, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (EXTENSIONS.test(name)) out.push(relative(REPO, p).replace(/\\/g, "/"));
    }
  };
  walk(resolve(REPO, rel));
  return out;
}

describe("Ryass is a man", () => {
  const family = ryassFamily();
  const names = characterNames();
  const scan = (src: string, prose = true) => ryassShePronouns(src, family, names, prose);

  it("knows Ryass's whole family, so the scan is not checking nothing", () => {
    expect(family.has("ryass")).toBe(true);
    // ryass and his eight, each by id and by name.
    expect(ELEMENTAL_VARIANTS.filter((v) => v.base === "ryass")).toHaveLength(8);
    expect(family.has("emryass") && family.has("firys") && family.has("darys")).toBe(true);
  });

  it("catches a 'her' about Ryass, in his own sentence and in the next one", () => {
    expect(scan("Ryass 3's waves are drawn from her cast.")).toHaveLength(1);
    expect(scan("// RYASS 3, BY HIS HANDS: the waves.\n// as shares of her take.")).toHaveLength(1);
    expect(scan("Darys keeps her staff.")).toHaveLength(1);
    expect(scan('  id: "ryass.glacial-burst",\n  // her hands come in', false)).toHaveLength(1);
  });

  it("in code, a comment is not one sentence with the code above it", () => {
    // Read as prose, the witch in the code line shares the comment's sentence
    // and makes it ambiguous; read as code, the comment stands alone.
    const src = '  const kit = WITCH;\n  // Ryass 3: the waves were drawn from her cast';
    expect(scan(src, true)).toEqual([]);
    expect(scan(src, false)).toHaveLength(1);
  });

  it("an item of a list is a sentence of its own", () => {
    const list = " *   line    Grayet 1: a beam of his element\n *   pinch   Ryass 3: two waves drawn from her cast";
    expect(scan(list, false)).toHaveLength(1);
    expect(scan("- Lena keeps her book\n- Ryass keeps her staff")).toHaveLength(1);
  });

  it("leaves other characters' pronouns alone", () => {
    expect(scan("Ryass casts. Lena keeps her book.")).toEqual([]);
    expect(scan("lena 10.9 against 20-42 for hers, ryass 8.6 against 15-30.")).toEqual([]);
    expect(scan("LENA AND RYASS HAVE NO FLOOR OVERRIDE. Hers is the sat window.")).toEqual([]);
    expect(scan("Ryass's row.\n\nHer hair is grey.")).toEqual([]);
    expect(scan("Ryass 3 by his hands, from his cast.")).toEqual([]);
    expect(scan("closed to her: the starters (dagerna/lena/flena/ryass), no tier lists her.")).toEqual([]);
    // a quoted pronoun is a mention of the word, not a use of it
    expect(scan('Ryass is a man. The spell work said "her".')).toEqual([]);
  });

  it("no code, test or tool calls Ryass 'she' or 'her'", () => {
    const hits: string[] = [];
    for (const root of ROOTS) {
      for (const file of filesUnder(root)) {
        if (file === SELF) continue;
        for (const f of scan(readFileSync(resolve(REPO, file), "utf8"), false)) hits.push(`${file}:${f.line}: ${f.text}`);
      }
    }
    expect(hits, "Ryass is a man: write he/his/him").toEqual([]);
  });
});
