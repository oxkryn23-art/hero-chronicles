<script lang="ts">
  /**
   * The summon's result on the PC layout, in the kit's window like every other
   * (ui/PcWindow.svelte, the developer, 2026-11-01): the ×10's grid with its BEST
   * ribbon and rarities, or one hero's facts and spells, and OK. The phone
   * keeps the Phaser scene (SummonResultScene.svelte).
   *
   * A dialog over the Summon window (Stage `modal`), so Esc is its own: Esc and
   * Enter do what OK does and leave Summon open. Not a full window: the single
   * pull's stands beside the platform, where the hero is, and nothing behind it
   * is blurred.
   */
  import { GOLD, GOLD_ACTIVE, GOLD_DIM, TEXT_UNIFIED, TEXT_DIM, GOLD_HEX } from "../equipment/shared.js";
  import { RARITY_COLOR } from "../rarityGlow";
  import { avatarOf, avatarMaskOf, portraitOf } from "../heroArt";
  import { elementIconSmall } from "../equipment/equipmentAssets";
  import { skillIconUrl } from "../skillIcons";
  import { shieldCanvas } from "../shieldCanvas";
  import { PC_WINDOW_INSETS } from "../pcLayout";
  import SpellIconArt from "../SpellIconArt.svelte";
  import Stage from "../ui/Stage.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import Padlock from "../ui/Padlock.svelte";
  import { UI_ICON } from "../ui/uiIcons";
  import { warmHeroAvatars } from "../ui/heroAvatar";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { PCR_GRID, PCR_SINGLE, PCR_OK, gridRect, gridCell, singleRect, spellSlots } from "./pcSummonResultLayout";
  import type { Rarity } from "../api";

  type SingleHero = {
    name: string;
    rarity: Rarity;
    element: string | null;
    classLabel: string;
    level: number;
    stats: { hp: number; atk: number; def: number; spd: number; critRate: number; critDmg: number; acc: number; res: number } | null;
    maxSpells: number;
    skillCount: number;
    skillIds?: string[];
  };
  type GridPull = { summonId: string; heroId: string; name: string; rarity: Rarity; element: string | null; isBest: boolean };

  let {
    mode,
    hero = null,
    pulls = [],
    onClose,
  }: {
    mode: "single" | "grid";
    hero?: SingleHero | null;
    pulls?: GridPull[];
    onClose: () => void;
  } = $props();

  const rect = $derived(mode === "grid" ? gridRect(pulls.length) : singleRect());
  const title = $derived(mode === "grid" ? `Summon ×${pulls.length}` : (hero?.name ?? ""));
  const tiles = $derived(pulls.map((p) => ({ ...p, avatarUrl: avatarOf(p.heroId), avatarMaskUrl: avatarMaskOf(p.heroId), portraitUrl: portraitOf(p.heroId) })));

  $effect(() => {
    const specs = tiles.filter((t) => t.avatarUrl).map((t) => ({
      avatarUrl: t.avatarUrl!, avatarMaskUrl: t.avatarMaskUrl, seedId: t.heroId, element: t.element, size: PCR_GRID.tile, framed: true,
    }));
    void warmHeroAvatars(specs, bumpPaint);
  });

  /** The same five rows the single pull's Phaser window has. */
  const rows = $derived.by(() => {
    const s = hero?.stats;
    const v = (n: number | undefined, unit = "") => (s && n != null ? `${n}${unit}` : "—");
    return [
      ["Level", String(hero?.level ?? 1), "Type", hero?.classLabel || "—"],
      ["HP", v(s?.hp), "ATK", v(s?.atk)],
      ["DEF", v(s?.def), "SPD", v(s?.spd)],
      ["Crit Rate", v(s?.critRate, "%"), "Crit Dmg", v(s?.critDmg, "%")],
      ["Accuracy", v(s?.acc, "%"), "Resistance", v(s?.res, "%")],
    ];
  });
  const slots = $derived(spellSlots(hero?.maxSpells || 3));
  const medallion = $derived(hero ? elementIconSmall(hero.element) : null);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" && e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    onClose();
  }
</script>

<svelte:window onkeydown={onKey} />

