/**
 * The QUESTS window's rules.
 *
 * The three CLAIM rules at the bottom came from lib/Quests.test.ts, which
 * rendered the original DOM Quests.svelte. That component was parked when the
 * Phaser scene took over and deleted on 2026-09-18, and its test went with it
 * — the rules it pinned did not, so they are here.
 *
 * The rows themselves are a transcription; these four are not. Each one was
 * either a bug that shipped (a malformed quest emptying the list and throwing),
 * or a piece of arithmetic that decides what a player sees: which rows count as
 * waiting, which of three states a row is in, how far its bar is filled, and a
 * countdown that must not stick at zero.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AllQuestsView, QuestView } from "../api";
import {
  normalizeQuest, rowsFor, finishedFirst, claimable, badgeCount, rowState, progressRatio,
  formatCountdown, nextResetAt, RESET_PERIOD, WINDOW, PC_QUESTS, pcColumnX, formatPeriodLeft,
} from "./questsLayout";
import { FRAME_FILL_INSET } from "../equipment/shared.js";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const quest = (over: Partial<QuestView> = {}): QuestView =>
  ({
    id: "q1", period: "daily", description: "Clear 3 dungeons", target: 3, progress: 1,
    complete: false, claimed: false, reward: { gold: 500 }, ...over,
  }) as QuestView;

describe("a quest as the window draws it", () => {
  it("carries the reward icons the game actually pays in", () => {
    const row = normalizeQuest(quest({ reward: { energy: 10, gold: 500, scrolls: 2 } }));
    expect(row.rewards).toEqual([
      { itemId: "energy", iconUrl: "/hud/energy.png", amount: 10 },
      { itemId: "gold", iconUrl: "/hud/gold.png", amount: 500 },
      // The scroll itself, never the gift icon scrolls rode until 2026-10-11.
      { itemId: "scrolls", iconUrl: "/summon/scroll-basic.png?v=2", amount: 2 },
    ]);
  });

  it("leaves out a reward the quest does not pay", () => {
    expect(normalizeQuest(quest({ reward: { gold: 500 } })).rewards).toEqual([
      { itemId: "gold", iconUrl: "/hud/gold.png", amount: 500 },
    ]);
    expect(normalizeQuest(quest({ reward: {} })).rewards).toEqual([]);
  });

  it("survives a quest missing the field that once threw", () => {
    // The real bug: an account reconciled before a quest was added to config
    // kept an entries map without that quest's id, and reading `.progress` off
    // the undefined entry emptied the list with a console error. Fixed at the
    // source; a malformed quest must still cost one row, not the window.
    for (const bad of [undefined, null, {}, { id: "q" }, { reward: null }]) {
      const row = normalizeQuest(bad as never);
      expect(row.progress).toBe(0);
      expect(row.target).toBe(1);
      expect(row.complete).toBe(false);
      expect(row.rewards).toEqual([]);
    }
    expect(normalizeQuest({} as never).name).toBe("?");
  });

  it("drops a hole in the list rather than rendering it", () => {
    const quests = { daily: [quest(), null, quest({ id: "q2" })] } as unknown as AllQuestsView;
    expect(rowsFor(quests, "daily").map((r) => r.id)).toEqual(["q1", "q2"]);
    expect(rowsFor(null, "daily")).toEqual([]);
    expect(rowsFor({} as AllQuestsView, "weekly")).toEqual([]);
  });
});

describe("what is waiting to be collected", () => {
  const rows = [
    normalizeQuest(quest({ id: "a", complete: true, claimed: false })),
    normalizeQuest(quest({ id: "b", complete: true, claimed: true })),
    normalizeQuest(quest({ id: "c", complete: false, claimed: false })),
  ];

  it("is finished and not yet claimed, and nothing else", () => {
    expect(claimable(rows).map((r) => r.id)).toEqual(["a"]);
  });

  it("is the same count the tab's badge shows", () => {
    // One rule, so a badge can never promise a row CLAIM ALL would not take.
    const quests = {
      daily: [quest({ id: "a", complete: true }), quest({ id: "b", complete: true, claimed: true })],
      weekly: [],
      monthly: [quest({ id: "c", complete: true })],
    } as unknown as AllQuestsView;
    expect(badgeCount(quests, "daily")).toBe(1);
    expect(badgeCount(quests, "weekly")).toBe(0);
    expect(badgeCount(quests, "monthly")).toBe(1);
    expect(badgeCount(quests, "daily")).toBe(claimable(rowsFor(quests, "daily")).length);
  });
});

describe("a row's state", () => {
  it("is claimed, ready or still running", () => {
    expect(rowState(normalizeQuest(quest({ complete: true, claimed: true })))).toBe("claimed");
    expect(rowState(normalizeQuest(quest({ complete: true, claimed: false })))).toBe("ready");
    expect(rowState(normalizeQuest(quest({ complete: false })))).toBe("running");
  });

  it("stays claimed even if the server calls it incomplete", () => {
    // Claimed is the end state: a claimed row must never offer CLAIM again,
    // whatever `complete` says.
    expect(rowState(normalizeQuest(quest({ complete: false, claimed: true })))).toBe("claimed");
  });
});

describe("the progress bar", () => {
  it("fills by how far the quest has come", () => {
    expect(progressRatio(normalizeQuest(quest({ progress: 0, target: 4 })))).toBe(0);
    expect(progressRatio(normalizeQuest(quest({ progress: 1, target: 4 })))).toBe(0.25);
    expect(progressRatio(normalizeQuest(quest({ progress: 4, target: 4 })))).toBe(1);
  });

  it("never runs past its own end, or backwards", () => {
    // The server counts events and can overshoot a target before the claim.
    expect(progressRatio(normalizeQuest(quest({ progress: 9, target: 4 })))).toBe(1);
    expect(progressRatio(normalizeQuest(quest({ progress: -2, target: 4 })))).toBe(0);
    expect(progressRatio(normalizeQuest(quest({ progress: 1, target: 0 })))).toBe(0);
  });
});

describe("the countdown", () => {
  it("is hours, minutes and seconds, in the scene's own spacing", () => {
    expect(formatCountdown((3 * 3600 + 4 * 60 + 5) * 1000)).toBe("03 : 04 : 05");
    expect(formatCountdown(0)).toBe("00 : 00 : 00");
    // A weekly period runs past 24 hours, and the hours keep counting.
    expect(formatCountdown(RESET_PERIOD.weekly)).toBe("168 : 00 : 00");
  });

  it("never shows a negative time", () => {
    expect(formatCountdown(-5000)).toBe("00 : 00 : 00");
  });

  it("re-arms once it runs out instead of sticking at zero", () => {
    // It is a local approximation of the period — the real reset is the
    // server's — so it has to start over on its own.
    const now = 1_000_000;
    expect(nextResetAt(now + 5000, now, RESET_PERIOD.daily)).toBe(now + 5000);
    expect(nextResetAt(now, now, RESET_PERIOD.daily)).toBe(now + RESET_PERIOD.daily);
    expect(nextResetAt(now - 1, now, RESET_PERIOD.daily)).toBe(now + RESET_PERIOD.daily);
  });
});

describe("the PC layout's order", () => {
  it("puts every finished quest first, waiting before claimed, each group in the server's order", () => {
    const rows = [
      quest({ id: "r1" }), quest({ id: "c1", complete: true, claimed: true }), quest({ id: "w1", complete: true }),
      quest({ id: "r2" }), quest({ id: "w2", complete: true }), quest({ id: "c2", complete: true, claimed: true }),
    ].map((q) => normalizeQuest(q));
    expect(finishedFirst(rows).map((r) => r.id)).toEqual(["w1", "w2", "c1", "c2", "r1", "r2"]);
  });

  it("leaves the rows it was given as they were", () => {
    const rows = [quest({ id: "r1" }), quest({ id: "w1", complete: true })].map((q) => normalizeQuest(q));
    finishedFirst(rows);
    expect(rows.map((r) => r.id)).toEqual(["r1", "w1"]);
  });
});

describe("the window", () => {
  it("sits where the developer put it, not in the centre", () => {
    // (300, 140) was given literally against his own reference render, and 140
    // is below centre — so Modal has to be told, and the stage has to close
    // against the SAME rectangle.
    expect(WINDOW).toEqual({ x: 300, y: 140, w: 1072, h: 680 });
    const centred = Math.round((941 - WINDOW.h) / 2);
    expect(WINDOW.y).not.toBe(centred);

    // On the PC layout it is centred in its area beside the village HUD
    // instead (pcVillageWindows.test.ts), and the stage closes against that.
    const window = read("src/lib/quests/Quests.svelte");
    expect(window).toMatch(/const at = \$derived\(\$pcLayout \? null : \{ x: WINDOW\.x, y: WINDOW\.y \}\)/);
    expect(window).toMatch(/const size = \$derived\(\$pcLayout \? PC_QUESTS : WINDOW\)/);
    expect(window).toMatch(/const panel = \$derived\(modalRect\(size\.w, size\.h, at\)\)/);
    expect(window).toMatch(/<Stage\s+\{panel\}/);
    expect(window).toMatch(/\{at\}/);
  });

  it("offers CLAIM only on a finished, unclaimed quest, and no button once claimed", () => {
    // From lib/Quests.test.ts, which rendered the component this replaced:
    // claim is enabled only when a quest is complete AND unclaimed, and a
    // claimed quest shows its claimed state INSTEAD of a button.
    const window = read("src/lib/quests/Quests.svelte");
    const box = window.match(
      /tint=\{[^}]*CLAIMED_FILL[\s\S]*?<\/Box>/,
    );
    expect(box, "the CLAIM box").not.toBeNull();
    const claim = box![0];
    expect(claim).toMatch(/disabled=\{tone !== "ready" \|\| busy\}/);
    expect(claim).toMatch(/onclick=\{tone === "ready" \? \(\) => claimRow\(row\) : null\}/);
    // A claimed row is given no handler and no label, so it is not a button in
    // the accessibility tree either.
    expect(claim).toMatch(/label=\{tone === "claimed" \? null :/);
  });

  it("fits the PC columns in the window, each card's parts apart", () => {
    const C = PC_QUESTS.card;
    // The kit's full box and its content box: the same margin left and right.
    expect([PC_QUESTS.w, PC_QUESTS.h]).toEqual([1672, 941]);
    expect(pcColumnX(0)).toBe(26);
    expect(pcColumnX(2) + C.w).toBe(PC_QUESTS.w - 26);
    expect(PC_QUESTS.listY + PC_QUESTS.listH).toBe(PC_QUESTS.h - 24);
    // A list's scrollbar lies past its cards, and short of the next column.
    expect(PC_QUESTS.listW).toBeGreaterThan(C.w);
    expect(pcColumnX(0) + PC_QUESTS.listW).toBeLessThan(pcColumnX(1));
    expect(pcColumnX(2) + PC_QUESTS.listW).toBeLessThan(PC_QUESTS.w - 7);
    expect(Number.isInteger(PC_QUESTS.colW)).toBe(true);
    expect(C.nameY + C.nameH).toBeLessThanOrEqual(C.barY);
    expect(C.barY + C.barH).toBeLessThan(C.btn.y);
    expect(C.btn.y + C.btn.h).toBeLessThan(C.h - FRAME_FILL_INSET);
  });

  it("prints a period's time left in days once there are any", () => {
    const H = 3_600_000;
    expect(formatPeriodLeft(5 * H + 7 * 60_000)).toBe("05:07:00");
    expect(formatPeriodLeft(130 * H)).toBe("5d 10:00");
    expect(formatPeriodLeft(-1)).toBe("00:00:00");
  });

  it("uses those rules rather than testing complete/claimed itself", () => {
    const window = read("src/lib/quests/Quests.svelte");
    expect(window).toMatch(/\{@const tone = rowState\(row\)\}/);
    const markup = window.split("</script>")[1] ?? "";
    expect(markup).not.toMatch(/\.claimed|\.complete &&/);
  });
});
