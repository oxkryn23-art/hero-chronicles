/**
 * Generate `content/roster.csv` — one sheet of every character's
 * QUALITATIVE settings, pre-filled with what is configured today.
 *
 * Read from the real modules, never retyped: `DEFAULT_CONFIG.heroes` for the
 * registry, `config.summon.pool` for who is summonable, the dungeon/tower tables for
 * where a character is fielded as an enemy, `ATTACK_KIND_BY_ID` for melee vs
 * ranged, and the packed manifest for which sheets actually exist. A table
 * typed by hand would be wrong the day after it was written.
 *
 * NUMBERS ARE DELIBERATELY ABSENT. Stats, damage multipliers, cooldowns,
 * growthPct and drop rates are tuned by measurement against the real engine,
 * not chosen in a spreadsheet, so putting them here would invite exactly the
 * hand-tuning the balance work is meant to replace.
 *
 *     npx tsx scripts/roster-table.ts          # writes content/roster.csv
 *     npx tsx scripts/roster-table.ts --stdout # prints the CSV instead
 *     npx tsx scripts/roster-table.ts --stdout-all
 *         # prints the CSV, a NUL byte, then the README - what the freshness
 *         # test reads. One process rather than two, and NUL is the separator
 *         # because neither file can contain one.
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONFIG } from "../src/game/config";
import { ATTACK_KIND_BY_ID } from "../web/src/lib/attackKind";
import { artIdOf, isVariant } from "../web/src/lib/heroAnims";
import { VARIANT_BY_ID } from "../src/game/variants";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "content", "roster.csv");

const config = DEFAULT_CONFIG;
const heroes = config.heroes;

/**
 * Who a scroll can return. A membership set, not a tier: WHICH tier a hero is
 * pulled from is their own `rarity`, and `config.summon.pool` is now derived
 * from exactly that (see SUMMONABLE in config.ts). The sheet used to carry a
 * `summon_tier` column that was a second, hand-kept copy of the rarity column
 * beside it — one fact, two cells, free to disagree.
 */
const summonable = new Set(Object.values(config.summon.pool).flat() as string[]);

/** Where a character is fielded as an enemy, and where it is a boss. */
const enemyIn = new Map<string, Set<string>>();
const bossIn = new Map<string, Set<string>>();
const add = (m: Map<string, Set<string>>, id: string, where: string) => {
  if (!m.has(id)) m.set(id, new Set());
  m.get(id)!.add(where);
};
for (const [dungeonId, d] of Object.entries(config.dungeons)) {
  const def = d as { enemies?: Array<{ heroId: string }>; stages?: Array<Array<{ heroId: string }>> };
  for (const unit of def.enemies ?? []) add(enemyIn, unit.heroId, dungeonId);
  const stages = def.stages ?? [];
  stages.forEach((wave, i) => {
    for (const unit of wave) {
      add(enemyIn, unit.heroId, dungeonId);
      // A LAST stage of one unit is that dungeon's boss — the shape the
      // config's own "// boss" comments mark.
      if (wave.length === 1 && i === stages.length - 1 && stages.length > 1) {
        add(bossIn, unit.heroId, dungeonId);
      }
    }
  });
}
const tower = config.tower as { pool?: string[]; boss?: string } | undefined;
for (const id of tower?.pool ?? []) add(enemyIn, id, "tower");
if (tower?.boss) add(bossIn, tower.boss, "tower");

/*
 * There is no `starter` column any more.
 *
 * It used to answer "is this one of the four a new account gets", which was a
 * fact about a character while every account got the SAME four. Since
 * 2026-09-08 starters are summoned (`starterHeroes`, config.ts) — each account
 * rolls its own team at the classic-scroll odds — so no character is a starter
 * and the honest answer for every row would be "sometimes". A column whose
 * every cell says the same thing is worse than no column.
 */

/** Which packed sheets a character actually has, for the completeness column. */
const manifestPath = join(ROOT, "web", "public", "sprites", "packed", "manifest.json");
const manifest: Record<string, unknown> = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, "utf8"))
  : {};
function missingSheets(id: string): string[] {
  // An elemental variant draws another character's sheets (heroAnims.ts
  // `sheetsFrom`), so the manifest block to inspect is the SOURCE's. Reported
  // rather than silently resolved: sharing art is a real, visible fact about
  // the character and the developer is deciding whether it should stay.
  const art = artIdOf(id);
  const shared = isVariant(id) ? [`shares ${art}'s sprites (no art of its own)`] : [];
  const meta = manifest[`_meta_${art}`] as { views?: string[] } | undefined;
  if (!meta) return [...shared, "no packed sheets"];
  const want = ["idle", "hit", "dead", "spell1", "spell2", "spell3"];
  const missing: string[] = [];
  for (const anim of want) {
    const has = (meta.views ?? []).some((v) => manifest[`${art}_${v}_${anim}`] !== undefined);
    if (!has) missing.push(anim);
  }
  return [...shared, ...(missing.length ? [`no ${missing.join("/")} sheet`] : [])];
}