<Stage panel={rect} scrim="transparent" area={PC_WINDOW_INSETS} modal>
  <!-- A wrapper, so the kit's blur of everything behind a window (pcKit.css) stays off: the hero stands beside this one. -->
  <div class="pcsr" use:shieldCanvas>
    <PcWindow {title} {onClose} {rect}>
      {#if mode === "grid"}
        {#each tiles as p, i (p.summonId)}
          {@const c = gridCell(i, pulls.length)}
          <HeroTile x={c.x} y={c.y} size={PCR_GRID.tile} selected={p.isBest} glyphSize={28}
            hero={{ name: p.name, element: p.element, portraitUrl: p.portraitUrl, avatarUrl: p.avatarUrl, avatarMaskUrl: p.avatarMaskUrl, heroId: p.heroId }} />
          {#if p.isBest}
            <div class="pcsr-best" style:left="{c.x + PCR_GRID.tile / 2}px" style:top="{c.y}px">
              <img src={UI_ICON.bestRibbon} alt="" />
              <span>BEST</span>
            </div>
          {/if}
          <div class="pcsr-name" style:left="{c.x - PCR_GRID.gapX / 2}px" style:top="{c.y + PCR_GRID.tile + PCR_GRID.nameY}px" style:width="{PCR_GRID.tile + PCR_GRID.gapX}px">{p.name}</div>
          <Label x={c.x + PCR_GRID.tile / 2} y={c.y + PCR_GRID.tile + PCR_GRID.rarityY} text={p.rarity.toUpperCase()} size={16} weight="700" spacing={1} color={RARITY_COLOR[p.rarity] ?? RARITY_COLOR.common} align="center" />
        {/each}
      {:else if hero}
        <div class="pcsr-kind" style:top="{PCR_SINGLE.kindY}px" style:height="{PCR_SINGLE.kindH}px">
          {#if medallion}<img src={medallion} alt="" />{/if}
          {#if hero.element}<span>{cap(hero.element)}</span>{/if}
          <b style:color={RARITY_COLOR[hero.rarity] ?? RARITY_COLOR.common}>{hero.rarity.toUpperCase()}</b>
        </div>
        <Box x={PCR_SINGLE.pad} y={PCR_SINGLE.statsY} w={rect.w - PCR_SINGLE.pad * 2} h={rows.length * PCR_SINGLE.rowH + 12} frame="frame_rect" backdrop />
        {#each rows as r, i (r[0])}
          {@const y = PCR_SINGLE.statsY + 6 + i * PCR_SINGLE.rowH + PCR_SINGLE.rowH / 2}
          {@const colW = (rect.w - PCR_SINGLE.pad * 2 - 3 * PCR_SINGLE.statPad) / 2}
          {@const x1 = PCR_SINGLE.pad + PCR_SINGLE.statPad}
          {@const x2 = x1 + colW + PCR_SINGLE.statPad}
          <Label x={x1} {y} text={r[0]!} size={16} color={TEXT_DIM} baseline="middle" />
          <Label x={x1 + colW} {y} text={r[1]!} size={18} weight="700" family="cinzel" color={TEXT_UNIFIED} align="right" baseline="middle" />
          <Label x={x2} {y} text={r[2]!} size={16} color={TEXT_DIM} baseline="middle" />
          <Label x={x2 + colW} {y} text={r[3]!} size={18} weight="700" family="cinzel" color={TEXT_UNIFIED} align="right" baseline="middle" />
        {/each}
        {#each slots as s, i (i)}
          {@const open = i < (hero.skillCount ?? 1)}
          <Box x={s.x} y={PCR_SINGLE.spellsY + (PCR_SINGLE.spell - s.size) / 2} w={s.size} h={s.size} frame="frame_slot" tint={open ? GOLD_ACTIVE : GOLD_DIM}>
            {#if open}
              <div class="pcsr-spell"><SpellIconArt src={skillIconUrl(hero.skillIds?.[i])} /></div>
            {:else}
              <Padlock cx={s.size / 2} cy={s.size / 2} scale={1.1} />
            {/if}
          </Box>
        {/each}
      {/if}
      <Box x={(rect.w - PCR_OK.w) / 2} y={rect.h - PCR_OK.bottom - PCR_OK.h} w={PCR_OK.w} h={PCR_OK.h} frame="frame_button" tint={GOLD} label="OK" tut="summon-ok" onclick={() => onClose()}>
        <Label x={PCR_OK.w / 2} y={PCR_OK.h / 2} text="OK" size={20} family="cinzel" weight="700" spacing={2} color={GOLD_HEX} align="center" baseline="middle" />
      </Box>
    </PcWindow>
  </div>
</Stage>

<style>
  .pcsr { position: absolute; inset: 0; pointer-events: none; }
  .pcsr-name {
    position: absolute; height: 24px; font: 700 17px/24px Cinzel, Georgia, serif; color: #f6e3b6; text-align: center;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none;
  }
  /* the painted ribbon over the tile's top edge, its word in text */
  .pcsr-best { position: absolute; width: 0; height: 0; z-index: 1; pointer-events: none; }
  .pcsr-best img { position: absolute; left: -46px; top: -56px; width: 92px; height: 92px; display: block; }
  .pcsr-best span {
    position: absolute; left: -40px; top: -12px; width: 80px; text-align: center;
    font: 800 16px/20px Cinzel, Georgia, serif; letter-spacing: 1px; color: #fff3d6; -webkit-text-stroke: 3px #3a0a06; paint-order: stroke fill;
  }
  .pcsr-kind {
    position: absolute; left: 0; right: 0; display: flex; align-items: center; justify-content: center; gap: 10px;
    font: 600 16px Manrope, sans-serif; color: #d7dde6; pointer-events: none;
  }
  .pcsr-kind img { width: 28px; height: 28px; object-fit: contain; }
  .pcsr-kind b { font: 700 16px Manrope, sans-serif; letter-spacing: 2px; }
  .pcsr-spell { position: absolute; inset: 0; }
</style>
