/**
 * The EQUIPMENT screen's rules, and the gear selector's.
 *
 * The screen is a transcription; these are not. Each was either a bug that
 * shipped — a selector overlapping its own buttons, a diff that measured from
 * the last change instead of from the screen opening — or a number the player
 * reads as truth about their hero.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { simulateStats } from "./shared.js";
import {
  EQUIP_SLOTS, SLOTS, slotX, slotsBounds, slotRects, onAnySlot,
  levelFraction, statValue, statDiff, STAT_ROWS,
} from "./equipmentLayout";
import {
  PANEL, GRID, BUTTONS, GRID_BOTTOM_GAP, HEADER_STATS, gridX, gridWidth, viewportH, buttonsX,
  gearContribution, candidateOf, contributionLabel, contributionDiff, statLabel, rowsNeeded,
} from "./gearSelectorLayout";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const BASE = { hp: 1000, atk: 200, def: 100, spd: 100, critRate: 15, critDmg: 50, acc: 0, res: 0 };

describe("the paperdoll", () => {
  it("is the developer's own final column assignment", () => {
    const right = EQUIP_SLOTS.filter((s) => s.col === "right").map((s) => s.slot);
    const left = EQUIP_SLOTS.filter((s) => s.col === "left").map((s) => s.slot);
    expect(right).toEqual(["helmet", "armor", "boots"]);
    expect(left).toEqual(["weapon", "gloves", "ring"]);
    expect(slotX({ col: "left" })).toBe(SLOTS.colLeftX);
    expect(slotX({ col: "right" })).toBe(SLOTS.colRightX);
  });

  it("covers both columns and all three rows in one box", () => {
    // A press inside it is the slot's own to handle — the outside-press rule
    // reads this rectangle, so a column left out would make slots unclickable
    // while the selector is open.
    const b = slotsBounds();
    expect(b.x).toBe(SLOTS.colLeftX);
    expect(b.x + b.w).toBe(SLOTS.colRightX + SLOTS.size);
    expect(b.y).toBe(SLOTS.rowY[0]);
    expect(b.y + b.h).toBe(SLOTS.rowY[2]! + SLOTS.size);
  });

  it("names every slot the game has, once", () => {
    const slots = EQUIP_SLOTS.map((s) => s.slot);
    expect(new Set(slots).size).toBe(6);
    expect([...slots].sort()).toEqual(
      ["armor", "boots", "gloves", "helmet", "ring", "weapon"],
    );
  });
});

describe("the level bar", () => {
  it("fills by level against the cap, and never past it", () => {
    expect(levelFraction(10, 20)).toBe(0.5);
    expect(levelFraction(20, 20)).toBe(1);
    expect(levelFraction(30, 20)).toBe(1);
    expect(levelFraction(0, 20)).toBe(0);
  });

  it("is empty rather than broken when there is no cap", () => {
    // A placeholder roster entry has maxLevel 0.
    expect(levelFraction(5, 0)).toBe(0);
    expect(levelFraction(0, 0)).toBe(0);
  });
});

describe("a stat in the left column", () => {
  it("is a dash when the hero has none, never a zero", () => {
    expect(statValue(null)).toBe("—");
    expect(statValue(undefined)).toBe("—");
    expect(statValue(0)).toBe("0");
    expect(statValue(15, true)).toBe("15%");
  });

  it("shows the diff SINCE THE SCREEN OPENED, with the developer's own minus", () => {
    // Against a baseline captured on first view — never the last change, so
    // equipping a piece and taking it off again returns to nothing.
    expect(statDiff(220, 200)).toEqual({ text: "+20", positive: true });
    expect(statDiff(180, 200)).toEqual({ text: "−20", positive: false });
    expect(statDiff(200, 200)).toBeNull();
    expect(statDiff(18, 15, true)).toEqual({ text: "+3%", positive: true });
  });

  it("says nothing at all when either side is missing", () => {
    expect(statDiff(null, 200)).toBeNull();
    expect(statDiff(200, null)).toBeNull();
  });

  it("relabels ATK per the hero's own class, and names the other seven itself", () => {
    const atk = STAT_ROWS[0]![0]!;
    expect(atk.statKey).toBe("atk");
    expect(atk.labelFrom).toBe("atkLabel");
    expect(atk.label).toBeUndefined();
    // Every other cell carries its own literal label.
    for (const row of STAT_ROWS) {
      for (const cell of row) {
        if (cell.statKey !== "atk") expect(cell.label).toBeTruthy();
      }
    }
  });
});

describe("the selector's comparison", () => {
  const piece = (over: Record<string, unknown> = {}) =>
    ({ id: "g1", slot: "weapon", rarity: "rare", baseDamage: 40, substats: [], ...over });

  it("is ONE piece's own contribution, through the exact applyGear math", () => {
    // Not restated arithmetic: the expected number comes from simulateStats,
    // which is the port of gear.ts's own applyGear the server runs.
    const gear = piece({ substats: [{ stat: "spd", percent: false, value: 12 }] });
    const withPiece = simulateStats(BASE, [gear]) as Record<string, number>;
    const out = gearContribution(BASE, gear)!;
    expect(out.spd).toBe(withPiece.spd - BASE.spd);
    expect(out.atk).toBe(withPiece.atk - BASE.atk);
  });

  it("is null for a stat the piece does not touch — an X, counted as zero", () => {
    const out = gearContribution(BASE, piece({ baseDamage: 0, substats: [] }))!;
    expect(out.hp).toBeNull();
    expect(contributionLabel(out.hp, false)).toBe("X");
    expect(contributionLabel(12, false)).toBe("+12");
    expect(contributionLabel(-3, true)).toBe("-3%");
  });

  it("is all-null with nothing equipped in the slot, which is exactly right", () => {
    const out = gearContribution(BASE, null)!;
    expect(Object.values(out).every((v) => v === null)).toBe(true);
    expect(gearContribution(null, piece())).toBeNull();
  });

  it("treats an absent value as zero on BOTH sides of the delta", () => {
    expect(contributionDiff(null, 12, false)).toEqual({ text: "+12", positive: true });
    expect(contributionDiff(12, null, false)).toEqual({ text: "−12", positive: false });
    expect(contributionDiff(null, null, false)).toBeNull();
    expect(contributionDiff(12, 12, false)).toBeNull();
  });

  it("has no candidate when the selected piece is the one already worn", () => {
    // Equipping what is equipped is a no-op, so there is no delta to draw.
    const worn = { id: "same" };
    expect(candidateOf({ id: "same" }, worn)).toBeNull();
    expect(candidateOf({ id: "other" }, worn)).toEqual({ id: "other" });
    expect(candidateOf({ id: "other" }, null)).toEqual({ id: "other" });
    expect(candidateOf(null, worn)).toBeNull();
  });

  it("takes ATK's name from the hero, and the rest from the shared table", () => {
    expect(statLabel("atk", "Intelligence")).toBe("Intelligence");
    expect(statLabel("atk", null)).toBe("Attack");
    expect(statLabel("spd")).toBe("Speed");
  });
});

describe("the selector's own box", () => {
  it("ends on the outer panel's inner edge, and centres its header", () => {
    // 28 + 1616 - 26 = 1618. The old 1620 overhung it by two pixels.
    expect(PANEL.x + PANEL.w).toBe(1618);
    // 94 + 170 + 120 + 170 + 94 = 648: the same margin on both sides.
    const leftMargin = HEADER_STATS.col1.labelX - PANEL.x;
    const rightMargin = PANEL.x + PANEL.w - HEADER_STATS.col2.valueRightX;
    expect(leftMargin).toBe(rightMargin);
  });

  it("keeps the grid clear of AUTO SELECT and CONFIRM, however far it scrolls", () => {
    // The buttons used to start at +734 while a four-row grid ended at +766 —
    // a real 32px overlap of the bottom row.
    expect(GRID.startY + viewportH).toBe(BUTTONS.y - GRID_BOTTOM_GAP);
    expect(viewportH).toBeGreaterThan(0);
  });

  it("centres the grid and the button pair on the panel", () => {
    expect(gridX - PANEL.x).toBe(PANEL.x + PANEL.w - (gridX + gridWidth));
    const pairW = BUTTONS.w * 2 + BUTTONS.gap;
    expect(buttonsX - PANEL.x).toBe(PANEL.x + PANEL.w - (buttonsX + pairW));
  });

  it("always draws a full grid, however little is in the bag", () => {
    // An empty tile is a bare frame, never hidden: two pieces must still read
    // as a grid rather than a ragged stub.
    expect(rowsNeeded(0)).toBe(GRID.rows);
    expect(rowsNeeded(2)).toBe(GRID.rows);
    expect(rowsNeeded(GRID.cols * GRID.rows)).toBe(GRID.rows);
    expect(rowsNeeded(GRID.cols * GRID.rows + 1)).toBe(GRID.rows + 1);
  });
});

describe("the screen never reflows", () => {
  it("draws the selector over the paperdoll rather than moving it", () => {
    // The developer's own rule. The selector's box genuinely overlaps the
    // paperdoll's right column, and that is allowed precisely because nothing
    // underneath is repositioned when it opens.
    expect(SLOTS.colRightX).toBeLessThan(PANEL.x + PANEL.w);
    expect(SLOTS.colRightX + SLOTS.size).toBeGreaterThan(PANEL.x);

    const window = read("src/lib/equipment/Equipment.svelte");
    // The paperdoll's coordinates come from the constants, never from whether
    // the selector is open.
    expect(window).toMatch(/\{@const x = slotX\(def\)\}/);
    expect(window).toMatch(/\{@const y = SLOTS\.rowY\[def\.row\]!\}/);
    const markup = window.split("</script>")[1] ?? "";
    expect(markup).not.toMatch(/selectorSlot \?[^:]*SLOTS|SLOTS[^)]*selectorSlot \?/);
  });

  it("presses a worn slot to its stats and an empty one to the selector", () => {
    // Always opening the selector hid what a hero was actually wearing.
    const window = read("src/lib/equipment/Equipment.svelte");
    const fn = window.match(/function pressSlot\([\s\S]*?\n  \}/);
    expect(fn, "pressSlot").not.toBeNull();
    expect(fn![0]).toMatch(/if \(worn\) openWornDetail\(slot\);/);
    expect(fn![0]).toMatch(/else openSelector\(slot\);/);
  });

  /**
   * A press that closes the open item panel.
   *
   * ORIGIN, not contents: the rectangles under test come from EQUIP_SLOTS and
   * SLOTS through slotX() — the same three the screen itself renders each tile
   * from — so a moved column or a re-assigned row moves the test with it, and
   * a hand-written box does not pass.
   */
  describe("a press is on a slot only when it is on a tile", () => {
    const tiles = EQUIP_SLOTS.map((def) => ({
      slot: def.slot, x: slotX(def), y: SLOTS.rowY[def.row]!,
    }));

    it("covers every slot the screen draws, and only those", () => {
      expect(slotRects()).toHaveLength(EQUIP_SLOTS.length);
      for (const t of tiles) {
        expect(onAnySlot(t.x + SLOTS.size / 2, t.y + SLOTS.size / 2), t.slot + " centre").toBe(true);
        expect(onAnySlot(t.x, t.y), t.slot + " top-left corner").toBe(true);
        expect(onAnySlot(t.x + SLOTS.size, t.y + SLOTS.size), t.slot + " bottom-right corner").toBe(true);
      }
    });

    it("says no in the gap the bounding box used to swallow", () => {
      // The defect: slotsBounds() spans both columns, so the hero render and
      // the space beside it counted as "on the slots" and left the panel open
      // there while every other empty spot closed it.
      const b = slotsBounds();
      const midY = SLOTS.rowY[1]! + SLOTS.size / 2;
      const gapLeft = SLOTS.colLeftX + SLOTS.size + 1;
      const gapRight = SLOTS.colRightX - 1;
      for (const x of [gapLeft, (gapLeft + gapRight) / 2, gapRight]) {
        expect(x > b.x && x < b.x + b.w, "still inside the bounding box").toBe(true);
        expect(onAnySlot(x, midY), "x=" + x + " is empty space").toBe(false);
      }
    });

    it("says no between the rows, and outside the paperdoll entirely", () => {
      const betweenRows = (SLOTS.rowY[0]! + SLOTS.size + SLOTS.rowY[1]!) / 2;
      expect(betweenRows).toBeGreaterThan(SLOTS.rowY[0]! + SLOTS.size);
      expect(onAnySlot(SLOTS.colLeftX + SLOTS.size / 2, betweenRows)).toBe(false);
      expect(onAnySlot(SLOTS.colLeftX - 40, SLOTS.rowY[0]! + SLOTS.size / 2)).toBe(false);
      expect(onAnySlot(SLOTS.colRightX + SLOTS.size + 40, SLOTS.rowY[2]!)).toBe(false);
    });

    it("is what the screen actually tests a press against", () => {
      // The whole point is which of the two the press handler calls. Its first
      // branch (no selector open) must ask onAnySlot; the selector branch
      // still asks slotsBounds, where the whole area IS the question.
      const screen = read("src/lib/equipment/Equipment.svelte");
      const fn = screen.match(/function pressedAt\([\s\S]*?\n  \}/);
      expect(fn, "pressedAt").not.toBeNull();
      const [noSelector, withSelector] = fn![0].split("if (within(SELECTOR_PANEL))");
      expect(noSelector).toMatch(/onAnySlot\(x, y\)/);
      expect(noSelector).not.toMatch(/within\(slotsBounds\(\)\)/);
      expect(withSelector).toMatch(/within\(slotsBounds\(\)\)/);
    });
  });

  it("never offers SELL on a worn piece", () => {
    // Selling what a hero has on is a trap; the server refuses it anyway.
    const window = read("src/lib/equipment/Equipment.svelte");
    const fn = window.match(/function infoRequest\([\s\S]*?\n  \}/);
    expect(fn, "infoRequest").not.toBeNull();
    const [wornBranch, bagBranch] = fn![0].split("} else {");
    expect(wornBranch).toMatch(/label: "Remove"/);
    expect(wornBranch).not.toMatch(/request\.sell/);
    expect(bagBranch).toMatch(/request\.sell/);
  });
});
