import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
// The PC screen these tests are about is the one behind featureFlags' switch (the
// map in the village has Adventure.mapInVillage.test.ts): one line brings it back.
vi.mock("./featureFlags", async (importOriginal) => ({ ...(await importOriginal<typeof import("./featureFlags")>()), ADVENTURE_IN_VILLAGE: false }));
import Adventure from "./Adventure.svelte";
import type { AccountView, DungeonView } from "./api";
import { BAKED_REV } from "./bakedRev";
import { prepPlaceOf } from "./prepPlace";
import { installPcLayout, PC_QUERY } from "./pcLayout";
import { bakedMonsterAvatarUrl, MONSTER_KINDS } from "./bakedArt";

const hero = { instanceId: "h1", heroId: "knight", name: "Knight", rarity: "epic", element: "water",
  level: 5, maxLevel: 20, unlockedSpells: 1, maxSpells: 3, equipped: {},
  stats: { hp: 12000, atk: 800, def: 600, spd: 95 }, skills: [{ id: "knight.slash", name: "Slash" }] };
const account = {
  playerLevel: 5, dungeonWins: {}, quickPlayUnlockWins: 5, notifications: { unread: 0, items: [] },
  tower: { floor: 0, next: 1 }, activeTeam: ["h1"], heroes: [hero],
  // world-map progression is now rule-driven (Start.js's own UNLOCK_RULES) and
  // persisted server-side — the no-WebGL fallback used in jsdom has no scene
  // to run checkUnlocks() against, so this mock seeds Nightfallen as already
  // unlocked (the account's own save-layer record).
  unlockedRegions: ["nelychbo"],
  // Enough for the dearest start below (12): BattlePrep locks Start Battle
  // short of its price (2026-10-19).
  energy: 12,
} as unknown as AccountView;
const enemy = { heroId: "goblin", level: 3, name: "Goblin", element: "wind", stats: { hp: 8000, atk: 650, def: 450, spd: 99 }, skills: [] };
const dungeons: DungeonView[] = [
  // nightfallen = the FIRST region (nelychbo-1); windhaven (windhaven-1) is next in the chain
  { id: "nelychbo-1", name: "Forest I", energyCost: 6, hardEnergyCost: 8, enemies: [enemy, { ...enemy }] },
  { id: "windhaven-1", name: "Forest II", energyCost: 7, hardEnergyCost: 8, enemies: [enemy] },
  { id: "hellvorge-1", name: "Gloom Cave", energyCost: 11, hardEnergyCost: 8, enemies: [enemy] },
  // Nelychbo's later stages: 3-7 the harder dungeon, 8 the chapter boss.
  { id: "nelychbo-2", name: "Lord's Grave", energyCost: 5, hardEnergyCost: 8, enemies: [enemy] },
  { id: "nelychbo-boss", name: "Lord's Grave (Boss)", energyCost: 12, hardEnergyCost: 8, enemies: [enemy] },
];
const noop = () => {};
/** Every Nelychbo row cleared on Normal: all 8 rows and Hard are open. */
const cleared = { ...account, stageClears: { nightfallen: { normal: 8, hard: 0 } } } as AccountView;

