<script lang="ts">
  // Team select on the developer's FINAL combat bg (`prep-empty.jpg` =
  // finalbackgorundcoombat.png, 3328×1856). The board 2×2 frames, the first
  // roster frame, the ⚡ bolt and the scroll circle are all BAKED into the art:
  // we only fill avatars into the baked board cells, continue the roster row
  // with the `slot-frame` frame next to the baked first one, add the energy
  // number beside the baked bolt, and make the scroll gem draggable. All coords
  // are fractions of the art, probed pixel-precise.
  import { untrack } from "svelte";
  import { fade } from "svelte/transition";
  import UnitStats from "./UnitStats.svelte";
  import DropInfo from "./DropInfo.svelte";
  import SmokeBg from "./SmokeBg.svelte";
  import { avatarOf, avatarMaskOf } from "./heroArt";
  import { heroAvatarUrl, warmHeroAvatars } from "./ui/heroAvatar";
  import { bakedMonsterAvatarUrl, MONSTER_KINDS } from "./bakedArt";
  import { isMonsterAvatar } from "./monsterArt";
  import { tutTarget } from "./tutorial/targets";
  import { favoritesFirst } from "./favoritesFirst";
  import { lockHint } from "./ui/lockHint";
  import { energyLock } from "./energyLock";
  import type { AccountView, DungeonView, HeroView, DungeonEnemy, Element, UnitStat, SkillRef, HeroClass } from "./api";

  let {
    account,
    dungeon,
    region = undefined,
    regionName,
    stageName = "",
    difficulty = "normal",
    busy = false,
    onStartBattle,
    onToggleTeam,
    onCancel,
    pc = false,
    box = null,
    outMs = () => 0,
  }: {
    account: AccountView;
    /** The location's fight as the battle fields it (Adventure's forRow):
     *  its first wave in the four squares, or its chapter boss alone. */
    dungeon: DungeonView;
    // the region KEY (e.g. "nightfallen") — picks the region's own Drop Info
    // design; omitted (tests, old callers) → the Nelychbo default
    region?: string;
    // the player-facing region proper name (e.g. "Nelychbo") — falls back to
    // dungeon.name only when a caller doesn't pass one (e.g. existing tests)
    regionName?: string;
    stageName?: string;
    difficulty?: "normal" | "hard";
    busy?: boolean;
    onStartBattle: (id: string) => void;
    onToggleTeam: (instanceId: string) => void;
    onCancel: () => void;
    /**
     * The PC layout with the region's island behind (Adventure's S1 layer;
     * the developer's pick P3, 2026-10-17): the same screen, smaller, as a
     * window over the island, with no backdrop of its own. Centred in the
     * space the village HUD leaves (Adventure's `--pc-left`/`--pc-top`,
     * PC_HUD), which stands over Adventure on the PC layout since 2026-10-18.
     */
    pc?: boolean;
    /**
     * With the map in the village: the screen stands in the map's rectangle
     * (world/isleFrame.ts regionBox), by the same rules as above, measured in
     * that box; its windows too. Null: as above.
     */
    box?: { rect: { left: number; top: number; width: number; height: number }; dropW: number } | null;
    /** How long it takes to go: over the region's screen coming back, and at once to anything else. */
    outMs?: () => number;
  } = $props();
  const boxStyle = $derived(box ? `left:${box.rect.left}px;top:${box.rect.top}px;width:${box.rect.width}px;height:${box.rect.height}px` : undefined);
  const titleMain = $derived(regionName ?? dungeon.name);

  const byId = (id: string) => account.heroes.find((h) => h.instanceId === id) ?? null;
  const slots = $derived(Array.from({ length: 4 }, (_, i) => byId(account.activeTeam[i] ?? "")));
  const inTeam = (id: string) => account.activeTeam.includes(id);

  // roster: fixed 30 slots (hero or empty), windowed 13 (the bar fits ~13 of the
  // baked-size frames), scroll gem always drags.
  const ROSTER_TOTAL = 30;
  const VISIBLE = 13;
  // Favourites first, everyone else in the account's own order behind them
  // (favoritesFirst.ts — the same rule the Heroes/Equipment bar uses).
  //
  // This screen never sets a favourite, so the list cannot re-order under
  // the player's finger mid-interaction, and every consumer below addresses a
  // hero by object or by instanceId, never by an index into account.heroes.
  const rosterHeroes = $derived(favoritesFirst(account.heroes ?? []));
  const slotsAll = $derived(Array.from({ length: ROSTER_TOTAL }, (_, i) => rosterHeroes[i] ?? null));
  let rosterOffset = $state(0);
  const maxOffset = ROSTER_TOTAL - VISIBLE;
  const rosterView = $derived(slotsAll.slice(rosterOffset, rosterOffset + VISIBLE));

  // The tutorial fills the team before it lets the player start: it points at
  // the first visible hero not yet in the team until the team is full (four,
  // or the whole roster if it is smaller), and only then at Start Battle.
  const teamFull = $derived(account.activeTeam.length >= Math.min(4, account.heroes.length));
  const firstFree = $derived(rosterView.findIndex((h) => h !== null && !inTeam(h.instanceId)));

  // scroll gem over the baked scroll stone (nudged a few px down per the developer)
  const TRACK = { x1: 5.71, x2: 93.0, y: 88.95 };
  let artEl: HTMLDivElement | undefined = $state();
  let dragging = $state(false);
  const gemX = $derived(TRACK.x1 + (rosterOffset / maxOffset) * (TRACK.x2 - TRACK.x1));
  function gemMove(e: PointerEvent) {
    if (!dragging || !artEl) return;
    const r = artEl.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * 100;
    const frac = Math.min(1, Math.max(0, (fx - TRACK.x1) / (TRACK.x2 - TRACK.x1)));
    rosterOffset = Math.round(frac * maxOffset);
  }

  let dropInfo = $state(false);

  type Popup = {
    heroId: string; name: string; element: Element | null; level: number | null;
    maxLevel: number | null; stats: UnitStat | null; skills: SkillRef[];
    /** Display-only role -> the popup's "Type" row. */
    heroClass: HeroClass | null;
  };
  let popup = $state<Popup | null>(null);
  function showMonster(e: DungeonEnemy) {
    popup = { heroId: e.heroId, name: e.name, element: e.element, level: e.level, maxLevel: e.level, stats: e.stats, skills: e.skills, heroClass: e.heroClass };
  }

  function toggleHero(h: HeroView) {
    if (busy) return;
    if (inTeam(h.instanceId) || account.activeTeam.length < 4) {
      onToggleTeam(h.instanceId);
    }
  }
  // The energy a start costs - the number on the pill, the server's own price
  // (run.ts: a hard fight `config.dungeonEnergy.hard`, which the view carries
  // as hardEnergyCost). Short of it, Start Battle is locked with the reason
  // (energyLock.ts, lib/ui/lockHint.ts) instead of asking the server for the
  // NOT_ENOUGH_ENERGY red toast (2026-10-19).
  const energyCost = $derived(difficulty === "hard" ? dungeon.hardEnergyCost : dungeon.energyCost);
  const startLock = $derived(energyLock(energyCost, account.energy));
  function start() {
    if (busy || account.activeTeam.length === 0 || startLock) return;
    onStartBattle(dungeon.id);
  }

  // YOUR heroes are drawn as their HEAD AVATAR, the tile the Heroes bar
  // draws: the variant's own colours on its element's aura, not its base's
  // portrait (the developer's pick, 2026-09-30, over a bare head). The squares
  // are baked into the art (no frame_slot), so the avatar is the plain-square
  // file and the CSS scales it into the cell. The ENEMIES are monsters, and
  // since 2026-10-03 they are drawn as their own head avatars too - the
  // monsters' crimson smoke, the head in its battle colour (monsterArt.ts) -
  // baked at MONSTER_KINDS.teamSelect, the same cell size as this AVATAR_PX.
  const AVATAR_PX = 176;
  const avatarSpec = (h: HeroView) => {
    const avatarUrl = avatarOf(h.heroId);
    return avatarUrl ? {
      avatarUrl, avatarMaskUrl: avatarMaskOf(h.heroId), seedId: h.heroId,
      element: h.element ?? null, size: AVATAR_PX, framed: false,
    } : null;
  };
  // The avatars are BAKED files (bakedArt.ts): the url is known at once and
  // each tile shows its spinner until its own file has loaded. Loaded ahead:
  // only what this screen can show - the team, the roster window on screen
  // and the one after it. It used to PAINT the whole account up front and show
  // nothing until every one was done: ~18 s of stutter for 13 tiles on a
  // 70-hero account (2026-10-02).
  const warmHeroes = $derived([
    ...slots,
    ...slotsAll.slice(rosterOffset, rosterOffset + VISIBLE * 2),
  ].filter((h): h is HeroView => h !== null));
  // the account is replaced on every poll; reload only when who is shown changes
  const warmKey = $derived(warmHeroes.map((h) => h.instanceId).join(","));
  $effect(() => {
    void warmKey;
    const specs = untrack(() => warmHeroes).map(avatarSpec).filter((s) => s !== null);
    void warmHeroAvatars(specs);
  });
  /**
   * The hero's picture: its baked avatar - or, for a monster in the roster
   * (a test account can hold one), the monster's own. Undefined for an id with
   * neither: that square draws nothing, not a spinner.
   */
  const heroArtOf = (h: HeroView): string | null | undefined => {
    const spec = avatarSpec(h);
    if (spec) return heroAvatarUrl(spec) || null;
    return isMonsterAvatar(h.heroId) ? bakedMonsterAvatarUrl(h.heroId, MONSTER_KINDS.teamSelect) : undefined;
  };
  /** Avatar urls whose file has loaded: until then the square shows a spinner. */
  let landed = $state<Record<string, true>>({});

  const diffLabel = $derived(difficulty === "hard" ? "Hard" : "Normal");
  // boss variant: a dedicated bg (the right board merged into ONE big frame),
  // for a chapter's boss fight only - its boss as the server marks him
  // (`dungeon.boss`, regionStages.ts fightBoss): Lord's Grave's lich. It was
  // a hard-coded "lich" for row 8 of every region until 2026-10-18, though
  // Windhaven's and Hellvorge's dungeons end on a gargoyle.
  const boss = $derived(dungeon.boss);
  const bgUrl = $derived(boss ? "/ui/nelychbo2/prep-empty-boss.jpg" : "/ui/nelychbo2/prep-empty.jpg");

  // --- layout: the developer's EXACT pixel coords (3328×1856 art). Board cell
  // TL = X382 Y445, 403×403 (→ 11.48/23.98, 12.11 wide); cells touch. ---
  const TEAM = [
    { l: 11.46, t: 23.98 }, { l: 23.57, t: 23.98 },
    { l: 11.46, t: 45.69 }, { l: 23.57, t: 45.69 },
  ];
  const SQ_W = 12.11; // board cell = 403px (aspect-ratio 1) — SAME size both boards
  // ENEMIES board: the cells are the same SIZE as TEAM's (re-verified by cropping
  // and re-probing just the two board regions) — the earlier "narrower" reading
  // was probe noise. What actually differs is POSITION: the right board sits a
  // touch left of a naive mirror-offset, so only l is corrected here.
  const FOES = [
    { l: 64.05, t: 23.98 }, { l: 76.16, t: 23.98 },
    { l: 64.05, t: 45.69 }, { l: 76.16, t: 45.69 },
  ];
  // BOSS variant: the right board's 2×2 merges into ONE frame — re-probed
  // against the new prep-empty-boss.jpg (l nudged left ~0.3% to sit centred
  // on the frame; the old union-of-FOES l sat a few px too far right).
  const BOSS_SQ = { l: 63.89, t: 24.03, w: SQ_W * 2 };
  // roster: the slot-frame frame on EVERY slot; slot 0 sits exactly where the
  // baked first frame is (X168 Y1391 W229 H225 → 5.06/74.94, 6.89 wide), so the
  // developer's no-baked-frame bg swaps in with zero position change.
  const ROSTER = Array.from({ length: VISIBLE }, (_, k) => ({ l: 5.06 + k * 6.9, t: 74.94 }));
  const RO_W = 6.89;
  // bottom bar (⚡cost + Start Battle): the NEW boss bg's pill sits at a
  // now shared by BOTH variants (the developer's ask — same bottom-bar
  // treatment on the normal 4-enemy window as the boss one).
  const costPos = { l: 41.03, t: 94.73 };
  const startPos = { l: 51.85, t: 94.58 };
