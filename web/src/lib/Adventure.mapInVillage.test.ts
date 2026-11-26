/**
 * Adventure on the PC layout with the map in the village (world/sharedMap.ts):
 * it mounts no map of its own, covers nothing when the map is up, and drives the
 * one map through its stores; the region menu and the Arena stay its own. The
 * chain from the press to the App's state is read off App.svelte, as
 * arenaReturn.test.ts does, because App does not mount in jsdom.
 */
import { render, screen, fireEvent, cleanup } from "@testing-library/svelte";
import { get } from "svelte/store";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Adventure from "./Adventure.svelte";
import type { AccountView, DungeonView } from "./api";
import { installPcLayout, pcMapRect, PC_QUERY } from "./pcLayout";
import { isleBoxFrame, isleFrame, NELYCHBO_ISLE, regionBox } from "./world/isleFrame";
import { mapApi, mapFlying, mapHost, mapReady, mapProgress, NO_MAP_HOST } from "./world/sharedMap";

// jsdom has no Web Animations: the region screen's fade out (Adventure `out:fade`) ends at once
Element.prototype.animate ??= function () {
  const a = { onfinish: null as null | (() => void), cancel() {}, finished: Promise.resolve(), currentTime: 0 };
  setTimeout(() => a.onfinish?.(), 0);
  return a as never;
};

const account = {
  playerLevel: 5, dungeonWins: {}, quickPlayUnlockWins: 5, notifications: { unread: 0, items: [] }, tutorialDone: true,
  tower: { floor: 0, next: 1 }, activeTeam: [], heroes: [], unlockedRegions: ["nelychbo"],
} as unknown as AccountView;
const dungeons = [{ id: "nelychbo-1", name: "Forest I", energyCost: 6, hardEnergyCost: 8, enemies: [] }] as unknown as DungeonView[];
const noop = () => {};
const props = (over: Record<string, unknown> = {}) => ({
  account, dungeons, onStartBattle: noop, onQuickPlay: noop, dungeonCleared: () => false, onClimb: noop, onToggleTeam: noop,
  onUnlockRegion: noop, onClose: noop, onCasualStart: noop, onRankedQueue: noop, onRankedLeave: noop,
  onDevResetRegions: noop, onDevResetTutorial: noop, quests: [], onClaimQuest: noop, onOpenQuests: noop, ...over,
});

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};

beforeEach(() => { pc(true); mapReady.set(true); mapHost.set(NO_MAP_HOST); mapProgress.set(0); });
afterEach(() => { cleanup(); stopPc(); pc(false); stopPc(); mapReady.set(false); mapApi.set(null); mapFlying.set(false); });

