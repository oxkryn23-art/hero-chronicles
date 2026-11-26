/**
 * The coach stands over the item panel (2026-10-19): at z 150 under
 * ItemInfoHost's 960, "Select Equip" drew its ring and arrow under the panel,
 * the panel stayed bright in the dim and its SELL took a press (measured on
 * the page: elementFromPoint at SELL was SELL, not a blocker). jsdom computes
 * no Svelte <style>, so the rules are read from the sources; the press is
 * checked on the panel itself.
 */
import { render } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import ItemInfo from "../ItemInfo.svelte";

const z = (file: string, selector: string) => {
  const src = readFileSync(resolve(__dirname, file), "utf8");
  const at = src.indexOf(`  ${selector} {`);
  const m = at < 0 ? null : /z-index: (\d+)/.exec(src.slice(at, src.indexOf("}", at)));
  if (!m) throw new Error(`${selector} has no z-index in ${file}`);
  return Number(m[1]);
};

describe("the tutorial's coach over the item panel", () => {
  it("draws its dim, ring and arrow above the panel - and its info card too", () => {
    const panel = z("../ItemInfoHost.svelte", ".host");
    expect(z("TutorialCoach.svelte", ".coach")).toBeGreaterThan(panel);
    expect(z("TutorialCoach.svelte", ".infowrap")).toBeGreaterThan(panel);
  });

  it("stays under the error toast", () => {
    expect(z("TutorialCoach.svelte", ".coach")).toBeLessThan(1200);
  });

  it("the panel's SELL takes no press while it carries a lock", async () => {
    let sold = 0;
    const { container } = render(ItemInfo, {
      props: { request: { owner: "t", anchor: { element: document.body }, title: "Ring", sell: { amount: 40, lock: "You can sell items once your ring is equipped.", onClick: () => sold++ } } as never },
    });
    const sell = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Sell")!;
    expect(sell.classList.contains("is-locked")).toBe(true);
    sell.click();
    expect(sold).toBe(0);
  });
});