describe("Adventure world map", () => {
  beforeEach(() => localStorage.clear());

  it("opens Nelychbo (the live region) → stage panel → battle; coming-soon regions denied", async () => {
    let started: string | null = null;
    render(Adventure, {
      props: {
        account, dungeons, onStartBattle: (id: string) => (started = id), onQuickPlay: noop,
        dungeonCleared: () => false, onClimb: noop, onToggleTeam: noop,
        onOpenReplay: noop, onCloseReplay: noop,
        onUnlockRegion: noop, quests: null, onClaimQuest: noop, onOpenQuests: noop,
      },
    });
    // world map (Phaser Start.js — no WebGL in jsdom, so the no-WebGL
    // fallback renders): its region button aria-label is the Nelychbo
    // island's DISPLAYED name ("NELYCHBO", per Start.js's PLAQUE_TEXT
    // table, mirrored in worldRegions.js), not the dungeon's own name
    // ("Forest I").
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    // region panel shows the region's proper name, not the dungeon's internal one
    expect(screen.getByText("Nelychbo")).toBeTruthy();
    // Hard is closed until the region's last row is cleared on Normal: the
    // pill stays on Normal and its tooltip says what opens it (src/game/stageGate.ts).
    await fireEvent.click(screen.getByRole("button", { name: /^Level/ }));
    expect(document.querySelector(".rmdiff .locktip")!.textContent).toContain("Clear Lord's Grave on Normal to unlock Hard");
    expect(screen.getByRole("button", { name: /^Level/ }).textContent).toContain("Normal");

    await fireEvent.click(screen.getAllByRole("button", { name: "Battle" })[0]!); // → team select
    expect(screen.getByText("Nelychbo")).toBeTruthy();
    expect(screen.getByText("- Outskirts")).toBeTruthy();
    const start = screen.getByRole("button", { name: /Start Battle/ });
    await fireEvent.click(start);
    expect(started).toBe("nelychbo-1");
  });

  /**
   * The chapter finale is its own dungeon (progression.chapters): winning it is
   * what finishes Nelychbo, so the last stage row must actually run it. It used
   * to run nelychbo-2, the same dungeon as stages 3-7.
   */
  it("runs the chapter boss on the last stage, and the late dungeon before it", async () => {
    let started: string | null = null;
    render(Adventure, {
      props: {
        account: cleared, dungeons, onStartBattle: (id: string) => (started = id), onQuickPlay: noop,
        dungeonCleared: () => false, onClimb: noop, onToggleTeam: noop,
        onOpenReplay: noop, onCloseReplay: noop,
        onUnlockRegion: noop, quests: null, onClaimQuest: noop, onOpenQuests: noop,
      },
    });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    const rows = screen.getAllByRole("button", { name: "Battle" });
    expect(rows.length, "the region menu's 8 stage rows").toBe(8);

    await fireEvent.click(rows[7]!); // stage 8 — Lord's Grave
    expect(screen.getByText("- Lord's Grave")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: /Start Battle/ }));
    expect(started, "stage 8 is the chapter boss, not the same dungeon as stage 7").toBe("nelychbo-boss");

    await fireEvent.click(screen.getByRole("button", { name: "NELYCHBO" }));
    const again = screen.getAllByRole("button", { name: "Battle" });
    await fireEvent.click(again[6]!); // stage 7
    await fireEvent.click(screen.getByRole("button", { name: /Start Battle/ }));
    expect(started, "stage 7 still runs the region's late dungeon").toBe("nelychbo-2");
  });

  /**
   * The stage rows draw the monsters as their baked head avatars
   * (2026-10-03), at MONSTER_KINDS.row - not the old /heroes/portraits/<id>.jpg
   * crops, which are parked. The region's Drop Info shows its drops instead.
   */
  it("draws each stage row's monsters as baked head avatars, and Drop Info the drops", async () => {
    const baked = (id: string) => `/heroes/baked/monsters/${id}/48.png?v=${BAKED_REV}`;
    const mon = (heroId: string) => ({ ...enemy, heroId, name: heroId });
    const graveyard: DungeonView[] = dungeons.map((d) =>
      d.id === "nelychbo-1" ? { ...d, enemies: [mon("gravedigger"), mon("witch")] }
      : d.id === "nelychbo-2" ? { ...d, enemies: [mon("skeleton"), mon("witch"), mon("zombie")] }
      : d.id === "nelychbo-boss" ? { ...d, enemies: [mon("deathknight")] } : d);
    const { container } = render(Adventure, {
      props: {
        account, dungeons: graveyard, onStartBattle: noop, onQuickPlay: noop,
        dungeonCleared: () => false, onClimb: noop, onToggleTeam: noop,
        onOpenReplay: noop, onCloseReplay: noop,
        onUnlockRegion: noop, quests: null, onClaimQuest: noop, onOpenQuests: noop,
      },
    });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    const rows = [...container.querySelectorAll(".rmrowclone")];
    const art = (row: Element) => [...row.querySelectorAll("img.rmsqart")].map((i) => i.getAttribute("src"));
    // stage 1: its two monsters and two empty frames (no fillers); no portrait anywhere
    expect(art(rows[0]!)).toEqual([baked("gravedigger"), baked("witch")]);
    expect(rows[0]!.querySelectorAll(".rmsquare")).toHaveLength(4);
    expect(container.querySelector('img[src*="/heroes/portraits/"]')).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Drop Info" }));
    const dialog = container.ownerDocument.querySelector('[aria-label="Drop Info"][role="dialog"]')!;
    const drop = [...dialog.querySelectorAll(".slot")].map((d) => [d.getAttribute("aria-label"), d.querySelector("img.art")?.getAttribute("src")]);
    // what drops, not the monsters (the developer, 2026-10-10): a scroll, then
    // weapon, armor and gloves as the Equipment screen's grey empty-slot icons
    expect(drop).toEqual([
      ["Summon Scroll", "/summon/scroll-basic.png?v=2"],
      ["Weapon", "/ui/equipment_v3/icons_equipment/eq_weapon.png"],
      ["Armor", "/ui/equipment_v3/icons_equipment/eq_armor.png"],
      ["Gloves", "/ui/equipment_v3/icons_equipment/eq_gloves.png"],
    ]);
    expect(dialog.querySelector('img[src*="/heroes/baked/monsters/"]')).toBeNull();
  });
});

