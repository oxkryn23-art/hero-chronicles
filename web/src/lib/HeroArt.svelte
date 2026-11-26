<script lang="ts">
  // Renders a hero in one of its two forms — a real image if present in heroArt.ts,
  // else the SVG `Sprite` placeholder. `kind="character"` is the full-body in-game
  // form (Phaser-animated later); `kind="portrait"` is the 2D card image.
  import Sprite from "./Sprite.svelte";
  import { portraitOf, characterOf, frontOf } from "./heroArt";
  import { hasSheet } from "./heroAnims";
  import { isBaked, bakedBodyUrl } from "./bakedArt";
  import { VARIANT_BY_ID } from "../../../src/game/variants";
  import type { Element } from "./api";

  let {
    heroId,
    name,
    element = null,
    kind = "portrait",
    size = 72,
    dead = false,
    acting = false,
  }: {
    heroId: string;
    name: string;
    element?: Element | null;
    kind?: "portrait" | "character" | "front";
    size?: number;
    dead?: boolean;
    acting?: boolean;
  } = $props();

  // front = 3D front render (Equipment preview); falls back to character then portrait.
  // A hero with baked pictures shows its BAKED body (bakedArt.ts), and a
  // variant never borrows its base's art: characterOf/frontOf answer with the
  // BASE's uncoloured file for a variant, so it gets nothing - and an error -
  // rather than its base in its base's colours.
  const isVariant = $derived(!!VARIANT_BY_ID[heroId]);
  const src = $derived(
    kind === "front" ? (isBaked(heroId) ? bakedBodyUrl(heroId) : frontOf(heroId) ?? characterOf(heroId) ?? portraitOf(heroId))
    : kind === "character" ? (isVariant ? null : characterOf(heroId))
    : portraitOf(heroId),
  );
  $effect(() => {
    if (isVariant && kind === "character" && !hasSheet(heroId)) console.error(`HeroArt: variant ${heroId} has no sheet and no art of its own`);
  });

  // A `kind="character"` unit whose heroId has a Phaser spritesheet
  // (HERO_SHEETS in heroAnims.ts) is drawn by a separate, shared Phaser
  // canvas instead of this <img> — see Battle.svelte's <BattleSpriteScene>.
  // Safe to gate globally: `kind="character"` is used ONLY by Battle.svelte's
  // fighter snippet anywhere in this app (grepped 2026-08-23) — no other
  // screen would lose its own <img> from this branch.
  const spriteCovered = $derived(kind === "character" && hasSheet(heroId));
</script>

{#if spriteCovered}
  <!-- Drawn by the shared Phaser sprite canvas — this element renders
       nothing VISIBLE. It still reserves the exact same box the <img>
       below would have (width={size}, height={size*1.2}): Battle.svelte's
       `.fighter` has no fixed CSS height of its own — it has always been
       sized purely by this content, and its own `translate(-50%,-50%) ...`
       positioning math (feeding the HP bar/ribbon/pills/turn-arrow, all
       children of .fighter) depends on that natural size. Rendering
       nothing at all here (an earlier version of this fix) collapsed
       .fighter to zero height and shifted that whole nameplate stack by
       roughly half the old box height — found live during Phase 1
       verification (BattleSpriteScene.svelte's own `--sc`/BOX_H math is
       unaffected, since it reads Battle.svelte's raw slot geometry, not
       this DOM box — only the CSS-positioned nameplate/hitbox drifted). -->
  <div class="artplaceholder" style="width:{size}px; height:{size * 1.2}px;"></div>
{:else if src}
  <img class="art" class:dead class:acting {src} alt={name} width={size} height={size * 1.2} />
{:else}
  <Sprite {name} {element} {size} {dead} {acting} />
{/if}

<style>
  .art { display: block; object-fit: contain; image-rendering: auto; }
  .art.acting { animation: lunge 0.5s ease; }
  .art.dead { opacity: 0.5; filter: grayscale(0.85); transform: rotate(82deg) translateY(6px); transform-origin: 50% 70%; }
  @keyframes lunge { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(-8px) scale(1.05); } }
</style>