</script>

<svelte:window onpointermove={gemMove} onpointerup={() => (dragging = false)} />

<div class="nlveil" class:pc class:inbox={!!box} style={boxStyle} style:--aw={box ? `${box.rect.width}px` : null} style:--ah={box ? `${box.rect.height}px` : null}
  style:--cx={box ? `${box.rect.width / 2}px` : null} style:--cy={box ? `${box.rect.height / 2}px` : null} out:fade|global={{ duration: outMs() }}>
  {#if pc}
    <div class="crumb">{titleMain}<span>&rsaquo;</span><b>{stageName || dungeon.name}</b><span>&rsaquo;</span>Pick your team</div>
  {/if}
  <!-- lightly-blurred Adventure map behind the panel (same technique as the
       region stage panel's .mapbackdrop), so the black margin outside .nlart
       isn't flat black -->
  <div class="mapbg"></div>
  <div class="nlart" bind:this={artEl} style="background-image: url({bgUrl})">
    <!-- living smoke behind the frame art (same effect on both the boss and
         normal backgrounds, per bgUrl) — no-WebGL/test envs just show the
         plain CSS background-image above unchanged -->
    <SmokeBg src={bgUrl} softIn={!!box} />
    <!-- title = the REGION's proper name (big) + the stage flavor name (smaller),
         NOT the dungeon's internal/balance name (never shown to the player) -->
    <div class="title" style="left:20%; top:4%; width:60%; height:9.5%">
      <span class="titleMain">{titleMain}</span>{#if stageName}<span class="titleStage"> - {stageName}</span>{/if}
    </div>
    <div class="diff" style="left:40.38%; top:16.16%; width:18.75%; height:5.93%">{diffLabel}</div>

    <!-- Drop Info (top-left) + return ✕ (top-right) -->
    <button class="framebtn" style="left:3.55%; top:4.85%; width:12.86%; height:7.87%"
      aria-label="Drop Info" title="Drop Info" onclick={() => (dropInfo = true)}>Drop Info</button>
    <button class="hit close" style="left:91.23%; top:4.85%; width:5.46%; height:8.73%"
      aria-label="Close" title="Return" onclick={onCancel}></button>

    <!-- A square's baked picture, and a spinner over it until the file is in.
         A picture that cannot be had (null) shows the spinner, never another. -->
    {#snippet bakedPic(url: string | null, alt: string)}
      {#if url}
        <img class="portrait" class:loading={!landed[url]} src={url} {alt}
          onload={() => (landed[url] = true)}
          onerror={() => console.error(`BattlePrep: ${url} did not load`)} />
      {/if}
      {#if !url || !landed[url]}<div class="portrait pending"><span class="spin"></span></div>{/if}
    {/snippet}
    {#snippet heroPic(h: HeroView)}
      {@const url = heroArtOf(h)}
      {#if url !== undefined}{@render bakedPic(url, h.name)}{/if}
    {/snippet}

    <!-- YOUR TEAM squares: avatars into the baked board cells (no overlay) -->
    {#each TEAM as p, i (i)}
      {@const s = slots[i]}
      <button class="sq" style="left:{p.l}%; top:{p.t}%; width:{SQ_W}%"
        title={s ? "Remove " + s.name : ""} disabled={!s} onclick={() => s && toggleHero(s)}>
        {#if s}{@render heroPic(s)}{/if}
      </button>
    {/each}

    <!-- ENEMIES: normal = 4 squares; boss = ONE big square, the chapter's
         boss - same simple treatment as every square, just a bigger fill so
         it touches the frame (no overlay hack, opacity untouched). Each is the
         monster's baked head avatar, at its own size (MONSTER_KINDS). -->
    {#if boss}
      <button class="sq boss" style="left:{BOSS_SQ.l}%; top:{BOSS_SQ.t}%; width:{BOSS_SQ.w}%"
        title="View {boss.name}" onclick={() => showMonster(boss)}>
        {@render bakedPic(bakedMonsterAvatarUrl(boss.heroId, MONSTER_KINDS.boss), boss.name)}
      </button>
    {:else}
      <!-- the fight's first wave; a cell it does not fill stays an empty cell -->
      {#each FOES as p, i (i)}
        {@const e = dungeon.enemies[i]}
        <button class="sq" style="left:{p.l}%; top:{p.t}%; width:{SQ_W}%"
          title={e ? `View ${e.name}` : ""} disabled={!e} onclick={() => e && showMonster(e)}>
          {#if e}{@render bakedPic(bakedMonsterAvatarUrl(e.heroId, MONSTER_KINDS.teamSelect), e.name)}{/if}
        </button>
      {/each}
    {/if}

    <!-- roster: slot 0 uses the baked frame; slots 1+ get the slot-frame frame -->
    {#each rosterView as h, k (k)}
      {@const p = ROSTER[k]!}
      <button class="sq roster" class:inteam={h && inTeam(h.instanceId)}
        use:tutTarget={k === firstFree && !teamFull ? "prep-roster" : null}
        style="left:{p.l}%; top:{p.t}%; width:{RO_W}%"
        title={h ? h.name : ""} disabled={!h} onclick={() => h && toggleHero(h)}>
        {#if h}{@render heroPic(h)}{/if}
        <img class="frameoverlay" src="/ui/nelychbo2/slot-frame.png" alt="" />
      </button>
    {/each}
    <button class="gem" class:dragging style="left:{gemX}%; top:{TRACK.y}%"
      aria-label="Scroll heroes" title="Drag to scroll heroes"
      onpointerdown={(e) => { e.preventDefault(); dragging = true; }}>
      <img src="/ui/nelychbo2/scroll-gem.png?v=2" alt="" draggable="false" />
    </button>

    <!-- energy number + Start Battle at the developer's exact centres -->
    <span class="cost" style="left:{costPos.l}%; top:{costPos.t}%">{energyCost}</span>
    <button class="startbtn" style="left:{startPos.l}%; top:{startPos.t}%"
      use:tutTarget={{ id: "prep-start", ready: teamFull }}
      use:lockHint={startLock}
      aria-label="Start Battle" title={startLock ? undefined : "Start Battle"} disabled={busy || account.activeTeam.length === 0}
      onclick={start}><span>Start Battle</span></button>
  </div>
</div>

{#if dropInfo || popup}
  <!-- `contain` makes this box the containing block of their fixed layers, as for the region's Drop Info (Adventure.svelte `.dropbox`) -->
  <div class="popbox" class:inrect={!!box} style={boxStyle} style:--drop-w={box ? `${box.dropW}px` : null}>
    {#if dropInfo}
      <DropInfo {region} onClose={() => (dropInfo = false)} />
    {/if}

    {#if popup}
      <UnitStats
        heroId={popup.heroId} name={popup.name} element={popup.element}
        level={popup.level} maxLevel={popup.maxLevel} heroClass={popup.heroClass}
        stats={popup.stats} skills={popup.skills}
        onClose={() => (popup = null)}
      />
    {/if}
  </div>
{/if}

<style>
  .nlveil { position: fixed; inset: 0; z-index: 40; background: #030304; overflow: hidden; }
  /* lightly-blurred adventure map filling the space outside the panel (same
     asset/technique as Adventure's region-panel backdrop, just lighter blur
     and less darkened, per the developer's ask) */
  .mapbg {
    position: absolute; inset: 0;
    background-image: url(/world/map/world-map-2048.jpg);
    background-size: cover; background-position: center; background-repeat: no-repeat;
    filter: blur(14px) brightness(0.4);
  }
  .nlart {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: min(100vw, calc(100dvh * (3328 / 1856)));
    height: min(100dvh, calc(100vw / (3328 / 1856)));
    background-size: 100% 100%; background-position: center; background-repeat: no-repeat;
    container-type: inline-size; overflow: hidden;
  }
  /* P3: a window over the island (Adventure draws it, blurred, beneath) */
  /* --aw x --ah: the space right of the HUD's side menu and under its top bar */
  .nlveil.pc {
    background: none;
    --aw: calc(100vw - var(--pc-left, 0px)); --ah: calc(100dvh - var(--pc-top, 0px));
    --w: min(calc(var(--aw) * 0.78), calc(var(--ah) * 0.8 * (3328 / 1856)));
    --h: calc(var(--w) / (3328 / 1856));
    --cx: calc(var(--pc-left, 0px) + var(--aw) / 2); --cy: calc(var(--pc-top, 0px) + var(--ah) * 0.5);
  }
  /* in the map's rectangle (its box and sizes are inline): over the region's own shade, the map's canvas under it */
  .nlveil.pc.inbox { inset: auto; animation: prep-in 0.2s ease-out both; }
  @keyframes prep-in { from { opacity: 0; } }
  /* what goes under 12 px on screen in the smallest box */
  .nlveil.inbox .startbtn span { font-size: max(12px, 1.45cqw); }
  .popbox { display: contents; }
  .popbox.inrect { display: block; position: fixed; contain: layout paint; z-index: 41; pointer-events: none; }
  .popbox.inrect > :global(*) { pointer-events: auto; }
  .nlveil.pc .mapbg { display: none; }
  .nlveil.pc .nlart {
    left: var(--cx); top: var(--cy); width: var(--w); height: var(--h);
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.8);
  }
  .crumb {
    position: absolute; left: var(--cx); top: calc(var(--cy) - var(--h) / 2 - 34px); transform: translateX(-50%);
    display: flex; gap: 12px; align-items: center; white-space: nowrap; text-transform: uppercase; letter-spacing: 0.06em;
    font: 700 13px Manrope, sans-serif; color: #cfd6e0; text-shadow: 0 1px 3px #000;
  }
  .crumb b { color: var(--ob-head); }
  .title {
    position: absolute; display: flex; align-items: baseline; justify-content: center;
    gap: 0.3em; text-align: center;
    font-family: Cinzel, serif; letter-spacing: 0.06em;
    color: #eef2f8;
    text-shadow: 0 2px 3px #000, 0 3px 14px #000, 0 0 30px rgba(150,185,230,0.55), 0 0 3px rgba(255,255,255,0.7), 0 1px 0 #b9c4d6;
    line-height: 1; text-transform: uppercase;
    white-space: nowrap; overflow: hidden;
  }
  /* region proper name — the big half of the title */
  .titleMain { font-weight: 900; font-size: 3.3cqw; }
  /* stage flavor name — more prominent + a touch bigger, per the developer */
  .titleStage { font-weight: 900; font-size: 2.6cqw; opacity: 1; }
  .diff {
    position: absolute; display: grid; place-items: center;
    font-family: Cinzel, serif; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase;
    color: #f4f6fb; text-shadow: 0 1px 3px #000; font-size: 1.9cqw;
  }
  .framebtn {
    position: absolute; padding: 0; background: transparent; border: none; cursor: var(--cursor-pointer);
    display: grid; place-items: center;
    font-family: Cinzel, serif; font-weight: 700; letter-spacing: 0.04em;
    color: #f4f6fb; text-shadow: 0 1px 3px #000; font-size: 1.6cqw;
  }
  .framebtn:hover { color: #ffe6a6; }
  .hit { position: absolute; padding: 0; background: transparent; border: none; cursor: var(--cursor-pointer); border-radius: 6px; }
  .hit:hover { background: rgba(255,255,255,0.06); }
  /* board cell: avatar inside the BAKED frame (no overlay) */
  .sq {
    position: absolute; padding: 0; background: transparent; border: none; cursor: var(--cursor-pointer);
    aspect-ratio: 1;
  }
  .sq:disabled { cursor: var(--cursor); }
  .sq .portrait {
    position: absolute; inset: 5.95%; width: 88.1%; height: 88.1%; object-fit: cover; border-radius: 3px;
    opacity: 0.8;
  }
  .sq:not(:disabled):hover .portrait { filter: brightness(1.15); }
  /* boss square: just a bigger fill so it touches the frame — same opacity,
     no overlay, nothing else special */
  .sq.boss .portrait { inset: 3.165%; width: 93.67%; height: 93.67%; }
  /* roster slot: avatar fills, slot-frame frame overlaid on the continued slots */
  .sq.roster .portrait { inset: 5%; width: 90%; height: 90%; }
  .sq .portrait.loading { visibility: hidden; }
  .sq .portrait.pending {
    display: flex; align-items: center; justify-content: center; background: #0d1520; opacity: 1;
  }
  .sq .portrait.pending .spin {
    width: 30%; aspect-ratio: 1; box-sizing: border-box; border-radius: 50%;
    border: 3px solid rgba(214, 176, 108, 0.22); border-top-color: rgba(214, 176, 108, 0.9);
    animation: prep-spin 0.9s linear infinite;
  }
  @keyframes prep-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .sq .portrait.pending .spin { animation: none; } }
  .sq .frameoverlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .sq.roster.inteam .portrait { outline: 2px solid rgba(96,224,190,0.9); outline-offset: -2px; }
  .gem {
    position: absolute; transform: translate(-50%, -50%);
    width: 2.2%; aspect-ratio: 1; padding: 0;
    background: transparent; border: none; cursor: var(--cursor-pointer); touch-action: none; z-index: 3;
  }
  .gem img { width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
  /* the game's own pointer while dragging too (app.css): no native grab hand */
  .gem.dragging { cursor: var(--cursor-pointer); }
  .gem:hover img, .gem.dragging img { filter: brightness(1.35) drop-shadow(0 0 6px rgba(64,224,190,0.6)); }
  /* energy number — centred exactly on the developer's point */
  .cost {
    position: absolute; transform: translate(-50%, -50%); white-space: nowrap;
    font-family: Cinzel, serif; font-weight: 900; color: #ffd982;
    text-shadow: 0 2px 3px #000, 0 3px 14px #000, 0 0 3px rgba(0,0,0,0.9), 0 1px 0 #7a5a1e;
    font-size: 1.95cqw; line-height: 1;
  }
  .startbtn {
    position: absolute; transform: translate(-50%, -50%); padding: 0;
    background: transparent; border: none; cursor: var(--cursor-pointer); display: grid; place-items: center;
  }
  .startbtn:disabled { cursor: var(--cursor); opacity: 0.35; filter: grayscale(0.6) brightness(0.7); }
  .startbtn span {
    font-family: Cinzel, serif; font-weight: 800; letter-spacing: 0.1em; line-height: 1;
    color: #eef2f8; text-shadow: 0 1px 4px #000, 0 0 2px rgba(255,255,255,0.4);
    font-size: 1.45cqw; text-transform: uppercase; white-space: nowrap;
  }
  .startbtn:not(:disabled):hover span { color: #ffffff; }
</style>
