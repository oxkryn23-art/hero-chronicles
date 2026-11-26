<script lang="ts">
  // Unit info modal — built like Drop Info (the developer's own ask: the same
  // window as Drop Info, but with the monster's stats in place of gold and
  // XP), on the SAME render, with only the two baked reward cards erased:
  //   unitinfo-bg.png = dropinfo-bg.png minus the gold-coins / XP-orb cards
  //   (y 755..1980 filled with the panel's own black interior; the top ornament
  //   line, the stone line and the bottom OK nameplate are all untouched).
  //
  // ?v=2: the asset was rebuilt in place. dropinfo-bg.png had been SPAN-TRIMMED
  // and part-blackened in an earlier round, which sliced the mid-side jewels; it
  // now takes its colours straight from the developer's own render and only its
  // alpha from that base, so it is pixel-identical to the source artwork. Same
  // filename means the bump is what actually delivers it.
  //
  // ?v=3: a real, separate bug — a 2px-wide OPAQUE gray column baked into the
  // asset's own literal right edge (x=2046-2047 of 2048, a leftover artifact
  // from whatever crop/composite step produced this file), fully outside the
  // frame's own real border (~x1933-1972) — the browser's downscale of a 2048px
  // image down to the panel's own display width blurs that stray column into a
  // faint silver vertical line, sitting just past the ornate frame. Confirmed
  // via a pixel scan (opaque 0->100% exactly at x=2046, nothing past x=2043)
  // and fixed by clearing that column's alpha to 0 in place — the frame's own
  // border is untouched (re-verified after the fix).
  //
  // Layout: the unit's name between the two baked lines, its element icon at the
  // name's top-right corner (the developer, 2026-10-10; it used to stand left of
  // the name, with an invisible twin on the right to keep the name centred),
  // then ALL eight stats, then the shared gray ornate squares (slot-frame.png)
  // holding its skills. There is no portrait — the developer dropped it as
  // unnecessary, so the stats own the space the cards did.
  //
  // Hovering / tapping a skill square opens SkillInfo, the spell window: its
  // lines come from the kit's own data, only the lore line is authored.
  import SkillInfo from "./SkillInfo.svelte";
  import { keepInside } from "./ui/keepInside";
  import { uiPicture } from "./sheetFormat";
  import { elementIcon } from "./equipment/equipmentAssets";
  import { skillIconUrl } from "./skillIcons";
  import SpellIconArt from "./SpellIconArt.svelte";
  import type { Element, UnitStat, SkillRef, HeroClass } from "./api";
  import { pcLayout } from "./pcLayout";
  import { KIT_UNIT_WINDOW } from "./featureFlags";
  import { modalRect } from "./ui/modal";
  import Stage from "./ui/Stage.svelte";
  import PcWindow from "./ui/PcWindow.svelte";
  import Box from "./ui/Box.svelte";
  import Label from "./ui/Label.svelte";

  let {
    heroId,
    name,
    element = null,
    heroClass = null,
    level = null,
    maxLevel = null,
    stats = null,
    skills = [],
    inTeam = null,
    teamDisabled = false,
    onTeam = null,
    onClose,
  }: {
    /** Kept for call-site compatibility (no portrait is rendered any more). */
    heroId?: string;
    name: string;
    element?: Element | null;
    heroClass?: HeroClass | null;
    /** Current level (enemies pass their level); falls back to maxLevel. */
    level?: number | null;
    maxLevel?: number | null;
    stats?: UnitStat | null;
    skills?: SkillRef[];
    /** Owned-hero team state (null = an enemy / no team action). */
    inTeam?: boolean | null;
    teamDisabled?: boolean;
    onTeam?: (() => void) | null;
    onClose: () => void;
  } = $props();

  const CLASS_LABEL: Record<string, string> = {
    mage: "Mage", hunter: "Hunter", warrior: "Warrior", cleric: "Cleric",
  };
  // The element's medallion (equipmentAssets.ts; all eight have one since
  // 2026-11-12); the onerror handler stays so a missing file shows
  // nothing, never a broken-image glyph.
  const elIcon = $derived(elementIcon(element));
  function hideOnError(e: Event) {
    (e.currentTarget as HTMLImageElement).style.display = "none";
  }
  const shownLevel = $derived(level ?? maxLevel);
  /** The PC kit's window, small: the stats in their rows, the three spells, OK. */
  const KIT_W = 600;
  const KIT = { statsY: 92, slotsY: 400, slot: 130, slotGap: 16, okY: 556, ok: { w: 260, h: 58 } };
  const KIT_H = $derived(onTeam ? 712 : 640);
  const KIT_BOX = $derived(modalRect(KIT_W, KIT_H));
  // A spell's own icon (skillIcons.ts), filling the square like an item slot (the
  // developer, 2026-10-12); a spell with none gets the socket alone.
  const spellIcon = (i: number) => skillIconUrl(skills[i]?.id);

  // Two columns covering ALL eight stats. Level/Class share the top row. It is
  // the CLASS (mage/hunter/warrior/cleric) — never the element, which the icon
  // at the name already communicates; labelled "Class" since 2026-10-10 (it
  // read "Type"). Monsters carry no real
  // `class` (that would change how they level), so the server sends their
  // display-only `role` in the same field.
  const rowsLeft = $derived([
    { k: "Level", v: shownLevel != null ? String(shownLevel) : "—" },
    { k: "HP", v: stats ? String(stats.hp) : "—" },
    { k: "DEF", v: stats ? String(stats.def) : "—" },
    { k: "Crit Rate", v: stats ? `${stats.critRate}%` : "—" },
  ]);
  const rowsRight = $derived([
    { k: "Class", v: heroClass ? CLASS_LABEL[heroClass] ?? heroClass : "—" },
    { k: "ATK", v: stats ? String(stats.atk) : "—" },
    { k: "SPD", v: stats ? String(stats.spd) : "—" },
    { k: "Crit Dmg", v: stats ? `${stats.critDmg}%` : "—" },
  ]);
  const rowsBottom = $derived([
    { k: "Accuracy", v: stats ? `${stats.acc}%` : "—" },
    { k: "Resistance", v: stats ? `${stats.res}%` : "—" },
  ]);

  // Which skill's info window is open (the developer, 2026-10-12): hovering
  // or pressing a skill opens it; the pointer leaving that skill, or a press
  // anywhere else, closes it. There is no Close button and nothing pins it.
  // The press outside is read on the window, in the capture phase, because
  // the panel stops its clicks from reaching the veil.
  let openSkill = $state<number | null>(null);
  function showSkill(i: number) { if (skills[i]) openSkill = i; }
  function hideSkill() { openSkill = null; }
  function pressAnywhere(e: PointerEvent) {
    if (openSkill === null) return;
    const slot = (e.target as HTMLElement | null)?.closest?.("[data-skill]");
    if (!slot || slot.getAttribute("data-skill") !== String(openSkill)) openSkill = null;
  }
