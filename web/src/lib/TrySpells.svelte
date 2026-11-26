<script lang="ts">
  /**
   * TRY SPELLS - Sprite Lab's tab for seeing a spell exactly as the battle
   * plays it (2026-10-06).
   *
   * The stage IS the battle: the real Battle.svelte, fed the real engine's log
   * from a local sandbox (trySpells.ts) in the shape the server sends - so a
   * cast plays with the battle's own animation, sounds, effects, hit timing,
   * numbers, HP bars, effect pills and deaths, through the same code. Nothing
   * talks to the server and nothing is saved.
   *
   * Pick a fighter (hero or monster) by clicking its body; its spells and its
   * other animations appear under it. A spell aimed at one fighter waits for a
   * click on the target (ringed red, as Sprite Lab marks a target); one aimed
   * at a whole side, or at the caster, casts at once. "Default target" casts
   * at the weakest fighter the spell can reach.
   *
   * The place is picked as the world map picks it - region, location, wave -
   * and fields what a fight started there fields (trySpells.ts fightAt), with
   * the location's published scene: its background and figure places. The
   * published scenes are read from the server once, on open (a read; nothing
   * is written).
   */
  import { onMount, onDestroy } from "svelte";
  import Battle from "./Battle.svelte";
  import { HERO_SHEETS, hasSheet, bodyAspectOf, artIdOf, type AnimName } from "./heroAnims";
  import { DEFAULT_CONFIG } from "../../../src/game/config";
  import { isChapterBossDungeon, sceneRegionOf } from "../../../src/game/regionStages";
  import type { SceneReader } from "../../../src/game/scene-dungeon";
  import { api } from "./api";
  import { play as playAudio } from "./audio";
  import { DEATH_VOICE, hitVoiceRotation, voiceKindOf } from "./audio/voiceCues";
  import { readOfficialScene, seedOfficialCache, publishOfficialScene, sizeOf, describePatch, type OfficialScene } from "./officialScene";
  import { isEmptyPatch } from "../../../src/game/official-scene-patch";
  import { LINE_UP_GAP, gapWorldToPct } from "./labFormation";
  import { HUD_Z } from "./combat/hudLayers";
  import { shieldCanvas } from "./shieldCanvas";
  import {
    cast, createSandbox, defaultTarget, fightAt, hasCritTake, heroLabel, heroesMatching, layoutPatch, layoutScene, locationsOf, sceneKeyOf, pickableHeroes, regionList, revive, setImmortal, targetsFor, unitOf,
    viewOf, wavesOf, type Sandbox,
  } from "./trySpells";

  let { onBack = () => {} }: { onBack?: () => void } = $props();

  const regions = regionList();
  /**
   * What stacks over what (2026-10-07): the fighter boxes over the battle's
   * HUD - its 3x button sat over ally slot 1 and a click on the fighter
   * changed the speed - the caster's panel over the boxes, the bar over all.
   * Stacking alone is not enough: the HUD is a Phaser canvas, and Phaser
   * takes a press anywhere on the window as a press on its canvas, so every
   * one of these also stops its presses on the way up (shieldCanvas).
   */
  const LAYER = { boxes: HUD_Z.hotzone + 10, panel: HUD_Z.hotzone + 20, bar: HUD_Z.hotzone + 30 };
  const heroes = pickableHeroes(hasSheet);

  // ---- LAYOUT (round 3): line up round the picked fighter, gap, sizes; preview here, publish to the location ----
  let layoutOpen = $state(false);
  /** The draft shown in place of the published scene while the panel has changed something; undefined: the published one. */
  let draft = $state.raw<OfficialScene | null | undefined>(undefined);
  /** The sides Line up moved in the draft - with the sizes changed, all that Publish sends. */
  let linedUp = $state<("heroes" | "enemies")[]>([]);
  let gapPct = $state(+gapWorldToPct(LINE_UP_GAP, 16 / 9).toFixed(1));
  let tiltDeg = $state(6);
  let sizePct = $state({ hero: 100, monster: 100, boss: 100 });
  let layoutNote = $state("");
  let sceneSlots = $state<{ ally: string[]; enemy: string[] }>({ ally: [], enemy: [] });
  /** The map's aspect - the scene's background, loaded once it is known. */
  let mapAspect = $state(16 / 9);
  /** The hero search: by name or element. Each picker keeps its own pick even when the search does not find it. */
  let find = $state("");
  const found = $derived(heroesMatching(heroes, find));
  const pickable = (current: string) => (found.includes(current) ? found : [current, ...found]);
  const nameOf = (id: string) => DEFAULT_CONFIG.heroes[id]?.name ?? id;
  /** The published Sprite Lab scenes, as the battle reads them (officialScene.ts). */
  const scenes: SceneReader = { get: (key) => readOfficialScene(key) ?? undefined };
  /** Bumped when the published scenes arrive, so the waves offered are read again. */
  let scenesSeen = $state(0);

  /** What the tab opens with: a mixed team in Nelychbo's Outskirts (1-1), its first wave. */
  const START = { island: "nightfallen", location: 1, wave: 0, team: ["mesna", "lena", "flena", "feekin"], level: 20 };
  let island = $state(START.island);
  let location = $state(START.location);
  let wave = $state(START.wave);
  let team = $state([...START.team]);
  let level = $state(START.level);
  let speed = $state(1);
  /** No HP under 1, nobody dies - kept across Reset and Revive. */
  let immortal = $state(false);

  const first = createSandbox({ ...START, team: [...START.team], seed: `try-${Date.now()}` }, scenes);
  let sb = $state.raw<Sandbox>(first);
  let caster = $state<string | null>(null);
  let pending = $state<string | null>(null); // a single-target spell waiting for its target
  /** Who the last cast was aimed at - one fighter, or a whole side - ringed red. */
  let targets = $state<string[]>([]);
  let battle = $state(viewOf(first, null));

  const locations = $derived(locationsOf(island));
  const waves = $derived.by(() => {
    void scenesSeen; // read again once the published scenes arrive
    return wavesOf(fightAt(island, location, scenes));
  });

  const sceneKey = $derived(sceneKeyOf(sceneRegionOf(island), location, wave));
  const published = $derived.by(() => { void scenesSeen; return readOfficialScene(sceneKey); });
  // a new place drops the draft and reads its own sizes
  $effect(() => {
    const p = published;
    draft = undefined;
    linedUp = [];
    sizePct = { hero: Math.round(sizeOf(p, "hero") * 100), monster: Math.round(sizeOf(p, "monster") * 100), boss: Math.round(sizeOf(p, "boss") * 100) };
  });
  $effect(() => {
    const url = published?.bg;
    if (!url) return;
    const img = new Image();
    img.onload = () => { if (img.naturalHeight > 0) mapAspect = img.naturalWidth / img.naturalHeight; };
    img.src = url;
  });
  const anchorOf = (id: string | null) => {
    if (!id) return null;
    const a = sceneSlots.ally.indexOf(id), e = sceneSlots.enemy.indexOf(id);
    return a >= 0 ? { side: "heroes" as const, slot: a } : e >= 0 ? { side: "enemies" as const, slot: e } : null;
  };
  const sizes = () => ({ hero: sizePct.hero / 100, monster: sizePct.monster / 100, boss: sizePct.boss / 100 });
  /** The sizes typed in, on the draft (or the published scene). */
  function applySizes() {
    const base = draft ?? published;
    if (!base) return;
    draft = layoutScene(base, { side: null, anchor: 0, gapPct, tiltDeg, mapAspect, sizes: sizes() });
  }
  /** Line up the picked fighter's side round it; nobody picked: each side round its middle-most figure. */
  function lineUp() {
    let base = draft ?? published;
    if (!base) return;
    const a = anchorOf(caster);
    for (const side of a ? [a.side] : (["heroes", "enemies"] as const)) {
      base = layoutScene(base, { side, anchor: a?.side === side ? a.slot : -1, gapPct, tiltDeg, mapAspect, sizes: sizes() });
    }
    draft = base;
    linedUp = [...new Set([...linedUp, ...(a ? [a.side] : (["heroes", "enemies"] as const))])];
    layoutNote = a ? `Lined up the ${a.side} round slot ${a.slot + 1}` : "Lined up both sides round their middle figures";
  }
  /**
   * Publish what the panel changed - the sides lined up, the sizes changed -
   * onto the location's scene on the server (dev tools); everything else in
   * it stays as published (layoutPatch, src/game/official-scene-patch.ts).
   */
  async function publishLayout() {
    if (!draft) return;
    const patch = layoutPatch(draft, published, linedUp);
    if (isEmptyPatch(patch)) { layoutNote = "Nothing changed to publish"; return; }
    const what = describePatch(patch);
    if (!window.confirm(`Publish to the scene "${sceneKey}": ${what}?\n\nEverything else in the scene stays as published.`)) return;
    try {
      const res = await api.patchOfficialScene(sceneKey, patch);
      publishOfficialScene(sceneKey, res.scene as unknown as OfficialScene);
      seedOfficialCache(await api.officialScenes());
      scenesSeen++;
      layoutNote = `Published to ${sceneKey}: ${what}`;
    } catch (e) {
      layoutNote = `Not published: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  /** A new fight with what is picked: everyone back to full HP, no effects. */
  function reset() {
    if (!locations.some((l) => l.location === location)) location = locations[0]?.location ?? 1;
    if (wave >= waves.length) wave = 0;
    sb = createSandbox({ island, location, wave, team: [...team], level, seed: `try-${Date.now()}` }, scenes);
    setImmortal(sb, immortal);
    caster = null; pending = null; targets = [];
    battle = viewOf(sb, null);
  }

  /** Revive: the dead back at full HP, no effects; the living as they are. */
  function standUp() {
    revive(sb);
    pending = null; targets = [];
    battle = viewOf(sb, caster);
  }

  function pickFighter(id: string) {
    if (pending && caster) {
      if (!targetsFor(sb, caster, pending).ids.includes(id)) return; // not a target this spell can take
      fire(pending, id);
      return;
    }
    caster = id; targets = [];
    battle = viewOf(sb, id);
  }

  /** The armed spell is cast as a crit (the forced-crit buttons, trySpells.ts cast's `crit`). */
  let pendingCrit = $state(false);

  function chooseSpell(skillId: string, crit = false) {
    if (!caster) return;
    const t = targetsFor(sb, caster, skillId);
    if (t.mode === "single") { pending = skillId; pendingCrit = crit; targets = []; return; }
    fire(skillId, defaultTarget(sb, caster, skillId), crit);
  }

  function fire(skillId: string, to: string | null, crit = pendingCrit) {
    if (!caster) return;
    const aim = to ?? defaultTarget(sb, caster, skillId);
    const reach = targetsFor(sb, caster, skillId);
    pending = null;
    pendingCrit = false;
    targets = reach.mode === "single" ? (aim ? [aim] : []) : reach.ids;
    if (cast(sb, caster, skillId, aim, { crit })) battle = viewOf(sb, caster);
  }

  /** The hit button's voices take turns, as a fighter's do in battle. */
  const nextHitVoice = hitVoiceRotation();
  /**
   * The other takes - hit, dead, idle, a crit swing - played on the scene, as a
   * preview; hit and dead with their voice (the fighter's own, its base's for
   * a variant), never sped up - as in battle.
   */
  function playTake(anim: AnimName) {
    const scene = sceneRef();
    if (!scene || !caster) return;
    const voice = casterChar ? voiceKindOf(artIdOf(casterChar)) : undefined;
    if (anim === "dead") {
      scene.playDeath(caster, speed);
      if (voice) playAudio(DEATH_VOICE[voice]!, { speed, fixedPitch: true });
    } else {
      scene.playSwing(caster, anim, speed, false, null);
      if (anim === "hit" && voice) playAudio(nextHitVoice(voice), { speed, fixedPitch: true });
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sceneRef = (): any => (window as unknown as { __battleSprites?: { scene?: () => unknown } }).__battleSprites?.scene?.() ?? null;

  /** Each fighter's body on the screen, from the scene's own figures - the click targets. */
  type Box = { id: string; char: string; side: string; dead: boolean; left: number; top: number; width: number; height: number; footX: number; footY: number };
  let boxes = $state<Box[]>([]);
  let raf = 0;
  /** The toolbar's height: the boss bar starts under it (--bossbar-offset), not behind it. */
  let tsbar = $state<HTMLDivElement | null>(null);
  let barH = $state(0);
  function measure() {
    barH = tsbar?.offsetHeight ?? 0;
    const bs = (window as unknown as { __battleSprites?: { scene?: () => unknown; game?: { canvas?: HTMLCanvasElement } } }).__battleSprites;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const scene = bs?.scene?.() as any;
    const canvas = bs?.game?.canvas;
    if (scene?.lastUnits && canvas) {
      const r = canvas.getBoundingClientRect();
      const next: Box[] = [];
      for (const u of scene.lastUnits) {
        const s = scene._slot(u.id);
        if (!s) continue;
        const w = Math.max(44, s.bodyH * (bodyAspectOf(artIdOf(u.char)) ?? 0.45));
        next.push({
          id: u.id, char: u.char, side: u.id.startsWith("ally") ? "ally" : "enemy", dead: !!u.dead,
          left: r.left + s.x - w / 2, top: r.top + s.bodyY - s.bodyH / 2, width: w, height: s.bodyH,
          footX: r.left + s.gx, footY: r.top + s.footY,
        });
      }
      boxes = next;
    }
    raf = requestAnimationFrame(measure);
  }
  onMount(() => {
    raf = requestAnimationFrame(measure);
    // the published scenes - a location's own enemies, background and places
    api.officialScenes().then((all) => { seedOfficialCache(all); scenesSeen++; reset(); }).catch(() => { /* the cached copy stands */ });
  });
  onDestroy(() => cancelAnimationFrame(raf));

  // read through `battle` - a fresh view after every cast - so the panel follows the fight
  const casterView = $derived(caster ? [...battle.allies, ...battle.enemies].find((u) => u.id === caster) : undefined);
  const casterSkills = $derived(caster && battle ? unitOf(sb, caster)?.skills ?? [] : []);
  const casterBox = $derived(boxes.find((b) => b.id === caster));
  const casterChar = $derived(casterBox?.char ?? null);
  const takes = $derived<AnimName[]>(casterChar && HERO_SHEETS[casterChar]
    ? (["idle", "attack", "cast", "hit", "dead", "spell1_crit", "spell3_crit"] as AnimName[]).filter((a) => HERO_SHEETS[casterChar]!.anims[a])
    : []);
  // the spells with a crit take of their own (spell1_crit, spell3_crit): a forced-crit button each
  const critSkills = $derived(casterChar
    ? casterSkills.map((s, i) => ({ id: s.id, name: s.name, n: i + 1 })).filter((s) => hasCritTake(casterChar!, s.id))
    : []);
  const reachable = $derived(caster && pending ? new Set(targetsFor(sb, caster, pending).ids) : null);
  // the panel goes under the caster, or above it when it would leave the screen
  const panelTop = $derived(casterBox ? (casterBox.top + casterBox.height + 190 > innerHeight ? Math.max(70, casterBox.top - 180) : casterBox.top + casterBox.height + 8) : 0);
</script>

<div class="tsstage" style="--bossbar-offset: {barH}px">
<Battle
  {battle}
  {speed}
  autoOn={true}
  battleId={`try-spells-${island}-${location}`}
  officialRegion={sceneRegionOf(island)}
  officialLocation={location}
  sceneOverride={draft}
  onSceneSlots={(s) => (sceneSlots = s)}
  chapterBoss={isChapterBossDungeon(sb.fight.id)}
  hudSpeedAuto={false}
  battleName="Try Spells"
  onSubmit={(skillId: string, targetId: string) => { if (caster) fire(skillId, targetId, false); }}
  onToggleAuto={() => {}}
  onSpeed={(n: number) => (speed = n)}
  onExit={onBack}
  onInstakill={() => {}}
  onSetOneHp={() => {}}
  onForceCrit={() => {}}
/>
</div>

<div class="tsbar" style="z-index:{LAYER.bar}" use:shieldCanvas bind:this={tsbar}>
  <button onclick={onBack}>Back to Sprite Lab</button>
  <label>Region
    <select bind:value={island} onchange={() => { location = 1; wave = 0; reset(); }}>
      {#each regions as r (r.island)}<option value={r.island}>{r.name}</option>{/each}
    </select>
  </label>
  <label>Location
    <select bind:value={location} onchange={() => { wave = 0; reset(); }}>
      {#each locations as l (l.location)}<option value={l.location}>{l.location}. {l.name}</option>{/each}
    </select>
  </label>
  <label>Wave
    <select bind:value={wave} onchange={reset}>
      {#each waves as w, i (i)}<option value={i}>{w.label}: {w.enemies.map((e) => `${nameOf(e.heroId)} ${e.level}`).join(", ")}</option>{/each}
    </select>
  </label>
  <label class="find">Find hero <input type="search" placeholder="name or element" bind:value={find} /></label>
  {#each [0, 1, 2, 3] as i (i)}
    <label class="hero">Hero {i + 1}
      <select bind:value={team[i]} onchange={reset}>
        {#each pickable(team[i]!) as h (h)}<option value={h}>{heroLabel(h)}</option>{/each}
      </select>
    </label>
  {/each}
  <label>Level <input type="number" min="1" max="60" bind:value={level} onchange={reset} /></label>
  <span class="speeds">
    {#each [1, 2, 3] as n (n)}<button class:on={speed === n} onclick={() => (speed = n)}>{n}x</button>{/each}
  </span>
  <label class="immortal"><input type="checkbox" bind:checked={immortal} onchange={() => setImmortal(sb, immortal)} /> Immortal</label>
  <button onclick={standUp}>Revive</button>
  <button onclick={reset}>Reset</button>
  <button class:on={layoutOpen} onclick={() => (layoutOpen = !layoutOpen)}>Layout</button>
  <span class="hint">{pending ? "Click a target" : caster ? "" : "Click a fighter to cast with it"}</span>
</div>

{#if layoutOpen}
  <div class="tslayout" use:shieldCanvas style="z-index:{LAYER.panel}">
    {#if published}
      <div class="who">Layout of {sceneKey}{draft ? " (draft, not published)" : ""}</div>
      <div class="row">Anchor: {caster ? (anchorOf(caster) ? `${caster} (slot ${anchorOf(caster)!.slot + 1})` : caster) : "none - click a fighter; without one each side keeps its middle figure"}</div>
      <label>Gap <input type="number" min="2" max="40" step="0.5" bind:value={gapPct} /> % of the map</label>
      <label>Tilt <input type="number" min="-20" max="20" step="0.5" bind:value={tiltDeg} /> deg</label>
      <label>Heroes <input type="number" min="30" max="300" step="5" bind:value={sizePct.hero} onchange={applySizes} /> %</label>
      <label>Monsters <input type="number" min="30" max="300" step="5" bind:value={sizePct.monster} onchange={applySizes} /> %</label>
      <label>Boss <input type="number" min="30" max="300" step="5" bind:value={sizePct.boss} onchange={applySizes} /> %</label>
      <div class="row">
        <button onclick={lineUp}>Line up</button>
        <button disabled={!draft} onclick={() => (draft = undefined)}>Drop draft</button>
        <button disabled={!draft} onclick={publishLayout}>Publish</button>
      </div>
    {:else}
      <div class="who">No published scene for {sceneKey}</div>
      <div class="row">Place this location's figures in Sprite Lab and Make live first.</div>
    {/if}
    {#if layoutNote}<div class="row note">{layoutNote}</div>{/if}
  </div>
{/if}

<div class="tsboxes" style="z-index:{LAYER.boxes}">
  {#each boxes as b (b.id)}
    <button
      class="tsbox"
      class:caster={b.id === caster}
      class:reachable={reachable?.has(b.id)}
      class:blocked={!!reachable && !reachable.has(b.id)}
      style="left:{b.left}px; top:{b.top}px; width:{b.width}px; height:{b.height}px"
      aria-label={b.id}
      data-unit-id={b.id}
      use:shieldCanvas
      onclick={() => pickFighter(b.id)}
    ></button>
    {#if b.id === caster}
      <span class="ring sel" style="left:{b.footX}px; top:{b.footY}px; --w:{b.width * 1.7}px"></span>
    {/if}
    {#if targets.includes(b.id)}
      <span class="ring tgt" style="left:{b.footX}px; top:{b.footY}px; --w:{b.width * 1.5}px"></span>
    {/if}
  {/each}
</div>

{#if casterView && casterBox}
  <div class="tspanel" use:shieldCanvas style="z-index:{LAYER.panel}; left:{Math.max(8, Math.min(innerWidth - 300, casterBox.left + casterBox.width / 2 - 145))}px; top:{panelTop}px">
    <div class="who">{casterView.name} <small>{casterView.alive ? `${casterView.hp} / ${casterView.maxHp}` : "dead"}</small></div>
    <div class="row">
      {#each casterSkills as s, i (s.id)}
        <button class:armed={pending === s.id && !pendingCrit} disabled={!casterView.alive} onclick={() => chooseSpell(s.id)} title={`${s.id} - ${s.targetType}`}>
          {i + 1}. {s.name}
        </button>
      {/each}
    </div>
    {#if critSkills.length}
      <!-- a forced crit for each spell with a crit take of its own (2026-10-08) -->
      <div class="row crits">
        {#each critSkills as c (c.id)}
          <button class:armed={pending === c.id && pendingCrit} disabled={!casterView.alive} onclick={() => chooseSpell(c.id, true)} title={`${c.id} - forced crit`}>
            {c.n}. {c.name} CRIT
          </button>
        {/each}
      </div>
    {/if}
    {#if pending}
      <div class="row"><button onclick={() => fire(pending!, null)}>Default target</button><button onclick={() => { pending = null; pendingCrit = false; }}>Cancel</button></div>
    {/if}
    {#if takes.length}
      <div class="row takes">{#each takes as a (a)}<button onclick={() => playTake(a)}>{a}</button>{/each}</div>
    {/if}
  </div>
{/if}

<style>
  .tsbar {
    position: fixed; left: 0; right: 0; top: 0; display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center;
    padding: 6px 10px; background: rgba(12, 11, 9, 0.88); border-bottom: 1px solid rgba(232, 196, 118, 0.28);
    font: 12px Manrope, system-ui, sans-serif; color: #ece3d0;
  }
  /* only carries --bossbar-offset down to the battle; no box of its own */
  .tsstage { display: contents; }
  .tsbar label { display: flex; gap: 4px; align-items: center; }
  .tsbar select, .tsbar input { background: #1a1813; color: #ece3d0; border: 1px solid rgba(232, 196, 118, 0.28); border-radius: 3px; font-size: 12px; max-width: 190px; }
  .tsbar label.hero select { max-width: 160px; }
  .tsbar input { width: 52px; }
  .tsbar label.immortal input { width: auto; }
  .tsbar label.find input { width: 130px; }
  .tsbar button, .tspanel button { background: #23211c; color: #ece3d0; border: 1px solid rgba(232, 196, 118, 0.4); border-radius: 3px; padding: 3px 8px; cursor: var(--cursor-pointer); font-size: 12px; }
  .tsbar button.on, .tspanel button.armed { background: #e0bc70; color: #3e2606; }
  .hint { color: #e0bc70; font-weight: 700; min-width: 190px; }
  .tsboxes { position: fixed; inset: 0; pointer-events: none; }
  .tsbox { position: fixed; pointer-events: auto; background: transparent; border: 1px dashed transparent; border-radius: 6px; cursor: var(--cursor-pointer); padding: 0; }
  .tsbox:hover { border-color: rgba(255, 217, 130, 0.6); }
  .tsbox.reachable { border-color: rgba(255, 80, 80, 0.55); }
  .tsbox.blocked { cursor: not-allowed; }
  .ring { position: fixed; width: var(--w); height: calc(var(--w) * 0.35); transform: translate(-50%, -50%); border-radius: 50%; pointer-events: none; }
  /* Sprite Lab's own markers: the gold selection ring, the red target reticle */
  .ring.sel { border: 3px solid rgba(255, 217, 130, 0.9); }
  .ring.tgt { border: 4px solid rgba(255, 80, 80, 0.95); }
  .tspanel {
    position: fixed; width: 290px; padding: 8px; background: rgba(12, 11, 9, 0.92); border: 1px solid rgba(232, 196, 118, 0.4);
    border-radius: 4px; font: 12px Manrope, system-ui, sans-serif; color: #ece3d0; display: flex; flex-direction: column; gap: 6px;
  }
  .tspanel .who { font-weight: 800; } .tspanel small { color: #9a8b6e; font-weight: 600; }
  .tspanel .row { display: flex; flex-wrap: wrap; gap: 4px; }
  .tspanel .takes button { font-size: 11px; padding: 2px 6px; }
  .tspanel .crits button { border-color: rgba(255, 120, 80, 0.7); color: #ffcfb8; }
  .tslayout {
    position: fixed; right: 8px; top: 74px; width: 250px; padding: 8px; background: rgba(12, 11, 9, 0.92); border: 1px solid rgba(232, 196, 118, 0.4);
    border-radius: 4px; font: 12px Manrope, system-ui, sans-serif; color: #ece3d0; display: flex; flex-direction: column; gap: 6px;
  }
  .tslayout .who { font-weight: 800; } .tslayout .note { color: #e0bc70; }
  .tslayout label { display: flex; gap: 4px; align-items: center; }
  .tslayout input { width: 58px; background: #1a1813; color: #ece3d0; border: 1px solid rgba(232, 196, 118, 0.28); border-radius: 3px; font-size: 12px; }
  .tslayout .row { display: flex; flex-wrap: wrap; gap: 4px; }
  .tslayout button { background: #23211c; color: #ece3d0; border: 1px solid rgba(232, 196, 118, 0.4); border-radius: 3px; padding: 3px 8px; cursor: var(--cursor-pointer); font-size: 12px; }
  .tslayout button:disabled { opacity: 0.45; cursor: var(--cursor); }
</style>