describe("Adventure over the map in the village", () => {
  it("mounts no map of its own, and no cover when the map is up", async () => {
    const onMapLoadingChange = vi.fn();
    const { container } = render(Adventure, { props: props({ onMapLoadingChange }) });
    await tick();
    expect(container.querySelector(".worldmapwrap"), "a second Phaser game").toBeNull();
    expect(container.querySelector(".maploading"), "a press wakes it, no loading").toBeNull();
    expect(onMapLoadingChange).toHaveBeenLastCalledWith(false);
    expect(container.querySelector(".advwrap.sharedmap")).toBeTruthy();
  });

  it("a press that came before the map: the cover, until it is up", async () => {
    mapReady.set(false);
    const { container } = render(Adventure, { props: props() });
    await tick();
    expect(container.querySelector(".maploading")).toBeTruthy();
    expect(get(mapHost).inert, "no press on a map under a cover").toBe(true);
  });

  it("hands the map its press, its flights and its cards, and takes them back on the way out", async () => {
    const { unmount } = render(Adventure, { props: props() });
    await tick();
    const h = get(mapHost);
    expect(h.inert).toBe(false);
    expect(h.flyInto).toContain("nelychbo");
    expect(h.flyInto).toContain("arena");
    expect(Object.keys(h.hoverInfo)).toEqual(["arena"]);
    expect(h.onEnter).toBeTypeOf("function");
    unmount();
    expect(get(mapHost)).toEqual(NO_MAP_HOST);
  });

  it("a press on an island opens its own view over the map, which goes inert; the arrow comes back and flies home", async () => {
    const flyHome = vi.fn();
    mapApi.set({ flyHome, checkUnlocks: () => Promise.resolve([]) });
    const { container } = render(Adventure, { props: props() });
    await tick();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    expect(get(mapHost).inert).toBe(true);
    expect(container.querySelector(".advwrap.sharedmap"), "the map is no longer the screen").toBeNull();
    expect(container.querySelector(".regionmenu, .regionwrap")).toBeTruthy();
    expect(flyHome).not.toHaveBeenCalled();
    await fireEvent.click(container.querySelector(".backbtn")!);
    await tick();
    expect(flyHome).toHaveBeenCalled();
    expect(get(mapHost).inert).toBe(false);
  });

  it("no corner VILLAGE button: on the map, beside a region and beside a team select the side menu has that row", async () => {
    const { container } = render(Adventure, { props: props() });
    await tick();
    expect(container.querySelector(".villagebtn")).toBeNull();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    expect(container.querySelector(".regionwrap")).not.toBeNull();
    expect(container.querySelector(".villagebtn"), "beside the region").toBeNull();
    await fireEvent.click(container.querySelector(".pin:not(.lock)")!);
    await tick();
    expect(container.querySelector(".nlveil")).not.toBeNull();
    expect(container.querySelector(".villagebtn"), "beside the team select").toBeNull();
  });

  it("the region's screen stands in the map's rectangle, its menu at its scaled width", async () => {
    const { container } = render(Adventure, { props: props() });
    await tick();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    const wrap = container.querySelector(".regionwrap.inrect") as HTMLElement;
    const W = window.innerWidth, H = window.innerHeight;
    const { rect, menuW, k } = regionBox(W, H);
    expect(rect).toEqual(pcMapRect(W, H));
    expect([wrap.style.left, wrap.style.top, wrap.style.width, wrap.style.height]).toEqual([`${rect.left}px`, `${rect.top}px`, `${rect.width}px`, `${rect.height}px`]);
    expect(wrap.style.getPropertyValue("--rm-w")).toBe(`${menuW}px`);
    const img = container.querySelector(".isle.over .isleimg") as HTMLElement;
    expect(parseFloat(img.style.getPropertyValue("--k"))).toBeCloseTo(k, 9);
    expect(container.querySelector(".advwrap.inbox")).not.toBeNull();
  });

  it("the team select stands in the same rectangle, on the map's own canvas under the region's shade", async () => {
    const { container } = render(Adventure, { props: props() });
    await tick();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    await fireEvent.click(container.querySelector(".pin:not(.lock)")!);
    await tick();
    const W = window.innerWidth, H = window.innerHeight;
    const rect = pcMapRect(W, H);
    const place = (e: HTMLElement) => [e.style.left, e.style.top, e.style.width, e.style.height];
    const want = [`${rect.left}px`, `${rect.top}px`, `${rect.width}px`, `${rect.height}px`];
    const veil = container.querySelector(".nlveil.inbox") as HTMLElement;
    expect(place(veil)).toEqual(want);
    expect(place(container.querySelector(".prepbox") as HTMLElement)).toEqual(want);
    // sized and centred by the rules of the whole window, in that box
    expect(veil.style.getPropertyValue("--aw")).toBe(`${rect.width}px`);
    expect(veil.style.getPropertyValue("--ah")).toBe(`${rect.height}px`);
    expect(veil.style.getPropertyValue("--cx")).toBe(`${rect.width / 2}px`);
    expect(veil.style.getPropertyValue("--cy")).toBe(`${rect.height / 2}px`);
    // the region's own screen is still fading out under it, for 200 ms
    expect(container.querySelector(".prepbox .isle.over .pin"), "no pins under the panel").toBeNull();
    expect(container.querySelector(".prepbox .isle.over"), "the region's shade").not.toBeNull();
    expect(container.querySelector(".isle.behind"), "no blurred picture of its own").toBeNull();
    expect(container.querySelector(".prepdim")).toBeNull();
    expect(container.querySelector(".advwrap.inbox")).not.toBeNull();
  });

  it("the team select's Drop Info and a foe's window stand in that rectangle too, sized from it", async () => {
    const { container } = render(Adventure, { props: props() });
    await tick();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    await fireEvent.click(container.querySelector(".pin:not(.lock)")!);
    await tick();
    await fireEvent.click(container.querySelector(".nlart .framebtn")!);
    await tick();
    const W = window.innerWidth, H = window.innerHeight;
    const { rect, dropW } = regionBox(W, H);
    const b = container.querySelector(".popbox.inrect") as HTMLElement;
    expect([b.style.left, b.style.top, b.style.width, b.style.height]).toEqual([`${rect.left}px`, `${rect.top}px`, `${rect.width}px`, `${rect.height}px`]);
    expect(b.style.getPropertyValue("--drop-w")).toBe(`${dropW}px`);
    expect(b.querySelector(".veil")).not.toBeNull();
  });

  it("Drop Info stands in the box, as a fight's fixed layers do", async () => {
    const { container } = render(Adventure, { props: props() });
    await tick();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    await fireEvent.click(container.querySelector(".rmdropinfo")!);
    await tick();
    const b = container.querySelector(".dropbox.inrect") as HTMLElement;
    const { rect, dropW } = regionBox(window.innerWidth, window.innerHeight);
    expect(b.style.left).toBe(`${rect.left}px`);
    expect(b.style.getPropertyValue("--drop-w")).toBe(`${dropW}px`);
    expect(b.querySelector(".veil")).not.toBeNull();
  });

  it("keeps the unlock reveal: it plays on the shared map once it is on screen", async () => {
    const checkUnlocks = vi.fn(() => Promise.resolve(["hellvorge"]));
    const onUnlockRegion = vi.fn();
    mapApi.set({ checkUnlocks });
    render(Adventure, { props: props({ onUnlockRegion }) });
    await tick();
    expect(checkUnlocks).toHaveBeenCalled();
    await Promise.resolve();
    await tick();
    expect(onUnlockRegion).toHaveBeenCalledWith("hellvorge");
  });

  it("no reveal under the camera's move: it plays once the camera has landed", async () => {
    const checkUnlocks = vi.fn(() => Promise.resolve([]));
    mapApi.set({ checkUnlocks });
    mapFlying.set(true);
    render(Adventure, { props: props() });
    await tick();
    expect(checkUnlocks).not.toHaveBeenCalled();
    mapFlying.set(false);
    await tick();
    expect(checkUnlocks).toHaveBeenCalled();
  });

  it("names Nelychbo as a close-up, and with one the screen is built before the camera lands and on show after", async () => {
    const { container } = render(Adventure, { props: props() });
    await tick();
    expect(get(mapHost).closeUps).toEqual({ nelychbo: NELYCHBO_ISLE.focus });
    let land = () => {};
    mapApi.set({ scene: { landing: new Promise<void>((ok) => { land = ok; }) }, checkUnlocks: async () => [] });
    await tick();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    expect(container.querySelector(".regionwrap.arriving"), "built, and not on show").not.toBeNull();
    expect(container.querySelector(".isle.over.arriving")).not.toBeNull();
    land();
    await new Promise((ok) => setTimeout(ok, 0));
    await tick();
    expect(container.querySelector(".regionwrap")).not.toBeNull();
    expect(container.querySelector(".regionwrap.arriving")).toBeNull();
  });

  it("over the map's own canvas it draws the pins in the camera's box, with no picture of its own", async () => {
    const { container } = render(Adventure, { props: props() });
    await tick();
    get(mapHost).onEnter!("nelychbo");
    await tick();
    const box = container.querySelector(".isle.over .isleimg") as HTMLElement;
    expect(box.style.backgroundImage).toBe("");
    const f = isleBoxFrame(window.innerWidth, window.innerHeight, NELYCHBO_ISLE.focus);
    const { rect } = regionBox(window.innerWidth, window.innerHeight);
    expect(parseFloat(box.style.height)).toBeCloseTo(f.mh);
    expect(parseFloat(box.style.left)).toBeCloseTo(f.left - rect.left);
    expect(parseFloat(box.style.top)).toBeCloseTo(f.top - rect.top);
    expect(container.querySelector(".isle.over .isleplq"), "the name is the map's own").toBeNull();
    expect(container.querySelectorAll(".isle.over .pin")).toHaveLength(NELYCHBO_ISLE.pins.length);
  });

  it("the dev tools stay reachable on the map", async () => {
    const { container } = render(Adventure, { props: props({ account: { ...account, devTools: true } }) });
    await tick();
    expect(container.querySelector(".worldtest")).toBeTruthy();
  });
});