describe("region rows open by clearing the one before (stageGate.ts)", () => {
  type Start = (id: string, o?: { region: string; location: number } | null, d?: "normal" | "hard") => void;
  const props = (acc: AccountView, onStartBattle: Start) => ({
    account: acc, dungeons, onStartBattle, onQuickPlay: noop, dungeonCleared: () => false,
    onClimb: noop, onToggleTeam: noop, onUnlockRegion: noop, quests: null, onClaimQuest: noop, onOpenQuests: noop,
    onCasualStart: noop, onRankedQueue: noop, onRankedLeave: noop, onClose: noop,
    onDevResetRegions: noop, onDevResetTutorial: noop,
  });

  it("a fresh account may start row 1 only; rows 2-8 cannot be pressed and say which row opens them", async () => {
    let started: string | null = null;
    render(Adventure, { props: props(account, (id) => (started = id)) });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    expect(screen.getAllByRole("button", { name: "Battle" })).toHaveLength(1);
    const row2 = screen.getByRole("button", { name: "Locked. Clear Outskirts to unlock" }) as HTMLButtonElement;
    // the developer, 2026-10-19: not pressable at all - no error toast, no error sound
    expect(row2.disabled).toBe(true);
    expect(row2.textContent, "a padlock where the word Battle was").not.toContain("Battle");
    expect(row2.querySelector(".ui-padlock")).not.toBeNull();
    await fireEvent.click(row2);
    expect(document.querySelector(".toast"), "no toast").toBeNull();
    expect(screen.queryByRole("button", { name: /Start Battle/ })).toBeNull();
    expect(started).toBeNull();
    // the hover tooltip: why, and what opens it
    const tip = row2.closest(".rmrowclone")!.querySelector(".locktip")!;
    expect(tip.getAttribute("role")).toBe("tooltip");
    expect(tip.textContent).toBe("LockedClear Outskirts to unlock");
    expect(document.querySelectorAll(".rmrowclone.locked").length, "rows 2-8 dimmed").toBe(7);
    // the Hard switch is just as shut, and says what opens it
    const level = screen.getByRole("button", { name: /^Level/ });
    await fireEvent.click(level);
    expect(level.textContent).toContain("Normal");
    expect(level.getAttribute("aria-disabled")).toBe("true");
    expect(document.querySelector(".toast")).toBeNull();
  });

  it("once Normal is cleared, Hard opens, shows the hard price and is sent with the start", async () => {
    let sent: string | undefined;
    render(Adventure, { props: props(cleared, (_id, _o, d) => (sent = d)) });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    await fireEvent.click(screen.getByRole("button", { name: "Level" }));
    expect(screen.getByRole("button", { name: "Level" }).textContent).toContain("Hard");
    expect(screen.getByRole("button", { name: "Level" }).getAttribute("aria-disabled")).toBeNull();
    // Hard row 2 is closed until hard row 1 is cleared.
    expect(document.querySelectorAll(".rmrowclone.locked").length).toBe(7);
    expect(document.querySelector(".rmcost")!.textContent).toContain("8");
    await fireEvent.click(screen.getAllByRole("button", { name: "Battle" })[0]!);
    await fireEvent.click(screen.getByRole("button", { name: /Start Battle/ }));
    expect(sent).toBe("hard");
  });
});

/**
 * A START BATTLE the server refuses (energy, a row gate) remounts this screen
 * in App - and it used to open on the world map, the team select gone
 * Started from row 3 on Hard,
 * the place comes back through prepPlaceOf - the one App uses - out of what
 * START hands App; handed in again as `resume`, the screen opens on that team
 * select, and START asks for the same fight.
 */
