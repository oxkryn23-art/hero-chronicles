/**
 * The PC layout's obsidian pass (the developer, 2026-10-31): Summon's buttons say
 * their price in words with no picture of the scroll, and the Arena's gates
 * carry nothing under their names - that line lives in the hover card.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import Summon from "./Summon.svelte";
import ArenaModes from "./ArenaModes.svelte";
import { installPcLayout, PC_QUERY } from "./pcLayout";
import type { AccountView } from "./api";

const account = (over: Partial<AccountView> = {}) => ({
  id: "demo", gold: 0, energy: 120, energyCap: 120, scrolls: 40, premiumScrolls: 40, playerLevel: 1, pvpRating: 777, pvpWins: 3, pvpLosses: 4,
  pity: 2, pityThreshold: 30, freeRollReady: false, freeRollInMs: 1000, heroes: [], activeTeam: ["a"], ...over,
}) as unknown as AccountView;
const noop = () => {};

let stop: () => void = () => {};
const pc = (on: boolean) => {
  stop();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stop = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));

const summon = (isPc: boolean, a = account()) => render(Summon, { props: { account: a, lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop, pc: isPc } }).container;

describe("Summon's buttons", () => {
  it("on the PC layout name the scroll in words, with no picture on them", () => {
    const c = summon(true);
    const buttons = [...c.querySelectorAll(".actions .pbtn")];
    expect(buttons.map((b) => b.textContent?.replace(/\s+/g, " ").trim())).toEqual(["SUMMON 1 Basic Scroll", "SUMMON ×10 10 Basic Scrolls"]);
    expect(c.querySelectorAll(".actions img")).toHaveLength(0);
  });
  it("say Free roll when the server says one is ready", () => {
    const c = summon(true, account({ freeRollReady: true }));
    expect(c.querySelector(".actions .pbtn .psub")?.textContent).toBe("Free roll");
  });
  it("keep the scroll's picture off the PC layout", () => {
    const c = summon(false);
    expect(c.querySelectorAll(".actions img.pcoin").length).toBeGreaterThan(0);
  });
  it("show the odds of the scroll in hand from the server's own table", () => {
    const c = summon(true);
    expect(c.querySelector(".rates")?.textContent).toContain("52.8%");
  });
  it("draw no frame art on the PC layout, and keep it off the PC layout", () => {
    expect(summon(true).querySelectorAll(".actions canvas")).toHaveLength(0);
    expect(summon(false).querySelectorAll(".actions canvas").length).toBeGreaterThan(0);
  });
});

describe("Summon's PC window", () => {
  const pull = (i: number, rarity: string, name: string, heroId = "rogue") => ({ summonId: `s${i}`, heroId, name, rarity, instanceId: `i${i}`, free: false, premium: false, pityBefore: 0, pityAfter: 0, pityForced: false });
  const mount = (recent: unknown[], over: Partial<AccountView> = {}) =>
    render(Summon, { props: { account: account(over), lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop, pc: true, recent: recent as never } }).container;

  it("lists the last summons as rows of portrait, name and rarity, newest first", () => {
    const c = mount([pull(1, "mythical", "Zed"), pull(2, "epic", "Yana")]);
    const rows = [...c.querySelectorAll(".recent .lrow")];
    expect(rows.map((r) => r.querySelector(".lname")?.textContent)).toEqual(["Zed", "Yana"]);
    expect(rows.map((r) => r.querySelector(".lrar")?.textContent)).toEqual(["mythical", "epic"]);
    expect(rows[0]!.querySelector(".rtile")?.classList.contains("mythical")).toBe(true);
  });

  it("says so when nothing was summoned this session", () => {
    expect(mount([]).querySelector(".recent .rnone")).not.toBeNull();
  });

  it("says which scroll the odds are for, and its note the account's own threshold", async () => {
    const c = mount([], { pityThreshold: 44 });
    expect(c.querySelector(".rates .rtitle")?.textContent).toContain("Basic Scroll");
    expect(c.querySelector(".rates .rnote")?.textContent).toContain("Pull 44 ");
    await fireEvent.click(c.querySelector(".card.premium")!);
    expect(c.querySelector(".rates .rtitle")?.textContent).toContain("Premium Scroll");
    expect(c.querySelector(".card.premium")?.classList.contains("on")).toBe(true);
  });

  it("shows no SELECTED badge and no price on the PC cards; the phone keeps both", () => {
    const c = mount([]);
    expect(c.querySelector(".card .badge, .card .cost")).toBeNull();
    expect(c.querySelector(".card.basic .owned")?.textContent).toBe("Owned 40");
    expect(summon(false).querySelector(".card .badge")).not.toBeNull();
    expect(summon(false).querySelector(".card .cost")).not.toBeNull();
  });
});

describe("the Arena's gates on the PC layout", () => {
  it("show no line under a name, and the hover card holds what it said", () => {
    pc(true);
    const { container } = render(ArenaModes, { props: { account: account(), busy: false, onCasual: noop, onRanked: noop, onExit: noop } as never });
    expect(container.querySelectorAll(".gate > .st")).toHaveLength(0);
    const ranked = [...container.querySelectorAll(".gate")].find((g) => g.querySelector(".ban")?.textContent === "RANKED");
    expect(ranked?.querySelector(".card .cst")?.textContent).toContain("777");
  });
});
