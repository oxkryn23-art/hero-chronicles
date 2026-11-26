# Hero Chronicles — a turn-based 4v4 RPG in the browser

**[Play it in your browser](https://hero-chronicles.onrender.com/)** (a free Render instance: the first visit after a quiet spell takes about a minute to wake it up, and the game state resets now and then).

A browser monster-collector RPG with **server-authoritative, deterministic
turn-based combat**: summon heroes, gear them up, clear PvE regions, fight
other players in the Arena and run a guild. Built end-to-end in TypeScript —
a Node.js game server, a **Phaser 3 + Svelte 5** client, and an offline
**Blender pipeline** that turns rigged 3D characters into the game's 2D
sprite sheets.

![A battle](docs/screenshots/battle.jpg)

| | |
|---|---|
| ![Landing page](docs/screenshots/landing.jpg) | ![The village](docs/screenshots/village.jpg) |
| ![Team select](docs/screenshots/team-select.jpg) | ![Summon](docs/screenshots/summon.jpg) |
| ![World map](docs/screenshots/world-map.jpg) | ![Shop](docs/screenshots/shop.jpg) |

![Tutorial walk-through](docs/screenshots/tutorial.gif)

_Screenshots and the GIF were captured from the release build by the headless
tutorial walk (`tools/tutorial_walk/walk.cjs --shots`)._

## About the project

Hero Chronicles is a personal project built end to end: the game design, the
combat engine, the game server, the web client and the pipeline that turns 3D
characters into sprites. It is a complete, playable slice of a larger game —
the first chapter of the campaign, the Arena, guilds, the shop economy and a
guided onboarding — backed by more than 7,000 automated tests.

What it demonstrates:

- **Server-authoritative game logic** — every battle, roll, reward and price
  is decided on the server; the client only sends intents and renders results.
- **Deterministic simulation** — a seeded combat engine with integer math, so
  any fight can be replayed from its seed and action log.
- **Abuse-resistant multiplayer** — idempotent spends, rate limits, a PvP
  reward gate against win trading and linked-account detection.
- **A real content pipeline** — headless Blender renders, sheet packing,
  colour variants and pixel-level verification, all scripted.
- **Testing at every level** — unit, route, race and determinism tests, plus
  headless-browser walks through the whole onboarding.

## Features

- **Turn-based 4v4 combat** — an ATB turn order driven by speed, three skills
  per hero with cooldowns, buffs/debuffs/DoTs, shields, revives, crits and
  accuracy/resistance rolls, boss mechanics and a sudden-death rule in PvP.
  Manual play, auto play and instant "quick play" all run through the same
  engine.
- **Elements** — eight elements (fire, water, wind, earth, ice, lightning,
  light, dark) with advantage rules and per-element status effects; every
  hero base has elemental variants with their own look.
- **PvE regions** — a world map of islands; the first chapter (Nelychbo) has
  8 stages × 3 waves on normal and hard, a boss stage and a Tower. Battle
  scenes are authored in Sprite Lab and published as data
  (`content/officialScenes.json`).
- **PvP Arena** — casual matches against an AI mirror team and a live ranked
  queue (Elo, a pick phase, turn timers, reconnect, a queue bot), plus a
  time-limited event ladder with drawn teams. **Anti-abuse**: a server-side
  reward gate against win trading (minimum fight length, per-pair daily caps,
  linked-account detection via hashed addresses and device ids, quick-forfeit
  cooldowns) and an admin review queue.
- **Guilds** — create/join/request/invite flows, roles and permissions
  (leader, deputy, officers, members), guild wars with Elo and reward cooldowns.
- **Summoning** — scrolls and premium scrolls, rarity tiers, pity, a free
  roll on a timer — all rolled on the server.
- **Gear** — six slots, rarities, substats, enhancement and rarity upgrades,
  hero fusion and selling.
- **Quests** — daily, weekly and monthly objectives wired to real game events.
- **Tutorial** — a scripted onboarding that points at real UI targets and
  only advances on what the server has seen happen.
- **Social** — friends, direct messages, village chat with moderation,
  reports, notifications, leaderboards.
- **Economy** — Gold and Arena Points, all earned in-game; energy gates
  PvE and regenerates on the server's clock. Shop purchases go through one
  idempotent server-side path (never below zero, one spend per request id).
- **Sprite Lab** — an in-game scene editor (dev build) for placing enemies,
  maps and camera framing per wave, previewing them at different viewport
  sizes and publishing them to the server.
- **Blender sprite pipeline** — headless Blender scripts (`tools/blender/`)
  render rigged 3D characters with their animations into 2D sprite sheets
  with a fixed camera and ground-contact correction, bake head avatars and
  per-element colour variants, pack sheets and masks, and verify the result.

## Architecture

```mermaid
flowchart LR
  subgraph Client["Web client (web/) — Svelte 5 + Phaser 3"]
    UI["Svelte UI\nvillage, shop, guild, Arena, Sprite Lab"]
    Scene["Phaser battle scene\nsprite sheets, VFX, camera"]
  end
  subgraph Server["Game server (src/server) — Node + Hono"]
    API["REST API\nsessions, rate limits, CSP"]
    Game["Game domain (src/game)\naccounts, runs, loot, summon,\ngear, quests, guilds, PvP"]
    Store[("Snapshot persistence\nper-store JSON + backups")]
  end
  Engine["Combat engine (src/engine)\ndeterministic, seeded,\npolicy-driven"]

  UI -- "HTTP / JSON" --> API
  Scene -- "battle log, actions" --> API
  API --> Game
  Game --> Engine
  Game --> Store
```

**Combat is a pure server-side function:**
`(teams + gear + enemies + seed + decision-maker) → battle log → result + loot`.
The same function backs manual play (the player decides), auto play and
quick play (an AI policy decides) and every PvP mode. Every battle stores its
seed and action log, so any fight can be replayed and audited, and the client
only ever renders what the server resolved — time, RNG, energy regen and
rewards are never trusted from the client.

| Path | What |
|---|---|
| `src/engine/` | The combat engine: ATB turn order, damage, effects, elements, targeting, AI policy, sudden death |
| `src/game/` | Game rules and services: runs, loot, summon, gear, quests, tutorial, guilds, PvP (casual / ranked / event), anti-abuse |
| `src/server/` | Hono API, sessions, rate limiting, security headers, persistence and backups, admin router, crash reports |
| `web/src/` | The Svelte + Phaser client, including Sprite Lab |
| `content/` | Published battle scenes and the roster table |
| `tools/` | Blender sprite pipeline, sheet packing, WebP conversion, headless-Chrome checks (tutorial walk, dungeon walk, layout fit), simulations (progression, PvP pace) |
| `scripts/` | Admin CLI, backup and scene utilities |

## Tech stack

- **Language:** TypeScript end-to-end (strict), plus Python for the asset pipeline
- **Server:** Node.js 24, Hono, tsx
- **Client:** Svelte 5, Phaser 3, Vite 5, Three.js for a few shader effects
- **Tests:** Vitest (Node for the server, jsdom for the client)
- **Tooling:** Blender 5 (headless, Python), Pillow, headless Chrome via the DevTools protocol
- **Deployment:** a single Docker image (server + built client)

## Tests

- **Server, engine and tools:** `npm test` — 253 test files, 2,680 tests
- **Web client:** `npm --prefix web test` — 372 test files, 4,432 tests
- A few asset-pipeline checks (sheet hashes against their PNG sources, mask
  overlays, dev-only 3D models) need source files that are not shipped in this
  repository and skip themselves without them (5 root and 40 web tests).
- **Typecheck:** `npm run typecheck`
- **Release build check:** `node tools/release_build/check.mjs`
- **End-to-end tutorial walk** (headless Chrome, new guest accounts through
  the whole onboarding): `node tools/tutorial_walk/walk.cjs`

## Running it locally

Requirements: **Node.js 24**, **Git LFS** (the sprite sheets and large art
are stored with LFS).

```bash
git lfs install
git clone https://github.com/oxkryn23-art/hero-chronicles.git
cd hero-chronicles
npm ci && npm --prefix web ci
npm run dev
```

Open <http://localhost:5173>, press **PLAY** and pick a name: a guest account
is created and the tutorial starts. `npm run dev` runs the API on `:8787` and
the Vite dev server on `:5173` (which proxies `/api` to it). No environment
variables are needed for local play; see `.env.example` for the optional ones
(`DEV_TOOLS=1` enables Sprite Lab at `?spritelab=1` and developer shortcuts).

### Production build / Docker

```bash
docker build -t hero-chronicles .
docker run -p 8787:8787 -e SEED_SALT=<a long random string> -v hc-data:/data hero-chronicles
```

Without Docker: `npm --prefix web run build:release`, then
`NODE_ENV=production SEED_SALT=... npm run server:preview` serves the API and
the built client on `:8787`. The server keeps its state in `DATA_DIR`
(snapshot + rotating backups, see `docs/RESTORE.md`).

### Render (the public demo)

`render.yaml` is a Render Blueprint for the free plan: one Docker web service built
from the `Dockerfile`, with a generated `SEED_SALT`.
[Deploy it on Render](https://render.com/deploy?repo=https://github.com/oxkryn23-art/hero-chronicles).
The free service sleeps after 15 idle minutes and has no persistent disk, so the
state starts fresh after a sleep or a deploy. Auto-deploy is off because every
build clones the Git LFS sprites; deploy by hand from the Render dashboard.

## Docs

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — how the engine, the server and the client fit together
- [`docs/GAME-DESIGN.md`](docs/GAME-DESIGN.md) — combat, progression, economy, PvP and the tutorial
- [`docs/RESTORE.md`](docs/RESTORE.md) — restoring the game state from a backup
- [`tools/blender/README.md`](tools/blender/README.md) — the Blender sprite pipeline
- [`CREDITS.md`](CREDITS.md) — every music track and sound effect: what it was made from, source and licence

## License

- **Code** (everything except the files listed below): MIT — see [`LICENSE`](LICENSE).
- **Art, sprites, 3D-derived renders, UI graphics and other game assets**:
  all rights reserved, not licensed for reuse — see [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md).
- **Fonts** (Cinzel, Manrope): SIL Open Font License 1.1, licence texts in `web/public/fonts/`.
- **Music and sound effects**: third-party and unverified sources, listed file by file with
  their source and licence in [`CREDITS.md`](CREDITS.md); not covered by this repository's licences.