describe("Adventure after a refused START BATTLE", () => {
  beforeEach(() => localStorage.clear());
  const hardOpen = { ...account, stageClears: { nightfallen: { normal: 8, hard: 2 } } } as AccountView;
  const props = (over: Record<string, unknown>) => ({
    account: hardOpen, dungeons, onQuickPlay: noop, dungeonCleared: () => false, onClimb: noop, onToggleTeam: noop,
    onOpenReplay: noop, onCloseReplay: noop, onUnlockRegion: noop, quests: null, onClaimQuest: noop, onOpenQuests: noop, ...over,
  });

  it("opens on the team select it was started from, and starts the same fight from it", async () => {
    const starts: unknown[][] = [];
    const first = render(Adventure, { props: props({ onStartBattle: (...a: unknown[]) => starts.push(a) }) });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    await fireEvent.click(screen.getByRole("button", { name: "Level" })); // Hard
    await fireEvent.click(screen.getAllByRole("button", { name: "Battle" })[2]!); // row 3
    await fireEvent.click(screen.getByRole("button", { name: /Start Battle/ }));
    const [id, official, difficulty, island] = starts[0]! as [string, { location: number }, "normal" | "hard", string];
    const back = prepPlaceOf(island, official, difficulty);
    expect(back).toEqual({ region: "nightfallen", stage: 3, difficulty: "hard" });
    first.unmount();

    let done = 0;
    render(Adventure, { props: props({ onStartBattle: (...a: unknown[]) => starts.push(a), resume: { place: back, done: () => done++ } }) });
    expect(screen.getByText("- East"), "row 3's team select, not the map").toBeTruthy();
    expect(done, "told App it is open, so a later visit opens on the map").toBe(1);
    await fireEvent.click(screen.getByRole("button", { name: /Start Battle/ }));
    expect(starts[1]).toEqual([id, official, difficulty, island]);
  });

  it("opens on the map without one", async () => {
    render(Adventure, { props: props({ onStartBattle: noop }) });
    expect(await screen.findByRole("button", { name: "NELYCHBO" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Start Battle/ })).toBeNull();
  });
});

/**
 * Adventure on the PC layout (the developer, 2026-10-18): the village HUD
 * stands over it (App, pcLayout.ts pcHudBeside), so the map's own energy
 * plate goes - the HUD's top bar counts it. The house stays the way to the
 * village; the region menu gets the kit's back arrow beside it, one level up
 * to the world map, with no key cap. The phone's screen is unchanged.
 */
