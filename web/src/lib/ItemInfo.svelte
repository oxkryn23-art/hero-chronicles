<script lang="ts">
  import { tutTarget } from "./tutorial/targets";
  import { lockHint } from "./ui/lockHint";
  /**
   * The item-detail panel (see itemInfo.ts for who opens it and how).
   *
   * Built after SkillInfo.svelte's spell popup, in its blue-and-gold variant
   * (the developer's model, 2026-09-16): a header with the name, then
   * label/value rows that exist only when the piece has that value, and the
   * actions below. Nothing is invented — every line is the piece's own data.
   *
   * The header is one centred line just under the top edge, "Legendary: Ring"
   * in the rarity's colour; the "Ring · Legendary" tag that sat at the right
   * is gone (the developer, 2026-10-11).
   */
  import { onMount } from "svelte";
  import type { ItemInfoBuy, ItemInfoRequest } from "./itemInfo";
  import { ITEM_CATALOG, itemDisplayName, itemIconUrl } from "./itemIcons";
  import { RARITY_COLOR, rarityOutline, paintRarityGlow, itemSilhouette, keepClearGrow, type GlowKind } from "./rarityGlow";
  import { describeItem } from "./itemDescriptions";
  import { GEAR_SLOT_LABEL, labelForSubstat, formatSubstatValue } from "./equipment/shared.js";
  import { gearFitsLevel, gearFitsClass, CLASSLESS_GEAR_SLOTS, type GearSlot } from "../../../src/game/types";
  import { pcLayoutActive } from "./pcLayout";

  let { request, preview = false }: { request: ItemInfoRequest; preview?: boolean } = $props();

  // A non-gear item (`request.item`) is the same panel with a description in
  // place of the stats: its name, kind and text all come from the one table,
  // itemDescriptions.ts. Everything gear-only below reads `gear` and is
  // simply absent for it.
  // `request?.`: the icon effect below can run once more while the host takes
  // the panel down, after its request has gone null.
  const item = $derived(request?.item ?? null);
  const described = $derived(item ? describeItem(item.id) : null);
  const gear = $derived(request?.gear ?? null);
  const glowKind = $derived<GlowKind>(gear ? gear.rarity : "neutral");
  const art = $derived(gear?.itemId ? ITEM_CATALOG.find((a) => a.id === gear.itemId) : undefined);
  const name = $derived(
    item ? (described?.name ?? item.id)
    : gear ? (gear.name ?? (art ? itemDisplayName(art) : (GEAR_SLOT_LABEL as Record<string, string>)[gear.slot] ?? gear.slot))
    : "",
  );
  const rarityLabel = $derived(gear ? gear.rarity.charAt(0).toUpperCase() + gear.rarity.slice(1) : "");
  // A name that already starts with its rarity ("Mythical Hunter Helmet")
  // does not say it twice.
  const title = $derived(
    !gear ? name : name.startsWith(`${rarityLabel} `) ? `${rarityLabel}: ${name.slice(rarityLabel.length + 1)}` : `${rarityLabel}: ${name}`,
  );
  // A non-gear item has no rarity: its name takes the panel's own gold, the
  // colour of its buttons' labels.
  const NEUTRAL_NAME = "#f2dda6";
  const nameColor = $derived(gear ? (RARITY_COLOR[gear.rarity] ?? RARITY_COLOR.common) : NEUTRAL_NAME);
  const iconSrc = $derived(item ? (item.iconUrl || described?.icon || "") : gear?.itemId ? itemIconUrl(gear.itemId) : "");
  const substats = $derived(gear?.substats ?? []);
  const requiredLevel = $derived(gear?.requiredLevel ?? 1);
  // The class the server holds the piece to (gear.ts equipGear, gearFitsClass):
  // every slot but the ring, which anyone may wear, whatever its class says.
  const requiredClass = $derived(gear?.class && !CLASSLESS_GEAR_SLOTS.includes(gear.slot as GearSlot) ? gear.class : null);
  const requires = $derived([`Level ${requiredLevel}`, requiredClass && requiredClass.charAt(0).toUpperCase() + requiredClass.slice(1)].filter(Boolean).join(" · "));
  const unmet = $derived(
    (request.heroLevel != null && !gearFitsLevel(requiredLevel, request.heroLevel))
    || (request.heroClass !== undefined && !!gear && !gearFitsClass(gear.slot as GearSlot, gear.class ?? undefined, request.heroClass ?? undefined)),
  );
  const actions = $derived(preview ? [] : (request.actions ?? []));
  const sell = $derived(preview ? null : request.sell ?? null);
  const buys = $derived(
    preview || !request.buy ? [] : Array.isArray(request.buy) ? request.buy : [request.buy as ItemInfoBuy],
  );

  /** The panel of a PC kit window (ui/pcKit.ts) or of the HUD beside one, not a fight's reward. */
  const PC_KIT_OWNERS: ReadonlySet<string> = new Set(["pc-heroes", "shop", "quests", "summon", "chips"]);
  const kitOwner = $derived(PC_KIT_OWNERS.has(request?.owner ?? ""));
  const kitTile = $derived(kitOwner && pcLayoutActive());

  // The slot tile, stacked the way buildItemTile (equipment/shared.js) stacks
  // it: frame_slot.png at the bottom — its interior is opaque — then the same
  // rarity glow every item slot paints (rarityGlow.ts), then the icon. Here
  // the glow's shards keep off the item: its silhouette, grown by
  // `keepClearGrow`, is the painter's keep-clear mask (the developer, 2026-10-11: "the white
  // dots must not go over the item").
  const FRAME_SRC = "/ui/equipment_v3/frames/frame_slot.png";
  const GLOW_PX = 256;
  /** The icon's inset in the tile, as a fraction of its side (CSS and mask). */
  const ICON_INSET = 0.08;
  let glowCanvas: HTMLCanvasElement | undefined = $state();
  let frame: HTMLImageElement | null = null;
  let icon: HTMLImageElement | null = $state(null);
  function paintGlow() {
    if (!glowCanvas || !frame) return;
    const r = ICON_INSET * GLOW_PX;
    const clear = icon && icon.naturalWidth
      ? itemSilhouette(icon, GLOW_PX, GLOW_PX, { x: r, y: r, w: GLOW_PX - 2 * r, h: GLOW_PX - 2 * r }, keepClearGrow(GLOW_PX))
      : null;
    // Beside a kit window the tile's frame is a CSS line on its edge: the glow fills up to it.
    const painted = paintRarityGlow(glowKind, GLOW_PX, GLOW_PX, kitTile ? null : frame, 26, clear);
    const ctx = glowCanvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, GLOW_PX, GLOW_PX);
    ctx.drawImage(painted, 0, 0);
  }
  onMount(() => {
    const img = new Image();
    img.onload = () => { frame = img; paintGlow(); };
    img.src = FRAME_SRC;
  });
  // Until the icon has loaded the glow is painted without a mask; its load
  // repaints it with one. A new icon starts over.
  $effect(() => {
    const src = iconSrc;
    icon = null;
    if (!src) return;
    const img = new Image();
    img.onload = () => { if (iconSrc === src) icon = img; };
    img.src = src;
  });
  $effect(() => { glowKind; icon; kitTile; paintGlow(); });

  const CURRENCY_ICON: Record<string, string> = { gold: "/hud/gold.png" };