/** Everything the table knows about, config-side and art-side. */
const ids = new Set<string>([
  ...Object.keys(heroes),
  ...Object.keys(manifest)
    .filter((k) => k.startsWith("_meta_"))
    .map((k) => k.slice(6)),
]);

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const HEADER = [
  "id", "status",
  "name", "type", "element", "rarity", "class_or_role", "attack_kind",
  "skill1_name", "skill1_target", "skill2_name", "skill2_target", "skill3_name", "skill3_target",
  "used_as_enemy_in", "boss_in", "summonable",
];

/**
 * Heroes first, then monsters, with a gap between them. The sheet is read by a
 * person deciding things like "is every element covered" and "does the summon
 * pool look right", and those are questions about the PLAYABLE half; mixing
 * the two alphabetically meant scanning the `type` column to answer either.
 * The blank rows are skipped on import along with anything else empty.
 */
const ordered = [...ids].sort((a, b) => {
  const ta = heroes[a] && (heroes[a].class || summonable.has(a)) ? 0 : 1;
  const tb = heroes[b] && (heroes[b].class || summonable.has(b)) ? 0 : 1;
  return ta !== tb ? ta - tb : a.localeCompare(b);
});

const rows: string[][] = [];
let lastWasHero: boolean | undefined;
for (const id of ordered) {
  const isHero = !!(heroes[id] && (heroes[id].class || summonable.has(id)));
  if (lastWasHero === true && !isHero) {
    rows.push(HEADER.map(() => ""), HEADER.map(() => ""));
  }
  lastWasHero = isHero;
  const t = heroes[id];
  const notes: string[] = [];
  if (!t) notes.push("NO CONFIG - art only, not fieldable");
  // Summonable but classless: playable without gear eligibility. Real today
  // (the roster unification promoted these by adding them to the pool without
  // giving them a class), and easy to miss reading the registry alone.
  if (t && !t.class && summonable.has(id)) notes.push("in the summon pool but has no class (role only)");
  // A BLOCKED variant is out of the summon pool ON PURPOSE, so it reports its
  // own reason and suppresses the generic "has a class but is not summonable"
  // note — two lines saying the same thing, one of them wrongly implying a gap.
  const blocked = VARIANT_BY_ID[id]?.blocked;
  if (blocked) notes.push(`BLOCKED: ${blocked}`);
  else if (t && t.class && !summonable.has(id)) notes.push("has a class but is not summonable");
  if (t && t.skills.length < 3) notes.push(`only ${t.skills.length} skills`);
  notes.push(...missingSheets(id));

  const skills = t?.skills ?? [];
  const skill = (i: number) => skills[i]?.name ?? "";
  const target = (i: number) => (skills[i] as { targetType?: string } | undefined)?.targetType ?? "";

  rows.push([
    id,
    notes.join("; "),
    t?.name ?? "",
    t ? (t.class || summonable.has(id) ? "hero" : "monster") : "",
    t?.element ?? "",
    t?.rarity ?? "",
    t?.class ?? (t as { role?: string } | undefined)?.role ?? "",
    ATTACK_KIND_BY_ID[id] ?? "",
    skill(0), target(0), skill(1), target(1), skill(2), target(2),
    [...(enemyIn.get(id) ?? [])].sort().join(" "),
    [...(bossIn.get(id) ?? [])].sort().join(" "),
    t ? (summonable.has(id) ? "yes" : "no") : "",
  ]);
}

/**
 * The rules and the allowed values live in `content/README.md`, NOT on top of
 * the data. They used to be 27 `#` lines above the header row, which meant
 * opening the sheet showed a wall of prose before the first character, and in
 * a spreadsheet they are 27 junk rows. The sheet is for filling in; the prose
 * is for reading once.
 */
const enumValues = {
  element: [...new Set(Object.values(heroes).map((h) => h.element))].sort(),
  rarity: [...new Set(Object.values(heroes).map((h) => h.rarity))].sort(),
  classOrRole: [
    ...new Set(
      Object.values(heroes)
        .map((h) => h.class ?? (h as { role?: string }).role)
        .filter(Boolean),
    ),
  ].sort() as string[],
  target: [
    ...new Set(
      Object.values(heroes)
        .flatMap((h) => h.skills.map((s) => (s as { targetType?: string }).targetType))
        .filter(Boolean),
    ),
  ].sort() as string[],
};
const or = (xs: string[]) => xs.join(" \\| ");

