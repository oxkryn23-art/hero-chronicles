<script lang="ts">
  // Svelte wrapper for the summon reveal windows (single pull + the ×10
  // grid) — see summon/SummonResultScene.js's own header comment for why
  // these two are Phaser now instead of CSS `border-image`. Same dynamic-
  // import + WebGL-probe + pre-decode pattern as VillageScene/ChestScene/
  // EquipmentScene.svelte. Only the RESULT window is replaced — the summon
  // platform picker screen (scroll cards, Summon/×10 buttons, pity bar,
  // hero art) and the ritual (SummonScene.svelte) stay exactly as they were.
  import { onMount } from "svelte";
  import { DEV_SCENES } from "./devScenes";
  import { installBitmapImages, useBitmapImages } from "./phaserBitmaps";
  import { uiPicture } from "./sheetFormat";
  import { portraitOf } from "./heroArt";
  import { elementIconSmall } from "./equipment/equipmentAssets";
  import { gridAvatarSpec } from "./summon/gridAvatars";
  import { skillIconUrl } from "./skillIcons";
  import { UI_ICON } from "./ui/uiIcons";
  import { paintSpellIcon } from "./spellIconCanvas";
  import { heroAvatarUrl, warmHeroAvatars } from "./ui/heroAvatar";
  import { phaserTarget, registerTarget } from "./tutorial/targets";
  import type { Rarity } from "./api";

  type SingleHero = {
    name: string;
    rarity: Rarity;
    element: string | null;
    classLabel: string;
    level: number;
    stats: { hp: number; atk: number; def: number; spd: number; critRate: number; critDmg: number; acc: number; res: number } | null;
    maxSpells: number;
    skillCount: number;
    /** The hero's unlocked spells' ids: their icons fill the spell slots. */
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

  let container = $state<HTMLDivElement | null>(null);
  let noWebgl = $state(false);
  const KIT_BASE = "/ui/equipment_v3";

  onMount(() => {
    let game: { destroy: (b: boolean) => void } | null = null;
    let offTarget: (() => void) | null = null;
    (async () => {
      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl || !container) {
        noWebgl = true;
        return;
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();

      // Preload every texture via plain Image() BEFORE Phaser.Game boots —
      // the same fix as every other Phaser scene in this project (Phaser
      // renders every tick from construction; with nothing added yet, each
      // tick paints a blank frame during its own preload() round-trip).
      const sources: Record<string, string> = {
        frame_rect: `${KIT_BASE}/frames/frame_rect.png`,
        frame_slot: `${KIT_BASE}/frames/frame_slot.png`,
        frame_button_active: `${KIT_BASE}/frames/frame_button_active.png`,
        summon_spell1: "/summon/spell1.png",
        summon_spell2: "/summon/spell2.png",
        summon_spell3: uiPicture("/summon/spell3.png"),
        // the painted padlock and BEST ribbon (the icon pack of 2026-10-28)
        ui_padlock: UI_ICON.padlock,
        ui_best_ribbon: UI_ICON.bestRibbon,
      };
      const icon = mode === "single" ? elementIconSmall(hero?.element) : null;
      if (icon) sources[`element_sm_${hero!.element}`] = icon;
      if (mode === "grid") {
        // Each pull as its head avatar (summon/gridAvatars.ts), painted here
        // and handed to the scene under the portrait's own key, so the tile
        // draws it where the portrait went. A pull with no avatar, or one
        // that failed to paint, keeps its portrait.
        const specs = pulls.map(gridAvatarSpec);
        await warmHeroAvatars(specs.filter((s) => s !== null));
        pulls.forEach((p, i) => {
          const spec = specs[i];
          const art = (spec && heroAvatarUrl(spec)) || portraitOf(p.heroId);
          if (art) sources[`portrait_${p.summonId}`] = art;
        });
      }

      // The single pull's spell slots: each spell's own icon in its socket,
      // painted as the DOM squares are (spellIconCanvas.ts) - never the old
      // generic summon art (the developer, 2026-10-12: a spell's frame is
      // always filled, everywhere it shows).
      if (mode === "single") {
        for (const [i, id] of (hero?.skillIds ?? []).entries()) {
          const url = skillIconUrl(id);
          if (url) sources[`spell_icon_src_${i}`] = url;
        }
      }
      const images: Record<string, HTMLImageElement> = {};
      await Promise.all(
        Object.entries(sources).map(([key, src]) => {
          const img = new Image();
          images[key] = img;
          return new Promise<void>((res) => {
            const done = () => res();
            img.onload = done;
            img.onerror = done;
            img.src = src;
            setTimeout(done, 2000);
          });
        }),
      );

      if (mode === "single") {
        for (const [i] of (hero?.skillIds ?? []).entries()) {
          const src = images[`spell_icon_src_${i}`];
          delete images[`spell_icon_src_${i}`];
          const painted = new Image();
          await new Promise<void>((res) => {
            painted.onload = () => res(); painted.onerror = () => res(); setTimeout(res, 2000);
            painted.src = paintSpellIcon(src && src.naturalWidth ? src : null, 256).toDataURL("image/png");
          });
          images[`spell_icon_${i}`] = painted;
        }
      }

      const Phaser = (await import("phaser")).default;
      (globalThis as any).Phaser = Phaser;
      const {
        SummonResultScene, SINGLE_DESIGN_W, SINGLE_DESIGN_H, GRID_DESIGN_W, GRID_DESIGN_H,
      } = await import("./summon/SummonResultScene.js");

      const width = mode === "grid" ? GRID_DESIGN_W : SINGLE_DESIGN_W;
      const height = mode === "grid" ? GRID_DESIGN_H : SINGLE_DESIGN_H;

      // transparent:true — the same "let the darkened backdrop show through"
      // treatment every other modal scene in this kit uses; `.revdim` (the
      // Summon.svelte-owned full-viewport dim) already handles the darkening.
      game = new Phaser.Game({
        type: Phaser.AUTO,
        // no pre-FX in this scene: without it Phaser builds ~100 render targets and the FX shaders per game (phaserRendering.test.ts)
        disablePreFX: true,
        width, height,
        parent: container,
        transparent: true,
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
        banner: false,
      });
      // its pictures decoded off the main thread, the same texels for a PNG (phaserBitmaps.ts); none let go -
      // the game goes with its screen
      installBitmapImages(Phaser);
      useBitmapImages(game, { minPixels: Number.POSITIVE_INFINITY });

      // Phaser's SceneManager boots ASYNCHRONOUSLY — game.scene.add() right
      // after `new Phaser.Game(...)` silently no-ops until the game's own
      // 'ready' event fires (the same gotcha documented in every other Phaser
      // wrapper in this project).
      const bootedGame = game;
      await new Promise<void>((resolve) => {
        if (bootedGame.isBooted) { resolve(); return; }
        bootedGame.events.once("ready", () => resolve());
        setTimeout(resolve, 3000);
      });

      const data =
        mode === "grid"
          ? {
              mode: "grid",
              images,
              pulls: pulls.map((p) => ({
                key: p.summonId,
                name: p.name,
                rarity: p.rarity,
                element: p.element,
                isBest: p.isBest,
                portraitKey: images[`portrait_${p.summonId}`] ? `portrait_${p.summonId}` : null,
                hasAvatar: gridAvatarSpec(p) !== null,
              })),
              onClose,
            }
          : { mode: "single", images, hero, onClose };

      game.scene.add("SummonResult", SummonResultScene, true, data);
      if (DEV_SCENES) (window as any).__summonResult = { game }; // debug handle, not in a release build
      // The tutorial's "select OK" step points at this window's own OK button,
      // projected through the scene camera like every other Phaser target.
      offTarget = registerTarget("summon-ok", () => {
        const sc: any = bootedGame.scene?.getScene?.("SummonResult");
        if (!sc?.okZone) return null;
        return phaserTarget(bootedGame as any, () => sc.cameras?.main, () => sc.okZone)();
      });
    })().catch((e) => console.error("[summon-result] scene failed", e));
    return () => {
      offTarget?.();
      try { game?.destroy(true); } catch { /* noop */ }
    };
  });
</script>

<div class="resultlayer" class:grid={mode === "grid"} bind:this={container}>
  {#if noWebgl}
    <div class="fallback">
      <p>Preview needs WebGL.</p>
      <button onclick={() => onClose()}>OK</button>
    </div>
  {/if}
</div>

<style>
  .resultlayer {
    position: absolute;
    left: calc(50% + 170px);
    top: 50%;
    transform: translateY(-50%);
    width: 470px;
    aspect-ratio: 520 / 600;
  }
  .resultlayer.grid {
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    /* the scale of the old 820-wide design at 760px / 94vw (0.927), so the
       smaller design keeps every word's size: 660 x 0.927 */
    width: min(612px, 75.7vw);
    aspect-ratio: 660 / 496;
  }
  @media (max-width: 1180px) {
    .resultlayer:not(.grid) {
      left: 50%;
      transform: translate(-50%, -50%);
      width: min(470px, 94vw);
    }
  }
  .fallback {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    color: #8c9cb6;
    font-family: Manrope, sans-serif;
    font-size: 15px;
    text-align: center;
    background: rgba(6, 8, 16, 0.9);
    border-radius: 10px;
  }
  .fallback button {
    padding: 10px 26px;
    border-radius: 8px;
    border: 1px solid rgba(232, 196, 118, 0.5);
    background: rgba(30, 26, 16, 0.9);
    color: #f3e6c8;
    font-family: Cinzel, serif;
    font-weight: 700;
    cursor: var(--cursor-pointer);
  }
</style>
