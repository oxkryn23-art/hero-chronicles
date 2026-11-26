<script lang="ts">
  /**
   * SPELLS — a spell test bench that is the battle, not a picture of it.
   *
   * The stage below is the REAL <BattleSpriteScene>, fed the same SpriteUnit
   * shape the battle feeds it, placed by the same slotGeom()/offsetOf(), over
   * the same background rule, and the cast is fired on the same schedule
   * (swingClipFor -> swingDurationMs -> releaseFracFor). That is the point: a
   * bench that reimplemented any of those would be showing you something the
   * battle does not do, which is worse than no bench at all.
   *
   * WHAT IS DIFFERENT FROM A BATTLE, deliberately: nothing here computes or
   * applies damage, nobody dies, no number floats, and there is no server call
   * of any kind. A cast produces exactly the four presentation requests the
   * battle produces and nothing else.
   *
   * Its own component with its own renderer, the way VariantBrowser is - the
   * other Sprite Lab tabs share two Three.js stages and this one is Phaser.
   */
  import { onMount, onDestroy } from "svelte";
  import BattleSpriteScene, { type SpriteUnit } from "./combat/BattleSpriteScene.svelte";
  import { hasSheet, HERO_SHEETS } from "./heroAnims";
  import { offsetOf } from "./combat/contentOffset";
  import { slotGeom } from "./battleFloor";
  import { swingClipFor, swingDurationMs } from "./combat/swingClip";
  import { releaseFracFor } from "./combat/releaseFrac";
  import {
    SHEETS, ROLES, DEFAULT_ASSETS, TUNE, SPELL_ARCHETYPE, recipeFor, baseSkillId,
  } from "./combat/spellVfx";
  import { DEFAULT_CONFIG } from "../../../src/game/config";
  import { ATTACK_KIND_BY_ID, PROJECTILE_KIND_BY_ID } from "./attackKind";
  import { ELEMENT_GLOW } from "./elementGlow";
  import { readOfficialScenes, readOfficialScene, projectMap, projectFigureFeet, coverMapBox } from "./officialScene";
  import { OFFICIAL_BACKDROPS, firstBackdrop } from "./battleBackdrop";

  /** One key, one shape, best effort — the bench must open even if storage is
   *  blocked (private mode, quota), so every touch is wrapped. */
  const STORE_KEY = "spelllab_overrides_v1";
  /** The panel's own open/closed state, kept apart from the overrides so
   *  clearing one never loses the other. Tab switches destroy this component,
   *  which is why it cannot just be a local. */
  const PANEL_KEY = "spelllab_panel_open_v1";
  /** The numbers fold on their own key, so folding them does not reopen the
   *  panel and clearing the overrides loses neither. */
  const TUNE_KEY = "spelllab_tune_open_v1";

  type AssetRef = string | { key: string; frame: number } | null;
  type Override = {
    archetype?: string;
    element?: string | null;
    assets?: Partial<Record<string, AssetRef>>;
    tune?: Partial<typeof TUNE>;
  };

  function loadOverrides(): Record<string, Override> {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const v = raw ? JSON.parse(raw) : null;
      return v && typeof v === "object" ? (v as Record<string, Override>) : {};
    } catch { return {}; }
  }
  function saveOverrides(v: Record<string, Override>) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* best effort */ }
  }

  let overrides = $state<Record<string, Override>>(loadOverrides());
  let panelOpen = $state<boolean>((() => {
    try { return localStorage.getItem(PANEL_KEY) !== "0"; } catch { return true; }
  })());
  $effect(() => {
    const open = panelOpen;
    try { localStorage.setItem(PANEL_KEY, open ? "1" : "0"); } catch { /* best effort */ }
  });
  // Starts CLOSED: the default is `!== "1"` inverted from the panel's own, so
  // a browser that has never opened the bench sees the numbers folded.
  let tuneOpen = $state<boolean>((() => {
    try { return localStorage.getItem(TUNE_KEY) === "1"; } catch { return false; }
  })());
  $effect(() => {
    const open = tuneOpen;
    try { localStorage.setItem(TUNE_KEY, open ? "1" : "0"); } catch { /* best effort */ }
  });

  // ── the roster: every id with combat sheets, variants included ──────────
  const CASTABLE = Object.keys(HERO_SHEETS)
    .filter((id) => hasSheet(id) && (DEFAULT_CONFIG.heroes as Record<string, unknown>)[id])
    .sort();
  const nameOf = (id: string) => (DEFAULT_CONFIG.heroes as Record<string, { name: string }>)[id]?.name ?? id;
  const skillsOf = (id: string) =>
    (DEFAULT_CONFIG.heroes as Record<string, { skills?: { id: string; name: string }[] }>)[id]?.skills ?? [];
  const elementOfId = (id: string) =>
    (DEFAULT_CONFIG.heroes as Record<string, { element?: string }>)[id]?.element ?? null;

  // ── the eight slots ─────────────────────────────────────────────────────
  let allies = $state<(string | null)[]>(["mohan", "lena", "memfis", null]);
  let enemies = $state<(string | null)[]>(["skeleton", "zombie", "gargoyle", null]);
  let casterIdx = $state(0);
  let targetIdx = $state(0);

  const unitId = (side: "ally" | "enemy", i: number) => `${side}-${i}`;
  const casterChar = $derived(allies[casterIdx] ?? null);
  const casterUnitId = $derived(unitId("ally", casterIdx));

  // ── background, exactly the battle's own rule ───────────────────────────
  // A published Sprite Lab scene wins and brings its own figure placement;
  // with none, a map picked by hand from the same pool the battle draws from.
  const publishedKeys = $state<string[]>(Object.keys(readOfficialScenes()).sort());
  let sceneKey = $state<string>("");
  let poolBg = $state<string>(firstBackdrop() ?? "");
  const official = $derived(sceneKey ? readOfficialScene(sceneKey) : null);
  const bgUrl = $derived(official?.bg ?? poolBg);

  let stageEl = $state<HTMLDivElement | null>(null);
  let stageW = $state(0);
  let stageH = $state(0);
  let mapAspect = $state(0);
  $effect(() => {
    if (!stageEl) return;
    const measure = () => { if (stageEl) { stageW = stageEl.clientWidth; stageH = stageEl.clientHeight; } };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  });
  $effect(() => {
    const url = official?.bg;
    if (!url) { mapAspect = 0; return; }
    const img = new Image();
    img.onload = () => { if (img.naturalHeight > 0) mapAspect = img.naturalWidth / img.naturalHeight; };
    img.src = url;
  });
  const viewAspect = $derived(stageH > 0 ? stageW / stageH : 0);
  const officialActive = $derived(
    !!official && viewAspect > 0 && mapAspect > 0 &&
    ((official!.heroes?.length ?? 0) > 0 || (official!.enemies?.length ?? 0) > 0),
  );
  const mapGeom = $derived(officialActive ? projectMap(official!.cam, viewAspect, mapAspect) : null);
  // the picture covers the stage, the figures stay on mapGeom - as in the battle (officialScene.ts coverMapBox)
  const bgGeom = $derived(mapGeom ? coverMapBox(mapGeom) : null);

  /** One side's SpriteUnits, placed the way the battle places them. */
  function unitsFor(list: (string | null)[], side: "ally" | "enemy"): SpriteUnit[] {
    const filled = list.map((c, i) => ({ c, i })).filter((x) => x.c);
    const out: SpriteUnit[] = [];
    filled.forEach(({ c, i }, n) => {
      const g = slotGeom(n, filled.length, side === "enemy", false);
      const fig = officialActive
        ? (side === "ally" ? official!.heroes : official!.enemies)?.find((f) => f.slot === n)
        : undefined;
      const placed = fig && mapGeom
        ? projectFigureFeet(official!, fig, mapAspect, mapGeom, side === "ally" ? "hero" : "monster")
        : null;
      out.push({
        id: unitId(side, i),
        char: c as string,
        side,
        leftPct: placed?.leftPct ?? g.left,
        topPct: placed?.topPct ?? g.top,
        scale: placed?.scale ?? g.scale,
        dead: false,
        official: !!placed,
        ...offsetOf(nameOf(c as string), side),
      });
    });
    return out;
  }
  const units = $derived([...unitsFor(enemies, "enemy"), ...unitsFor(allies, "ally")]);

  // ── the requests, the same four the battle makes ────────────────────────
  let swingRequest = $state<any>(null);
  let castRequest = $state<any>(null);
  let hitRequest = $state<any>(null);
  let projectileRequest = $state<any>(null);
  let seq = 0;
  let sprites = $state<any>(null);
  let running = $state(false);
  let looping = $state(false);
  let speed = $state(1);
  let lastCast = $state<string>("");

  /** The scene's own clocks, so a six-frame effect can be watched. The battle
   *  clamps its speed at 1x and this must not change that — this slows THIS
   *  component's own Phaser game and nothing else. */
  $effect(() => {
    const sc = sprites?.scene?.();
    if (!sc) return;
    try {
      sc.time.timeScale = speed;
      sc.tweens.timeScale = speed;
      sc.anims.globalTimeScale = speed;
    } catch { /* scene not up yet */ }
  });

  /** Install the current overrides on the scene. The battle has no such call. */
  $effect(() => {
    const map = overrides;
    const sc = sprites?.scene?.();
    if (sc) sc.setSpellOverrides($state.snapshot(map));
  });

  let selectedSkill = $state(0);
  const skill = $derived(casterChar ? skillsOf(casterChar)[selectedSkill] ?? null : null);
  const skillId = $derived(skill?.id ?? null);
  const kindOf = (id: string) => ATTACK_KIND_BY_ID[id] ?? "melee";
  const baseArchetype = $derived(
    skillId ? recipeFor(skillId, kindOf(casterChar ?? ""), null).archetype : "impact",
  );
  const effective = $derived(
    skillId ? recipeFor(skillId, kindOf(casterChar ?? ""), overrides[skillId] ?? null) : null,
  );
  const targetTypeOf = (id: string | null) => {
    if (!id || !casterChar) return "enemy-single";
    const s = (DEFAULT_CONFIG.heroes as Record<string, { skills?: { id: string; targetType: string }[] }>)[casterChar]
      ?.skills?.find((x) => x.id === id);
    return s?.targetType ?? "enemy-single";
  };

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  const livingIds = (list: (string | null)[], side: "ally" | "enemy") =>
    list.map((c, i) => (c ? unitId(side, i) : null)).filter(Boolean) as string[];

  /**
   * WHO THIS CAST LANDS ON, in the bench.
   *
   * With no archetype override the answer is the game's own: the skill's
   * targetType, exactly as the battle reads it. With one, the ARCHETYPE
   * decides instead — which is the only way to see what an override looks
   * like, since a skill's targetType is not something the bench may rewrite.
   * Returns the ids and whether this is a cast at one's own side; `problem`
   * says why there is nothing to draw, so the panel can say so rather than
   * the bench firing at nobody.
   */
  function targetsOf(arch: string, overridden: boolean, tt: string) {
    const foes = livingIds(enemies, "enemy");
    const friends = livingIds(allies, "ally");
    const picked = enemies[targetIdx] ? unitId("enemy", targetIdx) : null;
    if (!overridden) {
      if (tt === "self") return { ids: [casterUnitId], friendly: true, problem: "" };
      if (tt === "all-allies" || tt === "ally-single") {
        return { ids: friends, friendly: true, problem: friends.length ? "" : "no living ally to bless" };
      }
      if (tt === "all-enemies") return { ids: foes, friendly: false, problem: foes.length ? "" : "no enemy standing" };
      return { ids: picked ? [picked] : [], friendly: false, problem: picked ? "" : "pick an enemy first" };
    }
    if (arch === "selfcast") return { ids: [casterUnitId], friendly: true, problem: "" };
    if (arch === "bless") return { ids: friends, friendly: true, problem: friends.length ? "" : "no living ally to bless" };
    if (arch === "projectile" || arch === "impact") {
      return { ids: picked ? [picked] : [], friendly: false, problem: picked ? "" : "pick an enemy first" };
    }
    // projectile_aoe, shockwave, column
    return { ids: foes, friendly: false, problem: foes.length ? "" : "no enemy standing" };
  }

  let problem = $state("");

  /**
   * ONE CAST, on the battle's own schedule.
   *
   * Mirrors playBeat()'s own branch: a cast with an enemy to walk to fires the
   * swing request and lands at `clipLength * releaseFrac`; one with none (a
   * heal, an ally buff, a self buff) fires the cast request instead and lands
   * nothing. No damage is computed, nobody dies, nothing is sent anywhere.
   */
  async function cast() {
    if (running || !casterChar || !skillId) return;
    running = true;
    try {
      const arch = effective?.archetype ?? baseArchetype;
      const overridden = !!overrides[skillId]?.archetype;
      const aim = targetsOf(arch, overridden, targetTypeOf(skillId));
      problem = aim.problem;
      if (aim.problem) return; // say so in the panel rather than draw at nobody
      const src = casterUnitId;
      lastCast = `${skillId} -> ${arch}${overridden ? " (overridden)" : ""}`;

      if (aim.friendly) {
        castRequest = { id: src, skillId, seq: ++seq };
        await sleep(1400 / speed);
        return;
      }
      const anim = swingClipFor(casterChar, skillId) ?? "attack";
      swingRequest = { id: src, anim, seq: ++seq, speed: 1, flipX: false, skillId };

      const dur = swingDurationMs(casterChar, "ally", skillId);
      const strikeAt = dur == null ? 0 : dur * releaseFracFor(casterChar);
      await sleep(strikeAt / speed);

      const hitIds = aim.ids;
      if (hitIds.length) hitRequest = { ids: hitIds, seq: ++seq, speed: 1 };

      // WHAT FLIES. Without an override this is the battle's own rule: a
      // ranged caster with a projectile kind throws one, a melee caster does
      // not — so a witch's curse still throws its bolt here exactly as it does
      // in a fight. With an override, the ARCHETYPE decides instead, because
      // "projectile_aoe" that fires nothing is not a projectile_aoe; a melee
      // caster who has no projectile of his own borrows the bolt kind, which
      // the effect layer replaces with the spell's own core anyway.
      const flying = arch === "projectile" || arch === "projectile_aoe";
      const projKind = PROJECTILE_KIND_BY_ID[casterChar] ?? "bolt";
      const throws = (kindOf(casterChar) === "ranged" && !!PROJECTILE_KIND_BY_ID[casterChar])
        || (overridden && flying);
      if (throws && hitIds.length) {
        const el = effective?.element ?? elementOfId(casterChar);
        projectileRequest = {
          id: src, targetId: hitIds[0]!, targetIds: hitIds, kind: projKind,
          tint: el ? parseInt(ELEMENT_GLOW[el as keyof typeof ELEMENT_GLOW].slice(1), 16) : null,
          speed: 1, seq: ++seq,
        };
      }
      await sleep(1600 / speed);
    } finally { running = false; }
  }

  let loopTimer: ReturnType<typeof setTimeout> | null = null;
  async function loopOnce() {
    if (!looping) return;
    await cast();
    if (looping) loopTimer = setTimeout(loopOnce, 250);
  }
  $effect(() => { if (looping) void loopOnce(); });
  onDestroy(() => { if (loopTimer) clearTimeout(loopTimer); looping = false; });

  // ── the override editor ─────────────────────────────────────────────────
  function patch(fn: (o: Override) => void) {
    if (!skillId) return;
    const next = { ...overrides };
    const o: Override = { ...(next[skillId] ?? {}) };
    fn(o);
    next[skillId] = o;
    overrides = next;
    saveOverrides(next);
  }
  function resetSkill() {
    if (!skillId) return;
    const next = { ...overrides };
    delete next[skillId];
    overrides = next;
    saveOverrides(next);
  }
  function setAsset(role: string, key: string) {
    patch((o) => {
      const assets = { ...(o.assets ?? {}) };
      if (key === "") delete assets[role];
      else if (role === "trail" || role === "sparks") {
        const cur = assets[role] ?? DEFAULT_ASSETS[role as keyof typeof DEFAULT_ASSETS];
        const frame = typeof cur === "object" && cur ? cur.frame : 0;
        assets[role] = { key, frame };
      } else assets[role] = key;
      o.assets = assets;
    });
  }
  function setFrame(role: string, frame: number) {
    patch((o) => {
      const assets = { ...(o.assets ?? {}) };
      const cur = assets[role] ?? DEFAULT_ASSETS[role as keyof typeof DEFAULT_ASSETS];
      const key = typeof cur === "object" && cur ? cur.key : String(cur ?? "spark");
      assets[role] = { key, frame };
      o.assets = assets;
    });
  }
  const assetKeyOf = (role: string): string => {
    const a = effective?.assets?.[role];
    if (!a) return "";
    return typeof a === "string" ? a : a.key;
  };
  const frameOf = (role: string): number => {
    const a = effective?.assets?.[role];
    return a && typeof a === "object" ? a.frame : 0;
  };

  const TUNE_KEYS = ["castMs", "travelMs", "fps", "arcPx", "groundSquash", "muzzleFrac",
    "projScale", "burstScale", "ringScale", "critScale", "shockwaveReachPad", "ringUnitPx"] as const;
  const TUNE_MAX: Record<string, number> = {
    castMs: 1500, travelMs: 1500, fps: 60, arcPx: 1, groundSquash: 1.5, muzzleFrac: 1.5,
    projScale: 3, burstScale: 3, ringScale: 3, critScale: 3, shockwaveReachPad: 600, ringUnitPx: 300,
  };

  let copied = $state(false);
  async function exportJson() {
    const text = JSON.stringify($state.snapshot(overrides), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // clipboard refused (no permission / insecure context) — the text is
      // still the deliverable, so put it somewhere it can be selected.
      // eslint-disable-next-line no-console
      console.log(text);
    }
  }

  const ARCHETYPES = [...new Set(Object.values(SPELL_ARCHETYPE))].sort();
  const ELEMENTS = Object.keys(ELEMENT_GLOW);
  const SHEET_KEYS = Object.keys(SHEETS);

  onMount(() => { if (publishedKeys.length && !sceneKey) sceneKey = ""; });
