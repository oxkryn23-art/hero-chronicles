/**
 * NO EMOJI IN THE ARENA'S MINIGAMES (2026-10-18, the developer: no emoji
 * anywhere in the game). The turn order's marker was a lightning emoji and
 * the arrows game drew two emoji characters (the right and left triangles);
 * they are drawn now (ui/MinigameMark.svelte, arena/ArrowGlyph.svelte).
 *
 * Two halves: every source the minigames' screens are made of is read for an
 * emoji - the minigame lines of Battle.svelte too - and the screens
 * themselves are rendered in every state and read, text and titles, so an
 * emoji arriving through data (a reward's name, a verdict) fails as well.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/svelte";
import MinigameCard from "./MinigameCard.svelte";
import PcBattleHud from "../combat/PcBattleHud.svelte";
import ArenaBlessings from "./ArenaBlessings.svelte";
import { useFakeClocks } from "../test/fakeClock";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { challengeFor, MINIGAME_KINDS, type MinigameKind, type MinigameResult, type MinigameView } from "../../../../src/game/minigame";
import { blessingName } from "../combat/pcBattle";
import { BLESSING_IDS } from "../../../../src/engine/blessings";

/** An emoji: a pictographic character, the emoji presentation selector, or a flag's letters. */
const EMOJI = /\p{Extended_Pictographic}|️|\p{Regional_Indicator}/u;

function emojiIn(text: string): string[] {
  const out: string[] = [];
  text.split("\n").forEach((line, i) => {
    const m = line.match(EMOJI);
    if (m) out.push(`line ${i + 1}: U+${m[0].codePointAt(0)!.toString(16).toUpperCase()} in "${line.trim().slice(0, 90)}"`);
  });
  return out;
}

const WEB = resolve(__dirname, "../..");
const REPO = resolve(WEB, "..", "..");

/** Every file the minigames' screens are made of, read whole. */
const SOURCES = [
  ...readdirSync(join(WEB, "lib", "arena")).filter((f) => /\.(svelte|ts)$/.test(f) && !f.endsWith(".test.ts")).map((f) => join(WEB, "lib", "arena", f)),
  join(WEB, "lib", "ui", "MinigameMark.svelte"),
  join(WEB, "lib", "combat", "PcBattleHud.svelte"),
  join(WEB, "lib", "combat", "pcBattle.ts"),
  join(REPO, "src", "game", "minigame.ts"),
  join(REPO, "src", "engine", "blessings.ts"),
];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The text a player sees, and every title and label a pointer or a reader shows. */
function shown(root: Element): string {
  const attrs = [...root.querySelectorAll("*")].flatMap((el) => ["title", "aria-label", "alt"].map((a) => el.getAttribute(a) ?? ""));
  return [root.textContent ?? "", ...attrs].join("\n");
}

const view = (kind: MinigameKind, over: Partial<MinigameView> = {}): MinigameView =>
  ({ n: 1, kind, reward: "fury", phase: "live", revealInMs: 0, countdownMs: 3000, deadlineInMs: 5000, yours: null, theirs: null, ...over });