describe("Adventure on the PC layout", () => {
  let stopPc: () => void = () => {};
  const pc = (on: boolean) => {
    stopPc();
    const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
    stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
  };
  beforeEach(() => localStorage.clear());
  afterEach(() => pc(false));
  const props = (over: Record<string, unknown> = {}) => ({
    account: cleared, dungeons, onStartBattle: noop, onQuickPlay: noop, dungeonCleared: () => false, onClimb: noop,
    onToggleTeam: noop, onUnlockRegion: noop, quests: null, onClaimQuest: noop, onOpenQuests: noop, onClose: noop, onCasualStart: noop, onRankedQueue: noop, onRankedLeave: noop,
    onDevResetRegions: noop, onDevResetTutorial: noop, ...over,
  });

  it("draws no energy plate of its own, and a labelled VILLAGE button instead of the corner house", async () => {
    pc(true);
    const { container } = render(Adventure, { props: props() });
    expect(await screen.findByRole("button", { name: "NELYCHBO" })).toBeTruthy();
    expect(container.querySelector(".energychip")).toBeNull();
    const home = screen.getByRole("button", { name: "Back to the village" });
    // the developer, 2026-10-19: "a clear button back to the village"
    expect(home.classList.contains("villagebtn")).toBe(true);
    expect(home.textContent).toContain("Village");
    expect(container.querySelector(".homebtn"), "no corner house on PC").toBeNull();
    // the top bar alone stands over Adventure: nothing is laid out for a side menu
    expect((container.querySelector(".advwrap") as HTMLElement).style.getPropertyValue("--pc-left")).toBe("0px");
    expect(screen.queryByRole("button", { name: "Back to the map" }), "the arrow is the region menu's").toBeNull();
  });

  it("the region menu's arrow goes back to the world map, and the house still to the village", async () => {
    pc(true);
    let closed = 0;
    const { container } = render(Adventure, { props: props({ onClose: () => closed++ }) });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    const back = screen.getByRole("button", { name: "Back to the map" });
    expect(back.querySelector("kbd, .kbd"), "no key cap").toBeNull();
    await fireEvent.click(back);
    expect(container.querySelector(".regionmenu"), "the region menu closed").toBeNull();
    expect(screen.getByRole("button", { name: "NELYCHBO" })).toBeTruthy();
    expect(closed, "the arrow does not leave Adventure").toBe(0);
    await fireEvent.click(screen.getByRole("button", { name: "NELYCHBO" }));
    await fireEvent.click(screen.getByRole("button", { name: "Back to the village" }));
    expect(closed).toBe(1);
  });

  it("leaves the phone's screen as it was: its energy plate, the corner house, no arrow", async () => {
    pc(false);
    const { container } = render(Adventure, { props: props() });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    expect(container.querySelector(".energychip")).toBeTruthy();
    expect(container.querySelector(".homebtn")).toBeTruthy();
    expect(container.querySelector(".villagebtn")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back to the map" })).toBeNull();
  });

  it("puts Lord's Grave's boss on its pin - the server's boss of that row's fight, not its first enemy", async () => {
    pc(true);
    const mon = (heroId: string) => ({ ...enemy, heroId, name: heroId });
    // the list the server sends: wave 1, a skeleton first, and the fight's boss - a
    // banshee here, whom no config marks, so only the row's `boss` can put her there
    const list = dungeons.map((d) => (d.id === "nelychbo-boss"
      ? { ...d, enemies: [mon("skeleton"), mon("zombie")], boss: mon("lich"), rows: { 8: { enemies: [mon("witch")], laterWaveHeroIds: [], boss: mon("banshee") } } }
      : d)) as unknown as DungeonView[];
    render(Adventure, { props: props({ dungeons: list }) });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    const grave = screen.getByRole("button", { name: "8. Lord's Grave" });
    expect(grave.querySelector("img")?.getAttribute("src")).toBe(bakedMonsterAvatarUrl("banshee", MONSTER_KINDS.teamSelect));
    // the other pins carry their number, no monster
    expect(screen.getByRole("button", { name: "7. Square" }).querySelector("img")).toBeNull();
  });
});

/**
 * A row and its team select show the fight the battle fields there - the
 * server's `rows[n]` (GameService.fightAt: the published scene, the row's own
 * fight) - never the dungeon's config wave 1 padded with fillers. Until
 * 2026-10-18 Nelychbo 1-4 showed a skeleton, a gargoyle and two fillers while
 * its scene fields four banshees, and row 8 of any region showed the lich.
 */
describe("Adventure shows each location's real fight", () => {
  beforeEach(() => localStorage.clear());
  const mon = (heroId: string, name = heroId) => ({ ...enemy, heroId, name });
  const baked = (id: string, size: number) => `/heroes/baked/monsters/${id}/${size}.png?v=${BAKED_REV}`;
  const list = dungeons.map((d) => (d.id === "nelychbo-2"
    ? { ...d, enemies: [mon("skeleton"), mon("gargoyle")], boss: null, rows: { 4: { enemies: [1, 2, 3, 4].map(() => mon("banshee", "Banshee")), laterWaveHeroIds: [], boss: null } } }
    : d.id === "nelychbo-boss" ? { ...d, boss: null } : d)) as unknown as DungeonView[];
  const open = async () => {
    const r = render(Adventure, {
      props: {
        account: cleared, dungeons: list, onStartBattle: noop, onQuickPlay: noop, dungeonCleared: () => false,
        onClimb: noop, onToggleTeam: noop, onUnlockRegion: noop, quests: null, onClaimQuest: noop, onOpenQuests: noop, onClose: noop, onCasualStart: noop, onRankedQueue: noop,
        onRankedLeave: noop, onDevResetRegions: noop, onDevResetTutorial: noop,
      },
    });
    await fireEvent.click(await screen.findByRole("button", { name: "NELYCHBO" }));
    return r;
  };

  it("a row with a fight of its own draws that fight, the rows beside it the dungeon's", async () => {
    const { container } = await open();
    const rows = [...container.querySelectorAll(".rmrowclone")];
    const art = (row: Element) => [...row.querySelectorAll("img.rmsqart")].map((i) => i.getAttribute("src"));
    expect(art(rows[3]!), "row 4: its scene's four banshees").toEqual(Array(4).fill(baked("banshee", 48)));
    expect(art(rows[2]!), "row 3: the dungeon's own wave, nothing added").toEqual([baked("skeleton", 48), baked("gargoyle", 48)]);
  });

  it("the team select previews the same fight, and a row 8 whose fight has no boss shows no boss window", async () => {
    const { container } = await open();
    await fireEvent.click(screen.getAllByRole("button", { name: "Battle" })[3]!);
    const foes = [...container.querySelectorAll('.sq[title="View Banshee"] img.portrait')].map((i) => i.getAttribute("src"));
    expect(foes).toEqual(Array(4).fill(baked("banshee", 176)));
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await fireEvent.click(screen.getAllByRole("button", { name: "Battle" })[7]!);
    expect(screen.getByText("- Lord's Grave")).toBeTruthy();
    expect(container.querySelector(".sq.boss"), "no boss marked: no hard-coded lich").toBeNull();
  });
});
