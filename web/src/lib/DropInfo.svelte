<script lang="ts">
  import { KIT_BASE } from "./ui/tint";
  import { uiPicture } from "./sheetFormat";
  import { RARITY_GLOW } from "./rarityGlow";
  import { pcLayout } from "./pcLayout";
  import { KIT_DROP_INFO } from "./featureFlags";
  import { modalRect } from "./ui/modal";
  import Stage from "./ui/Stage.svelte";
  import PcWindow from "./ui/PcWindow.svelte";
  import Box from "./ui/Box.svelte";
  import Label from "./ui/Label.svelte";

  // Drop Info modal — PER-REGION designs. Each region (dungeon area) gets its
  // own Drop Info art + items; today only Nelychbo (region key "nightfallen")
  // has one — the full-size region render
  // → dropinfo-bg.png, only its baked checkerboard margins flood-filled to
  // transparent + span-trimmed to the silver frame; nothing else processed).
  // The render bakes in: thin silver frame, a short top ornament line (blue
  // stone ~10%), a full silver line with stone (~21.7%), the gold-coins +
  // XP-orb cards (25-64.6%), and the bottom OK nameplate (~84-91%). Overlays:
  // "Drop Info" BETWEEN the two lines, ✕ in the top corner, "Gold Drop"/
  // "XP Gain" centred over each card's top INSIDE its frame, 4 hero/enemy
  // squares below the cards, OK text in the baked nameplate.
  //
  //
  // The two card PICTURES are pasted into the render itself since 2026-11-01,
  // so the whole render and the kit's cut change together: the developer's
  // picks of a repaint of the render's original coins and XP orb, each 780x1204
  // at x 205 / 1065, y 760, their frames at the old frame's place. The Leonardo
  // pictures laid over them from 2026-10-10 are gone.
  //
  // The four squares show what DROPS (the developer, 2026-10-10): a summon
  // scroll, then weapon, armor and gloves as the Equipment screen's grey
  // empty-slot icons. Since 2026-10-12 they are full-size slots side by side
  // (not four small frames spread apart), each on the item slot's neutral
  // glow (rarityGlow.ts) and named underneath. The row still spans exactly
  // the two cards' outer edges.
  //
  // Adding a new region's Drop Info: add an entry to VARIANTS below (its own
  // bg render + item labels). If the new art's layout differs (card/nameplate
  // positions), the overlay coordinates will need their own per-variant values
  // too — probe them off the new render the same way (they're currently the
  // Nelychbo render's fractions).
  type DropVariant = { bg: string; leftLabel: string; rightLabel: string };
  const NELYCHBO: DropVariant = {
    bg: uiPicture("/ui/nelychbo2/dropinfo-bg.png?v=6"),
    leftLabel: "Gold Drop",
    rightLabel: "XP Gain",
  };
  const VARIANTS: Record<string, DropVariant> = {
    nightfallen: NELYCHBO,
    // windhaven / verdanthia / hellvorge: own art + items later — until the
    // developer delivers their renders they fall back to the Nelychbo design.
  };

  let { onClose, region = "nightfallen" }: { onClose: () => void; region?: string } = $props();
  const v = $derived(VARIANTS[region] ?? NELYCHBO);

  /** What drops, in the order the squares show it. */
  const DROPS = [
    { label: "Summon Scroll", icon: "/summon/scroll-basic.png?v=2", grey: false },
    { label: "Weapon", icon: `${KIT_BASE}/icons_equipment/eq_weapon.png`, grey: true },
    { label: "Armor", icon: `${KIT_BASE}/icons_equipment/eq_armor.png`, grey: true },
    { label: "Gloves", icon: `${KIT_BASE}/icons_equipment/eq_gloves.png`, grey: true },
  ] as const;

  /** The PC kit's window, small: two cards at the picture's own aspect, four slots, OK. */
  const KIT_W = 560;
  const KIT = { cardsX: 70, cardsY: 96, cardW: 200, cardH: 309, cardGap: 20, dropsX: 54, dropsY: 420, drop: 104, dropGap: 12, okY: 568, ok: { w: 260, h: 58 } };
  const KIT_BOX = modalRect(KIT_W, 650);
</script>