const README = `# content/roster.csv

A spreadsheet of every character's qualitative settings, one row each,
generated from the game's own configuration (\`src/game/config.ts\`,
\`src/fixtures/heroes.ts\`, the dungeon and tower tables, the attack kinds and
the packed sprite manifest). It is a review sheet for design work: fill it in,
then apply the changes to the configuration. It is not read by the game.

Regenerate with \`npx tsx scripts/roster-table.ts\`. That overwrites the file,
so copy any edits out first. \`tests/tools/roster-table-fresh.test.ts\` fails
when the file no longer matches the configuration.

## Filling it in

| what you put in a cell | what it means |
|---|---|
| a value | change it to this |
| nothing (leave it empty) | leave it as it is |
| a single \`-\` | clear the value (drop the class, take it out of the summon pool) |

\`id\` is the key that identifies the character. Never edit it.

## Columns

Editable: \`name\`, \`type\`, \`element\`, \`rarity\`, \`class_or_role\`,
\`attack_kind\`, \`skill1_name\`, \`skill1_target\`, \`skill2_name\`,
\`skill2_target\`, \`skill3_name\`, \`skill3_target\`.

\`rarity\` decides two things at once: how the character scales (base stats and
per-level growth) and, for anyone summonable, which summon tier a scroll pulls
them from.

Context only: \`status\`, \`used_as_enemy_in\`, \`boss_in\`, \`summonable\`.
These come from the dungeon and tower wave tables and the summon pool, where
each entry also carries a level and a stage index that a flat sheet cannot
express, so they are changed in the configuration itself.

- \`summonable\` (yes/no): can a scroll return this character at all. It is a
  membership decision (\`SUMMONABLE\` in \`config.ts\`), not a tier: a monster
  is never summonable however rare it is, and being classless does not exclude
  anyone.
- \`status\`: what is incomplete about a character (no hero template, no class,
  a missing sprite sheet, fewer than three skills, shared sprites).

## Writing a skill: \`Name - tag\`

A tag after a dash in the skill name says what the target column should be:

| you write | means | skillN_target |
|---|---|---|
| \`Fireball\` | single-target damage | enemy-single |
| \`Fireball - aoe\` | hits every enemy | all-enemies |
| \`Hex - debuff\` | weakens one enemy | enemy-single |
| \`Hex - debuff aoe\` | weakens every enemy | all-enemies |
| \`Warcry - buff\` | strengthens the caster | self |
| \`Warcry - buff team\` | strengthens every ally | all-allies |
| \`Mend - heal\` | heals one ally | ally-single |
| \`Mend - heal team\` | heals every ally | all-allies |

The tag is not part of the stored name (\`Fireball - aoe\` is the skill
\`Fireball\`). A tag that disagrees with a filled-in \`skillN_target\` needs a
decision, not a guess.

## Allowed values

| column | values |
|---|---|
| \`type\` | ${or(["hero", "monster"])} |
| \`element\` | ${or(enumValues.element)} |
| \`rarity\` | ${or(enumValues.rarity)} |
| \`class_or_role\` | ${or(enumValues.classOrRole)} |
| \`attack_kind\` | ${or(["melee", "ranged"])} |
| \`skillN_target\` | ${or(enumValues.target)} |

A value outside these lists is not a valid setting. A new element, for example,
is a relationship in the combat matrix, a medallion and an \`ELEMENT_GLOW\`
entry, not a word in a cell.

## No numbers

Stats, damage multipliers, cooldowns, growth and drop rates are tuned by
measuring against the real engine (\`tests/balance.test.ts\`,
\`tests/difficulty.test.ts\`), so they are not in the sheet.

## Opening it

The file starts with a \`sep=,\` line and a UTF-8 byte-order mark, so a
double-click in Excel gives a proper grid with the right characters whatever
the machine's list separator is. Save back as **CSV UTF-8**.
`;

/**
 * The legend, as plain lines, rendered UNDER the data in the sheet itself.
 *
 * It lived only in content/README.md for one round, which meant leaving the
 * spreadsheet to find out what a column accepts. Above the data it was worse —
 * 27 rows of prose before the first character. Below it, the grid still opens
 * clean and the answers are a scroll away in the same file.
 *
 * Built from the same values the columns are filled from, so it cannot drift
 * out of step with what the importer will accept.
 */
