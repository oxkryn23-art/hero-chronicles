<script lang="ts">
  /**
   * The hero quick-preview, in DOM. Replaces heroDetail.js.
   *
   * Its own module on purpose: Collection's grid is the only thing that opens
   * it today, but nothing in here depends on Collection, so a richer hero
   * screen can replace this whole file later without touching Collection —
   * the developer's own ask.
   *
   * `owned` dims the hero's own content (name, rarity, chips, spell tiles) so
   * a player can see what is coming. The window's frame, backdrop and back
   * button stay at full brightness — only the hero dims. That path is
   * unreachable with today's data (every hero this client knows of is owned;
   * see Collection's own note) but is real, wired code.
   */
  import {
    GOLD, GOLD_DIM, TEXT_UNIFIED, TEXT_DIM, RARITY_COLOR, HEROES_BAR,
    DESIGN_W, DESIGN_H, fsFromCap,
  } from "./shared.js";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import BackButton from "../ui/BackButton.svelte";
  import Chip from "../ui/Chip.svelte";
  import PcKitScope from "../ui/PcKitScope.svelte";
  import { pcLayout } from "../pcLayout";
  import type { HeroEntry } from "./heroEntries";
  import { elementIconSmall } from "./equipmentAssets";
  import { DETAIL_WINDOW as W, DETAIL as D } from "./heroesLayout";

  let {
    hero,
    owned = true,
    onClose,
  }: {
    hero: HeroEntry;
    owned?: boolean;
    onClose: () => void;
  } = $props();

  const nameColor = $derived(
    owned ? (RARITY_COLOR[hero.rarity] ?? TEXT_UNIFIED) : TEXT_DIM,
  );
  const slots = $derived(Math.max(1, hero.maxSpells || 5));
</script>

{#snippet win()}
  <Box x={W.x} y={W.y} w={W.w} h={W.h} frame="frame_rect" backdrop>
    <Label
      x={D.nameX - W.x} y={D.nameY - W.y} text={(hero.name || "?").toUpperCase()}
      size={fsFromCap(D.nameCap)} family="cinzel" weight="700" color={nameColor}
    />
    <Label
      x={D.nameX - W.x} y={D.rarityY - W.y} text={(hero.rarity || "common").toUpperCase()}
      size={fsFromCap(D.rarityCap)} weight="600" spacing={1}
      color={owned ? (RARITY_COLOR[hero.rarity] ?? TEXT_UNIFIED) : TEXT_DIM}
    />
    <Chip
      x={D.chip1X - W.x} y={D.chipY - W.y} w={D.chip1W} h={D.chipH}
      tint={owned ? GOLD : GOLD_DIM}
      iconUrl={elementIconSmall(hero.element)}
      iconSize={24}
      text={hero.element ? hero.element.toUpperCase() : "—"}
      color={owned ? TEXT_UNIFIED : TEXT_DIM}
    />
    <Chip
      x={D.chip2X - W.x} y={D.chipY - W.y} w={D.chip2W} h={D.chipH}
      tint={owned ? GOLD : GOLD_DIM}
      text={hero.heroClass ? hero.heroClass.toUpperCase() : "—"}
      color={owned ? TEXT_UNIFIED : TEXT_DIM}
    />

    <Label
      x={D.nameX - W.x} y={D.spellsHeadingY - W.y} text="SPELLS" size={20}
      family="cinzel" weight="700" spacing={1} color={owned ? TEXT_UNIFIED : TEXT_DIM}
    />
    {#each Array.from({ length: slots }, (_, i) => i) as i (i)}
      <Box
        x={D.nameX - W.x + i * (HEROES_BAR.tileSize + 12)} y={D.spellsY - W.y}
        w={HEROES_BAR.tileSize} h={HEROES_BAR.tileSize}
        frame="frame_slot" tint={owned && i < hero.unlockedSpells ? GOLD : GOLD_DIM}
      />
    {/each}

    <BackButton
      x={D.back.x - W.x} y={D.back.y - W.y} size={D.back.size}
      label="Back to the collection" onclick={onClose}
    />
  </Box>
{/snippet}

<!-- Its own layer: a press anywhere else must not reach Collection or the
     screen under it. A press outside does not close it — the back button does,
     the same as every other window nested this deep. -->
<Stage panel={{ x: 0, y: 0, w: DESIGN_W, h: DESIGN_H }} scrim="transparent">
  {#if $pcLayout}
    <div class="pc-kit-solid"><PcKitScope>{@render win()}</PcKitScope></div>
  {:else}
    {@render win()}
  {/if}
</Stage>
