/**
 * The Equipment screen and the server agree on what a hero can wear, asked
 * of the server's own `equipGear` rather than of a copy of its rules.
 *
 * Found 2026-10-12: Flena (hunter, level 20) could not put on an epic
 * Bloodband (ring, required level 20). Embersna was wearing it, the server
 * refused that with GEAR_EQUIPPED_ELSEWHERE, and the screen - which listed
 * the piece and lit Equip - could only say "Could not equip this item". Over
 * the live accounts that was 1113 hero/piece pairs in every slot and class.
 * The server now moves a piece off the hero wearing it; here every slot,
 * every class and a piece worn by another hero go through both sides.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../../../src/game/config";
import { equipGear, grantGear, sellGear, GEAR_SLOTS } from "../../../../src/game/gear";
import type { Account, HeroClass } from "../../../../src/game/types";
import { equipRefusal, offersSell } from "./equipFit";
import { buildGear, buildHeroes } from "./heroEntries";
import { gearForSelector } from "./shared.js";

const C = DEFAULT_CONFIG;
const CLASSES: HeroClass[] = ["warrior", "mage", "hunter", "cleric"];
/** One template of each class, and one without a class (a monster). */
const heroIds = [
  ...CLASSES.map((c) => Object.values(C.heroes).find((t) => t.class === c)!.id),
  Object.values(C.heroes).find((t) => !t.class)!.id,
];

function serverCode(account: Account, instanceId: string, gearId: string): string | null {
  try {
    equipGear(structuredClone(account), instanceId, gearId, C);
    return null;
  } catch (err) {
    return (err as { code: string }).code;
  }
}

describe("what the Equipment screen offers is what the server equips", () => {
  it("covers a class template for every class and a classless one", () => {
    expect(heroIds.every(Boolean)).toBe(true);
    expect(new Set(heroIds).size).toBe(heroIds.length);
  });

  for (const wornElsewhere of [false, true]) {
    it(`every slot, class and level${wornElsewhere ? ", the piece worn by another hero" : ""}`, () => {
      let checked = 0;
      for (const heroId of heroIds) {
        for (const slot of GEAR_SLOTS) {
          for (const gearClass of CLASSES) {
            for (const requiredLevel of [20, 21]) {
              const account = createAccount("agree", 0, C, [
                { instanceId: "h-1", heroId, level: 20, xp: 0, unlockedSpells: 1 },
                { instanceId: "h-2", heroId, level: 99, xp: 0, unlockedSpells: 1 },
              ]);
              const [hero, other] = account.heroes;
              const g = grantGear(account, {
                slot, rarity: "epic", class: gearClass, requiredLevel, itemId: "ring-all-3",
                substats: [{ stat: "hp", percent: false, value: 1 }],
              }, C);
              // the other hero takes it with the server's own call, so it is worn
              // only where the server agrees it can be
              if (wornElsewhere && serverCode(account, other!.instanceId, g.id) === null) {
                equipGear(account, other!.instanceId, g.id, C);
              }
              const server = serverCode(account, hero!.instanceId, g.id);
              const heroClass = C.heroes[heroId]!.class ?? null;
              const label = `${heroId} ${slot} ${gearClass} lv${requiredLevel}`;
              // Equip lit exactly when the server equips
              expect(equipRefusal(g, { level: hero!.level, heroClass }) === null, label).toBe(server === null);
              // listed exactly when nothing but the level stands in the way
              expect(gearForSelector([g], slot, heroClass).length === 1, label)
                .toBe(server === null || server === "GEAR_LEVEL_TOO_LOW");
              // SELL offered exactly when the server sells it (the panel reads the
              // heroes the screen builds from the account)
              const view = { ...account, heroes: account.heroes.map((h) => ({ ...h, class: C.heroes[h.heroId]!.class ?? null })) };
              const heroes = buildHeroes(view as never, buildGear(view as never));
              let sold = true;
              try { sellGear(structuredClone(account), g.id, C); } catch { sold = false; }
              expect(offersSell({ id: g.id, sellPrice: 1 }, heroes), label).toBe(sold);
              checked++;
            }
          }
        }
      }
      expect(checked).toBe(heroIds.length * GEAR_SLOTS.length * CLASSES.length * 2);
    });
  }
});