</script>

<svelte:window onpointerdowncapture={pressAnywhere} onkeydown={(e) => { if ($pcLayout && e.key === "Escape") { e.preventDefault(); onClose(); } }} />

{#if $pcLayout && KIT_UNIT_WINDOW}
  <div class="uk-layer" role="dialog" aria-label={name}>
    <Stage panel={KIT_BOX} scrim="rgba(3, 6, 14, 0.4)" onOutside={onClose} modal>
      <PcWindow title={name} {onClose} rect={KIT_BOX}>
        {#snippet right()}
          {#if elIcon}<img class="uk-el" src={elIcon} alt={element} onerror={hideOnError} />{/if}
        {/snippet}
        <div class="uk-stats" style:top="{KIT.statsY}px">
          {#each [...rowsLeft.flatMap((r, i) => [r, rowsRight[i]!]), ...rowsBottom] as r (r.k)}
            <div class="uk-row"><span>{r.k}</span><b>{r.v}</b></div>
          {/each}
        </div>
        {#each Array(3) as _, i (i)}
          {@const x = (KIT_W - 3 * KIT.slot - 2 * KIT.slotGap) / 2 + i * (KIT.slot + KIT.slotGap)}
          <button
            class="uk-slot" class:has={!!skills[i]} data-skill={i} style:left="{x}px" style:top="{KIT.slotsY}px" style:width="{KIT.slot}px" style:height="{KIT.slot}px"
            aria-label={skills[i] ? `${skills[i].name} details` : "Empty skill slot"}
            disabled={!skills[i]}
            onpointerenter={() => showSkill(i)}
            onpointerleave={hideSkill}
            onfocus={() => showSkill(i)}
            onblur={hideSkill}
            onclick={() => showSkill(i)}
          >
            {#if skills[i]}<SpellIconArt src={spellIcon(i)} />{/if}
          </button>
        {/each}
        {#if openSkill !== null && skills[openSkill]}
          <div class="uk-pop" style:top="{KIT.slotsY - 190}px" use:keepInside={{ gap: 8 }}><SkillInfo skill={skills[openSkill]!} /></div>
        {/if}
        <Box x={(KIT_W - KIT.ok.w) / 2} y={KIT.okY} w={KIT.ok.w} h={KIT.ok.h} frame="frame_button" label="OK" onclick={onClose}>
          <Label x={KIT.ok.w / 2} y={KIT.ok.h / 2} text="OK" size={20} family="cinzel" weight="700" spacing={2} color="var(--obsidian-ink)" align="center" baseline="middle" />
        </Box>
        {#if onTeam}
          <Box x={(KIT_W - KIT.ok.w) / 2} y={KIT.okY + KIT.ok.h + 14} w={KIT.ok.w} h={KIT.ok.h - 8} frame="frame_button" label={inTeam ? "In team — tap to remove" : "Add to team"} onclick={teamDisabled ? null : () => onTeam?.()} disabled={teamDisabled}>
            <Label x={KIT.ok.w / 2} y={(KIT.ok.h - 8) / 2} text={inTeam ? "In team — tap to remove" : "Add to team"} size={16} weight="700" color={teamDisabled ? "var(--ob-muted)" : "var(--obsidian-ink)"} align="center" baseline="middle" />
          </Box>
        {/if}
      </PcWindow>
    </Stage>
  </div>
{:else}
<div class="veil" data-modal onclick={onClose} role="presentation">
  <div class="panel" onclick={(e) => e.stopPropagation()} role="dialog" aria-label={name}>
    <img class="bg" decoding="async" src={uiPicture("/ui/nelychbo2/unitinfo-bg.png?v=3")} alt="" />

    <!-- the name between the two baked silver lines, centred; the element
         icon at its top-right corner, outside the name's own width -->
    <div class="head">
      <div class="namewrap">
        <h2 class="title">{name}</h2>
        {#if elIcon}
          <img class="el" src={elIcon} alt={element} onerror={hideOnError} />
        {/if}
      </div>
    </div>

    <!-- all eight stats, where the gold / XP cards used to be -->
    <div class="stats">
      <div class="cols">
        <div class="col">
          {#each rowsLeft as r (r.k)}
            <div class="row"><span class="k">{r.k}</span><span class="v">{r.v}</span></div>
          {/each}
        </div>
        <div class="col">
          {#each rowsRight as r (r.k)}
            <div class="row"><span class="k">{r.k}</span><span class="v">{r.v}</span></div>
          {/each}
        </div>
      </div>
      <div class="cols">
        {#each rowsBottom as r (r.k)}
          <div class="col"><div class="row"><span class="k">{r.k}</span><span class="v">{r.v}</span></div></div>
        {/each}
      </div>
    </div>

    <!-- skills in the SAME gray ornate squares used everywhere else in Nelychbo -->
    <div class="slots">
      {#each Array(3) as _, i (i)}
        <div class="slotwrap">
          <button
            class="slot" class:has={!!skills[i]} data-skill={i}
            aria-label={skills[i] ? `${skills[i].name} details` : "Empty skill slot"}
            disabled={!skills[i]}
            onpointerenter={() => showSkill(i)}
            onpointerleave={hideSkill}
            onfocus={() => showSkill(i)}
            onblur={hideSkill}
            onclick={() => showSkill(i)}
          >
            {#if skills[i]}<div class="skill"><SpellIconArt src={spellIcon(i)} /></div>{/if}
            {#if !skills[i]}<img class="sqframe" src="/ui/nelychbo2/slot-frame.png" alt="" />{/if}
          </button>
        </div>
      {/each}
    </div>

    <!-- ONE spell window, anchored beside the panel rather than above its own
         square — over the square it covered the stat rows it is meant to sit
         next to. -->
    {#if openSkill !== null && skills[openSkill]}
      <!-- its frame's art stands ~19 px outside its box (SkillInfo's border-image-outset): kept that far in -->
      <div class="sipop" use:keepInside={{ gap: 24 }}>
        <SkillInfo skill={skills[openSkill]!} />
      </div>
    {/if}

    <!-- OK over the baked bottom nameplate (transparent hit, no drawn pill) -->
    <button class="ok" aria-label="OK" title="OK" onclick={onClose}><span>OK</span></button>

    {#if onTeam}
      <button class="team" class:in={inTeam} disabled={teamDisabled} onclick={() => onTeam?.()}>
        {inTeam ? "In team — tap to remove" : "Add to team"}
      </button>
    {/if}
  </div>
</div>
{/if}

<style>
  .uk-layer { position: fixed; inset: 0; z-index: 120; }
  .uk-el { width: 40px; height: 40px; object-fit: contain; }
  .uk-stats { position: absolute; left: 26px; right: 26px; display: grid; grid-template-columns: 1fr 1fr; gap: 0 28px; pointer-events: none; }
  .uk-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 12px 2px; box-shadow: inset 0 -1px 0 var(--ob-line); }
  .uk-row span { font: 500 17px Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; }
  .uk-row b { font: 700 19px Cinzel, Georgia, serif; color: var(--ob-title); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .uk-slot { position: absolute; padding: 0; border: 0; border-radius: 0; background: var(--ob-slot); box-shadow: inset 0 0 0 1px var(--ob-line2); pointer-events: auto; }
  .uk-slot.has { cursor: var(--cursor-pointer); }
  .uk-slot.has:hover { filter: none; box-shadow: inset 0 0 0 1px var(--ob-title); }
  .uk-pop { position: absolute; left: calc(100% + 14px); z-index: 3; pointer-events: none; }
  /* no room right of the window (keepInside): left of it */
  .uk-pop:global(.flip) { left: auto; right: calc(100% + 14px); }
  /* Same floating-window treatment as Drop Info: no backdrop art of its own,
     click-outside closes. A light veil keeps it readable over a battle scene. */
  .veil {
    position: fixed; inset: 0; z-index: 120; background: rgba(0, 0, 0, 0.55);
    display: flex; align-items: center; justify-content: center; padding: 12px;
  }
  .panel {
    position: relative;
    /* --drop-w: the team select in the map's rectangle (BattlePrep `.popbox`) */
    width: var(--drop-w, min(440px, 92vw, calc(90dvh * (2048 / 3040))));
    aspect-ratio: 2048 / 3040;
    container-type: inline-size;
    /* NEUTRALIZE the global `.panel` theme (app.css:67) — it would otherwise
       draw a rounded gold-bordered rect behind this art's transparent margins.
       (Same fix Drop Info needed.) */
    background: none; border: none; border-radius: 0;
    box-shadow: none; padding: 0;
  }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }

  /* between the two baked silver lines (10.3% and 21.7%) */
  .head {
    position: absolute; left: 6%; top: 11%; width: 88%; height: 10%;
    display: flex; align-items: center; justify-content: center; gap: 3%;
    pointer-events: none;
  }
  .namewrap { position: relative; max-width: 76%; display: flex; }
  /* at the name's top-right: just past its last letter, its top at the cap line */
  .el {
    position: absolute; left: calc(100% + 1.2cqw); top: -1.2cqw;
    width: 6.4cqw; height: 6.4cqw; object-fit: contain;
  }
  .title {
    margin: 0; font-family: Cinzel, serif; font-weight: 900; letter-spacing: 0.04em;
    color: #eef1f6; font-size: 7.4cqw; text-align: center;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    text-shadow: 0 1px 3px #000;
  }

  /* all eight stats, in the space the reward cards used to occupy */
  .stats {
    position: absolute; left: 9%; top: 26%; width: 82%;
    display: flex; flex-direction: column; gap: 1.2cqw;
  }
  .cols { display: flex; gap: 6%; }
  .col { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; }
  .row {
    display: flex; align-items: baseline; justify-content: space-between; gap: 6%;
    padding: 1.5cqw 0; border-bottom: 1px solid rgba(205, 218, 232, 0.18);
  }
  .k {
    font-family: Manrope, sans-serif; font-weight: 600; font-size: 3.6cqw;
    color: #9fb0c8; white-space: nowrap;
  }
  .v {
    font-family: Cinzel, serif; font-weight: 800; font-size: 4.4cqw; color: #eef1f6;
    font-variant-numeric: tabular-nums; white-space: nowrap;
    text-shadow: 0 1px 3px #000;
  }

  /* skills in the shared squares, above the baked nameplate (83.7%) */
  .slots {
    position: absolute; left: 8%; top: 62%; width: 84%;
    display: flex; justify-content: center; gap: 3%;
  }
  .slotwrap { position: relative; width: 28%; }
  .slot {
    position: relative; width: 100%; aspect-ratio: 1; padding: 0;
    background: transparent; border: none; border-radius: 0; box-shadow: none;
  }
  .slot.has { cursor: var(--cursor-pointer); }
  .slot.has:hover { filter: brightness(1.18); }
  .sqframe { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  /* the spell's tile: its line is SpellIconArt's, as everywhere */
  .slot .skill { position: absolute; inset: 0; pointer-events: none; }

  /* the spell window: beside the panel on a wide screen, above the skill row
     on a narrow one (where there is no room to its side) */
  .sipop { position: absolute; left: calc(100% + 14px); top: 40%; z-index: 3; }
  /* no room right of the panel (keepInside): left of it */
  .sipop:global(.flip) { left: auto; right: calc(100% + 14px); }
  @media (max-width: 900px) {
    .sipop { left: 50%; top: auto; bottom: 34%; transform: translateX(-50%); }
  }

  /* OK in the baked nameplate (probed ~x20-80%, y83.7-91%) — text only */
  .ok {
    position: absolute; left: 30%; top: 84.2%; width: 40%; height: 6.2%;
    padding: 0; cursor: var(--cursor-pointer); background: transparent; border: none;
    display: flex; align-items: center; justify-content: center;
  }
  .ok span {
    font-family: Cinzel, serif; font-weight: 800; letter-spacing: 0.16em;
    color: #eef1f6; font-size: 5.4cqw; text-transform: uppercase;
    text-shadow: 0 1px 3px #000;
  }
  .ok:hover span { color: #fff; }

  /* owned-hero only: the team toggle, under the panel's own frame */
  .team {
    position: absolute; left: 50%; bottom: -9%; transform: translateX(-50%);
    white-space: nowrap; font-family: Cinzel, serif; font-weight: 700;
  }
  .team.in { border-color: var(--accent); color: var(--accent); }
</style>