</script>

<div class="iteminfo" class:kit={kitOwner} class:preview role={preview ? "tooltip" : "dialog"} aria-label="{name} details">
  <div class="head">
    <span class="name" style="color: {nameColor}">{title}</span>
  </div>

  <div class="body">
    <div class="tile" class:outlined={!!gear} style="--outline: {(gear && rarityOutline(gear.rarity)) || 'none'}; --inset: {ICON_INSET * 100}%">
      <img class="frame" src={FRAME_SRC} alt="" />
      <canvas class="glow" width="256" height="256" bind:this={glowCanvas}></canvas>
      {#if iconSrc}<img class="icon" src={iconSrc} alt="" />{/if}
    </div>

    {#if item}
      <div class="lines">
        <p class="desc">{described?.text ?? ""}</p>
        {#if item.amount != null}
          <div class="line req"><span class="k">Amount</span><span class="v">{item.amount.toLocaleString("en-US")}</span></div>
        {/if}
      </div>
    {:else if gear}
    <div class="lines">
      {#if gear.baseDamage}
        <div class="line"><span class="k">Damage</span><span class="v">{gear.baseDamage}</span></div>
      {/if}
      {#each substats as sub, i (i)}
        <div class="line">
          <span class="k">{labelForSubstat(sub, gear.class)}</span>
          <span class="v">{formatSubstatValue(sub)}</span>
        </div>
      {/each}
      {#if !gear.baseDamage && substats.length === 0}
        <div class="line"><span class="k">No stats</span></div>
      {/if}
      <div class="line req" class:unmet>
        <span class="k">Requires</span>
        <span class="v">{requires}</span>
      </div>
    </div>
    {/if}
  </div>

  {#if actions.length || sell || buys.length}
    <div class="actions">
      {#each actions as a, i (i)}
        <div class="act">
          <button
            class="btn" class:primary={a.primary} onclick={a.onClick} disabled={a.disabled}
            use:tutTarget={a.primary ? { id: "item-action", ready: !unmet } : null}
          >{a.label}</button>
        </div>
      {/each}
      {#each buys as buy, i (i)}
        <div class="act">
          {#if buy.soldOutLabel}
            <button class="btn" disabled>{buy.soldOutLabel}</button>
          {:else}
            <button class="btn primary" onclick={buy.onClick} use:lockHint={buy.lock ?? null}>Buy</button>
            <span class="amount"><img src={CURRENCY_ICON[buy.currency] ?? CURRENCY_ICON.gold} alt="" />{buy.price}</span>
          {/if}
        </div>
      {/each}
      {#if sell}
        <div class="act">
          <button class="btn" onclick={sell.onClick} use:lockHint={sell.lock ?? null}>Sell</button>
          <span class="amount gain"><img src={CURRENCY_ICON.gold} alt="" />+{sell.amount}</span>
        </div>
      {/if}
    </div>
  {/if}
  {#if request.wornBy}
    <p class="worn">Worn by {request.wornBy}</p>
  {/if}
  {#if !preview && request.error}
    <p class="err" role="alert">{request.error}</p>
  {/if}
</div>

<style>
  /* SkillInfo.svelte's blue-and-gold variant, widened for an item. */
  .iteminfo {
    width: min(330px, 86vw); padding: 12px 14px 14px; border-radius: 9px; box-sizing: border-box;
    display: flex; flex-direction: column; gap: 11px;
    font-family: Manrope, sans-serif; text-align: left;
    background: var(--ob-win);
    border: 1px solid rgba(214, 176, 108, 0.55);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.6);
  }
  .iteminfo.preview { border-color: rgba(214, 176, 108, 0.35); }

  /* One centred line hard under the top edge; a long name wraps rather than
     losing its end ("Legendary: Mythical Hunter He…"). */
  .head { display: flex; justify-content: center; margin-top: -4px; }
  .name { font-family: Cinzel, serif; font-weight: 800; font-size: 15px; line-height: 1.25; min-width: 0; overflow-wrap: anywhere; text-align: center; }

  .body { display: flex; gap: 14px; align-items: flex-start; }
  .tile { position: relative; flex: 0 0 auto; width: 104px; height: 104px; }
  .tile .glow, .tile .frame { position: absolute; inset: 0; width: 100%; height: 100%; }
  /* A dark contact shadow, so a dark item never sinks into its own glow;
     gear also gets a hairline of its rarity's colour (the developer's pick of
     three, 2026-10-11). Not on the other items: their art carries its own
     sparkle, and an outline turned every fleck into a dot of its own. */
  .tile .icon {
    position: absolute; inset: var(--inset); width: calc(100% - 2 * var(--inset)); height: calc(100% - 2 * var(--inset));
    object-fit: contain;
    filter: drop-shadow(0 0 4px rgba(0, 0, 0, 0.85));
  }
  .tile.outlined .icon {
    filter: var(--outline) drop-shadow(0 0 4px rgba(0, 0, 0, 0.85));
  }

  .lines { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .line { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: 12.5px; }
  .k { white-space: nowrap; color: #8b7a58; }
  .v { text-align: right; color: #e6e2d6; font-weight: 700; }
  .req { margin-top: 4px; padding-top: 6px; border-top: 1px solid rgba(214, 176, 108, 0.14); }
  .req.unmet .k, .req.unmet .v { color: #e0625a; }
  /* A non-gear item's description: the value colour, at the rows' size. */
  .desc { margin: 0; font-size: 12.5px; line-height: 1.45; color: #e6e2d6; }

  .actions { display: flex; gap: 10px; justify-content: flex-end; }
  .act { display: flex; flex-direction: column; align-items: center; gap: 5px; min-width: 96px; }
  .btn {
    width: 100%; padding: 8px 14px; border-radius: 7px; cursor: var(--cursor-pointer);
    font: 700 12px Cinzel, serif; letter-spacing: 0.1em; text-transform: uppercase;
    background: transparent; border: 1px solid rgba(214, 176, 108, 0.55); color: #f2dda6;
  }
  .btn.primary { background: rgba(214, 176, 108, 0.14); }
  .btn:hover:not(:disabled) { background: rgba(214, 176, 108, 0.24); }
  .btn:disabled { cursor: var(--cursor); color: #6f6446; border-color: rgba(214, 176, 108, 0.25); }
  /* under the buttons, the panel's whole width, left to right */
  .worn { margin: -4px 0 0; font-size: 11.5px; line-height: 1.35; color: #9aa3b5; text-align: left; }
  .err { margin: -4px 0 0; font-size: 11.5px; line-height: 1.35; color: #e0625a; text-align: left; }
  .amount { display: flex; align-items: center; gap: 4px; font-size: 12.5px; font-weight: 700; color: #e6e2d6; }
  .amount.gain { color: #ffd867; }
  .amount img { width: 15px; height: 15px; object-fit: contain; }

  /* Beside a PC kit window: its lines and words, nothing under 13 px (this panel is not scaled). */
  :global(html.pc) .iteminfo.kit { border-radius: 0; background: var(--ob-win); border-color: var(--ob-line2); }
  :global(html.pc) .kit .name { font-size: 16px; }
  :global(html.pc) .kit .tile .frame { display: none; }
  :global(html.pc) .kit .tile { box-shadow: inset 0 0 0 1px var(--ob-line2); }
  :global(html.pc) .kit .tile .glow { inset: 1px; width: calc(100% - 2px); height: calc(100% - 2px); }
  :global(html.pc) .kit .line, :global(html.pc) .kit .desc, :global(html.pc) .kit .amount, :global(html.pc) .kit .worn, :global(html.pc) .kit .err { font-size: 13px; }
  :global(html.pc) .kit .k { color: var(--ob-muted); }
  :global(html.pc) .kit .btn { border-radius: 0; font-size: 13px; background: var(--obsidian-fill); border-color: var(--obsidian-line); color: var(--obsidian-ink); }
  :global(html.pc) .kit .btn:hover:not(:disabled) { filter: brightness(1.2); }
  :global(html.pc) .kit .btn:disabled { color: var(--ob-muted); border-color: var(--ob-line); }
</style>
