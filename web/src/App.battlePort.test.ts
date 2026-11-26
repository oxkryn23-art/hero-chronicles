import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// App has no render test (it needs the whole server): its wiring of every way into and out
// of a fight is held here by its source, and played live by tools/battle_viewport/paths.cjs.
const read = (f: string) => readFileSync(resolve(__dirname, f), "utf8").replace(/\r\n/g, "\n");
const app = read("App.svelte");
const fn = (name: string, len = 1400) => {
  const at = app.indexOf(name);
  expect(at, name).toBeGreaterThan(-1);
  return app.slice(at, at + len);
};

describe("every way into a fight loads in the box", () => {
  it.each(["async function startBattle(", "async function climbTower()", "async function casualStart(", "async function enterRankedBattle(", "async function resumeFight(", "async function resumePve("])("%s", (name) => {
    const body = fn(name);
    const mark = body.indexOf("battleLoad = true;"), phase = body.indexOf('phase = "loading";');
    expect(mark).toBeGreaterThan(-1);
    expect(mark).toBeLessThan(phase);
  });

  it("nothing else does: the login's loading screen stays the whole window's", () => {
    // the four starts and the two ways back into a fight a reload left (resumeFight, resumePve; 2026-11-10)
    expect(app.match(/battleLoad = true;/g)).toHaveLength(6);
    expect(app).toContain('$effect(() => { if (phase === "home") battleLoad = false; });');
    expect(app).toContain('{#if phase === "loading" && !portPhase}');
    expect(app).toContain('{#if phase === "loading" && portPhase}');
  });
});

describe("around the fight", () => {
  it("the village stays mounted, covered, with its chat", () => {
    expect(app).toContain('{:else if (phase === "home" || portPhase) && account}');
    expect(app).toContain('covered={activeScreen === "dungeons" || (activeScreen === "summon" && !$pcLayout) || mapStage || portPhase}');
    expect(app).toContain("fight={portPhase}");
    expect(app).toContain("chatOver={portPhase || regionLive || prepLive || pickBox || (advMapLoading && mapInVillage($pcLayout))}");
    // ...polled in the box too, but not under the fight's loading cover (on a slow link the 4 s polls stacked up in front of the fight's sheets).
    expect(app).toContain('if ((phase !== "home" && !portPhase) || battleWarming) return;\n    void loadChat();');
  });

  it("a region's screen in the box keeps the side menu and the chat, and its windows close back to a map at rest", () => {
    expect(app).toContain('const regionLive = $derived(mapInVillage($pcLayout) && activeScreen === "dungeons" && advView === "region");');
    expect(app).toContain("regionView={regionLive || prepLive || pickBox}");
    expect(app).toContain("regionLive={regionLive || prepLive || pickBox}");
    expect(fn("async function onNav(", 1600)).toContain('if ((regionLive || prepLive) && t !== "dungeons") void get(mapApi)?.flyHome?.();');
  });

  it("the menu asks; nothing navigates straight from a fight", () => {
    expect(app).toContain("onNav={(t) => (portPhase ? leaveFor(t) : void onNav(t as Tab))}");
    expect(app).toContain('onVillage={portPhase ? () => leaveFor("village") : goVillage}');
    expect(app).toContain("battle={portPhase}");
  });

  it("a fight's exit passes no event for `then`", () => {
    expect(app).toContain("onExit={() => toLobby()}");
  });
});

describe("the way out", () => {
  it("in the box the screens stay open; off it, as it always was", () => {
    const body = fn("function toLobby(then");
    expect(body).toContain("lobbyNow(false);");
    expect(body).toContain("lobbyNow(true);");
    expect(fn("function lobbyNow(", 700)).toContain("if (closeScreens) activeScreen = null;");
  });

  it("the tutorial's fight goes on in the village, by the camera's way", () => {
    expect(fn("function toLobby(then")).toContain('if (back === "village") goVillage();');
  });

  it("Adventure closes a team select that has done its work, only then", () => {
    const adv = read("lib/Adventure.svelte");
    expect(adv).toContain('if (untrack(() => view) === "prep") view = "region";');
    expect(fn("function toLobby(then")).toContain("battlesLeft++;");
    // a refused start leaves the team select as it is
    expect(fn("async function startBattle(", 6000)).toContain("if (back && !portPhase) advResume");
  });
});

describe("the map's own loading cover", () => {
  it("leaves the HUD around it, with the map in the village's screen", () => {
    expect(app).toContain("adventureLoading: contentLoading || (advMapLoading && !mapInVillage($pcLayout))");
  });
  it("stands in the map's rectangle", () => {
    const adv = read("lib/Adventure.svelte");
    expect(adv).toContain('class="maploading" class:inrect={sharedMap}');
    expect(adv).toContain("style:left={sharedMap ? `${PC_MAP_INSETS.left}px` : null}");
  });
});

