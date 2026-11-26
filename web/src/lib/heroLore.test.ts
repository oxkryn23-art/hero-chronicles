/**
 * The INFO tab's placeholder story and role line (heroLore.ts): every hero a
 * player can own gets a story in its OWN name and element, told by its
 * family, and every class a role line.
 */
import { describe, expect, it } from "vitest";
import { heroStory, classRole } from "./heroLore";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";

const heroes = DEFAULT_CONFIG.heroes as Record<string, { name: string; element: string; class?: string; role?: string }>;

describe("heroStory", () => {
  it("writes a story for every base hero and every variant, naming that hero", () => {
    const owned = [...new Set([...ELEMENTAL_VARIANTS.map((v) => v.base), ...ELEMENTAL_VARIANTS.map((v) => v.id)])];
    expect(owned.length).toBeGreaterThan(90);
    for (const id of owned) {
      const t = heroes[id]!;
      const story = heroStory(id, t.name, t.element);
      expect(story, id).toContain(t.name);
      expect(story, id).not.toMatch(/No story/);
      // two or three sentences
      const sentences = story.split(/[.!?](\s|$)/).filter((s) => s.trim().length > 1);
      expect(sentences.length, id).toBeGreaterThanOrEqual(2);
      expect(sentences.length, id).toBeLessThanOrEqual(3);
    }
  });

  it("tells a variant its BASE's story in its own element", () => {
    // Firyet is Grayet's fire variant: Grayet's crystal staff, fire's words
    const firyet = heroStory("embrayet", "Firyet", "fire");
    const grayet = heroStory("grayet", "Grayet", "water");
    expect(firyet).toMatch(/crystal staff holds fire/);
    expect(grayet).toMatch(/crystal staff holds the tide/);
    expect(firyet.replace("Firyet", "X").replace(/fire|the ash fields of the south/g, "")).toBe(
      grayet.replace("Grayet", "X").replace(/the tide|a fishing town on the grey coast/g, ""));
  });

  it("keeps a variant's sex its base's: Ryass's eight are men", () => {
    for (const v of ELEMENTAL_VARIANTS.filter((x) => x.base === "ryass")) {
      // told with he / his / him; tests/docs/ryassPronouns.test.ts guards the rest
      const story = heroStory(v.id, v.name, v.element);
      expect(story.match(/\b(he|his|him)\b/gi)!.length, v.id).toBeGreaterThanOrEqual(3);
    }
  });

  it("falls back for a hero with no family (a monster)", () => {
    expect(heroStory("skeleton", "Skeleton", "dark")).toBe("No story has been written for Skeleton yet.");
  });

  it("is English, with no emoji", () => {
    for (const [id, t] of Object.entries(heroes)) {
      expect(heroStory(id, t.name, t.element), id).toMatch(/^[\x20-\x7e]+$/);
    }
  });
});

describe("classRole", () => {
  it("describes every class a hero or a monster carries, and nothing else", () => {
    const classes = new Set(Object.values(heroes).flatMap((t) => [t.class, t.role]).filter(Boolean) as string[]);
    for (const c of classes) expect(classRole(c), c).toMatch(/^[\x20-\x7e]+$/);
    expect(classRole(null)).toBeNull();
    expect(classRole("bard")).toBeNull();
  });

  it("says what CLASS_MODS make of each class: a fragile mage, a sturdy warrior", () => {
    expect(classRole("mage")).toMatch(/High damage.*fragile/);
    expect(classRole("warrior")).toMatch(/high HP, defence/);
  });
});
