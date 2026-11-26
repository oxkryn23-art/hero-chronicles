# Architecture

Hero Chronicles is three parts in one TypeScript repository: a deterministic
combat engine, a game server around it, and a browser client that renders what
the server resolved.

```
web/ (Svelte 5 + Phaser 3)  --HTTP/JSON-->  src/server (Hono)  -->  src/game  -->  src/engine
                                                  |
                                                  v
                                        snapshot persistence (DATA_DIR)
```

## Combat engine (`src/engine`)

Combat is a pure function:

`(teams + gear + enemies + seed + decision-maker) -> battle log -> outcome`

- **Turn order** is an ATB gauge: every tick each living unit's gauge grows by
  its speed; the first to reach 1000 acts and keeps the overflow, so small
  speed advantages accumulate. The engine jumps straight to the next actor
  instead of looping tick by tick (`atb.ts`).
- **Cooldowns** count the caster's own turns, so faster heroes cycle skills
  faster.
- **Damage** is integer math: `raw = ATK × mult / 100`, mitigated by
  `DEF_CONST / (DEF_CONST + DEF)`, then a crit multiplier; crit is the only
  random roll on damage (`damage.ts`, `hits.ts`). Multi-hit skills split their
  total over the hits.
- **Elements**: a six-element ring (fire > ice > wind > earth > lightning >
  water > fire) plus light and dark against each other; ±30 % damage, and each
  element has its own default debuff (`elementEffects.ts`).
- **Effects**: heal, ATK/DEF/SPD up and down, damage over time, stun, revive.
  A debuff lands on `clamp(base + ACC − RES, 15, 100)` %; boss waves halve it.
- **Determinism**: a seeded sfc32 PRNG lives inside the battle state, consumed
  in a fixed order; no `Math.random`, no clock. The same input and seed give a
  byte-identical log, which is what makes replays and audits possible.
- **Decision-makers**: the player (manual), or an AI policy (`policy.ts`) for
  auto play, quick play, bots and the PvP turn timer.

## Game server (`src/game`, `src/server`)

- **Server-authoritative.** Every battle, roll, reward, timer and price is
  decided on the server; the client sends intents (a skill and a target, an
  item id and a request id), never results or prices.
- **Idempotency.** Every action that grants or spends carries a request id, so
  a retried request applies once (`GameService.applyOnce`, `spend.ts`). Shop
  spends run synchronously from the account read to its save, so two requests
  cannot spend the same Gold.
- **Seeds** are HMAC-SHA512 of a server-only salt (`SEED_SALT`) and the
  action's parts (`seed.ts`), so a seed the client sees reveals nothing about
  the next one.
- **Game services**: runs and loot (`run.ts`, `loot.ts`), summons with pity
  (`summon.ts`), gear and upgrades (`gear.ts`, `upgrade.ts`), quests
  (`quest.ts`), the tutorial (`service.ts`, `config.ts` `tutorial`), guilds and
  wars (`guild.ts`), friends, chat and DMs, reports and moderation.
- **PvP**: casual matches against an AI mirror (`pvp-casual.ts`); live ranked
  matches with a pick phase, turn timers, reconnect and a queue bot
  (`pvp-live.ts`, a polling state machine); a time-limited event with drawn
  teams (`trial.ts`). A reward gate refuses wins that were not real fights or
  came from linked accounts (`pvpRewardGate.ts`), and `abuse.ts` keeps hashed
  address/device traces for an admin review queue.
- **HTTP layer** (`src/server/index.ts`): sessions in an `x-session` header,
  per-route rate limits, body limits, strict security headers (CSP
  `script-src 'self'`), fixed error texts with an error id instead of internal
  messages, crash reports.
- **Persistence**: every store serializes into one JSON file per store under
  `DATA_DIR/state-stores/`, flushed every few seconds with dirty flags and an
  audit pass; rotating gzipped backups (`backup.ts`, `docs/RESTORE.md`).
  Replays live in per-account files.

## Web client (`web/`)

- **Svelte 5** for every screen (village, heroes and equipment, summon, shop,
  quests, guild, friends, ranking, Arena, settings) and **Phaser 3** for the
  battle scene, the summon ritual and the animated village.
- The battle scene plays the server's battle log: sprite sheets per hero and
  direction, hit timing measured per animation, VFX, damage numbers and HP
  bars that follow the log, never their own math.
- **Sprite Lab** (dev build only) edits battle scenes — enemy placement, map,
  camera framing per wave — previews them at several viewport sizes and
  publishes them to the server; the release carries them in
  `content/officialScenes.json`.
- Assets are loaded as lossless WebP with content hashes from the packed-sheet
  manifest, so a repack busts the cache.

## Asset pipeline (`tools/`)

- `tools/blender/`: headless Blender scripts that render rigged characters and
  their animations into frame sequences with a fixed camera and ground-contact
  correction, and bake head avatars.
- `tools/repack_sheets.py`, `tools/sprite_webp/`: pack frames into sheets and
  masks, write the lossless WebP copies and verify them pixel by pixel.
- `tools/bake_variants/`: bake the per-element colour variants of every hero.

## Testing

- `npm test`: the engine, the game services and the HTTP routes (Vitest, Node),
  including race tests through the real routes and determinism checks.
- `npm --prefix web test`: the client (Vitest + jsdom): layouts, locks, shop,
  battle HUD, the boot screen.
- `node tools/tutorial_walk/walk.cjs --stack`: new guests walk the whole
  tutorial in headless Chrome against a throwaway server.
- `node tools/release_build/check.mjs`: the production build as the Dockerfile
  runs it, plus checks on its output.