<svelte:window onkeydown={(e) => { if ($pcLayout && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }} />

{#if $pcLayout && KIT_DROP_INFO}
  <!-- The PC kit's window, in reserve (featureFlags.ts). The two card pictures are the render's own, cut by CSS
       (cardlabel's fractions: x 10-48.1 % and 52-90 %, y 25-64.6 %), never a new file. -->
  <div class="dk-layer" role="dialog" aria-label="Drop Info">
    <Stage panel={KIT_BOX} scrim="rgba(3, 6, 14, 0.4)" onOutside={onClose} modal>
      <PcWindow title="Drop Info" {onClose} rect={KIT_BOX}>
        {#each [{ x: KIT.cardsX, fromLeft: 10, label: v.leftLabel, color: "#f0d79a" }, { x: KIT.cardsX + KIT.cardW + KIT.cardGap, fromLeft: 52, label: v.rightLabel, color: "#7fc6ff" }] as c (c.label)}
          <div class="dk-card" style:left="{c.x}px" style:top="{KIT.cardsY}px" style:width="{KIT.cardW}px" style:height="{KIT.cardH}px">
            <img decoding="async" src={v.bg} alt="" style:width="{(100 / 38.1) * 100}%" style:left="{(-c.fromLeft / 38.1) * 100}%" style:top="{(-25 / 39.6) * 100}%" />
            <span style:color={c.color}>{c.label}</span>
          </div>
        {/each}
        {#each DROPS as d, i (d.label)}
          {@const x = KIT.dropsX + i * (KIT.drop + KIT.dropGap)}
          <Box {x} y={KIT.dropsY} w={KIT.drop} h={KIT.drop} frame="frame_slot" label={d.label}>
            <img class="dk-art" class:grey={d.grey} src={d.icon} alt="" />
          </Box>
          <Label x={x + KIT.drop / 2} y={KIT.dropsY + KIT.drop + 8} text={d.label} size={16} weight="600" color="var(--ob-ink)" align="center" />
        {/each}
        <Box x={(KIT_W - KIT.ok.w) / 2} y={KIT.okY} w={KIT.ok.w} h={KIT.ok.h} frame="frame_button" label="OK" onclick={onClose}>
          <Label x={KIT.ok.w / 2} y={KIT.ok.h / 2} text="OK" size={20} family="cinzel" weight="700" spacing={2} color="var(--obsidian-ink)" align="center" baseline="middle" />
        </Box>
      </PcWindow>
    </Stage>
  </div>
{:else}
<div class="veil" data-modal onclick={onClose} role="presentation">
  <div class="panel" onclick={(e) => e.stopPropagation()} role="dialog" aria-label="Drop Info">
    <img class="bg" decoding="async" src={v.bg} alt="" />

    <!-- between the top blue-stone line (~10%) and the stone line (~21.7%) -->
    <h2 class="title">Drop Info</h2>

    <!-- no ✕ here (the developer: it's fine without one — click outside or
         OK already close it) -->

    <!-- labels centred over each baked card's top, inside the card frame -->
    <span class="cardlabel left">{v.leftLabel}</span>
    <span class="cardlabel right">{v.rightLabel}</span>

    <!-- the four drops below the cards, in their frames -->
    <div class="slots" style:--gc={RARITY_GLOW.neutral.centre} style:--ge={RARITY_GLOW.neutral.edge}>
      {#each DROPS as d (d.label)}
        <div class="drop">
          <div class="slot" title={d.label} aria-label={d.label}>
            <div class="aura"></div>
            <img class="art" class:grey={d.grey} src={d.icon} alt="" />
            <img class="frame" src="/ui/nelychbo2/slot-frame.png" alt="" />
          </div>
          <span class="droplabel">{d.label}</span>
        </div>
      {/each}
    </div>

    <!-- OK over the baked bottom nameplate (transparent hit, no drawn pill) -->
    <button class="ok" aria-label="OK" title="OK" onclick={onClose}><span>OK</span></button>
  </div>
</div>
{/if}

<style>
  .dk-layer { position: fixed; inset: 0; z-index: 110; }
  .dk-card { position: absolute; overflow: hidden; pointer-events: none; }
  .dk-card img { position: absolute; height: auto; max-width: none; }
  .dk-card span { position: absolute; left: 0; right: 0; top: 18px; text-align: center; font: 700 18px Cinzel, Georgia, serif; letter-spacing: 0.04em; text-shadow: 0 1px 3px #000; white-space: nowrap; }
  .dk-art { position: absolute; left: 15%; top: 15%; width: 70%; height: 70%; object-fit: contain; pointer-events: none; }
  /* NO backdrop at all — Drop Info is a floating window ON TOP of whatever
     scene is open (the developer's ask: a new window over every current scene,
     with no background at all behind the silver frame); clicking outside still closes */
  .veil {
    position: fixed; inset: 0; z-index: 110; background: transparent;
    display: flex; align-items: center; justify-content: center; padding: 12px;
  }
  /* the render at its own aspect (2048×3040), span-trimmed so NOTHING exists
     outside its silver frame; no drop-shadow — nothing may tint around it */
  .panel {
    position: relative;
    /* --drop-w: Adventure's box in the map's rectangle (world/isleFrame.ts regionBox) */
    width: var(--drop-w, min(440px, 92vw, calc(90dvh * (2048 / 3040))));
    aspect-ratio: 2048 / 3040;
    container-type: inline-size;
    /* NEUTRALIZE the global `.panel` theme (app.css:67) — this shared class
       otherwise puts a dark rounded-rect + GOLD border + gold inset box-shadow
       behind the art's transparent margins (the developer's "gold rounded
       border"). This art panel wants none of that chrome. */
    background: none; border: none; border-radius: 0;
    box-shadow: none; padding: 0;
  }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }

  /* between the two baked silver lines (10.3% and 21.7%) — plain text, no
     colored CSS glow (that WAS "art" added on top of the developer's render) */
  .title {
    position: absolute; left: 0; top: 11%; width: 100%; height: 10%; margin: 0;
    display: flex; align-items: center; justify-content: center;
    font-family: Cinzel, serif; font-weight: 900; letter-spacing: 0.06em;
    color: #eef1f6; font-size: 8.6cqw; text-align: center; white-space: nowrap;
    text-shadow: 0 1px 3px #000;
    pointer-events: none;
  }

  /* labels inside each baked card's top (gold card x10-48.1%, blue x52-90%) */
  .cardlabel {
    position: absolute; top: 27.6%; height: 4.5%;
    display: flex; align-items: center; justify-content: center;
    font-family: Cinzel, serif; font-weight: 800; letter-spacing: 0.04em;
    font-size: 4.4cqw; white-space: nowrap; pointer-events: none; z-index: 1;
  }
  .cardlabel.left {
    left: 10%; width: 38.1%; color: #f0d79a;
    text-shadow: 0 1px 3px #000;
  }
  .cardlabel.right {
    left: 52%; width: 38%; color: #7fc6ff;
    text-shadow: 0 1px 3px #000;
  }

  /* the four drops under the cards (cards end 64.6%, nameplate 83.7%): four
     full slots side by side with a narrow gap, spanning the cards' outer
     edges (10% to 90%), each named underneath */
  .slots {
    position: absolute; left: 10%; top: 65.6%; width: 80%;
    display: flex; justify-content: space-between;
  }
  .drop { width: 23.8%; display: flex; flex-direction: column; align-items: center; gap: 0.8cqw; }
  .slot { position: relative; width: 100%; aspect-ratio: 1; }
  .slot img { position: absolute; pointer-events: none; }
  .slot .frame { inset: 0; width: 100%; height: 100%; }
  /* the item slot's neutral glow inside the frame's opening (slot-frame.png's
     line ends ~7 % in): bright at the centre, never black at the edge */
  .slot .aura {
    position: absolute; inset: 6.5%;
    background: radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--gc) 62%, transparent) 0%,
      color-mix(in srgb, var(--gc) 30%, transparent) 46%, color-mix(in srgb, var(--ge) 60%, #050506) 100%);
  }
  .slot .art { left: 15%; top: 15%; width: 70%; height: 70%; object-fit: contain; }
  .droplabel {
    font-family: Manrope, sans-serif; font-weight: 700; font-size: 2.9cqw; line-height: 1.1;
    color: #cfd6df; text-align: center; white-space: nowrap; text-shadow: 0 1px 2px #000;
  }

  /* OK in the baked nameplate (probed ~x20-80%, y83.7-91%) — text only */
  .ok {
    position: absolute; left: 30%; top: 84.2%; width: 40%; height: 6.2%;
    padding: 0; cursor: var(--cursor-pointer); background: transparent; border: none;
    display: flex; align-items: center; justify-content: center;
  }
  /* plain text, no colored CSS glow at all (the "gold background" the
     developer saw was exactly this kind of added glow bleeding onto the
     nameplate/border — removed entirely, not just recolored) */
  .ok span {
    font-family: Cinzel, serif; font-weight: 800; letter-spacing: 0.16em;
    color: #eef1f6; font-size: 5.4cqw; text-transform: uppercase;
    text-shadow: 0 1px 3px #000;
  }
  .ok:hover span { color: #fff; }
</style>