</script>

<div class="spelllab">
  <!-- The controls sit ABOVE the scene and fold away, so the stage is what you
       are looking at. What stays visible when folded is what you need while
       watching: who is casting, what it resolved to, whether anything is
       wrong, and the cast/loop/speed controls themselves. -->
  <div class="panelhead">
    <button type="button" class="collapse" onclick={() => (panelOpen = !panelOpen)}>
      {panelOpen ? "▾" : "▸"} Spell bench
    </button>
    <span class="dim">{casterChar ? nameOf(casterChar) : "no caster"}{skillId ? ` · ${skillId} · ${effective?.archetype}` : ""}</span>
    {#if problem}<span class="warn">{problem}</span>{/if}
    <span class="spacer"></span>
    <select bind:value={sceneKey} title="background">
      <option value="">no published scene</option>
      {#each publishedKeys as k (k)}<option value={k}>{k}</option>{/each}
    </select>
    {#if !sceneKey}
      <select bind:value={poolBg} title="which map">
        {#each OFFICIAL_BACKDROPS as b (b.url)}<option value={b.url}>{b.label}</option>{/each}
      </select>
    {/if}
    <button type="button" onclick={resetSkill} disabled={!skillId}>Reset</button>
    <button type="button" onclick={exportJson}>{copied ? "Copied" : "Export JSON"}</button>
    <button type="button" class="cast" disabled={!skillId || running} onclick={() => cast()}>CAST</button>
    <label class="chk"><input type="checkbox" bind:checked={looping} /> loop</label>
    {#each [0.25, 0.5, 1] as sp (sp)}
      <button type="button" class:on={speed === sp} onclick={() => (speed = sp)}>{sp}×</button>
    {/each}
  </div>

  <div class="stage" bind:this={stageEl}>
    <img
      class="ortho-map"
      class:positioned={!!bgGeom}
      src={bgUrl}
      style={bgGeom ? `left:${bgGeom.leftPct}%; top:${bgGeom.topPct}%; width:${bgGeom.widthPct}%; height:${bgGeom.heightPct}%;` : ""}
      alt=""
      aria-hidden="true"
    />
    <BattleSpriteScene
      bind:this={sprites}
      {units}
      {swingRequest}
      {hitRequest}
      {projectileRequest}
      {castRequest}
    />
  </div>

  {#if panelOpen}
  <div class="panel">
    <div class="cols">
      <div class="col">

    <div class="row wrap">
      <strong>Allies</strong>
      {#each allies as c, i (i)}
        <label class="slot" class:sel={casterIdx === i}>
          <select value={c ?? ""} onchange={(e) => (allies[i] = (e.currentTarget as HTMLSelectElement).value || null)}>
            <option value="">— empty —</option>
            {#each CASTABLE as id (id)}<option value={id}>{nameOf(id)}</option>{/each}
          </select>
          <button type="button" disabled={!c} onclick={() => (casterIdx = i)}>caster</button>
        </label>
      {/each}
    </div>

    <div class="row wrap">
      <strong>Enemies</strong>
      {#each enemies as c, i (i)}
        <label class="slot" class:sel={targetIdx === i}>
          <select value={c ?? ""} onchange={(e) => (enemies[i] = (e.currentTarget as HTMLSelectElement).value || null)}>
            <option value="">— empty —</option>
            {#each CASTABLE as id (id)}<option value={id}>{nameOf(id)}</option>{/each}
          </select>
          <button type="button" disabled={!c} onclick={() => (targetIdx = i)}>target</button>
        </label>
      {/each}
    </div>

    <div class="row wrap">
      <strong>Skill</strong>
      {#each (casterChar ? skillsOf(casterChar) : []) as s, i (s.id)}
        <button type="button" class:on={selectedSkill === i} onclick={() => (selectedSkill = i)}>{s.name}</button>
      {/each}
      {#if skillId}
        <span class="dim">{skillId} · base {baseSkillId(skillId)} · default {baseArchetype}</span>
      {/if}
    </div>
        {#if skillId}
      <div class="row wrap">
        <strong>Archetype</strong>
        <select value={effective?.archetype ?? baseArchetype}
                onchange={(e) => patch((o) => (o.archetype = (e.currentTarget as HTMLSelectElement).value))}>
          {#each ARCHETYPES as a (a)}<option value={a}>{a}</option>{/each}
        </select>
        <strong>Element</strong>
        <select value={effective?.element ?? ""}
                onchange={(e) => patch((o) => (o.element = (e.currentTarget as HTMLSelectElement).value || null))}>
          <option value="">caster's ({elementOfId(casterChar ?? "") ?? "none"})</option>
          {#each ELEMENTS as el (el)}<option value={el}>{el}</option>{/each}
        </select>
      </div>
        {/if}
      </div>
      <div class="col">
        {#if skillId}
      <div class="grid">
        {#each ROLES as role (role)}
          <label class="asset">
            <span>{role}</span>
            <div class="pick">
              <select value={assetKeyOf(role)} onchange={(e) => setAsset(role, (e.currentTarget as HTMLSelectElement).value)}>
                <option value="">{role === "core" || role === "flame" ? "by element" : "— none —"}</option>
                {#each SHEET_KEYS as k (k)}<option value={k}>{k}</option>{/each}
              </select>
              {#if role === "trail" || role === "sparks"}
                <input type="number" min="0" max={(SHEETS as Record<string, { n: number }>)[assetKeyOf(role)]?.n ?? 1}
                       value={frameOf(role)} title="frame"
                       onchange={(e) => setFrame(role, Number((e.currentTarget as HTMLInputElement).value))} />
              {/if}
            </div>
          </label>
        {/each}
      </div>
          <!-- The numbers fold separately and start folded: they are the least
               often touched control here, and with them open the panel is
               mostly sliders and the stage is mostly panel. -->
          <button type="button" class="section" onclick={() => (tuneOpen = !tuneOpen)}>
            {tuneOpen ? "▾" : "▸"} Numbers ({TUNE_KEYS.length})
          </button>
          {#if tuneOpen}
      <div class="grid">
        {#each TUNE_KEYS as k (k)}
          <label class="tune">
            <span>{k} <b>{(effective?.tune as Record<string, number>)?.[k] ?? TUNE[k]}</b></span>
            <input type="range" min="0" max={TUNE_MAX[k] ?? 2} step={(TUNE_MAX[k] ?? 2) > 10 ? 1 : 0.01}
                   value={(effective?.tune as Record<string, number>)?.[k] ?? TUNE[k]}
                   oninput={(e) => patch((o) => (o.tune = { ...(o.tune ?? {}), [k]: Number((e.currentTarget as HTMLInputElement).value) }))} />
          </label>
        {/each}
      </div>
          {/if}
        {/if}
      </div>
    </div>

    <p class="note" title="The battle asks recipeFor() for a recipe with no overrides and has no expression that could pass one. To make an override official, export it and move it into the default recipe in spellVfx.js.">
      Overrides are local to this browser and never reach a battle. Export to make one official.
    </p>
  </div>
  {/if}
</div>

<style>
  /* Top-anchored, like the Variants tab: the scene is what you are looking
     at, so the controls sit above it and fold away instead of eating the
     bottom half of the stage. `inset: 56px 0 0 0` is the room the mode bar
     needs — the same number VariantBrowser leaves it. */
  .spelllab { position: absolute; inset: 56px 0 0 0; display: flex; flex-direction: column; background: #0b0a12; }
  .panelhead {
    order: 0; flex: 0 0 auto; display: flex; align-items: center; gap: 10px; padding: 8px 14px;
    background: #12101c; border-bottom: 1px solid #2a2440; color: #d8d2c4;
    font: 600 15px/1.4 Manrope, sans-serif;
  }
  .panelhead .spacer { flex: 1 1 auto; }
  .collapse { font: 700 15px/1.4 Manrope, sans-serif; padding: 6px 12px; }
  .warn { color: #e0a04a; font-weight: 700; }
  .chk { display: flex; align-items: center; gap: 6px; }
  .stage { order: 2; position: relative; flex: 1 1 auto; overflow: hidden; min-height: 300px; }
  /* the map itself is `.ortho-map` in app.css — the same rule the battle uses,
     so the bench shows the authored scene at the same crop instead of a
     cover-cropped rectangle out of its middle */
  .panel {
    order: 1; flex: 0 0 auto; max-height: 40vh; overflow: auto; padding: 8px 14px;
    background: #12101c; border-bottom: 1px solid #2a2440; color: #d8d2c4;
    font: 14px/1.7 ui-monospace, monospace;
  }
  /* Two columns so an open panel is a third of the height rather than half:
     what is being cast on the left, what it is drawn with on the right. */
  .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 22px; }
  .col { min-width: 0; }
  .section {
    margin-bottom: 8px; width: 100%; text-align: left;
    font: 700 14px/1.4 Manrope, sans-serif; color: #b6ace0;
  }
  .row { display: flex; align-items: center; gap: 10px; margin-bottom: 7px; }
  .row.wrap { flex-wrap: wrap; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 5px 12px; margin-bottom: 7px; }
  .slot { display: flex; gap: 5px; align-items: center; padding: 3px; border: 1px solid transparent; border-radius: 6px; }
  .slot.sel { border-color: #7fd4a0; }
  .asset, .tune { display: flex; flex-direction: column; gap: 1px; }
  .pick { display: flex; gap: 5px; min-width: 0; }
  .pick select { flex: 1 1 auto; min-width: 0; }
  .pick input[type="number"] { width: 62px; flex: 0 0 auto; }
  .asset span, .tune span { color: #9d94b8; font-size: 13px; }
  select, input[type="number"] {
    background: #1c1930; color: #d8d2c4; border: 1px solid #2a2440;
    padding: 5px 8px; font: 14px/1.4 ui-monospace, monospace; border-radius: 5px;
  }
  input[type="range"] { height: 22px; accent-color: #d4b97f; }
  button {
    background: #1c1930; color: #d8d2c4; border: 1px solid #2a2440;
    padding: 6px 14px; cursor: var(--cursor-pointer); font: 600 14px/1.4 Manrope, sans-serif; border-radius: 6px;
  }
  button.on { border-color: #7fd4a0; color: #7fd4a0; }
  button.cast { border-color: #d4b97f; color: #d4b97f; font-weight: 800; }
  button:disabled { opacity: 0.4; cursor: var(--cursor); }
  .dim { color: #8b83ad; font-weight: 500; }
  .note { color: #8b83ad; margin: 2px 0 0; font-size: 13px; }
</style>