describe("the phone", () => {
  it("keeps its own map, its cover and its own house, whatever the flag says", async () => {
    pc(false);
    mapReady.set(true);
    const { container } = render(Adventure, { props: props() });
    await tick();
    expect(container.querySelector(".worldmapwrap")).toBeTruthy();
    expect(container.querySelector(".maploading")).toBeTruthy();
    expect(container.querySelector(".homebtn")).toBeTruthy();
    expect(container.querySelector(".advwrap.shared")).toBeNull();
    expect(get(mapHost), "the shared map's stores stay out of it").toEqual(NO_MAP_HOST);
  });
});

describe("App's half", () => {
  const app = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8").replace(/\r\n/g, "\n");
  const fn = (name: string, len: number) => app.slice(app.indexOf(name), app.indexOf(name) + len);

  it("a window opened from the map remembers it, whichever window it became", () => {
    expect(fn("async function onNav(", 2200)).toContain(`mapBehind = mapInVillage($pcLayout) && t !== "dungeons" && (activeScreen === "dungeons" || mapBehind);`);
  });
  it("closing it goes back to the map; the Arena's gates go back to the Arena first", () => {
    const close = fn("function closeScreen()", 900);
    expect(close).toContain(`const backToMap = mapInVillage($pcLayout) && mapBehind && activeScreen !== "dungeons";`);
    expect(close.indexOf("if (backToArena)")).toBeLessThan(close.indexOf("else if (backToMap)"));
  });
  it("VILLAGE forgets both", () => {
    const go = fn("function goVillage()", 200);
    expect(go).toContain("mapBehind = false;");
    expect(go).toContain("arenaBack.forget();");
    expect(app).toContain(`onVillage={portPhase ? () => leaveFor("village") : goVillage}`);
  });
  it("ADVENTURE pressed over its own map goes back the way it came", () => {
    expect(fn("async function onNav(", 2200)).toContain(`if (mapLive && t === "dungeons") { closeScreen(); return; }`);
  });
  it("the press keeps the village drawing and the music waiting; going back, the village freezes for the move to land on", () => {
    const nav = fn("async function onNav(", 2200);
    expect(nav).toContain(`const flying = mapInVillage($pcLayout) && t === "dungeons" && !mapStage;`);
    expect(nav).toContain(`if (flying) { villageHold.set("awake"); mapFlying.set(true); }`);
    expect(fn("function closeScreen()", 700)).toContain(`if (mapStage && !backToMap && !backToArena) { villageHold.set("sleep"); mapFlying.set(true); }`);
    expect(app).toContain(`else if (advMapShown && !$mapFlying) playMusic("music.worldmap");`);
  });
  it("no round trip stands between the press and the map; other screens and the phone wait as ever", () => {
    expect(app).toContain(`const needsLoad = TAB_NEEDS_LOAD.has(t) && !(t === "dungeons" && mapInVillage($pcLayout));`);
  });
  it("the village sleeps under the map, a window over it included", () => {
    expect(app).toContain(`covered={activeScreen === "dungeons" || (activeScreen === "summon" && !$pcLayout) || mapStage || portPhase}`);
  });
});
