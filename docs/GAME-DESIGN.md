# Game design

A turn-based 4v4 monster-collector RPG: summon heroes, gear them, clear PvE
regions, fight other players in the Arena and run a guild. Every number below
lives in `src/game/config.ts`.

## Combat

- Teams of four. Turn order by speed (an ATB gauge), cooldowns counted in the
  hero's own turns, three skills per hero (skill 2 at hero level 5, skill 3 at
  level 10, each unlocked for Gold).
- Eight elements with a ±30 % advantage ring, buffs and debuffs, damage over
  time, stuns, crits and an ACC/RES roll for every debuff. Boss waves resist
  debuffs.
- Three ways to play the same content: **manual** (pick a skill and a target
  each turn), **auto** (an AI policy plays it out, unlocked once for Gold) and
  **quick play** (an instant result for a dungeon cleared 5 times).
- PvP adds a sudden-death rule so a match always ends, and optional minigames
  between rounds that grant a side-wide blessing (off by default).

## PvE

- A world map of islands; the first chapter, **Nelychbo**, has 8 stages of
  three waves each, on normal and hard, ending in a boss stage. Other islands
  are marked "coming soon". A Tower adds generated floors.
- Every run costs **energy** (4 normal, 8 hard), which regenerates on the
  server's clock (one point every 20 minutes, a cap of 40 that grows with the
  player level).
- A won run pays Gold, player XP, hero XP and drops (scrolls, upgrade
  materials, gear). A lost fight still pays a share of the Gold and XP.

## Progression

- **Player level** (to 50) pays Gold and a scroll per level and gates content.
- **Hero level** is capped by the chapter the account has reached (20 in
  Nelychbo). Heroes can be fused or sold.
- **Gear**: six slots, five rarities, substats; enhancement and rarity upgrades
  in the village's Upgrade building.
- **Summoning**: basic and premium scrolls, a free roll every 12 hours, five
  rarities from common to mythical, and pity — the 30th scroll without a
  legendary is a guaranteed legendary.

## Economy

Gold is the one spendable currency; Arena Points buy Arena utility.

| Sink | Price (Gold) |
|---|---|
| Energy refill (+60 energy, up to 5 a day) | 4,000, +2,000 for each further buy in 24 h |
| Premium summon scroll | 4,000 |
| Autoplay unlock (permanent) | 40,000 |
| Daily Shop card (common–epic) | from the drop table of the matching level band |
| Daily Shop card, legendary / mythical | 4,400–7,200 / 10,400–15,600 |
| Daily Shop refresh (5 a day) | 1,000 |
| Guild creation | 2,000 |

| Source | Gold |
|---|---|
| PvE run (first region) | about 120–280 per win |
| Daily / weekly / monthly clear quest | 700 / 5,000 / 20,000 |
| Ranked PvP win | 100, at most 1,000 a day |
| Guild war win | 600 per member, once per 6 h per account |

A refill buys about as much play as it returns late in the game and less than
that early, and its price rises within a day, so energy is never a way to turn
Gold into more Gold.

## PvP

- **Casual**: against an AI copy of a team at three difficulties, for Gold and
  XP; costs energy.
- **Ranked**: a live queue with an Elo window that widens over time, a 15-second
  pick, turn timers (the AI takes a turn that runs out), reconnect, and a
  training bot for a player nobody pairs with. A win pays Elo, Arena Points and
  Gold.
- **Champion's Trial**: a time-limited event with drawn equal teams, its own
  ladder and an AI agent at three levels.
- **Anti-abuse**: a win pays only when it was a real fight (minimum turns,
  minimum fight time, both players moved), at most 5 paid wins between the
  same two accounts a day, nothing between accounts linked by address or
  device, and a cooldown after repeated quick forfeits. Suspicious patterns go
  to an admin review queue; nothing is banned automatically.

## Guilds

Create, join directly or by request and invitation, roles (leader, deputy,
officer, member) with permissions, a guild defense team and guild wars with
their own Elo and reward cooldowns.

## Tutorial

A scripted first hour of 37 steps that a new account walks once: the Shop's
free scrolls, a ×10 summon, picking a hero, the first fight in Nelychbo, the
chest, equipping a ring and unlocking a second skill. The server owns the step
counter, and the steps that matter advance only on what the server has seen
happen (a summon, a won fight), so a modified client cannot skip them.
