# content/roster.csv

A spreadsheet of every character's qualitative settings, one row each,
generated from the game's own configuration (`src/game/config.ts`,
`src/fixtures/heroes.ts`, the dungeon and tower tables, the attack kinds and
the packed sprite manifest). It is a review sheet for design work: fill it in,
then apply the changes to the configuration. It is not read by the game.

Regenerate with `npx tsx scripts/roster-table.ts`. That overwrites the file,
so copy any edits out first. `tests/tools/roster-table-fresh.test.ts` fails
when the file no longer matches the configuration.

## Filling it in

| what you put in a cell | what it means |
|---|---|
| a value | change it to this |
| nothing (leave it empty) | leave it as it is |
| a single `-` | clear the value (drop the class, take it out of the summon pool) |

`id` is the key that identifies the character. Never edit it.

## Columns

Editable: `name`, `type`, `element`, `rarity`, `class_or_role`,
`attack_kind`, `skill1_name`, `skill1_target`, `skill2_name`,
`skill2_target`, `skill3_name`, `skill3_target`.

`rarity` decides two things at once: how the character scales (base stats and
per-level growth) and, for anyone summonable, which summon tier a scroll pulls
them from.

Context only: `status`, `used_as_enemy_in`, `boss_in`, `summonable`.
These come from the dungeon and tower wave tables and the summon pool, where
each entry also carries a level and a stage index that a flat sheet cannot
express, so they are changed in the configuration itself.

- `summonable` (yes/no): can a scroll return this character at all. It is a
  membership decision (`SUMMONABLE` in `config.ts`), not a tier: a monster
  is never summonable however rare it is, and being classless does not exclude
  anyone.
- `status`: what is incomplete about a character (no hero template, no class,
  a missing sprite sheet, fewer than three skills, shared sprites).

## Writing a skill: `Name - tag`

A tag after a dash in the skill name says what the target column should be:

| you write | means | skillN_target |
|---|---|---|
| `Fireball` | single-target damage | enemy-single |
| `Fireball - aoe` | hits every enemy | all-enemies |
| `Hex - debuff` | weakens one enemy | enemy-single |
| `Hex - debuff aoe` | weakens every enemy | all-enemies |
| `Warcry - buff` | strengthens the caster | self |
| `Warcry - buff team` | strengthens every ally | all-allies |
| `Mend - heal` | heals one ally | ally-single |
| `Mend - heal team` | heals every ally | all-allies |

The tag is not part of the stored name (`Fireball - aoe` is the skill
`Fireball`). A tag that disagrees with a filled-in `skillN_target` needs a
decision, not a guess.

## Allowed values

| column | values |
|---|---|
| `type` | hero \| monster |
| `element` | dark \| earth \| fire \| ice \| light \| lightning \| water \| wind |
| `rarity` | common \| epic \| legendary \| mythical \| rare |
| `class_or_role` | cleric \| hunter \| mage \| warrior |
| `attack_kind` | melee \| ranged |
| `skillN_target` | all-allies \| all-enemies \| enemy-single \| self |

A value outside these lists is not a valid setting. A new element, for example,
is a relationship in the combat matrix, a medallion and an `ELEMENT_GLOW`
entry, not a word in a cell.

## No numbers

Stats, damage multipliers, cooldowns, growth and drop rates are tuned by
measuring against the real engine (`tests/balance.test.ts`,
`tests/difficulty.test.ts`), so they are not in the sheet.

## Opening it

The file starts with a `sep=,` line and a UTF-8 byte-order mark, so a
double-click in Excel gives a proper grid with the right characters whatever
the machine's list separator is. Save back as **CSV UTF-8**.
