# The bake: every hero's pictures as files

The game paints no hero picture at run time. Every hero with a head avatar, and
every one of its elemental variants, has its pictures baked into
`web/public/heroes/baked/` (Git LFS), and every screen loads those files
(`web/src/lib/bakedArt.ts`):

| path | what it is | where it shows |
|---|---|---|
| `avatars/<id>/<kind>.png` | the head avatar: aura, band, lightning, recoloured head, frame cut, dim; one file per kind in `AVATAR_KINDS`, painted at that size | Heroes and Equipment bars, Collection, Sacrifice, team select, chest, summon x10 grid |
| `bodies/<id>.png` | the full body in the hero's own colours | the Heroes and Equipment panels |
| `platforms/<id>.png` | the body with the platform's glow baked in | the summon platform |
| `monsters/<id>/<kind>.png` | a monster's head avatar: thin crimson smoke, the head in its battle colour; one file per kind in `MONSTER_KINDS` | team select's enemy and boss squares, Adventure's stage rows, Drop Info |

A variant's files are its own. Nothing falls back to its base's head or front:
a missing file is an error in the console and a tile that stays on its loading
spinner.

## When to run it

After any change to a variant row, a mask, a head or front render, or the
painter's code. `web/src/lib/bakedArt.test.ts` fails until it is run, and names
the files that are out of date.

    npm run bake:variants              # repaint what is missing or stale
    npm run bake:variants -- --check   # list what is stale, paint nothing
    npm run bake:variants -- --all     # repaint everything (~25 min)

It needs Node 24 and an installed Chrome (the headless helper is
`tools/cdp/cdp.cjs`; set `CHROME` if it is not in the default place). It starts
its own Vite (port 5191) and its own headless Chrome, paints through the game's
own painter (`web/src/lib/bake/paintArt.ts`, which nothing in the game imports),
writes the files, `manifest.json` and `web/src/lib/bakedRev.ts` (the `?v=` on
every baked url), and stops both. It never touches the dev ports 5173 or 8787.

## What "stale" means

`fingerprint.ts` hashes everything a file's pixels depend on: the hero's row in
`src/game/variants.ts` and the ramp `rampFor` makes of it, the avatar's look
(eyes, hair tips, ombre, glasses), the aura palette, the bytes of every image
read (head, mask, front, front mask, frame slot), and the painter's code
(`PAINTER_SOURCES`) with comments and blank space removed. `manifest.json`
records the hash each file was painted from and the file's own sha256; the test
recomputes both.

## Repaints that are only noise are not written

Painting is not bit-for-bit repeatable: painted twice from the same inputs, a
handful of framed tiles come out a few pixels apart, each off by 1 to 5.
`bake.ts` therefore compares each fresh paint with the file it would replace
(`noise.ts`): if at most 16 pixels differ, none by more than 8 in any channel,
the old file stays and only its fingerprint in `manifest.json` is renewed.
Anything larger is written. `tests/tools/bakeNoise.test.ts` holds the limits.

The avatar encode follows the run-time path (the canvas attached to the page,
settled, then `toBlob`), because a detached canvas differs by 1 on a few edge
pixels of the framed and dimmed tiles.

## The monsters

Monster head avatars are baked by the monster painter
(`web/src/lib/monsterAvatarAura.ts`, through `paintMonster` in
`bake/paintArt.ts`). A monster has its own sizes (`MONSTER_KINDS` in
`bakedArt.ts`: 176 for the team select's enemy squares, 435 for its boss square,
48 for Adventure's rows and Drop Info) and no body or platform. Its fingerprint
is its `BASE_RAMPS` row, the head render's bytes and the painter's code (the
heroes' sources plus `MONSTER_PAINTER_SOURCES`).

## Adding a size

A screen that draws an avatar at a size not in `AVATAR_KINDS` gets an error and
a spinner. Add the kind to `AVATAR_KINDS` (`web/src/lib/bakedArt.ts`), name the
screen's constant in `bakedArt.test.ts`, and run the bake.