describe("the team select (the developer, 2026-11-01: the living smoke again)", () => {
  const prep = read("lib/BattlePrep.svelte");
  it("is the art panel with its smoke, on the PC too: no second layout", () => {
    expect(prep).toContain("<SmokeBg src={bgUrl} softIn={!!box} />");
    expect(prep).toContain('<div class="nlveil" class:pc class:inbox={!!box}');
    expect(prep).not.toMatch(/\{:else\}\s*<div class="nlveil">/);
    expect(prep).not.toContain("prepRoster");
  });
  it("stands in the middle of the space under the top bar", () => {
    expect(prep).toContain("--cy: calc(var(--pc-top, 0px) + var(--ah) * 0.5);");
    expect(prep).toContain("--cx: calc(var(--pc-left, 0px) + var(--aw) / 2);");
  });
  it("keeps what came later: the energy lock, the real foes, the boss, the tutorial's targets", () => {
    expect(prep).toContain("use:lockHint={startLock}");
    expect(prep).toContain('bakedMonsterAvatarUrl(boss.heroId, MONSTER_KINDS.boss)');
    expect(prep).toContain('id: "prep-start", ready: teamFull');
    expect(prep).toContain('"prep-roster"');
  });
  it("the Arena's pick has the smoke on the PC layout alone", () => {
    const pick = read("lib/arena/RankedPick.svelte");
    expect(pick).toContain("{#if kitWindow}");
    expect(pick).toContain("const kitWindow = $derived($pcLayout);");
    expect(pick).toContain('<div class="rp-smoke" aria-hidden="true"><SmokeBg showArt={false}');
  });
  it("neither knows anything of the box, and both stand outside its element", () => {
    for (const f of ["lib/BattlePrep.svelte", "lib/arena/RankedPick.svelte", "lib/arena/TrialPreview.svelte"]) {
      expect(read(f), f).not.toMatch(/battleport|battlePort|portPhase|BATTLE_IN_VIEWPORT/);
    }
    const host = app.indexOf('<div class="battlehost"');
    expect(host).toBeGreaterThan(-1);
    expect(app.indexOf("<Adventure\n")).toBeLessThan(host);
    expect(app.indexOf("<RankedPick\n")).toBeLessThan(host);
    expect(app.indexOf("<TrialPreview\n")).toBeLessThan(host);
    expect(app.indexOf("<Battle\n")).toBeGreaterThan(host);
  });
  it("every team select keeps the map's rectangle's HUD and folded chat, and the screen under a pick goes as under a fight", () => {
    expect(app).toContain('const prepLive = $derived(mapInVillage($pcLayout) && activeScreen === "dungeons" && advView === "prep");');
    expect(app).toContain("const pickBox = $derived(mapInVillage($pcLayout) && pcHudShown && !!rankedPick && !portPhase);");
    expect(app).toContain("regionLive={regionLive || prepLive || pickBox}");
    expect(app).toContain("regionView={regionLive || prepLive || pickBox}");
    expect(app).toContain("chatOver={portPhase || regionLive || prepLive || pickBox ||");
    expect(app).toContain('class:under={portPhase || pickBox}');
    expect(app).toContain("pcPickArea({ mapInVillage: mapInVillage($pcLayout), hud: pcHudShown, adventure: pcAdventure })");
    expect(app.match(/area=\{pickArea\}/g)?.length, "the pick and the preview").toBe(2);
    expect(app).toContain("if ((regionLive || prepLive) && t !== \"dungeons\") void get(mapApi)?.flyHome?.();");
  });
  it("a pick on its way into a fight stays until the fight's box is up, and takes no press", () => {
    expect(app).toContain("pickFade = window.setTimeout(() => (pickDrawn = null), PORT_FADE_MS)");
    expect(app).toContain("inert={pickGoing}");
    for (const f of ["rankedPickChange(heroIds: string[])", "rankedPickConfirm(heroIds: string[])", "trialReady()"]) {
      expect(app.slice(app.indexOf(`function ${f}`), app.indexOf(`function ${f}`) + 120), f).toContain("!rankedPick");
    }
  });
  it("the pick's windows are handed the held pick, which never goes null: a late prop read as they go throws nothing", () => {
    // `get pick` / `get view` are getters onto what App passes; onto `pickDrawn` they threw "reading 'view'" once it was null
    const start = app.indexOf("{#if pickDrawn && pickHeld && account}");
    expect(start).toBeGreaterThan(-1);
    const block = app.slice(start + "{#if pickDrawn && pickHeld && account}".length, app.indexOf("</div>\n{/if}", start));
    expect(block).toContain("<RankedPick");
    expect(block).toContain("<TrialPreview");
    expect(block).not.toMatch(/pickDrawn/);
    expect(block.match(/pickHeld\./g)?.length).toBeGreaterThanOrEqual(9);
    expect(app.match(/\bpickHeld = (?!\$state)[^;]+;/g)).toEqual(["pickHeld = now;"]);
  });
  it("its HUD is decided as before while no fight is on", () => {
    expect(app).toContain("over={!portPhase && (pcAdventure");
    expect(app).toContain('const pcHudShown = $derived(portPhase || ($pcLayout && phase === "home"');
  });
});