const legendLines: string[] = [
  "LEGEND - how to fill this in",
  "",
  "Overwrite a cell. That is the whole workflow.",
  "  a value          change it to this",
  "  empty cell       leave it as it is",
  "  a single -       clear the value (drop the class, take it out of the summon pool)",
  "  id               the key that finds the character. Never edit it.",
  "",
  "COLUMNS YOU CAN CHANGE",
  "  name, type, element, rarity, class_or_role, attack_kind,",
  "  skill1_name, skill1_target, skill2_name, skill2_target, skill3_name, skill3_target",
  "  rarity is ONE value and decides two things: how the character scales, and",
  "  which summon tier a scroll pulls them from. There is no separate tier column.",
  "",
  "COLUMNS THAT ARE CONTEXT ONLY - shown to help you decide, ignored on import",
  "  status             what is incomplete about this character",
  "  used_as_enemy_in   which dungeons field it as an enemy",
  "  boss_in            where it is the boss",
  "  summonable         yes/no - can a scroll return them at all. NOT a tier;",
  "                     the tier is rarity. Decided in config.ts (SUMMONABLE),",
  "                     where the reason is written down.",
  "  (these live in the dungeon/tower wave tables and the new-account roster,",
  "   where each entry also carries a LEVEL and a stage index that a flat sheet",
  "   cannot express. Ask for a change there and it gets made properly.)",
  "",
  "WRITING A SKILL: put the kind after a dash in the NAME and the target fills itself",
  "  Fireball                  single-target damage      -> enemy-single",
  "  Fireball - aoe            hits every enemy          -> all-enemies",
  "  Hex - debuff              weakens one enemy         -> enemy-single",
  "  Hex - debuff aoe          weakens every enemy       -> all-enemies",
  "  Warcry - buff             strengthens the caster    -> self",
  "  Warcry - buff team        strengthens every ally    -> all-allies",
  "  Mend - heal               heals one ally            -> ally-single",
  "  Mend - heal team          heals every ally          -> all-allies",
  "  The tag is stripped before the name is stored: 'Fireball - aoe' saves 'Fireball'.",
  "  A tag that disagrees with an explicit skillN_target is a STOP, not a guess.",
  "  An unrecognised tag is a STOP too: '- nuke' does not quietly become 'aoe'.",
  "",
  "ALLOWED VALUES",
  `  type            ${["hero", "monster"].join(" | ")}`,
  `  element         ${enumValues.element.join(" | ")}`,
  `  rarity          ${enumValues.rarity.join(" | ")}`,
  `  class_or_role   ${enumValues.classOrRole.join(" | ")}`,
  `  attack_kind     ${["melee", "ranged"].join(" | ")}`,
  `  skillN_target   ${enumValues.target.join(" | ")}`,
  "  Anything outside these lists is a STOP on import, never a silently accepted",
  "  new value. A new element is a ring/pair relationship in the combat matrix, a",
  "  medallion and an ELEMENT_GLOW entry - not a word in a cell.",
  "",
  "NO NUMBERS, ON PURPOSE",
  "  Stats, damage, cooldowns, growth and drop rates are tuned by measuring against",
  "  the real engine. Typing them into a sheet is the thing that work replaces.",
  "",
  "Heroes are the first block, monsters the second, with a gap between them.",
  "Regenerate this file with: npx tsx scripts/roster-table.ts",
];

/**
 * `sep=,` is an Excel directive rather than data: it makes Excel split on
 * commas whatever the machine's list separator is. The BOM makes it read the
 * bytes as UTF-8 rather than ANSI. Everything else written here is ASCII, so
 * the file still survives a tool that strips the BOM.
 *
 * The legend goes in column A of its own rows, after two blank ones, each cell
 * quoted so a comma inside a sentence cannot split it across columns. Every
 * legend row starts with "#" so the importer skips it the same way it skips
 * the `sep=` line.
 */
const csv =
  "﻿" +
  "sep=,\n" +
  [
    HEADER.join(","),
    ...rows.map((r) => r.map(csvCell).join(",")),
    "",
    "",
    ...legendLines.map((l) => csvCell(`# ${l}`.trimEnd())),
  ].join("\n") +
  "\n";

if (process.argv.includes("--stdout-all")) {
  // Both files, for tests/tools/roster-table-fresh.test.ts. Separated by NUL:
  // the CSV is text and the README is Markdown, and neither can hold one.
  process.stdout.write(csv + " " + README);
} else if (process.argv.includes("--stdout")) {
  process.stdout.write(csv);
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, csv, "utf8");
  writeFileSync(join(dirname(OUT), "README.md"), README, "utf8");
  // `rows` includes the two blank separator rows between heroes and monsters.
  const characters = rows.filter((r) => r[0]).length;
  process.stdout.write(`wrote ${OUT} (${characters} characters) and its README\n`);
}