describe("the Arena's minigames draw no emoji", () => {
  it("in any source their screens are made of", () => {
    const bad = SOURCES.flatMap((f) => emojiIn(readFileSync(f, "utf8")).map((e) => `${f.slice(REPO.length + 1)} ${e}`));
    expect(SOURCES.length).toBeGreaterThan(8);
    expect(bad).toEqual([]);
  });

  it("in Battle.svelte's minigame and blessing lines (the phone's line among them)", () => {
    const lines = readFileSync(join(WEB, "lib", "Battle.svelte"), "utf8").split("\n").filter((l) => /minigame|blessing|arena/i.test(l));
    expect(lines.length).toBeGreaterThan(10);
    expect(emojiIn(lines.join("\n"))).toEqual([]);
  });

  it("on the card: the countdown, every game live, and every verdict", async () => {
    useFakeClocks();
    const countdown = render(MinigameCard, {
      view: view("math", { phase: "countdown", revealInMs: 2500 }), receivedAt: performance.now(), rewardText: blessingName("fury"),
      fetchChallenge: () => new Promise(() => {}), submit: () => {},
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(emojiIn(shown(countdown.container))).toEqual([]);
    cleanup();

    for (const kind of MINIGAME_KINDS) {
      const c = challengeFor("salt", "live", `e-${kind}`, 1, kind, DEFAULT_CONFIG.pvp.minigame);
      const r = render(MinigameCard, {
        view: view(kind), receivedAt: performance.now(), rewardText: blessingName("haste"),
        fetchChallenge: () => Promise.resolve(c), submit: () => {},
      });
      // the reaction's button once it is green
      await vi.advanceTimersByTimeAsync(c.kind === "reaction" ? c.greenAtMs + 10 : 10);
      // the arrows game mid-way: the pressed ones are drawn in their slots
      if (c.kind === "arrows") {
        const KEY = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" } as const;
        await fireEvent.keyDown(window, { key: KEY[c.seq[0]!] });
        await fireEvent.keyDown(window, { key: KEY[c.seq[1]!] });
        expect(r.container.querySelectorAll(".slot img.ag").length, "the pressed arrows, painted").toBe(2);
        expect(r.container.querySelector(".glyph img.ag"), "the arrow to press, painted").not.toBeNull();
      }
      expect(emojiIn(shown(r.container)), kind).toEqual([]);
      cleanup();
    }

    const verdicts: MinigameResult[] = [
      { passed: true, ms: 214 },
      ...(["wrong", "late", "early", "missed", "absent", "inhuman"] as const).map((reason) => ({ passed: false, ms: 90, reason })),
    ];
    for (const kind of MINIGAME_KINDS) for (const yours of verdicts) for (const id of BLESSING_IDS) {
      const r = render(MinigameCard, {
        view: view(kind, { phase: "done", yours, theirs: { passed: false, ms: null, reason: "absent" } }),
        receivedAt: performance.now(), rewardText: blessingName(id), fetchChallenge: () => Promise.resolve(null), submit: () => {},
      });
      await vi.advanceTimersByTimeAsync(5);
      expect(emojiIn(shown(r.container)), `${kind} ${yours.reason ?? "passed"} ${id}`).toEqual([]);
      cleanup();
    }
  });

  it("in the PC turn order: the marker is the drawn hourglass, and the chip is words", () => {
    const base = {
      order: [{ id: "ally-0", name: "Knight", side: "ally" as const, portrait: null }, { id: "enemy-0", name: "Witch", side: "enemy" as const, portrait: null }],
      skills: [], autoUnlocked: false, autoActive: false, speed: 1, log: [], pvp: true,
      onSkill: () => {}, onAuto: () => {}, onSpeed: () => {},
    };
    for (const id of BLESSING_IDS) {
      const marked = render(PcBattleHud, { props: { ...base, minigame: { at: 1, reward: blessingName(id), roundsAway: 1 } } });
      const marker = marked.container.querySelector('[data-testid="mg-marker"]');
      expect(marker).not.toBeNull();
      expect(marker!.querySelector('[data-testid="mg-icon"]'), "the hourglass").not.toBeNull();
      expect(emojiIn(shown(marked.container)), id).toEqual([]);
      cleanup();
      const chip = render(PcBattleHud, { props: { ...base, minigame: { at: null, reward: blessingName(id), roundsAway: 3 } } });
      expect(chip.container.querySelector('[data-testid="mg-chip"]')!.textContent).toBe("MINIGAME IN 3 ROUNDS");
      expect(emojiIn(shown(chip.container)), id).toEqual([]);
      cleanup();
    }
  });

  it("on the phone's line", () => {
    const r = render(ArenaBlessings, { you: ["FURY +30% DMG · 4"], foe: ["HASTE +20% SPD · 2"], minigame: "MINIGAME IN 2 ROUNDS" });
    expect(r.container.textContent).toContain("MINIGAME IN 2 ROUNDS");
    expect(emojiIn(shown(r.container))).toEqual([]);
  });
});
