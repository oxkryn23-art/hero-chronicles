<script lang="ts">
  // 3D → 2D SPRITE LAB — a throwaway dev tool, fully isolated from the real
  // battle system, reachable from the dev row on the Adventure map.
  //
  //  1) VIEWER: the map is a FLAT 2D picture (orthographic camera looking
  //     straight at it — no orbit, no tilt, structurally impossible to put
  //     it into perspective, per the developer's explicit spec). Up to 4
  //     HERO + 4 ENEMY slots; each 3D GLB figure stands ON the picture at
  //     its own x/y screen position — drag places it anywhere. The view
  //     config is ZOOM + PAN only (map + figures move as one unit — ortho
  //     projection has no depth parallax). A searchable catalog adds/
  //     removes figures; a location picker swaps the picture.
  //  2) RENDER 2D: reuses the SAME renderer to snapshot either the selected
  //     entity or every filled slot to a transparent PNG, re-centering the
  //     shared camera on each entity in turn so every export is framed
  //     identically regardless of where it stands in the line-up.
  //  3) TEST OFFICIAL: a small Phaser scene showing the filled roster (heroes
  //     bottom row, enemies top row) on the current location's arena art,
  //     each with a foot shadow + idle sway / attack lunge / hit flash — the
  //     deliberate "is 2D good enough" test. Nothing here removes the 3D
  //     path: the GLB + catalog are the shared source, 2D is one consumption
  //     of them.
  //
  // ADDING REAL CONTENT LATER: every catalog character today is 2D-sheet
  // backed (HERO_SHEETS wins in loadIntoSlot before the "glb"/"plane"
  // branches are ever reached), so no entry carries a `kind`/`file` at all —
  // both are optional, see spriteLabCatalog.ts. A future genuine GLB entry
  // sets them ({kind:"glb", file:"/heroes3d/<id>.glb"}) and takes the glb
  // branch; a flat billboard sets {kind:"plane", file:"<png>"}.
  import { characterOf } from "./heroArt";
  import { applyRampToMaterial } from "./combat/threeRamp";
  import { createAuraSet } from "./combat/auraQuad";
  import { auraFor } from "./combat/elementRamp";
  import { ATTACK_KIND_BY_ID as SHARED_ATTACK_KIND_BY_ID, type AttackKind } from "./attackKind";
  import { createUnitBar, type UnitBar } from "./unitBar";
  import { UnitEffects, type EffectKey } from "./unitEffects";
  import { api as gameApi } from "./api";
  import { publishOfficialScene, describePatch, type OfficialScene, type OfficialFigure } from "./officialScene";
  import { layoutChanges, layoutFromPublished, mergeUnpublished, nothingUnpublished, publishPatch, readUnpublished, roundTransform, writeUnpublished } from "./spriteLabPublish";
  // The fight's box, its picture and its HP-bar margin, as the game draws them (labPort.ts)
  import { LAB_PREVIEWS, LAB_PREVIEW_KEY, barWarnings, labFit, labFrame, labMapPlane, labPreview, previewStage, safeBand } from "./labPort";
  import { isEmptyPatch } from "../../../src/game/official-scene-patch";
  import {
    HERO_SHEETS, animsOf, viewsOf, sheetUrl, specOf, gridOf, frameOffset, planeMetrics, fpsOf,
    yoyoOf, stepFrame, CROSSFADE_S, DIRECTIONS, isDirectional, yawTagsOf, defaultYawTag, nearestYawTag,
    charFracOf, artIdOf, bodyAspectOf, sheetKey,
    auraShapeForSheet, auraShapeFit, auraShapeRectUp,
    type AnimName, type ViewName,
  } from "./heroAnims";
  // "Test Live" = the REAL turn-based/ATB combat engine (src/engine/*) driving
  // this exact same bar/effects visual — NOT a new combat system. The engine
  // is pure, deterministic TS with zero Node-only deps (verified: no fs/net/
  // server imports), so it bundles fine into this throwaway, isolated dev
  // preview (same exception class as the rest of this file — the real,
  // server-authoritative game never imports engine code into the client).
  import { nextActor, peekNextActor } from "../../../src/engine/atb";
  import { runTurn } from "../../../src/engine/turn";
  import { checkOutcome } from "../../../src/engine/outcome";
  import { initState, ATB_THRESHOLD } from "../../../src/engine/state";
  import { Rng } from "../../../src/engine/rng";
  import { autoPolicy } from "../../../src/engine/policy";
  import type { HeroConfig } from "../../../src/types/entities";
  import type { BattleEvent } from "../../../src/types/events";
  import { DEFAULT_CONFIG } from "../../../src/game/config";
  // The SAME rule the server applies when a battle starts (scene-dungeon.ts
  // imports it too). Not a copy: a second copy would let this tool promise a
  // fight the server never runs.
  import { sceneRosterWarnings } from "../../../src/game/sceneRoster";
  import { islandOfSceneRegion, locationName } from "../../../src/game/regionStages";
  import { PROP_ASYMMETRIC_IDS } from "./characterFacing";
  import { HERO_CATALOG, ENEMY_CATALOG, type CatalogEntry } from "./spriteLabCatalog";
  // The battle's own enemy:hero height ratio — see ROW_SCALE below.
  import { ENEMY_HEIGHT_RATIO } from "./battleFloor";
  // FLAT_X + the Line up geometry — see labFormation.ts for why they are not
  // in this file.
  import { FLAT_X, LINE_UP_GAP, gapPctToWorld, gapWorldToPct, lineUpAround, middleMost } from "./labFormation";
  import { createEventQueue } from "./battleEvents";
  // The attack movement itself — extracted so the same engine can drive a
  // different renderer later. This file supplies the scene bindings (FloorSpace
  // + ApproachTarget) and keeps everything scene-specific (sheets, textures,
  // HP bars, projectiles) on its own side of that boundary.
  import {
    CAM_ELEV, DEPTH_SCALE, APPROACH_MS, RETURN_MS, ARC_PEAK_PX,
    MELEE_ANCHOR_X_PX, MELEE_ANCHOR_Y_PX, SCALE_FALLOFF_DEFAULT,
    dirTo, angleToTargetDeg, falloffAt as falloffFor, strikeFrameFor,
    planAttack, startApproach, stepApproach,
    type ApproachState, type FloorSpace, type Dir4,
  } from "./approachEngine";
  import CombatHudScene from "./combat/CombatHudScene.svelte";
  import VariantBrowser from "./VariantBrowser.svelte";
  import SpellLab from "./SpellLab.svelte";
  import TrySpells from "./TrySpells.svelte";
  import { OFFICIAL_BACKDROPS, pickerBackdrops } from "./battleBackdrop";
  import { realWaveAt } from "./realLocation";
  import { getSetting, setSetting } from "./settingsStore";

  let { onClose }: { onClose: () => void } = $props();

  type SlotKind = "hero" | "enemy";
  // Catalogs moved to ./spriteLabCatalog (2026-09-03). ENEMY_CATALOG is now
  // DERIVED from the roster (every template that can actually render on an
  // enemy slot); HERO_CATALOG stays a hand-picked choice, held to "must be
  // renderable on a hero slot" by characterCompleteness.test.ts. The 17
  // dead `file` paths the old rows carried are gone with them — see that
  // module's own comment on why `kind`/`file` are optional now.
  // Every id that has a real HeroTemplate in src/game/config.ts's HEROES map —
  // used ONLY by exportEnemyConfig() (the "Export to config" button) to warn
  // when a placed character has no combat data (would crash buildEnemyTeam).
  //
  // DERIVED, not hand-maintained (2026-09-03). This was a hand-typed list of
  // 11 ids that had to be edited by hand whenever config.ts's HEROES gained
  // or lost a key, justified by a comment claiming "a client bundle can't
  // import server-side source" — which was simply not true: config.ts imports
  // only fixtures/heroes.ts (plain data) and types, zero node builtins, and
  // this same file already imports src/engine/* directly a few lines above.
  // Verified identical before the switch: the hand-typed set and
  // Object.keys(HEROES) were the same 11 ids, so this is a pure
  // de-duplication, not a behaviour change.
  //
  // "knight" has a real HERO_SHEETS/ATTACK_KIND_BY_ID entry (kept on purpose,
  // see heroAnims.ts's own comment on that id) but NO HeroTemplate, so it
  // correctly falls outside this set — which is exactly what
  // fightableHero/fightableEnemy below use it to detect.
  const KNOWN_HERO_TEMPLATE_IDS = new Set<string>(Object.keys(DEFAULT_CONFIG.heroes));
  // EMPTY ON PURPOSE — not an unfinished stub.
  // This mapped a GLB-kind hero id to the ENGINE id its old 2D battle art was
  // filed under, for the "Test Official" fallback when a character had no
  // exported render yet. Its only entry was `aqua: "knight"`, and `aqua` left
  // the catalog. Nothing in the catalog is GLB-kind any more — every entry is
  // 2D-sheet backed — so there is no longer anything to fall back FOR.
  // Add a line here only if a real GLB-kind entry ever returns.
  const HERO_2D_FALLBACK: Record<string, string> = {};

  // scenes MIRROR the real game as a 3-LEVEL tree:
  //   DUNGEON  →  LOCATION (1..N)  →  PART (1..M = the combat WAVES in one battle)
  // The real battle reads the published scene keyed `<dungeon>-<location>-<part>`
  // (location = which region-menu stage row you played, part = the wave). Today
  // only Nelychbo (the Adventure nightfallen island = nelychbo-1) is authored:
  // 8 locations × 3 parts. Add a dungeon here + it appears in the picker.
  const DUNGEONS: { id: string; label: string; locations: number; parts: number }[] = [
    { id: "nelychbo", label: "Nelychbo", locations: 8, parts: 3 },
  ];
  // A location's flavor name — the SAME table the region menu reads
  // (regionStages.ts), not a second copy of it. This picker is keyed by the
  // SCENE region ("nelychbo"), the names by the island ("nightfallen").
  const locName = (n: number) => locationName(islandOfSceneRegion(dungeonId) ?? dungeonId, n);
  let dungeonId = $state(DUNGEONS[0]!.id);
  let locationNo = $state(1); // 1..activeDungeon.locations
  let partNo = $state(1); // 1..activeDungeon.parts
  const activeDungeon = $derived(DUNGEONS.find((d) => d.id === dungeonId) ?? DUNGEONS[0]!);
  const sceneKey = $derived(`${dungeonId}-${locationNo}-${partNo}`);
  // WHAT THE BATTLE FIELDS HERE (2026-10-09, realLocation.ts): the location's
  // real waves, each with its monsters at their real level, the earlier waves'
  // fallen and who raises them - read off the scenes the SERVER holds, as a
  // battle started at this location reads them. The placed figures below are
  // the developer's draft; this is the fight.
  let liveScenes = $state.raw<Record<string, unknown>>({});
  function refreshLiveScenes() {
    gameApi.officialScenes().then((all) => { liveScenes = all; }).catch(() => { /* no server: the config's own waves */ });
  }
  $effect(() => { refreshLiveScenes(); });
  const liveReader = $derived({ get: (k: string) => liveScenes[k] });
  const realWave = $derived(realWaveAt(dungeonId, locationNo, partNo, liveReader));

  // ---- THE FIGHT'S BOX (labPort.ts, 2026-11-11: "what I see in the lab = what the player sees").
  // The Three.js stages are drawn in the box a previewed window gives the fight (pcMapRect), or the
  // phone's whole 16:9 stage, scaled into this window; the map's plane is placed as the fight
  // places its picture. Nothing about a figure changes with it - x/y are world units. ----
  const readPreview = (): string | null => { try { return localStorage.getItem(LAB_PREVIEW_KEY); } catch { return null; } };
  let labPreviewId = $state(labPreview(readPreview()).id);
  function setLabPreview(id: string) {
    labPreviewId = labPreview(id).id;
    try { localStorage.setItem(LAB_PREVIEW_KEY, labPreviewId); } catch { /* private mode: this session only */ }
  }
  let winW = $state(typeof window === "undefined" ? 1920 : window.innerWidth);
  let winH = $state(typeof window === "undefined" ? 1080 : window.innerHeight);
  $effect(() => {
    const on = () => { winW = window.innerWidth; winH = window.innerHeight; };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  });
  const activePreview = $derived(labPreview(labPreviewId));
  const labStage = $derived(previewStage(activePreview));
  const labBand = $derived(safeBand(labStage));
  /** The map's aspect as the Viewer loaded it (fitMapToTexture), for the HP-bar warnings. */
  let labMapAspect = $state(16 / 9);
  /** Bumped by every save of the layout, so what is read off the store below follows it. */
  let layoutRev = $state(0);
  /** This location as the lab holds it, in a published scene's shape (heroes and enemies by slot). */
  function labSceneNow() {
    const store = readStore();
    const loc = store.locations[sceneKey];
    const figs = (list: ((SlotTransform & { id: string }) | null)[] | undefined) =>
      (list ?? []).flatMap((f, slot) => (f ? [{ id: f.id, slot, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg }] : []));
    return { cam: { ...cam }, ground: { ...ground }, heroes: figs(store.heroes), enemies: figs(loc?.enemies) };
  }
  /** Every figure here whose HP bar the fight would keep inside the box by moving it - a warning, never a move. */
  const labWarnings = $derived.by(() => { void layoutRev; void sceneKey; return barWarnings(labSceneNow(), labMapAspect, labStage); });
  /**
   * The published scene at this location against the lab's layout of it: null when nothing is
   * published here, else what differs (the lab edits this browser's own layout, and one hero
   * layout serves every location - Load published brings the published one in).
   */
  const publishedDiff = $derived.by(() => {
    void layoutRev;
    const pub = liveScenes[sceneKey] as Parameters<typeof layoutFromPublished>[0] | undefined;
    if (!pub || typeof pub !== "object") return null;
    const p = layoutFromPublished(pub);
    const store = readStore();
    const here = store.locations[sceneKey];
    return layoutChanges({ heroes: p.heroes, loc: p.loc }, {
      heroes: store.heroes,
      loc: here ?? { enemies: [null, null, null, null], cam: {}, ground: {}, shadow: {} },
    });
  });

  // the MAP (background) is per-scene and developer-selectable. Drop a new image
  // in web/public/ and add a line to BACKGROUNDS (or type a custom /path in the
  // Viewer); picking one sets THIS scene's bg — saved + published live.
  // Default test map: one of the developer's own "official" renders (real
  // production candidates, not the generic graveyard-courtyard placeholder)
  // — his own "use the official maps as test maps" ask. He confirmed it doesn't
  // matter WHICH official map is the default (any of the 4 is fine) — the only
  // constraint was "not that specific one" (map_02, the original guess),
  // so this now points at a DIFFERENT one (map_03) from the same folder.
  // No dedicated SHADOW_LIGHT_OFFSET entry exists for this one (only
  // map_02 has a tuned pair) — it falls back to GRAVEYARD_SHADOW, the
  // existing generic default for any background without its own analysis;
  // add an entry below if the shadow direction ever looks wrong on this map.
  // Only affects a scene that's never had its OWN bg chosen yet — an
  // already-configured scene keeps its own saved pick regardless.
  const DEFAULT_BG = "/bg/official/map_03.jpg";
  // The dropdown is the developer's own map pool and nothing else. The five
  // hand-written entries that used to head this list (three arena JPGs, the 3D
  // courtyard and a flat grey debug backdrop) are parked in
  // web/_legacy_prerepack/bg/ — this tool exists to place figures on the maps
  // the game will actually use, and it was offering four that it will not.
  const BACKGROUNDS: { label: string; url: string }[] = OFFICIAL_BACKDROPS;

  // ---- REALISM: shadow direction matched to each BACKGROUND's OWN light
  // source (developer's ask — "if there's a light source on the map, try to
  // use it for the shadows"). Originally a single hardcoded pair tuned to
  // graveyard-3d.jpg only; now a small per-background lookup so multiple
  // analyzed maps can each get their own honest offset instead of all
  // sharing graveyard's — the fallback for any UNanalyzed background is
  // still exactly graveyard's own values (zero behavior change for every
  // map not explicitly listed below).
  //
  // graveyard-3d.jpg: a bright moon in the sky (the scattered teal/cyan
  // flames around the courtyard are secondary magical accents, not the
  // primary illumination — everything in the scene reads as cool moonlit
  // blue). Measured via a bright-cluster flood-fill scan restricted to the
  // sky region (a plain brightest-pixel search kept finding small unrelated
  // glints instead of the moon's own ~60px-radius disc): centered at
  // fracX≈0.451, fracY≈0.034 of the 4032×2304 source — very high in the sky
  // and only barely left of dead-center. A real shadow cast by a
  // near-overhead, near-centered light is necessarily SHORT and nearly
  // directly beneath the figure, so the offset is deliberately small.
  //
  // map_02 (a gothic cathedral courtyard at
  // night): same flood-fill technique found the moon at fracX≈0.236,
  // fracY≈0.114 of the 3808×1632 source — well left of centre (≈5× further
  // off-centre than graveyard's near-overhead moon) and still fairly high,
  // giving a noticeably more DIRECTIONAL shadow than graveyard's. Scaled up
  // from graveyard's own dx/dy roughly 2× to reflect that — a tasteful
  // judgment call, not a physically exact shadow-length derivation; nudge
  // the two numbers below directly if it reads too strong/weak once seen
  // live (this dev tool has no per-image light detection, only per-image
  // hand-measurement — every OTHER background still falls back to
  // graveyard's own values, unanalyzed, same as before).
  //
  // SEPARATE, IMPORTANT FINDING while investigating this: the scene's own
  // `hemi`/`key`/`fill` Three.js Light objects (below) have ALWAYS been
  // functionally inert — every material on every mesh in this file
  // (figures, map, shadows, selection ring) is MeshBasicMaterial, Three.js's
  // UNLIT type, which ignores scene lighting entirely by design. This is
  // actually the CORRECT choice here, not a bug to fix by switching to a lit
  // material: these characters are pre-baked 2D sprite planes (their own
  // lighting/shading is already baked into the pixels at Blender-render
  // time), so a real-time DirectionalLight on top would visibly conflict
  // with that baked shading direction rather than match it. So "matching the
  // light source" for THIS content type has to happen via shadow direction
  // (implemented) and cannot meaningfully happen via light repositioning —
  // repositioning `key`/`fill` would change nothing on screen.
  // The DEFAULT shadow offset, still the one measured off the graveyard
  // courtyard's own near-overhead moon — that map is parked, but the number is
  // the only measured one there is, and it stays the fallback for every map
  // nobody has analysed. Its own row is gone with the map.
  const GRAVEYARD_SHADOW = { dx: 0.08, dy: -0.04 }; // world units before depth scaling
  const SHADOW_LIGHT_OFFSET: Record<string, { dx: number; dy: number }> = {
    "/bg/official/map_02.jpg": { dx: 0.18, dy: -0.06 },
  };
  function shadowOffsetFor(bg: string) { return SHADOW_LIGHT_OFFSET[bg] ?? GRAVEYARD_SHADOW; }

  let sceneBg = $state(DEFAULT_BG);
  let customBg = $state("");
  // The developer's maps — dropped into assets/Combat/maps/UpscaleOff, then
  // "Add maps from folder" (or `python tools/sync_backgrounds.py`) mirrors them
  // to web/public/bg/official/ and rewrites index.json. Fetched here so the
  // dropdown follows the folder without a rebuild; null until the first fetch.
  let officialBgs = $state<{ label: string; url: string; picker?: boolean }[] | null>(null);
  let syncNote = $state("");
  let leftMin = $state(false);  // minimize the left (scene/roster) panel
  let rightMin = $state(false); // minimize the right (sliders) panel - its own column beside the stage, over nothing
  let officialMin = $state(false); // minimize the Test Official actions panel (left column)
  // Read from the server at run time, never the copy baked into the bundle: on
  // a built server with DEV_TOOLS (:8787) that copy is the last build's, and a
  // map synced since then left the list on a refresh. That server serves
  // /bg/official/ from web/public itself (src/server/index.ts). The baked list is
  // only for a fetch that fails.
  function refreshOfficialBgs() {
    fetch(`/bg/official/index.json?t=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((list) => { officialBgs = Array.isArray(list) ? list : BACKGROUNDS; })
      .catch(() => { officialBgs ??= BACKGROUNDS; });
  }
  $effect(() => { refreshOfficialBgs(); });
  // "Add maps from folder" — the server mirrors the folder into web/public and
  // rebuilds the index from it (added, renamed and deleted files all follow),
  // and answers with that index, which the dropdown takes as it is.
  async function syncMaps() {
    syncNote = "Syncing…";
    try {
      const r = await gameApi.syncBackgrounds();
      if (!r.found) {
        syncNote = "Folder not found: assets/Combat/maps/UpscaleOff";
      } else {
        officialBgs = r.backgrounds;
        const changes = [r.added.length ? `+${r.added.length} new` : "", r.removed.length ? `−${r.removed.length} gone` : ""].filter(Boolean).join(", ");
        syncNote = `${r.count} map(s) in the picker${changes ? ` (${changes})` : ", nothing new"}`;
      }
    } catch {
      syncNote = "Sync needs DEV_TOOLS (dev server only)";
    }
    setTimeout(() => (syncNote = ""), 4000);
  }
  // The picker: the live index (so a sync shows without a rebuild, and a map
  // gone from the folder is gone from the list) — never merged with the baked
  // one, which listed a deleted map forever and a map with a space in its name
  // twice (encoded and raw). Empty for the moment before the fetch answers.
  const allBackgrounds = $derived(pickerBackdrops(officialBgs ?? []));

  // shared VIEW config — ZOOM + PAN only (the developer's explicit spec: the
  // map is a FLAT 2D picture, no orbit, no tilt, no 3D perspective on it;
  // zoom/pan move map + figures together as one unit)
  type CamConfig = { zoom: number; panX: number; panY: number };
  const DEFAULT_CAM: CamConfig = { zoom: 1, panX: 0, panY: 0 };
  let cam = $state<CamConfig>({ ...DEFAULT_CAM });

  // ---- GROUND PLANE with painted-perspective depth (the developer's spec:
  // the picture paints its own perspective — lower on screen = nearer/
  // bigger, higher = farther/smaller — so a figure dragged UP must shrink
  // and one dragged DOWN must grow, always reading as "standing on the
  // floor at a different depth", never floating). ALL FOUR values are live
  // tunables (sliders + Copy config) so the developer can calibrate them
  // per map. Y values are in world units on the picture plane (the picture
  // spans -5..+5 vertically at VIEW_H 10). ----
  type GroundConfig = {
    groundTop: number; // Y where the floor is FARTHEST (meets the back walls)
    groundBottom: number; // Y where the floor is NEAREST (bottom of the picture)
    scaleFar: number; // figure scale multiplier at groundTop
    scaleNear: number; // figure scale multiplier at groundBottom
  };
  // Defaults tuned for the Graveyard maps: the stone floor visually ends
  // (back walls / tombstones start) at ~63% of the picture's height — the
  // "floor horizon". Conversion: worldY = -5 + fraction × 10 (the picture
  // spans -5..+5 vertically), so 63% → +1.3. Tune per map with the sliders;
  // the drag band is EXACTLY [groundBottom, groundTop], nothing else limits it.
  const DEFAULT_GROUND: GroundConfig = { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 };
  let ground = $state<GroundConfig>({ ...DEFAULT_GROUND });

  // ---- soft ground SHADOW under every figure (the developer's "set up the
  // shadows per location"). A flat dark blob (radial-alpha ellipse) at each
  // figure's feet, scaled with its depth+manual size — the right shadow
  // for a painted-2D floor (a real cast shadow would need a 3D floor, which
  // contradicts "the map stays flat"). Both knobs are per-location tunables. ----
  type ShadowConfig = { opacity: number; size: number };
  // 0.35 default — the developer's spec: strong enough to read as a real
  // ground-contact cue without looking like a solid disc under the figure.
  const DEFAULT_SHADOW: ShadowConfig = { opacity: 0.35, size: 1.0 };
  let shadow = $state<ShadowConfig>({ ...DEFAULT_SHADOW });

  // ---- ROW / HEIGHT MATCHING (the "🎯 Match all to selected" button). ----
  // `row` is a per-slot classification, "front" | "back" — SIDE, not
  // position: every hero is "front" (full-height reference by default),
  // every enemy is "back" (×ROW_SCALE — stands farther from camera),
  // regardless of which slot index it's in. The whole hero team ends up one
  // uniform height, the whole enemy team another (see defaultSpot()'s own
  // comment for the derivation). It ONLY feeds the height-match math below
  // (which row's target height a slot gets); it never leaks into the
  // published OfficialFigure (bake() in makeLive() only ever reads x/y/
  // scaleMult/rotDeg off a SlotTransform, so an extra `row` field here is
  // silently ignored there — by design, the real battle doesn't need to
  // know a slot was ever classified, only the resulting scaleMult). The
  // manual "Row: Back/Front" toggle still lets a single figure override its
  // own side's default, e.g. to make one particular enemy stand out at full
  // height.
  type RowSide = "front" | "back";
  // Two buttons used to exist here — "Unify Height" (a fixed constant
  // target) and "Match to Selected" (reference = whatever figure is
  // selected) — doing near-identical things under different names, which
  // read as confusing/buggy on repeated use (a developer pressing one while
  // expecting the other's behaviour). Merged into ONE button, keeping Match
  // to Selected's own semantics: the reference is always the selected
  // figure's real height, never a hardcoded number. This constant is no
  // longer a live UI target — it survives ONLY as a defensive fallback
  // inside measuredHeightAtUnitScale() below, for the rare case a real
  // measurement comes back degenerate (zero/undefined height), matching the
  // same `targetH` convention planeMetrics() already normalizes a fresh
  // "hasSheet" character to at scaleMult=1 (see heroAnims.ts's
  // planeMetrics()) — so a broken measurement still produces a sane size
  // instead of a NaN/zero-height figure, never a "no selection" fallback.
  const TARGET_HEIGHT_WORLD = 1.8;
  // Back-row (enemy) shrink on top of the matched front-row (hero) height.
  //
  // THE BATTLE'S OWN NUMBER, imported, not a second estimate. It was 0.85 here
  // and 0.8 in the battle (battleFloor's `scaleFar`), so a roster matched in
  // this tool came out a different size in the fight and neither number was
  // the intention. See ENEMY_HEIGHT_RATIO's own comment for what it means and
  // why it is separate from the ground band's continuous depth scale.
  const ROW_SCALE = ENEMY_HEIGHT_RATIO;

  // 4 hero + 4 enemy slots — null = empty. The catalog id assigned per slot;
  // the 3D scene mirrors this array inside the viewer effect.
  let heroSlots = $state<(string | null)[]>([null, null, null, null]);
  let enemySlots = $state<(string | null)[]>([null, null, null, null]);
  // per-enemy-slot level (see the SlotTransform.level comment above) — hero
  // slots have no level input; a hero's level comes from the player's real
  // roster, not from dev placement, so this array only ever tracks enemies.
  // Literal 5 here, NOT DEFAULT_ENEMY_LEVEL — that const is declared further
  // down (with SlotTransform), and this is a top-level $state initializer
  // that runs at module-eval time, before that later `const` exists yet
  // (a real temporal-dead-zone crash hit live: "Cannot access
  // 'DEFAULT_ENEMY_LEVEL' before initialization"). Every OTHER use of
  // DEFAULT_ENEMY_LEVEL in this file is inside a function body, called only
  // after module init finishes, so those are all safe as-is.
  let enemyLevels = $state<number[]>([5, 5, 5, 5]);

  // ---- OFFICIAL LAYOUT persistence (localStorage). The developer's spec:
  //  • HEROES are keyed by SLOT and character-agnostic — slot N's transform
  //    (spot/size/angle) is GLOBAL and sticks no matter which hero occupies
  //    it. So a slot remembers WHERE a hero stands, not WHO.
  //  • ENEMIES (monsters keep everything fixed: position, size and type) are
  //    the fixed official set PER LOCATION — id + transform saved per slot,
  //    restored when that location is opened, so the render is locked in.
  //  • ground/cam/shadow are per-location too.
  // Auto-saves on every change, auto-restores on open + on location switch. ----
  //
  // `level` (enemy slots only — see the UI gate below) is EXPORT-ONLY
  // metadata for the "Export to config" button: like `row`, bake()/
  // OfficialFigure never read it (bake() explicitly whitelists x/y/
  // scaleMult/rotDeg off a SlotTransform — an extra field here is silently
  // ignored there), so it can never affect the published scene's own
  // appearance. It has no live-3D counterpart at all (position/scale/
  // rotation are read back from the Three.js scene via api().snapshot();
  // level is tracked purely in the enemyLevels[] array below and merged
  // into the saved transform in saveLayoutNow()).
  const DEFAULT_ENEMY_LEVEL = 5;
  type SlotTransform = { x: number; y: number; scaleMult: number; rotDeg: number; row?: RowSide; level?: number };
  type LocationLayout = {
    enemies: ((SlotTransform & { id: string }) | null)[];
    ground: GroundConfig;
    cam: CamConfig;
    shadow: ShadowConfig;
    bg?: string; // per-scene background (developer-picked); default when absent
  };
  type SavedLayout = {
    heroes: ((SlotTransform & { id: string }) | null)[]; // GLOBAL, by slot
    locations: Record<string, LocationLayout>; // keyed by sceneKey (dungeon-loc-part)
  };
  const STORAGE_KEY = "hc_spritelab_layout_v1";
  function readStore(): SavedLayout {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as SavedLayout;
    } catch { /* ignore corrupt/absent */ }
    return { heroes: [null, null, null, null], locations: {} };
  }
  function writeStore(s: SavedLayout) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* private mode etc. */ }
  }
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  // debounced snapshot of the LIVE scene → store, so dragging doesn't thrash
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; saveLayoutNow(); }, 250);
  }
  // ---- 4v4 CHESSBOARD FORMATION (the developer's own spec, translated from
  // his pixel reference — SLOT_X/ENEMY_SLOTS/ALLY_SLOTS at a "reference
  // resolution" of 1672×941 — into this scene's real world-unit floor-space
  // coordinates). The conversion factor is the SAME one this file already
  // uses everywhere else for a raw-pixel constant (pxToWorld — VIEW_H(10)
  // world units span the canvas height), just applied ONCE against the
  // developer's own stated reference height (941) instead of the live canvas,
  // since a SLOT POSITION is a fixed layout constant (like the ORIGINAL flat
  // xs below), not a per-frame runtime distance — REF_PX_TO_WORLD = 10/941.
  // Columns: his SLOT_X (480/730/980/1230, evenly 250px apart) centered on
  // the reference canvas's own midpoint (1672/2=836) then scaled. Rows: each
  // team alternates between a "farther" pair (cols 0,2) and a "nearer" pair
  // (cols 1,3) — his own 60px stagger, added/subtracted around the ALREADY-
  // ESTABLISHED, camera-tuned team-row centers (hero -3.6 / enemy -0.4) —
  // not a from-scratch Y placement, so the existing camera/backdrop framing
  // (tuned across many earlier slices) never needs re-tuning. setDepth(y) is
  // NOT a separate step to add — figs already get pivot.position.z =
  // (1-depthT(y))*2 from their own y at load, so simply USING these per-
  // column y values already gives the automatic depth ordering the developer
  // asked for.
  const REF_PX_TO_WORLD = 10 / 941;
  const CHESS_X = [480, 730, 980, 1230].map((px) => (px - 1672 / 2) * REF_PX_TO_WORLD); // [-3.78,-1.13,1.53,4.19]
  const CHESS_ROW_STAGGER = (60 * REF_PX_TO_WORLD) / 2; // ≈0.319 — half the developer's 60px, applied ± around each team's center
  const CHESS_ENEMY_Y = [-0.4 + CHESS_ROW_STAGGER, -0.4 - CHESS_ROW_STAGGER, -0.4 + CHESS_ROW_STAGGER, -0.4 - CHESS_ROW_STAGGER];
  const CHESS_HERO_Y = [-3.6 + CHESS_ROW_STAGGER, -3.6 - CHESS_ROW_STAGGER, -3.6 + CHESS_ROW_STAGGER, -3.6 - CHESS_ROW_STAGGER];
  // the ORIGINAL flat single-row-per-team layout — kept reachable via the
  // on/off toggle below, never deleted (chessboardOn:false = exactly the
  // pre-formation behaviour, byte-identical).
  /** Row tilt in degrees for the Line up button. Baked into the transforms the
   *  moment it is used, so nothing downstream needs to know about it. */
  let lineUpTilt = $state(6);
  /** Line up's gap between neighbours, in % of the map's width (round 3); today's spacing on a 16:9 map to start with. */
  let lineUpGapPct = $state(+gapWorldToPct(LINE_UP_GAP, 16 / 9).toFixed(1));
  let lineUpStatus = $state("");
  /** Formation on/off — a debug toggle, default ON (the new behaviour); OFF
   *  reverts every new-slot placement to the original flat single row per
   *  team. Does NOT retroactively move already-placed/loaded figures — see
   *  snapToFormation() for that. */
  let chessboardOn = $state(true);

  // default spot mirrors the effect's own defaultPos — a fallback for a slot
  // that's filled in the Svelte arrays but whose GLB hasn't loaded yet, so a
  // save mid-load can't clobber it to (0,0)
  function defaultSpot(kind: SlotKind, i: number): SlotTransform {
    // Row = SIDE, not an intra-team stagger position: every hero is the
    // uniform "front" row (full-height reference by default), every enemy
    // is the uniform "back" row (×ROW_SCALE — stands farther from camera).
    // Matches Match to Selected's own EXISTING target formula (row==="back"
    // -> shrunk) unchanged — only WHO gets which label moved, not what the
    // label means. Applies regardless of
    // chessboardOn: even in flat mode the two SIDES sit at genuinely
    // different depths (hero Y vs enemy Y) — chessboardOn only ever
    // toggled the WITHIN-team stagger (index parity), never the
    // between-side distinction, so it has no bearing on this any more.
    const row: RowSide = kind === "hero" ? "front" : "back";
    if (chessboardOn) {
      const y = kind === "hero" ? CHESS_HERO_Y[i]! : CHESS_ENEMY_Y[i]!;
      return { x: CHESS_X[i]!, y, scaleMult: 1, rotDeg: 0, row };
    }
    // flat single row per team — position-wise identical to before, only
    // the row LABEL is now kind-derived instead of a hardcoded "front"
    return { x: FLAT_X[i]!, y: kind === "hero" ? -3.6 : -0.4, scaleMult: 1, rotDeg: 0, row };
  }
  /**
   * `record`: what this save changed counts as an edit to publish at this
   * location (spriteLabPublish.ts) - false for loading a location, which only
   * writes back what the store already had.
   */
  function saveLayoutNow(record = true) {
    const snap = api()?.snapshot?.(); // slots still loading come back null
    const store = readStore();
    const prevLoc = store.locations[sceneKey];
    const prevHeroes = store.heroes;
    // id is authoritative from the Svelte slot arrays; transform from the LIVE
    // scene when loaded, else the prior saved one, else the slot default —
    // never a stray (0,0) from a snapshot taken mid-load
    store.heroes = heroSlots.map((id, i) => {
      if (!id) return null;
      const live = snap?.heroes[i];
      if (live && live.id === id) return live;
      const prev = store.heroes[i];
      if (prev && prev.id === id) return prev;
      return { id, ...defaultSpot("hero", i) };
    });
    store.locations[sceneKey] = {
      // `level` never comes from the live 3D snapshot (it has no on-screen
      // representation) — it's always overlaid from enemyLevels[i], the one
      // UI-tracked source of truth, regardless of which position source
      // (live/prev/default) wins below. Without this, any drag/scale/rotate
      // (which DOES go through the `live` branch) would silently drop
      // whatever level was set, since a fresh snapshot never carries one.
      enemies: enemySlots.map((id, i) => {
        if (!id) return null;
        const level = enemyLevels[i] ?? DEFAULT_ENEMY_LEVEL;
        const live = snap?.enemies[i];
        if (live && live.id === id) return { ...live, level };
        const prev = prevLoc?.enemies[i];
        if (prev && prev.id === id) return { ...prev, level };
        return { id, ...defaultSpot("enemy", i), level };
      }),
      ground: { ...ground },
      cam: { ...cam },
      shadow: { ...shadow },
      bg: sceneBg,
    };
    writeStore(store);
    layoutRev++; // the box's warnings and the published-scene note read the store again
    // Make live publishes only what changed here since the last publish (round 4)
    if (record) {
      const changed = layoutChanges({ heroes: prevHeroes, loc: prevLoc }, { heroes: store.heroes, loc: store.locations[sceneKey]! });
      if (!nothingUnpublished(changed)) {
        const all = readUnpublished();
        all[sceneKey] = mergeUnpublished(all[sceneKey], changed);
        writeUnpublished(all);
      }
    }
  }

  // hydrate the Svelte state from the saved layout at component init (runs
  // once, synchronously, BEFORE the viewer $effect mounts — so it reads the
  // right ids; the effect then applies the per-slot transforms from the store)
  (() => {
    const s = readStore();
    heroSlots = s.heroes.map((h) => h?.id ?? null);
    const loc = s.locations[sceneKey];
    if (loc) {
      enemySlots = loc.enemies.map((e) => e?.id ?? null);
      enemyLevels = loc.enemies.map((e) => e?.level ?? DEFAULT_ENEMY_LEVEL);
      ground = { ...DEFAULT_GROUND, ...loc.ground };
      cam = { ...DEFAULT_CAM, ...loc.cam };
      shadow = { ...DEFAULT_SHADOW, ...loc.shadow };
      sceneBg = loc.bg ?? DEFAULT_BG;
    }
  })();
  // YOYO OVERRIDE — live playback switch (the 🔁 Yoyo button, next to Hit All /
  // ▶ spell), so ping-pong can be compared against plain playback without
  // touching config or reloading. Dev stage only: it is read by this file's own
  // frame steppers and by nothing the battle or the village ever runs.
  //
  // THREE states, not two, because "off" and "whatever config says" stopped
  // being the same answer. Every one of the 18 characters with a packed sheet
  // now declares `idle: { yoyo: true }` (heroAnims.ts), so idle ping-pongs by
  // default and a button that could only OR a `true` on top — which is what
  // this was — had no visible effect on any of them. The missing direction was
  // the one worth looking at.
  //
  //   auto → each character/animation's own HERO_SHEETS default (production)
  //   on   → ping-pong everything, including takes authored to play straight
  //   off  → plain playback, including the idles authored to ping-pong
  //
  // `dead` is exempt at its call site whatever this says: it has to END on its
  // final pose, and a backward leg would walk the corpse back up.
  type YoyoMode = "auto" | "on" | "off";
  let yoyoMode = $state<YoyoMode>("auto");
  // per-ANIM yoyo defaults exist as well as per-character ones (e.g. aqua03's
  // idle ping-pongs while its one-shots play straight) — hence the anim param
  const yoyoFor = (charId: string, anim?: AnimName) =>
    yoyoMode === "auto" ? yoyoOf(charId, anim) : yoyoMode === "on";
  const toggleYoyo = () => {
    yoyoMode = yoyoMode === "auto" ? "on" : yoyoMode === "on" ? "off" : "auto";
  };
  /** Spelled out on the button, because "off" is not the default state here. */
  const YOYO_TITLE =
    "Idle playback. AUTO = each character's own config, which today means every"
    + " packed character's idle ping-pongs. ON = ping-pong every animation."
    + " OFF = plain playback, cutting back to frame 0 at the end of the take."
    + " Dev stage only — the battle always uses AUTO.";

  // SPEED MULTIPLIER — was an absolute "FPS override" (a raw fps number that
  // REPLACED the animation's own rate). That fought the whole point of
  // deriving fps from targetDuration: forcing every animation to one flat
  // number throws away each take's own intended duration, and a re-pack that
  // changes frame counts silently changes what the same slider value means.
  // A MULTIPLIER composes instead — 1.0x is "exactly the authored duration",
  // and it stays meaningful across any re-pack.
  //
  // Composition with the battle speed (the HUD's own 1x/2x/3x, `hudSpeed`
  // below): the two MULTIPLY, they do not override each other. They are
  // genuinely different knobs — hudSpeed paces the BATTLE (how long the
  // engine waits between events, `PACE_MS / hudSpeed`), this one paces
  // SPRITE PLAYBACK. Effective sprite rate = fps x speedMult x hudSpeed.
  const SPEED_MULT_MIN = 0.5, SPEED_MULT_MAX = 2.0;
  let speedMult = $state(1.0);
  /** the Phaser-side equivalent is sprite.anims.timeScale (see heroAnims.ts's
   *  applySpeed) — this scene steps frames by hand, so it scales the rate. */
  const effectiveFps = (sheetFps: number | undefined, fallback: number) =>
    (sheetFps || fallback) * speedMult * hudSpeed;

  // MASK OFF — kill the flash/recoil/camera-shake so the RAW clip-to-clip pose
  // jump can be inspected on its own (see MASK / startAnim). Read live by
  // startAnim, so it takes effect on the very next transition.
  let maskOff = $state(false);
  const toggleMask = () => { maskOff = !maskOff; };

  // INTERACTIVE ATTACK debug controls — see the DEPTH_SCALE/SCALE_FALLOFF
  // comment (further down this file, near MASK/IMPACT — ARROW_* defaults
  // live there too, alongside INTERACTIVE_ATTACKERS/MELEE_ANCHOR_*_PX) and
  // doInteractiveAttack() in the official/live/pvp scene. The old "Stop
  // distance (reach)" slider is gone — melee now stops at a fixed anchor
  // pinned to the target (MELEE_ANCHOR_X_PX/Y_PX) and ranged doesn't walk
  // at all, so a generic stopDistancePx override has nothing left to do.
  let scaleFalloffOn = $state(false); // "shrink toward the back" — off by default
  // The literal 0.12 here MUST match SCALE_FALLOFF_DEFAULT below (const isn't
  // hoisted the way function is — an earlier reference throws a temporal-
  // dead-zone ReferenceError).
  let scaleFalloff = $state(0.12); // live slider, 0–0.3
  let floorGridOn = $state(false); // draw the floor-space grid used for the approach math
  // RANGED attack debug controls (Flena today) — see ARROW_SPEED_PX_MS/
  // ARROW_RELEASE_PROGRESS defaults near MASK/IMPACT further down (one bow,
  // one arrow speed, no per-character variant — the slider value IS the
  // live value directly).
  let arrowSpeedPxMs = $state(1.8); // live slider, 0.5–5
  let arrowReleaseProgress = $state(0.6); // live slider, 0–1
  let noProjectile = $state(false); // skip the arrow — instant hit on release, for comparison
  let showVectorOn = $state(false); // draw the attacker→target vector + print its angle/picked direction
  // "ne"/"nw"/"se"/"sw" per DIRECTIONAL figure — refreshed whenever a
  // figure's facing actually changes (load, attack start, return-home
  // revert), not every frame. A plain debug readout, not a live tracker.
  let directionsInfo = $state<{ id: string; kind: string; dir: string }[]>([]);
  let vectorInfo = $state<string | null>(null); // "N.N° -> dir" while showVectorOn + a valid attacker/target pair exist

  // A catalog entry with no real HeroTemplate can't fight (buildEnemyTeam
  // would throw), so it's never offered for PLACEMENT — it stays visible only
  // via the raw arrays used for things that aren't "put this in a battle"
  // (e.g. the roster-chip label lookup in catalogOf()).
  //
  // ENEMY_CATALOG is now derived FROM the template roster (spriteLabCatalog.ts),
  // so `fightableEnemy` can no longer filter anything out — it is kept as a
  // structural no-op rather than removed, so that both sides still read the
  // same way and a future switch back to a hand-picked enemy list needs no
  // new guard. HERO_CATALOG is still a hand-picked choice, so `fightableHero`
  // does real work.
  const fightableHero = $derived(HERO_CATALOG.filter((e) => KNOWN_HERO_TEMPLATE_IDS.has(e.id)));
  const fightableEnemy = $derived(ENEMY_CATALOG.filter((e) => KNOWN_HERO_TEMPLATE_IDS.has(e.id)));

  let search = $state("");
  let filteredHero = $derived(fightableHero.filter((e) => e.label.toLowerCase().includes(search.toLowerCase())));
  let filteredEnemy = $derived(fightableEnemy.filter((e) => e.label.toLowerCase().includes(search.toLowerCase())));

  const EXPORT_SIZE = 512; // the render/export resolution — square, transparent PNG (tunable)
  // The render frames a figure in a SQUARE ortho frustum of half-size
  // RENDER_HALF, centered RENDER_Y_OFF above the figure's feet. A GLB is 1.8
  // world units tall, so the sprite has padding around it (figure ≈ 1.8/2.7
  // of the frame). Test Official MUST size its sprite plane to this same
  // frustum (2×RENDER_HALF tall) so the figure inside renders at the SAME
  // 1.8 units the Viewer's 3D model does — otherwise the 2D figures look
  // smaller. Shared here so the render + the Official plane can never drift.
  const RENDER_HALF = 1.35;
  const RENDER_Y_OFF = 0.9;

  // ---- Test Official arena animation — ALL knobs are here to tune ----
  // IDLE: NO Y movement (that caused the old ugly bob). Just a faint "breath"
  // via scaleY. Because the pivot is at the FEET, scaleY swells the figure
  // UPWARD and the feet never move.
  const IDLE_BREATH_AMP = 0.015; // max scaleY swell = 1.5%
  const IDLE_BREATH_MS = 1600; // one breath cycle
  const IDLE_TILT_DEG = 0.4; // micro lean (rotation.z at the feet); 0 to disable
  const IDLE_TILT_MS = 3300; // slower than the breath so they don't sync up
  // FIRE AURA: sparse orange embers rising from the feet (an aura, not a storm)
  const FIRE_AURA = {
    count: 16, // particles in the pool
    tint: 0xff5a2a,
    alpha: 0.38, // peak per-particle opacity
    size: 0.22, // world-unit particle size
    riseSpeed: 0.55, // world units / second upward
    spreadX: 0.45, // horizontal jitter around the feet
    bandY: 0.25, // how high above the feet a particle can spawn
    riseHeight: 1.4, // how far it rises before dying
  };
  // EMPTY ON PURPOSE — not an unfinished stub.
  // Which catalog id carries which element (only "fire" ever had an aura;
  // castElementAura no-ops on an unknown/absent element). Its two entries were
  // `firys: "fire"` and `aqua: "water"`, and both left the catalog. Nothing was
  // redirected onto a remaining character: none of the 7 has a designed
  // element, and inventing one would put an aura on a character it was never
  // authored for. One line per id when elements are actually designed.
  const ELEMENT_BY_ID: Record<string, string> = {};

  // ── SPELL VFX (ported from the developer's Phaser prototypes to Three.js).
  // RULE (memory `phaser-is-example-only`): a pasted Phaser scene is an EXAMPLE.
  // Port ONLY the projectile + its MOTION mechanic. Never the afterglow/charge/
  // impact-ring/flash/splash/shake/damage-text polish — the hit reaction is the
  // target's OWN hit animation (below), and the universal polish (red-flash,
  // sound) is a later one-time pass.
  // Which character's which ANIMATION fires which effect. One line per spell.
  type VfxKind = "wave" | "bolt" | "spear";
  // EMPTY ON PURPOSE — not an unfinished stub.
  // Its only entry was `aqua: { spell1: "spear", spell2: "wave" }`, and `aqua`
  // left the catalog. Deliberately NOT redirected onto flena: that character
  // already fires its own arrow projectile via the ranged INTERACTIVE_ATTACKERS
  // path, so a second VFX would double up. A VFX belongs to the animation it
  // was authored against; assigning one to a character it was never measured
  // for is worse than no VFX at all.
  const SPELL_VFX: Record<string, Partial<Record<AnimName, VfxKind>>> = {};
  // The projectile leaves the hand this many frames BEFORE the cast animation's
  // last frame — i.e. on the wind-up's release pose, not on a fixed timer.
  const RELEASE_BEFORE_END = 2;
  // Per-spell ABSOLUTE release frame override (the projectile flies out on this
  // exact frame; the rest of the cast animation keeps playing out). Falls back
  // to `frameCount − 1 − RELEASE_BEFORE_END` when a spell isn't listed here.
  // EMPTY ON PURPOSE — not an unfinished stub.
  // Its only entry was `aqua: { spell1: 61 }` — an ABSOLUTE frame index measured
  // against aqua's own 106-frame clip — and `aqua` left the catalog. Not
  // redirected: every remaining character's spells are 60 frames after the
  // repack, so 61 would point past the end. Absent, callers fall back to
  // `frameCount - 1 - RELEASE_BEFORE_END`, which is correct for any clip.
  const SPELL_RELEASE_FRAME: Record<string, Partial<Record<AnimName, number>>> = {};
  // Shared reaction knobs (impact ring + the struck figure's jitter).
  const IMPACT = { shakeS: 0.22, shakeAmp: 0.12 };

  // ── INTERACTIVE ATTACK MOVEMENT — floor-space projection ───────────────────
  // The scene's figures are rendered as if by a camera tilted CAM_ELEV degrees
  // down over a painted 2D floor (the same "vertical screen position =
  // compressed floor depth" idea the `ground`/`depthT`/`depthScaleAt` system
  // already uses elsewhere in this file for figure scale). DEPTH_SCALE makes
  // that compression explicit for the ATTACK's own distance/direction math:
  // a plain Euclidean distance on raw x/y treats 1 unit of vertical travel as
  // equal to 1 unit of horizontal travel, which is WRONG here — the same
  // amount of on-screen vertical travel represents a much LARGER real "floor"
  // distance than the same amount of horizontal travel, because the camera's
  // downward tilt foreshortens depth. Used by doInteractiveAttack() below
  // (see pxToWorld/toFloor/toScreen inside the official/live/pvp scene).
  // These now LIVE in ./approachEngine.ts (extracted so the same movement can
  // drive a different renderer) and are re-exported here under their original
  // names so every existing reference in this file keeps reading the same
  // value from the same place. Their full rationale is in that module.
  //   CAM_ELEV/DEPTH_SCALE — the 22° camera tilt: screenY = floorY × DEPTH_SCALE
  //   APPROACH_MS/RETURN_MS — walk-up (Cubic.easeOut) / walk-back (Cubic.easeIn)
  //   SCALE_FALLOFF_DEFAULT — shrink at the walk's far end (debug slider's default)
  //   ARC_PEAK_PX — how far the path bows sideways at its own midpoint

  // ── INTERACTIVE ATTACKERS — per-character combat config ────────────────────
  // Which catalog ids can be driven by the click-to-target/Attack/Spell UI
  // below, and how each one fights. "melee" walks up close and strikes on
  // contact (the Memfis prototype's original behaviour, unchanged). "ranged"
  // stops much farther out and fires a projectile instead (Flena) — see
  // ARROW_* below and doInteractiveAttack()'s own kind branch. Adding a THIRD
  // attacker is one more line here; nothing else needs to know its id.
  // AUTOPLAY_ATTACK_KIND moved to ../attackKind.ts (2026-08-28, character-
  // onboarding revision, Phase 2) — was hand-duplicated here AND in
  // Battle.svelte's own ATTACK_KIND_BY_ID (same id space as idOf()); now
  // imported by both under its canonical name and aliased back to this
  // file's own AUTOPLAY_ATTACK_KIND, so every existing reference below
  // keeps working unchanged. See that file's own comment for the
  // per-character reasoning (dagerna's dagger, witch/knight's mage class,
  // lena/ryass/grayet's casters) — not repeated here to avoid drifting
  // again. RANGED_PROJECTILE right below is a SEPARATE, intentionally
  // narrower set (this dev tool's own projectile VFX only exists for
  // flena today) — it does NOT need to match this table 1:1.
  //
  // AUTOPLAY attack kind — read by `runLiveBattle`'s "skill-used" handler.
  // Deliberately separate from INTERACTIVE_ATTACKERS below: that one
  // answers "can the player drive this character with the Attack/Spell
  // buttons" (a UI capability, 2 entries), this one answers "how does this
  // character reach its target when the ENGINE decides the turn" (a
  // movement property, every combat-capable character). Merging them would
  // force every autoplay character into the click UI too.
  //
  // A character NOT listed here keeps the old behaviour exactly: the small
  // `lunge` nudge, no walk. Same for any cast without a live enemy target
  // (self-buff, heal) — see the handler.
  const AUTOPLAY_ATTACK_KIND = SHARED_ATTACK_KIND_BY_ID;
  /**
   * Which ranged characters actually fly a VISIBLE projectile. Flena has a
   * bow and the arrow art was built for it; the witch is a caster whose spell
   * VFX doesn't exist yet, and shooting an ARROW out of her hands would be
   * worse than no projectile at all. A ranged character outside this set still
   * stands still and plays its clip — it just applies the damage directly at
   * its own strike frame, exactly like a melee hit does.
   */
  const RANGED_PROJECTILE = new Set<string>(["flena"]);
  // Characters that must NEVER go through setFlip — a mirror swaps an
  // asymmetric held prop into the OTHER hand. Sprite Lab's policy is the
  // simple one: every prop-bearing character is exempt, no exceptions.
  // (Real battle applies a NARROWER policy over the same fact — see
  // characterFacing.ts's RANGED_NO_FLIP/DELIBERATELY_FLIPPING, and its own
  // per-character measurements, which used to live here as a hand-typed set.)
  //
  // flena is exempt for the identical reason (a mirrored bow+quiver),
  // just through the SEPARATE `directionalAttacker` branch — she has 4 real
  // rendered atlases, so she never needs to mirror at all (see
  // launchApproach's own comment on that branch).
  const NO_FLIP = PROP_ASYMMETRIC_IDS;
  /**
   * Upper bound on how long runLiveBattle waits for one autoplay approach to
   * finish, at 1x battle speed. Composed from the parts it actually has to
   * cover:
   *
   *     APPROACH_MS  260   walk out          (./approachEngine)
   *   + swing       1300   longest combat clip — every attack/spell entry in
   *                        heroAnims.ts derives its fps from a 1.3 s
   *                        targetDuration, so no swing can exceed this
   *   + RETURN_MS    320   walk back         (./approachEngine)
   *   + reserve     1120   frame scheduling, the masked transition, a browser
   *                        that throttles a background tab
   *   ------------------
   *   = 3000 ms
   *
   * Divided by hudSpeed at the call site, because the walk AND the sprite
   * playback both already scale with it (stepApproach's dt, effectiveFps) —
   * a fixed ceiling would make 3x speed wait three times longer than needed.
   */
  const APPROACH_GATE_MS = 3000;


  const INTERACTIVE_ATTACKERS: Record<string, { kind: AttackKind }> = {
    // The Memfis prototype's `{ kind: "melee" }` was here and left with its catalog
    // row. Nothing was lost: memfis below is the same sword+shield melee
    // knight and was already registered, so the melee path keeps a live
    // attacker — this was a deletion, not a redirect that needed inventing.
    flena: { kind: "ranged" },
    // Memfis — a sword+shield knight like the prototype, so "melee"
    // too. Was NOT registered here at all (the developer's own complaint:
    // it should be as functional as flena in the sense of being
    // controllable — it simply had no click-
    // to-target/Attack/Spell UI hookup). No "attack"/"spell1" animation
    // exists for this character (only idle/hit/dead/spell2/spell3, see
    // heroAnims.ts) — clicking those 2 buttons silently no-ops via
    // doInteractiveAttack's own `if (!sheet) return;` guard, same as
    // flena's own missing "attack" button; Spell 2/3 work (see
    // MELEE_STRIKE_FRAC.memfis above for their own measured strike
    // frames — the prototype's borrowed fractions were visibly wrong for
    // this character's different clips before that fix).
    memfis: { kind: "melee" },
  };

  // ── 4v4 CHESSBOARD FORMATION — melee/ranged behaviour (the developer's own
  // spec) ─────────────────────────────────────────────────────────────────
  // MELEE strike anchor: instead of the generic floor-space "walk to within
  // stopDistancePx of the target" used for every attacker before this, a
  // melee swing now stops at a SPECIFIC point pinned to the target itself —
  // offset sideways (away from the attacker's own side, so it doesn't stand
  // ON the target) by MELEE_ANCHOR_X_PX, and forward by MELEE_ANCHOR_Y_PX.
  // The Y offset (40px) is deliberately SMALLER than the chessboard's own
  // within-team row stagger (60px, see CHESS_ROW_STAGGER above) so the
  // anchor can never land on a DIFFERENT unit standing one row over.
  // (MELEE_ANCHOR_X_PX / MELEE_ANCHOR_Y_PX now live in ./approachEngine.ts,
  // imported at the top of this file — same values, one home.)
  // RANGED units don't walk at all any more (see doInteractiveAttack's own
  // "ranged" branch, which sets its stop point == its own start point) — the
  // only motion is this small kick, fired the instant the arrow leaves the
  // bow (see the shotRecoil Map further down), away from the target along
  // the real attacker→target line (a physical "the bow just kicked back"
  // read, not a generic left/right nudge).
  const RANGED_RECOIL_PX = 6;

  // ── RANGED ATTACK (Flena) — projectile timing ────────────────────────────
  // Unlike STOP_DISTANCE_PX_DEFAULT/SCALE_FALLOFF_DEFAULT above, these two
  // have no separate per-character config to fall back to (one bow, one
  // arrow speed) — so there's no standalone DEFAULT const here; the debug
  // $state further up this file (arrowSpeedPxMs/arrowReleaseProgress) IS the
  // live value directly, and its own initial literal (1.8 / 0.6) is what
  // these two comments describe:
  //   arrowSpeedPxMs — how fast the arrow crosses FLOOR distance (not screen
  //   distance — see spawnArrow()'s own comment), in world-px-per-
  //   millisecond terms (pxToWorld converts this exactly like it converts a
  //   plain distance, since it's a linear px→world scale either way).
  //   arrowReleaseProgress — how far through the attack CLIP (0–1) the arrow
  //   leaves the bow — the ranged equivalent of the melee attackers' per-
  //   animation MELEE_STRIKE_FRAC, but ONE shared value (a bow's release
  //   moment doesn't vary by animation the way a sword swing's point-of-
  //   contact does).
  // How far above the floor (screen px, via pxToWorld) the arrow flies —
  // purely visual (this ortho scene has no real "up" axis, see the shadow/
  // depth comments elsewhere in this file), so it doesn't clip through the
  // ground on a long shot.
  const ARROW_HEIGHT_OFFSET = 40;

  // ── TRANSITION MASKING ─────────────────────────────────────────────────────
  // Meshy presets are SEPARATE clips, so idle→hit does not start from idle's own
  // last pose — the switch is always a visible jump. We do NOT interpolate
  // frames (you can't tween between two unrelated poses without a rig); we MASK
  // it: a white tint-fill flash + a recoil + a camera shake fired on the SAME
  // frame as the switch. A frame late and the jump is already visible before
  // anything covers it — hence everything below is triggered from inside
  // startAnim(), never from a timer/tween that resolves later.
  //
  // World units: the ortho camera shows VIEW_H = 10 units over the canvas
  // height, so on a ~720px canvas 1 px ≈ 0.0139 units.
  const MASK = {
    flashS: 0.06,       // 60 ms solid-white fill over the sprite's silhouette
    recoilS: 0.08,      // 80 ms out-and-back (yoyo), Quad.easeOut
    recoilX: 0.167,     // ≈12 px at VIEW_H 10 on a 720px canvas
    camShakeS: 0.12,    // 120 ms
    camShakeAmp: 0.06,  // Phaser's 0.006 "intensity" × the 10-unit viewport
    deathFadeMs: 400,   // alpha 1 → 0 once `dead` has finished on its last frame
  };
  /**
   * `ground: true` = the effect SLIDES ALONG THE FLOOR: it spawns at the
   * caster's feet, is squashed vertically (a ground plane seen at this camera's
   * shallow angle), and is re-scaled + re-depth-sorted EVERY FRAME from the
   * scene's own depth band — so it really shrinks into the distance and passes
   * behind figures standing further back. `ground: false` = a projectile
   * through the air (chest height, no squash).
   */
  const VFX: Record<VfxKind, {
    tex: string; layers: number; ground: boolean; squash: number;
    fromY: number; hitY: number; travelS: number; refDist: number;
    staggerS: number; size: number; layerBack: number; layerLift: number;
    alpha: number; tint: number; aoe: boolean;
    // projectiles only: an upward arc (world units at mid-flight, 0 = straight)
    // + optical foreshortening as it flies "into" the screen (0 = off). The
    // sprite rotates to its instantaneous travel direction.
    arc?: number; foreshorten?: number; spin?: boolean;
  }> = {
    // AoE: ONE wave per target, each with its OWN angle + distance — never one
    // wave at the group's centre.
    wave: {
      tex: "/vfx/wave.png", layers: 3, ground: true, squash: 0.4,
      fromY: 0.12, hitY: 0.06, travelS: 0.7, refDist: 6, staggerS: 0.075,
      size: 1.15, // world-unit height BEFORE squash + depth (character = 1.8)
      layerBack: 0.34, layerLift: 0.05, alpha: 0.8, tint: 0x9fe8ff, aoe: true,
    },
    // single-target lance — flies through the air, fast
    bolt: {
      tex: "/vfx/bolt.png", layers: 1, ground: false, squash: 1,
      fromY: 1.25, hitY: 0.95, travelS: 0.34, refDist: 6, staggerS: 0,
      size: 0.5, layerBack: 0, layerLift: 0, alpha: 0.95, tint: 0xbfe8ff, aoe: false,
    },
    // water spear — a thrown lance that ARCS to a single target, rotates to its
    // heading, and foreshortens as it flies into the distance (the developer's
    // Phaser example, motion-only — no trail/impact/flash/shake/damage-text).
    spear: {
      tex: "/vfx/spear.png", layers: 1, ground: false, squash: 1,
      fromY: 1.35, hitY: 0.95, travelS: 0.36, refDist: 6, staggerS: 0,
      size: 0.7, layerBack: 0, layerLift: 0, alpha: 0.95, tint: 0xffffff, aoe: false,
      arc: 0.9, foreshorten: 0.45, spin: true,
    },
  };

  // "variants" is a BROWSER, not another scene mode: it draws nothing into
  // either stage container above and owns its own renderer. See
  // VariantBrowser.svelte for why it is a tab rather than a screen.
  let mode = $state<"viewer" | "official" | "live" | "pvp" | "variants" | "spells" | "tryspells">("viewer");
  // THE LAB'S LAYOUT (2026-11-12): the mode bar a strip along the top, the panels columns at the
  // sides (the Viewer's left and right, the Test modes' left), each the full height below the bar
  // and scrolling inside itself; the stage fitted whole in the room left between them (labFit) -
  // nothing over the stage, nothing out of the window. A folded panel shrinks to a thin strip.
  let barH = $state(30);
  const COL_MINI = 28;
  const leftColW = $derived(Math.round(Math.max(230, Math.min(310, winW * 0.16))));
  const rightColW = $derived(Math.round(Math.max(220, Math.min(290, winW * 0.15))));
  const stageMode = $derived(mode === "viewer" || mode === "official" || mode === "live" || mode === "pvp");
  const leftCol = $derived(!stageMode ? 0 : mode === "viewer" ? (leftMin ? COL_MINI : leftColW) : (officialMin ? COL_MINI : leftColW));
  const rightCol = $derived(mode === "viewer" ? (rightMin ? COL_MINI : rightColW) : 0);
  const labFrameRect = $derived(stageMode
    ? labFit(activePreview, { left: leftCol + 4, top: barH + 4, width: winW - leftCol - rightCol - 8, height: winH - barH - 8 })
    : labFrame(activePreview, winW, winH));
  // a new frame resizes the stages: their renderers listen to the window's resize
  $effect(() => {
    void labFrameRect;
    const t = setTimeout(() => window.dispatchEvent(new Event("resize")), 0);
    return () => clearTimeout(t);
  });

  // ── PVP TEST — the far side is another PLAYER'S team instead of this
  // location's monsters. Mechanically it's the same "Test" scene: the opposing
  // heroes load with kind "enemy", which is exactly what selects the FRONT
  // view + the far row, so they face you the way monsters do.
  //
  // Deliberately NOT persisted into the location's saved enemy layout — this
  // is a look-test, and writing opposing heroes into `store.locations[...]`
  // would corrupt the real published scene for that dungeon stage. Changing a
  // slot bumps officialReloadKey instead (the scene rebuilds; that key IS read
  // synchronously by the effect, so it's tracked, unlike the slot arrays which
  // are only read after an await).
  let pvpSlots = $state<(string | null)[]>([null, null, null, null]);
  let webglOk = $state(true);
  let loading = $state(false);
  let loadError = $state<string | null>(null);

  // ---- "Test Live" — the real engine (src/engine/*) actually driving these
  // bars: real ATB race (nextActor/effectiveSpd), real ACC-vs-RES-gated
  // effects, real DoT ticks, real stun turn-skips, real crit/damage/heal.
  //
  // The roster is 8 placeholder combatants, "Test1".."Test8" — deliberately
  // NOT the real hero/enemy fixtures, because those all have different HP/
  // ATK/DEF/SPD/skills at once, which makes it hard to tell "is the ATB/SPD
  // mechanic actually working" from "did a stronger unit just win a fight".
  // Every Test unit shares the exact same ATK/DEF/crit/acc/res — ONLY SPD
  // differs, evenly spread 60→200 — so the SPD bar's behavior is the one
  // isolated variable: the higher-SPD units visibly race to full faster and
  // take turns more often, with nothing else confounding the read. Test1-4
  // field as allies, Test5-8 as enemies (matches the lab's 4+4 slot cap).
  // HP bumped 1000 -> 10000 (10x) — the developer's own "add HP to everyone
  // so I don't have to keep reviving" ask: this is a real-engine turn-based
  // battle meant for watching characters' own attack/spell/hit animations
  // play out over MANY turns, not a fast fight — the old 1000 HP (~29 hits
  // at this unit's own ~34 mitigated damage/hit) died too fast for that.
  function testUnit(n: number, spd: number): HeroConfig {
    return {
      name: `Test${n}`,
      stats: { hp: 10000, atk: 80, def: 40, spd, critRate: 10, critDmg: 50, acc: 0, res: 0 },
      skills: [
        { id: `test${n}.attack`, name: "Attack", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100 },
      ],
    };
  }
  const TEST_POOL: HeroConfig[] = [60, 80, 100, 120, 140, 160, 180, 200].map((spd, i) => testUnit(i + 1, spd));
  const LIVE_HERO_POOL: HeroConfig[] = TEST_POOL.slice(0, 4);
  const LIVE_ENEMY_POOL: HeroConfig[] = TEST_POOL.slice(4, 8);
  let liveBusy = $state(false);
  let liveStatus = $state("");
  // provisional turn indicator (the developer's own "who's on turn / who's
  // next" ask) — derived STRAIGHT from the real engine's own turn loop
  // (nextActor(state), already computed every iteration below for the real
  // ATB sync), not a separate invented concept. "current" is exact — it's
  // literally who runTurn() is about to run. "next" is a PROVISIONAL
  // approximation (the highest-ATB alive unit that ISN'T the current actor,
  // read off the SAME live ATB values the yellow bars already show) — the
  // real engine's own tie-breaking/overflow-carry rules could differ from
  // this simple ranking on an edge case, hence "provisional".
  let currentActorLabel = $state<string | null>(null);
  let nextActorLabel = $state<string | null>(null);
  // step-by-step mode: pause after EVERY single actor's turn (hero or enemy)
  // and wait for an explicit click before letting the next unit act — the
  // developer's ask, so nothing "runs away" faster than they can watch it.
  // Resolver for the autoplay approach gate (see runLiveBattle's "skill-used").
  // Plain `let`, not $state — nothing renders it; it is a one-slot handoff
  // between the approach's `returned` event and the awaiting event loop.
  let approachGateResolve: (() => void) | null = null;
  let liveStepMode = $state(false);
  let liveWaitingStep = $state(false);
  let liveStepResolver: (() => void) | null = null;

  // --- Combat HUD (live-combat overlay) state, Test Live only ---------------
  // Speed reuses the SAME real localStorage key the actual game's Battle.svelte
  // already persists (`hc_speed`) — a player's chosen speed carries over
  // between this preview and the real battle screen, per the developer's own
  // "zapoj i to zrychlovani" ask (this is the real mechanism, not a preview
  // stand-in). PACE_MS (the per-event delay inside runLiveBattle, below) is
  // divided by this multiplier live, every event.
  let hudSpeed = $state<number>(Number(localStorage.getItem("hc_speed")) || 1);
  function setHudSpeed(n: number) {
    hudSpeed = n;
    localStorage.setItem("hc_speed", String(n));
  }
  // AUTO's real unlock source is `Account.autoplayUnlocked` (src/game/types.ts,
  // a one-time purchase via GameService.unlockAutoplay — see src/game/service.ts
  // + the gate in src/server/manual.ts / src/game/run.ts) — Sprite Lab has no
  // account context to read it from (this whole file receives only `onClose`),
  // so it's always reported locked here; the HUD component itself is already
  // built to receive a real boolean once it's ever mounted somewhere with one.
  const hudAutoUnlocked = false;
  let hudElapsedSec = $state(0);
  let hudSkills = $state<Array<{ state: "ready" | "cooldown" | "locked"; turns?: number }>>([]);
  let hudTimerHandle: ReturnType<typeof setInterval> | null = null;
  let hudBattleStartedAt = 0;
  let hudPaused = $state(false);
  let hudPauseResolver: (() => void) | null = null;
  function hudResumeIfWaiting() {
    if (hudPauseResolver) { const r = hudPauseResolver; hudPauseResolver = null; r(); }
  }
  function hudOnPauseChange(paused: boolean) {
    hudPaused = paused;
    if (!paused) hudResumeIfWaiting();
  }
  function hudOnQuit() {
    stopLiveBattle();
  }
  function liveNextStep() {
    if (!liveStepResolver) return;
    const r = liveStepResolver;
    liveStepResolver = null;
    liveWaitingStep = false;
    r();
  }

  // ---- INTERACTIVE COMBAT (INTERACTIVE_ATTACKERS only) — click an enemy, then
  // Attack/Spell: the character walks up to that ACTUAL target (never the
  // generic +X `lunge` nudge every other figure keeps) and strikes it,
  // Summoners-War style, then walks back. Scoped to the ids in INTERACTIVE_ATTACKERS,
  // available in both Test Live and PVP Test, never Test/Viewer. The scene-side logic lives inside the shared official/live/pvp
  // effect below; these are just the reactive mirrors the template reads.
  let interactiveHasAttacker = $state(false);
  let interactiveTargetLabel = $state<string | null>(null);
  let interactiveTargetDead = $state(false);
  let interactiveBusy = $state(false);
  // WHICH registered attacker the Attack/Spell buttons currently control —
  // previously always the first eligible figure in the roster, hardcoded,
  // with no way to act through a second one. Cycles automatically once an
  // attack's full approach→swing→return→counter cycle finishes, and can
  // also be advanced manually (🔁 Next attacker) — either way is how you
  // get several different characters to visibly take turns through these
  // same buttons, per the developer's ask that the characters take turns.
  let activeAttackerLabel = $state<string | null>(null);
  let activeAttackerCount = $state(0);
  function interactiveAttack(a: AnimName) { (window as any).__spriteOfficial?.interactiveAttack?.(a); }
  function interactiveClearTarget() { (window as any).__spriteOfficial?.interactiveClearTarget?.(); }
  function cycleAttacker() { (window as any).__spriteOfficial?.cycleAttacker?.(); }

  let renderBusy = $state(false);
  let renderStatus = $state("");
  let copiedNote = $state("");
  let selectedLabel = $state("Nothing selected — click a figure, or add one from the list below");
  // the currently-selected figure's row classification, mirrored here so the
  // toggle button's label reflects it without a round-trip through api()
  let selectedRow = $state<"front" | "back" | null>(null);
  // which slot the current selection actually is (kind + index) — mirrored
  // the same way selectedLabel/selectedRow already are, so the level input
  // (enemy slots only) knows which enemyLevels[i] to bind to
  let selectedKind = $state<SlotKind | null>(null);
  let selectedIndex = $state<number | null>(null);
  // toggle state of the LAST "🎯 Match all to selected" click: true while a
  // backup exists to revert to (i.e. the button currently reads "revert").
  // Can also be reset to false WITHOUT a click — see invalidateMatchBackup()
  // — whenever the roster changes while a backup is pending, so the button
  // never offers a "revert" that would misapply a stale figure's size.
  let matchUnified = $state(false);
  let matchStatus = $state("");

  // ---- SAVED RENDERS (the practical flow: "Save render (all)" stores every
  // filled figure's exported PNG straight into the app as a data URL — no
  // download, no manual file-copy. Test Official reads the ACTIVE saved
  // version FIRST, so a render is visible in-app immediately. Versions are
  // listed with Use / ✕-delete. Getting them into the REAL game is still a
  // file drop into web/public/sprites2d/, but evaluating the look is now
  // self-contained). ----
  type RenderVersion = { id: string; label: string; sprites: Record<string, string> };
  type RenderStore = { versions: RenderVersion[]; activeId: string | null };
  const RENDER_KEY = "hc_spritelab_renders_v1";
  const MAX_RENDER_VERSIONS = 6;
  let renderVersions = $state<RenderVersion[]>([]);
  let activeRenderId = $state<string | null>(null);
  let officialReloadKey = $state(0); // bump to force the Test Official scene to remount
  function readRenders(): RenderStore {
    try { const raw = localStorage.getItem(RENDER_KEY); if (raw) return JSON.parse(raw) as RenderStore; } catch { /* ignore */ }
    return { versions: [], activeId: null };
  }
  function writeRenders(s: RenderStore) {
    // localStorage has a ~5MB quota and each version is ~1MB of base64 PNGs —
    // on a quota failure, drop the oldest version(s) and retry
    for (;;) {
      try { localStorage.setItem(RENDER_KEY, JSON.stringify(s)); return; }
      catch {
        if (s.versions.length <= 1) return; // can't shrink further
        s.versions = s.versions.slice(0, -1);
      }
    }
  }
  function activeVersion(): RenderVersion | null {
    return renderVersions.find((v) => v.id === activeRenderId) ?? null;
  }
  (() => { const s = readRenders(); renderVersions = s.versions; activeRenderId = s.activeId; })();

  let viewerContainer = $state<HTMLDivElement | null>(null);

  function catalogOf(kind: SlotKind, id: string): CatalogEntry | undefined {
    const own = (kind === "hero" ? HERO_CATALOG : ENEMY_CATALOG).find((e) => e.id === id);
    // Fall back to the OTHER catalog: PVP mode fields heroes on the enemy side
    // (kind "enemy" is what selects the front view + far row), so an opposing
    // hero would otherwise fail its own lookup. Ids are unique across the two
    // catalogs — the ids in both are flena and memfis, and each points
    // at the same file in both — so the fallback can never resolve to a
    // different character.
    return own ?? (kind === "hero" ? ENEMY_CATALOG : HERO_CATALOG).find((e) => e.id === id);
  }

  // ---- VIEWER (Three.js) ----
  $effect(() => {
    if (mode !== "viewer") return;
    const container = viewerContainer;
    if (!container) return;
    let disposed = false;
    let raf = 0;
    let renderer: any = null;
    let cleanupListeners: (() => void) | null = null;

    (async () => {
      const probe = document.createElement("canvas");
      const gl = probe.getContext("webgl2") || probe.getContext("webgl");
      if (!gl) { webglOk = false; return; }
      (gl as WebGLRenderingContext).getExtension?.("WEBGL_lose_context")?.loseContext();

      const THREE = await import("three");
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      if (disposed || !container) return;

      const scene = new THREE.Scene();
      const textureLoader = new THREE.TextureLoader();
      const gltfLoader = new GLTFLoader();
      // a saved bg that no longer exists (e.g. a deleted official image) must NOT
      // crash the whole scene — fall back to the default map.
      let bgTex = await textureLoader.loadAsync(sceneBg).catch(() => textureLoader.loadAsync(DEFAULT_BG));
      // re-check disposal after EVERY await — a disposed run that keeps
      // going would append its canvas to a dead container, attach duplicate
      // window listeners, and hijack window.__spritelab with an API bound
      // to a detached scene (exactly what happened under HMR remounts
      // before this guard: entities were being added to an invisible scene
      // while the visible canvas stayed empty)
      if (disposed || !container) return;
      bgTex.colorSpace = THREE.SRGBColorSpace;

      // ---- ORTHOGRAPHIC camera looking straight ahead (down -z). This is
      // the structural guarantee the developer asked for: the map stays a
      // FLAT 2D picture (no perspective, no tilt possible — there is no
      // orbit control at all), and zoom/pan scale/shift map + figures by
      // EXACTLY the same amount (orthographic projection has no depth
      // parallax), so the whole scene moves as one unit. ----
      const VIEW_H = 10; // world height visible at zoom 1 (the map's own height)
      const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(container.clientWidth, container.clientHeight);
      renderer.setClearColor(0x06070c, 1); // the void beyond the map's edges
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);

      const hemi = new THREE.HemisphereLight(0x4a6a7a, 0x0a0c14, 0.9);
      scene.add(hemi);
      const key = new THREE.DirectionalLight(0xbfe0ff, 1.6);
      key.position.set(-2.2, 4, 6);
      scene.add(key, key.target);
      const fill = new THREE.DirectionalLight(0x223344, 0.35);
      fill.position.set(2, 1.5, 4);
      scene.add(fill);

      // ---- the MAP: a flat upright picture BEHIND the figures (never
      // tilted — it always faces the camera dead-on). It's real scene
      // geometry (not scene.background) purely so zoom/pan affect it;
      // its orientation never changes. ----
      let mapHalf = { x: (VIEW_H * (16 / 9)) / 2, y: VIEW_H / 2 };
      const mapMat = new THREE.MeshBasicMaterial({ map: bgTex });
      const mapPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mapMat);
      mapPlane.position.set(0, 0, -3); // behind the figures (figures stand at z=0)
      scene.add(mapPlane);
      function fitMapToTexture(tex: any) {
        const aspect = tex.image ? tex.image.width / tex.image.height : 16 / 9;
        labMapAspect = aspect;
        const w = VIEW_H * aspect;
        mapPlane.geometry.dispose();
        mapPlane.geometry = new THREE.PlaneGeometry(w, VIEW_H);
        mapHalf = { x: w / 2, y: VIEW_H / 2 };
      }
      fitMapToTexture(bgTex);

      // selection marker — a flat ring at the figure's feet, facing the
      // camera (everything faces the camera in this flat setup)
      const ringGeo = new THREE.RingGeometry(0.34, 0.42, 40);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd982, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
      const selRing = new THREE.Mesh(ringGeo, ringMat);
      selRing.scale.y = 0.35; // squash into a ground-ellipse look
      selRing.visible = false;
      scene.add(selRing);

      // ---- soft blob-shadow texture (a radial dark→transparent gradient),
      // built once, shared by every figure's shadow mesh; opacity is the
      // per-location ShadowConfig knob, size is per-figure (depth×manual). ----
      const shadowCanvas = document.createElement("canvas");
      shadowCanvas.width = shadowCanvas.height = 128;
      const sctx = shadowCanvas.getContext("2d")!;
      const grad = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0, "rgba(0,0,0,0.85)");
      grad.addColorStop(0.55, "rgba(0,0,0,0.45)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 128, 128);
      const shadowTex = new THREE.CanvasTexture(shadowCanvas);
      shadowTex.colorSpace = THREE.SRGBColorSpace;
      const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: shadow.opacity, depthWrite: false, depthTest: false });
      const shadowGeo = new THREE.PlaneGeometry(1, 1);

      // ---- entities: one per filled slot, keyed "hero0".."hero3"/"enemy0".."enemy3" ----
      // A heroAnims char (e.g. aqua) is added as its LIVE 2D animation (idle
      // loop, back view for allies) instead of the 3D GLB — see loadIntoSlot.
      // fps is PER SHEET: a thinned animation (every Nth frame kept) plays at a
      // proportionally lower rate so its real-time speed is unchanged
      type Sheet = { tex: any; frameCount: number; cols: number; rows: number; fps: number };
      // `dir` is the yoyo playback direction (+1 forward / −1 rewinding)
      type AnimState = { name: AnimName; t: number; frame: number; dir: number; fps: number; sheets: Partial<Record<AnimName, Sheet>>; fade: number; ghost: any };
      type Entity = {
        key: string; kind: SlotKind; index: number; catalogId: string;
        pivot: any; content: any; baseScale: number; scaleMult: number; shadow: any; anim?: AnimState;
        row: RowSide;
      };
      const entities = new Map<string, Entity>();
      let selection: string | null = null;

      // default SCREEN placement (x = across, y = the figure's feet height
      // on the picture): heroes lower row, enemies upper row.
      // Delegates to the component-level defaultSpot() (chessboard-aware,
      // toggled by chessboardOn) — this is the function loadIntoSlot()
      // actually falls back to for a genuinely fresh slot (no saved
      // transform yet), so a first-time "+ Add" now lands directly on its
      // chessboard spot instead of the old flat row; was a plain literal
      // duplicate of defaultSpot's own FLAT_X fallback before this fix,
      // silently never picking up the chessboard formation.
      function defaultPos(kind: SlotKind, index: number) {
        return defaultSpot(kind, index);
      }

      function selectEntity(k: string | null) {
        selection = k;
        if (!k) {
          selectedLabel = "Nothing selected — click a figure, or add one from the list below";
          selRing.visible = false;
          selectedRow = null;
          selectedKind = null;
          selectedIndex = null;
          return;
        }
        const e = entities.get(k)!;
        selectedLabel = `Selected: ${e.kind === "hero" ? "Hero" : "Enemy"} slot ${e.index + 1} — ${catalogOf(e.kind, e.catalogId)?.label ?? e.catalogId}`;
        selectedRow = e.row;
        selectedKind = e.kind;
        selectedIndex = e.index;
        selRing.visible = true;
      }

      // ---- painted-perspective depth (see GroundConfig at the top):
      // t = 0 at groundBottom (nearest) … 1 at groundTop (farthest) ----
      function depthT(y: number) {
        const span = ground.groundTop - ground.groundBottom;
        return span !== 0 ? THREE.MathUtils.clamp((y - ground.groundBottom) / span, 0, 1) : 0;
      }
      function depthScaleAt(y: number) {
        return THREE.MathUtils.lerp(ground.scaleNear, ground.scaleFar, depthT(y));
      }
      // total figure scale = its manual Size × the depth factor from its Y;
      // z-order: NEARER (lower on screen) draws IN FRONT — with the ortho
      // camera, z changes only draw order/occlusion, never size.
      //
      // IMPORTANT: scale the PIVOT, never the content. The content carries a
      // baked-in "feet on the pivot origin" position offset (computed once at
      // load, for ONE specific scale) — scaling the content around its own
      // local origin leaves that offset stale, so the feet detach from the
      // ground point everywhere except the single height where the total
      // scale happens to match the load-time scale (the "floats except at
      // one height" bug). Scaling the pivot scales the offset along with the
      // geometry, so feet stay exactly at pivot.y at ANY depth.
      function applyDepth(e: Entity) {
        const f = e.scaleMult * depthScaleAt(e.pivot.position.y);
        e.pivot.scale.setScalar(f);
        e.pivot.position.z = (1 - depthT(e.pivot.position.y)) * 2; // 0 (far) … 2 (near)
        // shadow sits flat at the feet, just BEHIND the figure's z-layer,
        // sized with the same depth×manual factor × the per-location knob,
        // and nudged in the direction THIS scene's own bg light would cast
        // it (see the SHADOW_LIGHT_OFFSET comment above — per-background,
        // falls back to graveyard's own values for any unanalyzed map)
        if (e.shadow) {
          const w = 1.5 * f * shadow.size;
          e.shadow.scale.set(w, w * 0.42, 1); // squashed ellipse
          const lo = shadowOffsetFor(sceneBg);
          e.shadow.position.set(
            e.pivot.position.x + lo.dx * f,
            e.pivot.position.y + 0.02 + lo.dy * f,
            e.pivot.position.z - 0.01,
          );
        }
      }
      function applyDepthAll() { for (const e of entities.values()) applyDepth(e); }

      // ---- "🎯 Match all to selected" backup, declared HERE (before
      // loadIntoSlot/removeSlotEntity below, not next to matchToSelected()
      // further down) on purpose: both of those functions call
      // invalidateMatchBackup() on every invocation, including from the
      // boot-time restore loop a little further down THIS SAME async
      // function — and `let` has a temporal-dead-zone: referencing it from
      // code that runs before its own declaration line has executed throws
      // "Cannot access before initialization", even though the referencing
      // function is defined earlier and only actually RUNS later. Declaring
      // it up here, before anything that can call loadIntoSlot, sidesteps
      // that entirely instead of relying on call-order the JS engine won't
      // guarantee.
      //
      // NULL = no match is currently applied (the button reads "apply").
      // Otherwise: the scaleMult every affected entity had BEFORE the last
      // apply — restoring these byte-identical is what makes the button a
      // real toggle.
      let matchBackup: Record<string, number> | null = null;
      // Stale-backup guard (the real bug behind repeated clicks breaking
      // it): the backup above is keyed
      // by SLOT ("hero0", "enemy1"...), not by WHICH CHARACTER occupies it.
      // If a slot's occupant changes while a match is still pending —
      // apply, then swap the figure standing in that slot, then click the
      // button again meaning "revert" — the revert would silently hand the
      // OLD occupant's backed-up scaleMult to the NEW one, producing a
      // wildly wrong size with zero warning (reproduced live: a figure
      // backed up at scaleMult 2.5, its slot swapped to a different
      // character, then "reverted" onto that new character — ends up 2.5×
      // too big). Any call that changes what a slot actually holds —
      // loadIntoSlot OR removeSlotEntity, including calls that arrive
      // straight through the debug API and bypass every Svelte-level
      // wrapper — clears the pending backup outright instead of letting a
      // later click apply it to the wrong figure.
      //
      // Decision on what the button does after being invalidated this way
      // (asked for explicitly): it drops straight back to its plain
      // "apply" state, AS IF NOTHING HAD EVER BEEN MATCHED — matchUnified
      // resets to false (the primary/highlighted styling and "(click to
      // revert)" label both disappear) and a one-time status line explains
      // why, so the reset doesn't read as the button randomly forgetting
      // its own state. This is the simplest option and the only one that's
      // always safe: there is no way to salvage "the subset of the backup
      // that's still valid" without knowing WHICH slot actually changed
      // relative to which, so attempting a partial revert would just move
      // the same risk somewhere less visible.
      function invalidateMatchBackup(reason: string) {
        if (!matchBackup) return; // nothing pending — safe no-op, most calls hit this
        matchBackup = null;
        matchUnified = false;
        matchStatus = `Match reference cleared — ${reason}. Click "Match all to selected" again to reapply.`;
      }

      async function loadIntoSlot(kind: SlotKind, index: number, entry: CatalogEntry, transform?: SlotTransform) {
        const k = `${kind}${index}`;
        invalidateMatchBackup("a figure was (re)loaded");
        const existing = entities.get(k);
        if (existing) { scene.remove(existing.pivot); if (existing.shadow) scene.remove(existing.shadow); entities.delete(k); }
        const pivot = new THREE.Group();
        // saved transform (per-slot for heroes, per-location for enemies) wins
        // over the default spot — this is what makes a slot "remember" WHERE
        // a figure stands regardless of WHICH figure it is
        const def = defaultPos(kind, index);
        const x = transform?.x ?? def.x;
        const y = transform?.y ?? def.y;
        const row: RowSide = transform?.row ?? def.row ?? "front";
        pivot.position.set(x, y, 0); // figures live on the z=0 plane, x/y = screen placement
        if (transform?.rotDeg) pivot.rotation.y = THREE.MathUtils.degToRad(transform.rotDeg);
        scene.add(pivot);

        let content: any; let baseScale = 1; let animState: AnimState | undefined;
        if (HERO_SHEETS[entry.id] && animsOf(entry.id).length) {
          // heroAnims char → add its LIVE 2D animation (idle loop). Allies use
          // the BACK view (facing the enemies), enemies the FRONT. Same shape
          // as Test Official — the render loop below advances the frames.
          //
          // BUG FIXED: a DIRECTIONAL character (Flena — ne/nw/se/sw, no
          // back/front at all) never matched `want` here — "back"/"front"
          // isn't in its view list, so `pick()`'s own fallback (`vs[0]`)
          // silently picked "ne" for EVERY kind, hero or enemy. An enemy-
          // slot Flena therefore always showed the BACK view (wrong
          // facing, wrong pose) instead of the front-facing "se" — this is
          // what read as "both instances are back view, doesn't work."
          // `loadAnimatedSprite` (Test Official/Live/PVP, below) already had
          // the correct directional branch (`startDir = kind==="hero"?"ne"
          // :"se"`) — this mirrors that same convention for the Viewer.
          const directional = isDirectional(entry.id);
          const want: ViewName = directional ? (kind === "hero" ? "ne" : "se") : (kind === "hero" ? "back" : "front");
          const pick = (a: AnimName): ViewName | null => {
            const vs = viewsOf(entry.id, a);
            // a directional character declares ALL 4 directions on every
            // anim (SheetSpec.views = DIRECTIONS) — `want` always matches,
            // no fallback ambiguity; kept `vs[0]` as the safety net for the
            // 2-view case, same as before.
            return (vs.includes(want) ? want : vs[0]) as ViewName | null;
          };
          const sheets: Partial<Record<AnimName, Sheet>> = {};
          let metrics = { planeW: 1.8, planeH: 1.8, meshY: 0.9, meshX: 0 };
          for (const a of animsOf(entry.id)) {
            const view = pick(a);
            const spec = specOf(entry.id, a)!;
            // a missing sheet must never crash the scene — warn + skip the anim
            let tex: any;
            try {
              tex = await textureLoader.loadAsync(sheetUrl(entry.id, a, view));
            } catch {
              console.warn(`[SpriteLab] missing sheet for ${entry.id}/${a}/${view ?? "-"} — expected ${sheetUrl(entry.id, a, view)}`);
              continue;
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
            // grid-aware: a sheet may be cols×rows, not one long row
            const { cols, rows, frameCount } = gridOf(entry.id, a, view, tex.image.width);
            tex.repeat.set(1 / cols, 1 / rows);
            const o0 = frameOffset(0, cols, rows);
            tex.offset.set(o0.x, o0.y);
            sheets[a] = { tex, frameCount, cols, rows, fps: fpsOf(entry.id, a, view) };
            if (a === "idle") metrics = planeMetrics(entry.id, view, spec);
          }
          if (!Object.keys(sheets).length) {
            // EVERY sheet missing → a magenta placeholder plane instead of a crash
            console.warn(`[SpriteLab] no sheets loaded for ${entry.id} — showing a placeholder`);
            const mat = new THREE.MeshBasicMaterial({ color: 0xff00ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide });
            const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.8), mat);
            mesh.position.y = 0.9;
            pivot.add(mesh);
            const sh0 = new THREE.Mesh(shadowGeo, shadowMat);
            scene.add(sh0);
            const ent0: Entity = { key: k, kind, index, catalogId: entry.id, pivot, content: mesh, baseScale: 1, scaleMult: transform?.scaleMult ?? 1, shadow: sh0, row };
            entities.set(k, ent0);
            applyDepth(ent0);
            if (!disposed) selectEntity(k);
            return;
          }
          const start: AnimName = sheets.idle ? "idle" : (animsOf(entry.id)[0] ?? "idle");
          const mat = new THREE.MeshBasicMaterial({ map: sheets[start]!.tex, transparent: true, side: THREE.DoubleSide });
          // An ELEMENTAL VARIANT draws its base's sheets and is told apart only
          // by colour. Same maths as the battle (both paste RAMP_GLSL), so a
          // variant looks the same here as it will in a fight — which is the
          // point of being able to check one without starting one. A no-op for
          // every ordinary character.
          applyRampToMaterial(mat, entry.id);
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metrics.planeW, metrics.planeH), mat);
          // feet (NOT the frame's bottom edge) land on the pivot origin
          mesh.position.y = metrics.meshY;
          // horizontal twin of meshY: put the pivot on the column the character
          // actually stands on (heroAnims.ts's HeroSheets.originX), so the lab and
          // the battle agree on where a figure is. 0 = the old frame-centre behaviour.
          mesh.position.x = metrics.meshX ?? 0;
          // ghost layer for the cross-fade (see startAnim in Test Official)
          // The cross-fade ghost is a second draw of the SAME character, so it
          // needs the same recolour — otherwise every animation change would
          // flash the base's colours for the length of the fade.
          const ghostMat = new THREE.MeshBasicMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide,
          });
          applyRampToMaterial(ghostMat, entry.id);
          const ghost = new THREE.Mesh(mesh.geometry, ghostMat);
          ghost.position.copy(mesh.position);
          ghost.visible = false;
          ghost.renderOrder = 1;   // on top, fades out (see Test Official)
          mesh.renderOrder = 0;
          mesh.add(ghost);
          content = mesh; baseScale = 1;
          animState = { name: start, t: 0, frame: 0, dir: 1, fps: 30, sheets, fade: 0, ghost };
        } else if (entry.kind === "glb" && entry.file) {
          const gltf = await gltfLoader.loadAsync(entry.file);
          const m = gltf.scene;
          m.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          const box = new THREE.Box3().setFromObject(m);
          const size = box.getSize(new THREE.Vector3());
          const s = size.y > 0 ? 1.8 / size.y : 1;
          m.scale.setScalar(s);
          const box2 = new THREE.Box3().setFromObject(m);
          m.position.y -= box2.min.y;
          content = m; baseScale = s;
        } else if (entry.kind === "plane" && entry.file) {
          const tex = await textureLoader.loadAsync(entry.file);
          tex.colorSpace = THREE.SRGBColorSpace;
          const aspect = tex.image.width / tex.image.height;
          const h = 1.8;
          const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), mat);
          mesh.position.y = h / 2;
          content = mesh; baseScale = 1;
        } else {
          // No sheets AND no kind/file — nothing to draw. Same magenta
          // placeholder the all-sheets-missing branch above uses, rather than
          // loadAsync(undefined). Only reachable for a catalog entry that has
          // neither sprite coverage nor a real GLB/plane path.
          console.warn(`[SpriteLab] ${entry.id} has no sheets and no kind/file — showing a placeholder`);
          const mat = new THREE.MeshBasicMaterial({ color: 0xff00ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide });
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.8), mat);
          mesh.position.y = 0.9;
          content = mesh; baseScale = 1;
        }
        pivot.add(content);
        const sh = new THREE.Mesh(shadowGeo, shadowMat);
        scene.add(sh);
        const ent: Entity = { key: k, kind, index, catalogId: entry.id, pivot, content, baseScale, scaleMult: transform?.scaleMult ?? 1, shadow: sh, anim: animState, row };
        entities.set(k, ent);
        applyDepth(ent);
        if (!disposed) selectEntity(k);
      }

      function removeSlotEntity(kind: SlotKind, index: number) {
        const k = `${kind}${index}`;
        const e = entities.get(k);
        if (!e) return; // nothing there — no change, nothing to invalidate
        scene.remove(e.pivot);
        if (e.shadow) scene.remove(e.shadow);
        entities.delete(k);
        if (selection === k) selectEntity(null);
        invalidateMatchBackup("a figure was removed");
      }

      // restore whatever was already in the roster (Test Official → back, OR
      // a reload) — the Svelte arrays hold the ids, localStorage holds the
      // per-slot transforms (heroes GLOBAL, enemies per-location)
      const store0 = readStore();
      const locLayout0 = store0.locations[sceneKey];
      for (let i = 0; i < heroSlots.length; i++) {
        const id = heroSlots[i];
        if (id) {
          const entry = catalogOf("hero", id);
          if (entry) await loadIntoSlot("hero", i, entry, store0.heroes[i] ?? undefined);
        }
      }
      for (let i = 0; i < enemySlots.length; i++) {
        const id = enemySlots[i];
        if (id) {
          const entry = catalogOf("enemy", id);
          if (entry) await loadIntoSlot("enemy", i, entry, locLayout0?.enemies[i] ?? undefined);
        }
      }
      if (disposed) return; // same guard — loadIntoSlot awaits GLB fetches
      selectEntity(null);

      // zoom + pan ONLY — the camera never rotates, so the map can never
      // tilt; zoom scales the ortho frustum (map + figures identically),
      // pan slides the camera parallel to the picture
      function applyCamera() {
        const aspect = container!.clientWidth / container!.clientHeight;
        const halfH = VIEW_H / 2 / cam.zoom;
        camera.left = -halfH * aspect;
        camera.right = halfH * aspect;
        camera.top = halfH;
        camera.bottom = -halfH;
        camera.position.set(cam.panX, cam.panY, 10); // default orientation = looking straight at the picture
        camera.updateProjectionMatrix();
        coverMap();
      }
      // The PICTURE grown to cover the view on a window wider than the map (no bars, 2026-10-12) -
      // the plane alone: the camera, the figures and the map's own coordinates (mapHalf) stay as they
      // were, as the battle keeps its figures on projectMap's box (officialScene.ts coverMapBox).
      // Since 2026-11-11 the view IS the fight's box (or the phone's stage) and the plane is placed
      // as the fight places its picture there (labPort.ts labMapPlane).
      function coverMap() {
        const c = labMapPlane(cam, mapHalf.x / mapHalf.y, labStage);
        mapPlane.position.set(c.x, c.y, -3);
        mapPlane.scale.set(c.sx, c.sy, 1);
      }
      applyCamera();

      function onResize() {
        if (!container || !renderer) return;
        applyCamera();
        renderer.setSize(container.clientWidth, container.clientHeight);
      }
      window.addEventListener("resize", onResize);

      // ---- click-to-select + drag-to-move ----
      let dragging = false;
      const raycaster = new THREE.Raycaster();
      const ndc = new THREE.Vector2();
      // drag = direct x/y placement on the flat picture: the pointer ray
      // (orthographic — perfectly linear, no perspective skew, so the
      // mapping can't drift) is intersected with the figures' z=0 plane
      // and the figure follows the hit 1:1 (grab offset preserved so it
      // doesn't snap). Every visible point of the picture is reachable.
      const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
      const dragOffset = new THREE.Vector3();
      const dragHit = new THREE.Vector3();

      function pickAt(clientX: number, clientY: number): string | null {
        // raycasting reads matrixWorld, which is normally refreshed by
        // renderer.render() each frame — but rAF can be throttled to a halt
        // in background tabs, leaving every matrixWorld stale (or never
        // computed at all) and every pick silently missing. Refresh
        // explicitly so picking never depends on a frame having rendered.
        scene.updateMatrixWorld(true);
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        const targets = [...entities.values()].map((e) => e.pivot);
        const hits = raycaster.intersectObjects(targets, true);
        if (!hits.length) return null;
        let p = hits[0]!.object;
        while (p) {
          for (const e of entities.values()) if (e.pivot === p) return e.key;
          p = p.parent;
        }
        return null;
      }
      function pointerRay(clientX: number, clientY: number) {
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        camera.updateMatrixWorld();
        raycaster.setFromCamera(ndc, camera);
      }
      const onPointerDown = (ev: PointerEvent) => {
        const hit = pickAt(ev.clientX, ev.clientY);
        if (!hit) return;
        ev.stopImmediatePropagation();
        ev.preventDefault();
        selectEntity(hit);
        const e = entities.get(hit)!;
        pointerRay(ev.clientX, ev.clientY);
        if (raycaster.ray.intersectPlane(dragPlane, dragHit)) {
          // remember where ON the figure it was grabbed so it follows
          // without snapping its origin to the cursor
          dragOffset.copy(e.pivot.position).sub(dragHit);
          dragging = true;
        }
      };
      const onPointerMove = (ev: PointerEvent) => {
        if (!dragging || !selection) return;
        const e = entities.get(selection);
        if (!e) return;
        pointerRay(ev.clientX, ev.clientY);
        if (!raycaster.ray.intersectPlane(dragPlane, dragHit)) return;
        // x clamps to the picture's width; y clamps to the GROUND BAND
        // (groundBottom..groundTop) — a figure can't be placed above the
        // horizon / into the sky. z is owned by applyDepth (draw order).
        e.pivot.position.x = THREE.MathUtils.clamp(dragHit.x + dragOffset.x, -mapHalf.x, mapHalf.x);
        e.pivot.position.y = THREE.MathUtils.clamp(dragHit.y + dragOffset.y, ground.groundBottom, ground.groundTop);
        applyDepth(e); // shrink toward groundTop, grow toward groundBottom
      };
      const onPointerUp = () => { if (dragging) { dragging = false; scheduleSave(); } };
      renderer.domElement.addEventListener("pointerdown", onPointerDown, { capture: true });
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);

      function rotateSelected(deg: number) {
        if (!selection) return;
        const e = entities.get(selection); if (!e) return;
        e.pivot.rotation.y += THREE.MathUtils.degToRad(deg); // spins the MODEL around its own axis, never the camera
        scheduleSave();
      }
      function scaleSelected(factor: number) {
        if (!selection) return;
        const e = entities.get(selection); if (!e) return;
        e.scaleMult = THREE.MathUtils.clamp(e.scaleMult * factor, 0.4, 6);
        applyDepth(e); // manual size composes with the depth factor
        scheduleSave();
      }
      // the developer's "Center / reset when something drifts": put the
      // selected figure back on its slot's default spot, default size,
      // default facing
      function centerSelected() {
        if (!selection) return;
        const e = entities.get(selection); if (!e) return;
        const { x, y } = defaultPos(e.kind, e.index);
        e.pivot.position.set(x, y, 0);
        e.pivot.rotation.set(0, 0, 0);
        e.scaleMult = 1;
        applyDepth(e);
      }
      function setRowSelected(row: RowSide) {
        if (!selection) return;
        const e = entities.get(selection); if (!e) return;
        e.row = row;
        scheduleSave();
      }

      // ---- HEIGHT MATCHING helpers (shared by "🎯 Match all to selected") ----
      // Which VIEW an idle sheet resolved to at load time (loadIntoSlot's own
      // `want`/`pick` logic, re-derived here rather than stored on Entity —
      // it's a pure function of (kind, catalogId), so re-deriving it can
      // never drift from what actually got loaded).
      function idleViewFor(kind: SlotKind, catalogId: string): ViewName | null {
        const directional = isDirectional(catalogId);
        const want: ViewName = directional ? (kind === "hero" ? "ne" : "se") : (kind === "hero" ? "back" : "front");
        const vs = viewsOf(catalogId, "idle");
        return (vs.includes(want) ? want : vs[0]) as ViewName | null;
      }
      // The figure's REAL content height (world units) at pivot.scale = 1 —
      // scaleMult and depth factored OUT, so this is a pure per-character/per-
      // view constant. For a "hasSheet" figure this is the ALPHA bbox height,
      // not the frame size: `e.content.geometry` was built as
      // `PlaneGeometry(metrics.planeW, metrics.planeH)` (see loadIntoSlot →
      // planeMetrics), and charFracOf() is exactly the alpha-bbox-height-
      // as-a-fraction-of-frame-height the sprite pipeline measures and bakes
      // at pack time — so `geometry.height × charFrac` is the real standing
      // silhouette height, never the padded frame. A GLB/plain-2D figure has
      // no alpha-bbox concept for a real mesh; its own geometry bbox (Three's
      // Box3, in the content's own local space — unscaled by the pivot) is
      // the closest generic equivalent, and is what those two branches
      // already normalize toward 1.8 at load time.
      function measuredHeightAtUnitScale(e: Entity): number {
        if (e.anim) {
          const view = idleViewFor(e.kind, e.catalogId);
          const cf = charFracOf(e.catalogId, view) || 1;
          const geomH = e.content?.geometry?.parameters?.height ?? TARGET_HEIGHT_WORLD;
          return geomH * cf;
        }
        const box = new THREE.Box3().setFromObject(e.content);
        const h = box.max.y - box.min.y;
        return h > 0 ? h : TARGET_HEIGHT_WORLD;
      }
      // world-space vertical extent -> on-screen pixels, via the SAME camera
      // the scene actually renders with (Vector3.project, not a hand-derived
      // ortho formula) — used only for the verification readout below.
      function screenHeightPx(e: Entity, worldH: number): number {
        const toY = (wy: number) => {
          const v = new THREE.Vector3(e.pivot.position.x, wy, e.pivot.position.z);
          v.project(camera);
          return (1 - (v.y * 0.5 + 0.5)) * renderer.domElement.clientHeight;
        };
        return Math.abs(toY(e.pivot.position.y + worldH) - toY(e.pivot.position.y));
      }
      function heightRow(e: Entity) {
        const contentH = measuredHeightAtUnitScale(e);
        const depth = depthScaleAt(e.pivot.position.y) || 1;
        const worldH = contentH * e.scaleMult * depth;
        return { row: e.row, worldH, px: screenHeightPx(e, worldH) };
      }
      // read-only dump — verification uses this, it never mutates anything
      function heightReport() {
        const out: Record<string, { catalogId: string; row: RowSide; y: number; scaleMult: number; worldH: number; px: number }> = {};
        for (const [k, e] of entities.entries()) {
          const r = heightRow(e);
          out[k] = { catalogId: e.catalogId, row: e.row, y: e.pivot.position.y, scaleMult: e.scaleMult, worldH: r.worldH, px: r.px };
        }
        return out;
      }
      // ---- MATCH TO SELECTED ("🎯 Match all to selected") ----
      // The only height button now — an earlier "Unify Height" (a fixed
      // TARGET_HEIGHT_WORLD target, no selection needed) sat alongside this
      // one doing almost the same thing under a different name, which read
      // as buggy on repeated use (press one, expect the other's behaviour).
      // Removed outright; this function's own semantics (reference = the
      // SELECTED figure's real on-screen height) are unchanged. matchBackup
      // itself is declared earlier in this file, right before loadIntoSlot
      // — see that declaration's own comment for why (a temporal-dead-zone
      // hazard, not style).
      function matchToSelected() {
        // computed unconditionally — a revert's own "before" is simply the
        // state right before THIS click (the matched state), which is what
        // makes the status message format identical whether this call
        // applies or reverts
        const before: Record<string, ReturnType<typeof heightRow>> = {};
        for (const [k, e] of entities.entries()) before[k] = heightRow(e);

        if (matchBackup) {
          // REVERT
          for (const [k, sm] of Object.entries(matchBackup)) {
            const e = entities.get(k); if (!e) continue;
            e.scaleMult = sm;
            applyDepth(e);
          }
          matchBackup = null;
          scheduleSave();
          const after: Record<string, ReturnType<typeof heightRow>> = {};
          for (const [k, e] of entities.entries()) after[k] = heightRow(e);
          return { applied: false, before, after, error: null as string | null };
        }
        if (!selection || !entities.has(selection)) {
          return { applied: false, before: null, after: null, error: "Select a figure first — its own size becomes the target for everyone else." };
        }
        const anchor = entities.get(selection)!;

        // The anchor's OWN real height, at its OWN row — this is the
        // reference, never a constant. ROW_SCALE still applies on top of
        // it: whichever row the anchor stands in gets exactly its height;
        // the OTHER row is scaled relative to that. If the anchor is FRONT,
        // back = anchorH × ROW_SCALE (shrunk). If the anchor is BACK, its
        // own height is ALREADY row_scale-shrunk — naively multiplying it
        // again would double-
        // shrink front, so front = anchorH ÷ ROW_SCALE instead (de-shrinks
        // back's own height back up to what an equivalent front-row figure
        // of the same size would measure).
        const anchorH = heightRow(anchor).worldH;
        const frontTarget = anchor.row === "back" ? anchorH / ROW_SCALE : anchorH;
        const backTarget = anchor.row === "back" ? anchorH : anchorH * ROW_SCALE;

        const backup: Record<string, number> = {};
        for (const [k, e] of entities.entries()) {
          backup[k] = e.scaleMult; // recorded even for the anchor — a no-op revert for it, keeps the map uniform
          if (k === selection) continue; // the anchor never changes — it IS the reference
          const contentH = measuredHeightAtUnitScale(e);
          const target = e.row === "back" ? backTarget : frontTarget;
          const depth = depthScaleAt(e.pivot.position.y) || 1;
          e.scaleMult = THREE.MathUtils.clamp(target / (contentH * depth), 0.4, 6);
          applyDepth(e);
        }
        matchBackup = backup;
        scheduleSave();

        const after: Record<string, ReturnType<typeof heightRow>> = {};
        for (const [k, e] of entities.entries()) after[k] = heightRow(e);
        return { applied: true, before, after, error: null };
      }

      let lastNow = 0;
      function animate(now?: number) {
        raf = requestAnimationFrame(animate);
        const dt = now && lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
        if (now) lastNow = now;
        // advance any LIVE 2D animation (idle loops; a played-once anim reverts
        // to idle + swaps the map back) — same logic as Test Official
        for (const e of entities.values()) {
          const A = e.anim; if (!A) continue;
          if (A.fade > 0) {   // dissolve the previous animation out
            A.fade = Math.max(0, A.fade - dt);
            A.ghost.material.opacity = A.fade / CROSSFADE_S;
            if (A.fade === 0) A.ghost.visible = false;
          }
          const spf = 1 / effectiveFps(A.sheets[A.name]?.fps, A.fps); A.t += dt; let g = 0;
          while (A.t >= spf && g++ < 8) {
            A.t -= spf;
            const cur = A.sheets[A.name]!;
            // one shared ping-pong stepper (heroAnims.stepFrame) — with yoyo on,
            // a loop rewinds instead of snapping back to frame 0, and a one-shot
            // only reports `done` after its backward leg
            const st = stepFrame(A.frame, A.dir, cur.frameCount, yoyoFor(e.catalogId, A.name), A.name === "idle");
            A.frame = st.frame; A.dir = st.dir;
            if (st.done) {
              // one-shot finished → dissolve back into idle
              const from = cur, to = A.sheets.idle!;
              if (CROSSFADE_S > 0 && from !== to) {
                A.ghost.material.map = from.tex; A.ghost.material.needsUpdate = true;
                A.ghost.material.opacity = 1; A.ghost.visible = true; A.fade = CROSSFADE_S;
              }
              A.name = "idle"; A.frame = 0; A.dir = 1;
              e.content.material.map = to.tex; e.content.material.needsUpdate = true;
            }
            const s = A.sheets[A.name]!;
            const o = frameOffset(A.frame, s.cols, s.rows);
            s.tex.offset.set(o.x, o.y);
          }
        }
        applyCamera();
        if (selection) {
          const e = entities.get(selection);
          if (e) {
            // the ring sits at the feet, just in front of its figure's own
            // depth layer, and scales with the figure (smaller when farther)
            const f = e.scaleMult * depthScaleAt(e.pivot.position.y);
            selRing.position.set(e.pivot.position.x, e.pivot.position.y, e.pivot.position.z + 0.03);
            selRing.scale.set(f, f * 0.35, 1);
          }
        }
        renderer.render(scene, camera);
      }
      animate();

      // ---- Render 2D: hide every entity but the target one, reframe the
      // SAME shared camera on just its position, render a transparent
      // square frame, then restore everything ----
      async function renderEntityToPNG(target: Entity): Promise<Blob | null> {
        const prevVis = [...entities.values()].map((e) => [e, e.pivot.visible] as const);
        for (const [e] of prevVis) e.pivot.visible = false;
        target.pivot.visible = true;
        // hide the map picture + selection ring + ALL shadows too, so the
        // export really is JUST the figure on transparency
        const prevMap = mapPlane.visible; mapPlane.visible = false;
        const prevRing = selRing.visible; selRing.visible = false;
        const prevShadows = [...entities.values()].map((e) => [e, e.shadow?.visible] as const);
        for (const e of entities.values()) if (e.shadow) e.shadow.visible = false;
        // export at the figure's NEUTRAL size (manual Size only, no painted-
        // perspective depth factor) — the sprite gets scaled in-game itself,
        // so where it happened to stand while exporting must not matter
        target.pivot.scale.setScalar(target.scaleMult);
        const prevW = renderer.domElement.width / renderer.getPixelRatio();
        const prevH = renderer.domElement.height / renderer.getPixelRatio();
        renderer.setPixelRatio(1);
        renderer.setSize(EXPORT_SIZE, EXPORT_SIZE, false);
        // square ortho frustum centred on the figure, sized to its current
        // scale — every roster member exports with identical framing
        const half = RENDER_HALF * target.scaleMult;
        camera.left = -half; camera.right = half;
        camera.top = half; camera.bottom = -half;
        camera.position.set(target.pivot.position.x, target.pivot.position.y + RENDER_Y_OFF * target.scaleMult, 10);
        camera.updateProjectionMatrix();
        renderer.setClearColor(0x000000, 0);
        renderer.render(scene, camera);
        const blob = await new Promise<Blob | null>((res) => renderer.domElement.toBlob(res, "image/png"));
        for (const [e, vis] of prevVis) e.pivot.visible = vis;
        for (const [e, vis] of prevShadows) if (e.shadow) e.shadow.visible = vis ?? true;
        applyDepth(target); // restore the live depth-scaled size
        mapPlane.visible = prevMap;
        selRing.visible = prevRing;
        renderer.setClearColor(0x06070c, 1); // restore the live view's clear color
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(prevW, prevH, false);
        applyCamera(); // restore the live zoom/pan frustum
        return blob;
      }
      function downloadBlob(blob: Blob, filename: string) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }

      (window as any).__spritelab = {
        scene, camera, renderer,
        // 4th arg (transform) was silently dropped here before this fix —
        // addToRoster()'s own restore-prior-position-for-the-same-id logic
        // (see its `transform` computation) was computed and then discarded,
        // so a re-add always fell back to defaultPos()/defaultSpot() even
        // when a matching saved transform existed for that exact slot+id.
        loadIntoSlot: (kind: SlotKind, index: number, entry: CatalogEntry, transform?: SlotTransform) => loadIntoSlot(kind, index, entry, transform),
        removeSlot: (kind: SlotKind, index: number) => removeSlotEntity(kind, index),
        setCamera: (patch: Partial<CamConfig>) => { Object.assign(cam, patch); applyCamera(); },
        setGround: (patch: Partial<GroundConfig>) => {
          Object.assign(ground, patch);
          // re-clamp everyone into the (possibly narrower) band + rescale
          for (const e of entities.values()) {
            e.pivot.position.y = THREE.MathUtils.clamp(e.pivot.position.y, ground.groundBottom, ground.groundTop);
          }
          applyDepthAll();
        },
        setLocation: async (bg: string) => {
          const tex = await textureLoader.loadAsync(bg);
          tex.colorSpace = THREE.SRGBColorSpace;
          mapMat.map = tex;
          mapMat.needsUpdate = true;
          fitMapToTexture(tex);
          coverMap(); // a map of another aspect covers differently
          applyDepthAll(); // re-nudge every shadow to THIS bg's own light offset
        },
        setShadow: (patch: Partial<ShadowConfig>) => {
          Object.assign(shadow, patch);
          shadowMat.opacity = shadow.opacity;
          applyDepthAll(); // size uses shadow.size
        },
        // read the LIVE transforms out of the scene for persistence
        snapshot: () => {
          const t = (k: string) => {
            const e = entities.get(k);
            if (!e) return null;
            return {
              id: e.catalogId,
              // the one rounding a save goes through (spriteLabPublish.ts roundTransform)
              ...roundTransform({ x: e.pivot.position.x, y: e.pivot.position.y, scaleMult: e.scaleMult, rotDeg: THREE.MathUtils.radToDeg(e.pivot.rotation.y) }),
              // Same mechanism as x/y/scaleMult/rotDeg above: `row` lives on the
              // live Entity (set by setRowSelected(), the "Row: Back/Front"
              // button) and is read straight off it here, so a manual override
              // now survives snapshot()/saveLayoutNow() -> the persisted layout
              // -> the load path (which already reads `transform?.row` — see
              // where Entity's own row is restored) exactly like position does.
              // Unlike `level` (enemyLevels[] + a manual overlay in
              // saveLayoutNow()), `row` needs no separate array: it already has
              // a live-3D source of truth, this was the only missing read.
              row: e.row,
            };
          };
          return {
            heroes: [0, 1, 2, 3].map((i) => t(`hero${i}`)),
            enemies: [0, 1, 2, 3].map((i) => t(`enemy${i}`)),
          };
        },
        rotateSelected: (deg: number) => rotateSelected(deg),
        scaleSelected: (factor: number) => scaleSelected(factor),
        centerSelected: () => centerSelected(),
        setRowSelected: (row: RowSide) => setRowSelected(row),
        matchToSelected: () => matchToSelected(),
        /**
         * Line up round an anchor (labFormation.ts lineUpAround, round 3):
         * the SELECTED figure stays exactly where it is and its side stands
         * round it, `gapPct` of the map's width apart; with nothing selected,
         * each side round its middle-most figure. Kept on the map and on the
         * ground band, as a drag is. Only x and y move: size, rotation and
         * row are the developer's and are left exactly as they are. Depth (z
         * and the depth-derived scale) follows from the new y through the same
         * applyDepth() a drag uses, so a lined-up figure is indistinguishable
         * from a hand-placed one - what gets published is plain SlotTransforms.
         */
        lineUp: (tiltDeg: number, gapPct: number) => {
          const out: Record<string, { from: [number, number]; to: [number, number] }> = {};
          const picked = selection ? entities.get(selection) ?? null : null;
          const gap = gapPctToWorld(gapPct, mapHalf.x / mapHalf.y);
          const bounds = { minX: -mapHalf.x, maxX: mapHalf.x, minY: ground.groundBottom, maxY: ground.groundTop };
          for (const kind of ["hero", "enemy"] as const) {
            if (picked && picked.kind !== kind) continue; // a pick lines up its own side only
            const list = [...entities.values()].filter((e) => e.kind === kind).sort((a, b) => a.index - b.index);
            if (!list.length) continue;
            const points = list.map((e) => ({ x: e.pivot.position.x, y: e.pivot.position.y }));
            const anchor = picked ? list.indexOf(picked) : middleMost(points);
            const spots = lineUpAround(points, anchor, gap, tiltDeg, bounds);
            list.forEach((e, i) => {
              const spot = spots[i]!;
              const from: [number, number] = [+e.pivot.position.x.toFixed(3), +e.pivot.position.y.toFixed(3)];
              e.pivot.position.x = spot.x;
              e.pivot.position.y = spot.y;
              applyDepth(e); // z + depth scale, exactly as a drag would
              out[`${kind}${e.index}`] = { from, to: [+spot.x.toFixed(3), +spot.y.toFixed(3)] };
            });
          }
          return out;
        },
        heightReport: () => heightReport(),
        removeSelected: () => { if (selection) { const e = entities.get(selection)!; removeSlotEntity(e.kind, e.index); } },
        entityCount: () => entities.size,
        selection: () => selection,
        renderSelected: async () => {
          if (!selection) { renderStatus = "Select a figure first"; return; }
          const e = entities.get(selection)!;
          renderBusy = true; renderStatus = "Rendering…";
          const blob = await renderEntityToPNG(e);
          if (blob) downloadBlob(blob, `${e.kind}-${e.catalogId}.png`);
          renderBusy = false; renderStatus = blob ? `Saved ${e.catalogId}.png` : "Render failed";
        },
        renderAllFilled: async () => {
          renderBusy = true;
          const list = [...entities.values()];
          for (const e of list) {
            renderStatus = `Rendering ${e.catalogId}…`;
            // eslint-disable-next-line no-await-in-loop
            const blob = await renderEntityToPNG(e);
            if (blob) downloadBlob(blob, `${e.kind}-${e.catalogId}.png`);
            // eslint-disable-next-line no-await-in-loop
            await new Promise((r) => setTimeout(r, 250));
          }
          renderBusy = false;
          renderStatus = `Rendered ${list.length} figure(s) with the current camera config`;
        },
        // render every filled figure to a data URL (no download) — used by the
        // in-app "Save render (all)" flow; keyed by the figure's catalog id
        renderAllToDataURLs: async (): Promise<Record<string, string>> => {
          // keyed by SLOT ("hero0".."enemy3"), NOT catalog id — so duplicate
          // figures (two ghosts, two menfis) each get their OWN render and can
          // be rotated/posed independently; the old catalog-id keying made
          // duplicates share one sprite (last render wins)
          const out: Record<string, string> = {};
          for (const e of entities.values()) {
            // eslint-disable-next-line no-await-in-loop
            const blob = await renderEntityToPNG(e);
            if (!blob) continue;
            // eslint-disable-next-line no-await-in-loop
            out[e.key] = await new Promise<string>((res) => {
              const fr = new FileReader();
              fr.onload = () => res(fr.result as string);
              fr.readAsDataURL(blob);
            });
          }
          return out;
        },
      };

      cleanupListeners = () => {
        window.removeEventListener("resize", onResize);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
      };
    })().catch((e) => {
      console.error("[spritelab] viewer setup failed", e);
      loadError = e instanceof Error ? e.message : String(e);
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      try { cleanupListeners?.(); } catch { /* noop */ }
      try { renderer?.dispose(); } catch { /* noop */ }
      try { if (renderer?.domElement?.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement); } catch { /* noop */ }
      delete (window as any).__spritelab;
    };
  });

  function api() { return (window as any).__spritelab; }

  async function addToRoster(kind: SlotKind, entry: CatalogEntry) {
    const arr = kind === "hero" ? heroSlots : enemySlots;
    const idx = arr.findIndex((v) => v === null);
    if (idx === -1) return; // roster full
    arr[idx] = entry.id;
    // a hero inherits this slot's saved GLOBAL transform (character-agnostic,
    // regardless of which hero was there before); an enemy inherits this
    // location's slot transform only if it's the same monster
    const store = readStore();
    const heroT = store.heroes[idx] ?? undefined;
    const enemyT = store.locations[sceneKey]?.enemies[idx];
    const transform = kind === "hero" ? heroT : (enemyT && enemyT.id === entry.id ? enemyT : undefined);
    if (kind === "enemy") enemyLevels[idx] = transform?.level ?? DEFAULT_ENEMY_LEVEL;
    await api()?.loadIntoSlot(kind, idx, entry, transform ?? undefined);
    saveLayoutNow(); // entity is loaded now → the snapshot is complete
  }
  /**
   * Put this part's REAL wave on the stage: the monsters a battle at this
   * location fields in it, in their order, at their level (realWave). The
   * enemy slots are cleared first; the heroes stay.
   */
  async function loadRealWave() {
    const a = api();
    if (!a || !realWave.exists) return;
    for (let i = 0; i < 4; i++) a.removeSlot("enemy", i);
    enemySlots = [null, null, null, null];
    enemyLevels = [DEFAULT_ENEMY_LEVEL, DEFAULT_ENEMY_LEVEL, DEFAULT_ENEMY_LEVEL, DEFAULT_ENEMY_LEVEL];
    const store = readStore();
    for (const [i, e] of realWave.enemies.slice(0, 4).entries()) {
      const entry = catalogOf("enemy", e.heroId);
      if (!entry) continue;
      enemySlots[i] = e.heroId;
      enemyLevels[i] = e.level;
      // the slot keeps its saved spot when the same monster stood there
      const prev = store.locations[sceneKey]?.enemies[i];
      await a.loadIntoSlot("enemy", i, entry, prev && prev.id === e.heroId ? prev : undefined);
    }
    saveLayoutNow();
  }
  function removeFromRoster(kind: SlotKind, idx: number) {
    const arr = kind === "hero" ? heroSlots : enemySlots;
    arr[idx] = null;
    api()?.removeSlot(kind, idx);
    scheduleSave();
  }

  // ---- PVP opponent roster. No layout save (see pvpSlots) and no live
  // loadIntoSlot (the Test scene has none) — the scene is rebuilt instead,
  // which is what officialReloadKey does.
  function addPvpOpponent(entry: CatalogEntry) {
    const idx = pvpSlots.findIndex((v) => v === null);
    if (idx === -1) return;
    pvpSlots[idx] = entry.id;
    officialReloadKey++;
  }
  function removePvpOpponent(idx: number) {
    pvpSlots[idx] = null;
    officialReloadKey++;
  }
  /** Copy your own line-up to the opposing side — the fastest way to see the
   *  back-vs-front confrontation, since both sides then field the same art. */
  function mirrorPvpTeam() {
    for (let i = 0; i < pvpSlots.length; i++) pvpSlots[i] = heroSlots[i] ?? null;
    officialReloadKey++;
  }
  function clearPvpTeam() {
    for (let i = 0; i < pvpSlots.length; i++) pvpSlots[i] = null;
    officialReloadKey++;
  }
  /** Entering PVP with nothing on the far side would just show your own team
   *  alone, so a first open mirrors your line-up — the point of the tab is to
   *  SEE the confrontation immediately. Only when it's genuinely empty, so a
   *  hand-picked opposing team is never overwritten on a re-entry. */
  function openPvp() {
    if (mode !== "pvp" && pvpSlots.every((v) => !v)) mirrorPvpTeam();
    mode = "pvp";
  }
  function onCamInput() { api()?.setCamera({ ...cam }); scheduleSave(); }
  function resetCam() { cam = { ...DEFAULT_CAM }; onCamInput(); }
  function onGroundInput() { api()?.setGround({ ...ground }); scheduleSave(); }
  function resetGround() { ground = { ...DEFAULT_GROUND }; onGroundInput(); }
  function onShadowInput() { api()?.setShadow({ ...shadow }); scheduleSave(); }
  // reset ONLY the selected figure (its own spot/size/angle) — a no-op when
  // nothing is selected, so it never touches the whole scene
  function resetSelected() { api()?.centerSelected(); scheduleSave(); }
  // load the CURRENT sceneKey's saved layout (enemies + bg + cam/ground/shadow)
  // into the live viewer; heroes stay (global). Called after a dungeon/location/
  // part switch.
  async function loadScene() {
    const store = readStore();
    const loc = store.locations[sceneKey];
    ground = { ...DEFAULT_GROUND, ...(loc?.ground ?? {}) };
    cam = { ...DEFAULT_CAM, ...(loc?.cam ?? {}) };
    shadow = { ...DEFAULT_SHADOW, ...(loc?.shadow ?? {}) };
    sceneBg = loc?.bg ?? DEFAULT_BG;
    const a = api();
    if (a) {
      a.setGround({ ...ground });
      a.setCamera({ ...cam });
      a.setShadow({ ...shadow });
      // rebuild the ENEMY roster for this scene — heroes stay (they're global)
      for (let i = 0; i < 4; i++) a.removeSlot("enemy", i);
      enemySlots = [null, null, null, null];
      enemyLevels = [DEFAULT_ENEMY_LEVEL, DEFAULT_ENEMY_LEVEL, DEFAULT_ENEMY_LEVEL, DEFAULT_ENEMY_LEVEL];
      const enemies = loc?.enemies ?? [null, null, null, null];
      for (let i = 0; i < 4; i++) {
        const e = enemies[i];
        if (e) {
          const entry = catalogOf("enemy", e.id);
          if (entry) {
            enemySlots[i] = e.id;
            enemyLevels[i] = e.level ?? DEFAULT_ENEMY_LEVEL;
            await a.loadIntoSlot("enemy", i, entry, e);
          }
        }
      }
      await a.setLocation(sceneBg);
      saveLayoutNow(false); // record we're now on this scene (enemies loaded) - loading is not an edit
    }
  }
  /**
   * LOAD PUBLISHED (2026-11-11): the scene the server holds at this location - what the player
   * fights on - into the lab: its heroes (the lab's one hero layout), its enemies with their
   * levels, its camera, ground, shadow and map, exactly as published. It is the new baseline, not
   * an edit, so a Make live straight after it has nothing to publish and the published scene stays
   * byte for byte as it is (spriteLabPublish.test.ts). This location's unpublished edits are
   * dropped, after a question; nothing is moved or resized.
   */
  let loadingPublished = $state(false);
  let pubNote = $state("");
  async function loadPublished() {
    const pub = liveScenes[sceneKey] as Parameters<typeof layoutFromPublished>[0] | undefined;
    if (!pub || typeof pub !== "object" || loadingPublished) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveLayoutNow(); }
    const unpublished = readUnpublished();
    const elsewhere = Object.entries(unpublished).filter(([k, u]) => k !== sceneKey && u.heroes.length).map(([k]) => k);
    if (!nothingUnpublished(unpublished[sceneKey]) || elsewhere.length) {
      const lines = [`Load the published scene at "${sceneKey}" into the lab?`];
      if (!nothingUnpublished(unpublished[sceneKey])) lines.push(`Your unpublished edits here are dropped.`);
      if (elsewhere.length) lines.push(`The lab has one hero layout: hero edits not yet published at ${elsewhere.join(", ")} would then publish these heroes there.`);
      if (!window.confirm(lines.join("\n\n"))) return;
    }
    loadingPublished = true;
    try {
      const p = layoutFromPublished(pub);
      const missing: string[] = [];
      const known = <T extends { id: string }>(kind: SlotKind, f: T | null): T | null => {
        if (f && !catalogOf(kind, f.id)) { missing.push(f.id); return null; }
        return f;
      };
      const store = readStore();
      store.heroes = p.heroes.map((f) => known("hero", f));
      store.locations[sceneKey] = {
        enemies: p.loc.enemies.map((f) => known("enemy", f)),
        cam: { ...DEFAULT_CAM, ...(p.loc.cam as Partial<CamConfig>) },
        ground: { ...DEFAULT_GROUND, ...(p.loc.ground as Partial<GroundConfig>) },
        shadow: { ...DEFAULT_SHADOW, ...(p.loc.shadow as Partial<ShadowConfig>) },
        bg: p.loc.bg ?? DEFAULT_BG,
      };
      writeStore(store);
      delete unpublished[sceneKey];
      writeUnpublished(unpublished);
      // the heroes into the live viewer (loadScene below brings the location: enemies, setup, map)
      const a = api();
      if (a) {
        for (let i = 0; i < heroSlots.length; i++) {
          a.removeSlot("hero", i);
          heroSlots[i] = null;
          const f = store.heroes[i];
          const entry = f ? catalogOf("hero", f.id) : undefined;
          if (f && entry) { heroSlots[i] = f.id; await a.loadIntoSlot("hero", i, entry, f); }
        }
      }
      await loadScene();
      pubNote = missing.length
        ? `Loaded the published scene at ${sceneKey} - but the lab's catalog has no ${missing.join(", ")}, left empty here.`
        : `Loaded the published scene at ${sceneKey}: what the player fights on. Nothing to publish until you change something.`;
      setTimeout(() => (pubNote = ""), 8000);
    } finally {
      loadingPublished = false;
    }
  }
  // dungeon/location/part change → persist current, switch key, load target
  function switchScene(next: { dungeonId?: string; locationNo?: number; partNo?: number }) {
    // a save still in scheduleSave()'s debounce belongs to THIS scene: now, not
    // 250 ms later under the next scene's key
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    saveLayoutNow();
    if (next.dungeonId !== undefined && next.dungeonId !== dungeonId) { dungeonId = next.dungeonId; locationNo = 1; partNo = 1; }
    if (next.locationNo !== undefined) locationNo = next.locationNo;
    if (next.partNo !== undefined) partNo = next.partNo;
    loadScene();
  }
  // developer changes THIS scene's background (map picker or a custom path)
  async function onPickBg(url: string) {
    if (!url) return;
    sceneBg = url;
    const a = api();
    if (a) await a.setLocation(url);
    saveLayoutNow();
    if (mode === "official") officialReloadKey++;
  }
  async function copyConfig() {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ camera: cam, ground, shadow, scene: sceneKey, bg: sceneBg, heroSlots, enemySlots }, null, 2));
      copiedNote = "Copied!";
      setTimeout(() => (copiedNote = ""), 1500);
    } catch { /* clipboard may be unavailable */ }
  }
  function rotateSel(deg: number) { api()?.rotateSelected(deg); }
  function scaleSel(factor: number) { api()?.scaleSelected(factor); }
  function toggleRow() {
    if (!selectedRow) return; // nothing selected
    const next = selectedRow === "back" ? "front" : "back";
    api()?.setRowSelected?.(next);
    selectedRow = next;
  }
  function toggleMatchToSelected() {
    const result = api()?.matchToSelected?.();
    if (!result) return;
    if (result.error) {
      matchStatus = result.error;
      return; // nothing selected — no mutation happened, don't touch matchUnified
    }
    matchUnified = result.applied;
    const rows = Object.entries(result.after).map(([k, r]: [string, any]) => {
      const b = result.before[k];
      return `${k}: ${b.px.toFixed(1)}px → ${r.px.toFixed(1)}px (${r.row})`;
    });
    matchStatus = (result.applied ? "Matched — " : "Reverted — ") + rows.join(" · ");
  }
  function doLineUp() {
    const moved = api()?.lineUp?.(lineUpTilt, lineUpGapPct);
    if (!moved) return;
    const keys = Object.keys(moved);
    if (!keys.length) { lineUpStatus = "Nothing loaded to line up"; return; }
    // The same debounced save a drag goes through — the result is plain
    // SlotTransforms from here on, and publishes like anything placed by hand.
    scheduleSave();
    const heroes = keys.filter((k) => k.startsWith("hero")).length;
    const enemies = keys.length - heroes;
    lineUpStatus = `Lined up ${heroes} hero${heroes === 1 ? "" : "es"} / ${enemies} ${enemies === 1 ? "enemy" : "enemies"} at ${lineUpTilt}°`;
    setTimeout(() => (lineUpStatus = ""), 8000);
  }
  function removeSelected() {
    const a = api(); if (!a) return;
    const sel = a.selection();
    if (!sel) return;
    const kind: SlotKind = sel.startsWith("hero") ? "hero" : "enemy";
    const idx = Number(sel.replace(/\D/g, ""));
    removeFromRoster(kind, idx);
  }
  function renderSelected() { api()?.renderSelected(); }
  function renderAllFilled() { api()?.renderAllFilled(); }

  // ---- in-app "Save render (all)": render every filled figure to data URLs
  // and store them as a new version (auto-activated) — no download, Test
  // Official uses it immediately ----
  async function renderAndSaveAll() {
    const a = api(); if (!a) return;
    const filled = [...heroSlots, ...enemySlots].filter(Boolean).length;
    if (!filled) { renderStatus = "Add some figures first"; return; }
    renderBusy = true; renderStatus = "Rendering + saving…";
    const sprites: Record<string, string> = await a.renderAllToDataURLs();
    const count = Object.keys(sprites).length;
    if (!count) { renderBusy = false; renderStatus = "Nothing rendered"; return; }
    const store = readRenders();
    const n = store.versions.length + 1;
    const id = `v${n}-${Math.floor(performance.now())}`;
    const version: RenderVersion = { id, label: `v${n} · ${count} sprites`, sprites };
    store.versions = [version, ...store.versions].slice(0, MAX_RENDER_VERSIONS);
    store.activeId = id;
    writeRenders(store);
    renderVersions = store.versions;
    activeRenderId = store.activeId;
    // Render All also PUBLISHES the official scene for this location: background
    // + camera + ground + enemy positions + hero SPOTS (angle/size). Heroes are
    // NOT baked as characters — the player brings their own; only the slot
    // transform is saved, so the real hero stands where it was placed. The
    // renders saved just above stay LOCAL (Test Official reads them); the
    // published scene carries no art at all.
    const published = await makeLive();
    renderBusy = false;
    const where = `Loc ${locationNo} · Part ${partNo}`;
    const head = published.ok
      ? (published.verified
          ? `Saved ${version.label} + PUBLISHED ${where} (server confirmed)`
          : `Saved ${version.label} — sent ${where} but could not read it back`)
      : published.reason === "cancelled"
        ? `Saved ${version.label} — NOT published (cancelled)`
        : published.reason === "unchanged"
          ? `Saved ${version.label} — nothing changed to publish at ${where}`
          : `Saved ${version.label} — NOT published: ${published.text}`;
    // "server confirmed" answers "did it save", not "will the fight use it".
    // Those came apart often enough to be worth two separate sentences.
    renderStatus = published.ok && published.warnings.length > 0
      ? `${head}\n⚠ ${published.warnings.join("\n⚠ ")}`
      : head;
  }
  function useVersion(id: string) {
    activeRenderId = id;
    const store = readRenders();
    store.activeId = id;
    writeRenders(store);
    if (mode === "official") officialReloadKey++; // re-render with this version
  }
  function clearActiveVersion() {
    activeRenderId = null;
    const store = readRenders();
    store.activeId = null;
    writeRenders(store);
    if (mode === "official") officialReloadKey++;
  }
  function deleteVersion(id: string) {
    const store = readRenders();
    store.versions = store.versions.filter((v) => v.id !== id);
    if (store.activeId === id) store.activeId = null;
    writeRenders(store);
    renderVersions = store.versions;
    activeRenderId = store.activeId;
    if (mode === "official") officialReloadKey++;
  }

  // ---- MAKE LIVE: publish the CURRENT location's tuned scene (bg + camera/
  // ground/shadow + per-slot transforms — geometry, no art) as the OFFICIAL
  // scene for that dungeon stage. The real battle (same browser) reads it for
  // the matching stage and renders the same flat-map + positioned figures.
  // Positions are authoritative; the real combatants plug their own art in.
  // Reads transforms from the saved layout store (the same source Test Official
  // renders from), so it works whether or not the viewer is currently mounted. ----
  let liveNote = $state("");
/**
   * What a publish ATTEMPT came back as. The caller has to be able to tell
   * "the server has it" from "the server refused" from "you cancelled", because
   * for a long time it could not: the server call ended in `.catch(() => {})`
   * and the status line said "published" either way. The developer lost a whole
   * authoring session to that — the scene was never on the server and nothing
   * ever said so.
   */
  type PublishResult =
    | { ok: true; verified: boolean; warnings: string[] }
    | { ok: false; reason: "cancelled" }
    | { ok: false; reason: "unchanged" }
    | { ok: false; reason: "error"; text: string };

  async function makeLive(): Promise<PublishResult> {
    // An edit still inside scheduleSave()'s debounce is part of this publish.
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveLayoutNow(); }
    // ONLY WHAT CHANGED HERE (round 4, the developer: "what I publish as
    // official is official ... Make live must not overwrite anything I did
    // not publish in that step"). This browser's layout is not what is
    // published: one hero layout serves every location, and Try Spells'
    // Layout or another browser may have moved things since. So Make live
    // sends the slots and setup parts changed at this location since its last
    // publish (spriteLabPublish.ts), and the server applies them onto the
    // scene it holds (src/game/official-scene-patch.ts). A key with nothing
    // published yet gets the whole location - there is nothing to overwrite.
    // What the server holds is read right now, never the local cache.
    let existing: { heroes?: unknown[]; enemies?: unknown[] } | undefined;
    let checked = false;
    try {
      const fresh = await gameApi.officialScenes();
      existing = fresh[sceneKey] as typeof existing;
      checked = true;
    } catch {
      console.warn(`[SpriteLab] could not read the published scene at "${sceneKey}" - publishing only what changed here`);
    }
    const store = readStore();
    const locLayout = store.locations[sceneKey];
    const label = `${activeDungeon.label} · Loc ${locationNo} (${locName(locationNo)}) · Part ${partNo}`;
    // GEOMETRY ONLY - no art travels with a published scene (see
    // OfficialFigure's own comment for the measurements and the 413 this
    // fixes); the renders stay in this browser for Test Official.
    const layout = {
      heroes: heroSlots.map((id, i) => (id ? { ...(store.heroes[i] ?? defaultSpot("hero", i)), id } : null)),
      loc: {
        enemies: enemySlots.map((id, i) => (id ? { ...(locLayout?.enemies[i] ?? defaultSpot("enemy", i)), id } : null)),
        ground: { ...ground }, cam: { ...cam }, shadow: { ...shadow }, bg: sceneBg,
      },
    };
    const patch = publishPatch(layout, readUnpublished()[sceneKey], checked && !existing);
    if (isEmptyPatch(patch)) {
      liveNote = `Nothing to publish at ${sceneKey}: nothing changed here since its last publish.`;
      setTimeout(() => (liveNote = ""), 6000);
      return { ok: false, reason: "unchanged" };
    }
    const what = describePatch(patch);
    if (existing) {
      const ok = window.confirm(`Publish to "${sceneKey}" what changed here: ${what}?\n\nEverything else in the published scene stays as it is.`);
      if (!ok) {
        liveNote = "Not published (cancelled) - nothing changed on the server.";
        setTimeout(() => (liveNote = ""), 6000);
        return { ok: false, reason: "cancelled" };
      }
    }

    // THE SERVER IS WHAT MAKES A SCENE REAL. The failure is reported, never
    // swallowed, and success is not claimed until a fresh GET has the scene
    // the server answered with.
    let res: { scene: Record<string, unknown> };
    try {
      res = await gameApi.patchOfficialScene(sceneKey, patch);
    } catch (e) {
      const err = e as { status?: number; message?: string };
      const text = `${err.status ? `HTTP ${err.status} — ` : ""}${err.message ?? String(e)}`;
      liveNote = `NOT published to the server: ${text}. Nothing changed - the edits here stay, to publish again.`;
      setTimeout(() => (liveNote = ""), 12000);
      return { ok: false, reason: "error", text };
    }
    // the cache from the server's answer, never from this browser's copy
    publishOfficialScene(sceneKey, res.scene as unknown as OfficialScene);
    const unpublished = readUnpublished();
    delete unpublished[sceneKey];
    writeUnpublished(unpublished);
    const who = `${label} · ${what}`;
    // What the BATTLE will do with the scene now published, decided by the
    // server's own rule - a figure the game does not know is dropped from the
    // fight, a region no dungeon routes to is never read at all.
    const enemies = (Array.isArray(res.scene.enemies) ? res.scene.enemies : []) as OfficialFigure[];
    const warnings = sceneRosterWarnings(sceneKey, enemies, DEFAULT_CONFIG, HERO_CATALOG.map((e) => e.id));
    let verified = false;
    try {
      const fresh = await gameApi.officialScenes();
      const back = fresh[sceneKey] as { savedAt?: unknown } | undefined;
      verified = !!back && back.savedAt === res.scene.savedAt;
      liveScenes = fresh;
    } catch {
      // The POST was accepted; a failed read-back is not a failed publish, so
      // this says "unverified" rather than claiming either way.
      verified = false;
    }
    const head = verified
      ? `Live on the server (read back OK): ${who}`
      : `Sent, but could NOT read it back from the server — check before relying on it: ${who}`;
    liveNote = warnings.length > 0 ? `${head}\n⚠ ${warnings.join("\n⚠ ")}` : head;
    // A warning is the whole point of the message, so it gets time to be read.
    setTimeout(() => (liveNote = ""), warnings.length > 0 ? 20000 : verified ? 6000 : 12000);
    return { ok: true, verified, warnings };
  }

  // ---- EXPORT TO CONFIG — a completely separate feature from makeLive()
  // above. makeLive() publishes a VISUAL scene (bg/cam/positions — a "skin");
  // this generates COPYABLE TEXT in the real DungeonDef shape (enemies/stages
  // — the actual combat roster). Writes NOTHING to config.ts or anywhere else
  // — the developer copies the output by hand. Enemy side only; heroes are the
  // player's own roster and are never part of a dungeon def.
  //
  // Covers every PART of the current dungeonId+locationNo, not just the one
  // currently open in the viewer — each part's own LocationLayout is already
  // saved independently in localStorage (readStore().locations[sceneKey]), so
  // this reads part 1..activeDungeon.parts directly off the store rather than
  // requiring the developer to switch parts and export once per wave.
  let exportedConfig = $state("");
  let exportCopiedNote = $state("");
  function exportEnemyConfig() {
    // flush the CURRENTLY-open part first — a very recent drag/level edit can
    // still be sitting inside scheduleSave()'s 250ms debounce otherwise
    saveLayoutNow();
    const store = readStore();
    type WaveEntry = { heroId: string; level: number };
    const rawWaves: WaveEntry[][] = [];
    const missingIds = new Set<string>();
    for (let p = 1; p <= activeDungeon.parts; p++) {
      const enemies = store.locations[`${dungeonId}-${locationNo}-${p}`]?.enemies ?? [];
      const wave: WaveEntry[] = [];
      for (const e of enemies) { // slot order preserved — nulls (empty slots) skipped
        if (!e) continue;
        if (!KNOWN_HERO_TEMPLATE_IDS.has(e.id)) missingIds.add(e.id);
        wave.push({ heroId: e.id, level: e.level ?? DEFAULT_ENEMY_LEVEL });
      }
      rawWaves.push(wave);
    }
    const wave1 = rawWaves[0] ?? [];
    // stages[] only ever holds real waves (a truly empty wave is meaningless
    // in the engine — spawnNextWave with 0 enemies is a no-op) — so an empty
    // PART is skipped, not exported as `[]`. Track which parts got skipped so
    // that's disclosed in the output rather than silently reindexing waves.
    const skippedParts: number[] = [];
    const laterWaves: WaveEntry[][] = [];
    for (let i = 1; i < rawWaves.length; i++) {
      if (rawWaves[i]!.length > 0) laterWaves.push(rawWaves[i]!);
      else skippedParts.push(i + 1);
    }

    if (wave1.length === 0 && laterWaves.length === 0) {
      exportedConfig = "// No enemies placed anywhere in this location — add some in the enemy roster, then export.";
      return;
    }

    const fmtWave = (w: WaveEntry[]) =>
      `[${w.map((e) => `{ heroId: "${e.heroId}", level: ${e.level} }`).join(", ")}]`;
    const lines: string[] = [];
    for (const id of missingIds) {
      lines.push(`// WARNING: "${id}" has no HeroTemplate in config.ts — this will crash buildEnemyTeam`);
    }
    if (wave1.length === 0) {
      lines.push(`// Note: Part 1 (wave 1 / "enemies:") is empty — a real dungeon needs it populated.`);
    }
    if (skippedParts.length > 0) {
      lines.push(`// Note: Part ${skippedParts.join(", ")} had no enemies — skipped (stages[] only includes waves with at least one enemy).`);
    }
    lines.push(`enemies: ${fmtWave(wave1)},`);
    if (laterWaves.length > 0) {
      lines.push(`stages: [`);
      for (const w of laterWaves) lines.push(`  ${fmtWave(w)},`);
      lines.push(`],`);
    }
    exportedConfig = lines.join("\n");
  }
  async function copyExportedConfig() {
    try {
      await navigator.clipboard.writeText(exportedConfig);
      exportCopiedNote = "Copied!";
      setTimeout(() => (exportCopiedNote = ""), 1500);
    } catch { /* clipboard denied — the textarea below is still selectable/copyable by hand */ }
  }

  // ---- TEST OFFICIAL — the SAME Three.js scene as the Viewer (same ortho
  // camera, same full-res map, same saved positions/sizes/depth), but each
  // figure is its flat 2D rendered sprite instead of the 3D GLB. Because it
  // reuses the Viewer's exact projection, positions/sizes/map/framing match
  // 1:1 — the only difference is 3D-model vs 2D-sprite, which is the whole
  // "is 2D good enough" question. (The old Phaser version had its own rigid
  // 2-row layout + a stretched low-res bg → nothing matched.) ----
  let officialContainer = $state<HTMLDivElement | null>(null);

  async function imageExists(src: string): Promise<boolean> {
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => res(true);
      img.onerror = () => res(false);
      img.src = src;
    });
  }
  // exported render first, else the catalog's OWN art (enemies are already
  // 2D — always resolves), else a hero's known 2D fallback, else nothing
  // (shown as missing, never a broken image)
  async function resolveSpriteSrc(kind: SlotKind, entry: CatalogEntry, slotKey?: string): Promise<string | null> {
    // an in-app saved render (the ACTIVE version) wins — no file copy needed.
    // Prefer the per-SLOT render (so duplicate figures keep independent poses/
    // angles), then the old per-catalog-id render (back-compat), then folder art.
    const v = activeVersion();
    if (v && slotKey && v.sprites[slotKey]) return v.sprites[slotKey]!;
    if (v && v.sprites[entry.id]) return v.sprites[entry.id]!;
    const exported = `/sprites2d/${entry.id}.png`;
    if (await imageExists(exported)) return exported;
    if (entry.kind === "plane" && entry.file) return entry.file;
    const fallbackId = HERO_2D_FALLBACK[entry.id];
    return fallbackId ? characterOf(fallbackId) : null;
  }

  $effect(() => {
    if (mode !== "official" && mode !== "live" && mode !== "pvp") return;
    // captured synchronously — reads after an `await` below aren't tracked,
    // and the far side's source must match the mode this run started in
    const isPvp = mode === "pvp";
    officialReloadKey; // tracked read → activating a saved version remounts the scene
    const container = officialContainer;
    if (!container) return;
    let disposed = false;
    let raf = 0;
    let renderer: any = null;
    let cleanup: (() => void) | null = null;

    (async () => {
      const probe = document.createElement("canvas");
      const gl = probe.getContext("webgl2") || probe.getContext("webgl");
      if (!gl) { webglOk = false; return; }
      (gl as WebGLRenderingContext).getExtension?.("WEBGL_lose_context")?.loseContext();

      const THREE = await import("three");
      if (disposed || !container) return;

      // --- identical scene skeleton to the Viewer ---
      const scene = new THREE.Scene();
      const textureLoader = new THREE.TextureLoader();
      const bgTex = await textureLoader.loadAsync(sceneBg).catch(() => textureLoader.loadAsync(DEFAULT_BG));
      if (disposed || !container) return;
      bgTex.colorSpace = THREE.SRGBColorSpace;

      const VIEW_H = 10;
      const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(container.clientWidth, container.clientHeight);
      renderer.setClearColor(0x06070c, 1);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);

      // full-res map plane (native aspect, ortho-cropped — same as the Viewer;
      // NOT stretched to the canvas like the old Phaser bg)
      const mapAspect = bgTex.image ? bgTex.image.width / bgTex.image.height : 16 / 9;
      const mapW = VIEW_H * mapAspect;
      const mapHalf = { x: mapW / 2, y: VIEW_H / 2 };
      const mapMat = new THREE.MeshBasicMaterial({ map: bgTex });
      const mapPlane = new THREE.Mesh(new THREE.PlaneGeometry(mapW, VIEW_H), mapMat);
      mapPlane.position.set(0, 0, -3);
      scene.add(mapPlane);
      void mapHalf;

      const depthT = (y: number) => { const s = ground.groundTop - ground.groundBottom; return s !== 0 ? THREE.MathUtils.clamp((y - ground.groundBottom) / s, 0, 1) : 0; };
      const depthScaleAt = (y: number) => THREE.MathUtils.lerp(ground.scaleNear, ground.scaleFar, depthT(y));

      // shadow blob (same as the Viewer)
      const shC = document.createElement("canvas"); shC.width = shC.height = 128;
      const sx = shC.getContext("2d")!;
      const grad = sx.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0, "rgba(0,0,0,0.85)"); grad.addColorStop(0.55, "rgba(0,0,0,0.45)"); grad.addColorStop(1, "rgba(0,0,0,0)");
      sx.fillStyle = grad; sx.fillRect(0, 0, 128, 128);
      const shTex = new THREE.CanvasTexture(shC); shTex.colorSpace = THREE.SRGBColorSpace;
      const shMat = new THREE.MeshBasicMaterial({ map: shTex, transparent: true, opacity: shadow.opacity, depthWrite: false, depthTest: false });
      const shGeo = new THREE.PlaneGeometry(1, 1);

      // soft round particle texture (white → transparent) — tinted per element
      const pC = document.createElement("canvas"); pC.width = pC.height = 64;
      const pctx = pC.getContext("2d")!;
      const pg = pctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      pg.addColorStop(0, "rgba(255,255,255,1)"); pg.addColorStop(0.4, "rgba(255,255,255,0.6)"); pg.addColorStop(1, "rgba(255,255,255,0)");
      pctx.fillStyle = pg; pctx.fillRect(0, 0, 64, 64);
      const partTex = new THREE.CanvasTexture(pC); partTex.colorSpace = THREE.SRGBColorSpace;

      // ---- castElementAura(element) → a particle aura that follows a figure's
      // feet. Generic so other elements slot in later; only "fire" for now
      // (water/wind → add a branch). Returns null for elements without an aura. ----
      type Aura = { obj: any; update: (dt: number, fx: number, fy: number, fz: number) => void; dispose: () => void };
      function castElementAura(element: string | undefined): Aura | null {
        if (element !== "fire") return null;
        const cfg = FIRE_AURA;
        const group = new THREE.Group();
        scene.add(group);
        type P = { sprite: any; life: number; max: number; vx: number; x0: number; y0: number };
        const parts: P[] = [];
        for (let i = 0; i < cfg.count; i++) {
          const mat = new THREE.SpriteMaterial({ map: partTex, color: cfg.tint, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
          const sp = new THREE.Sprite(mat);
          sp.scale.setScalar(cfg.size);
          group.add(sp);
          parts.push({ sprite: sp, life: Math.random(), max: 0.8 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.1, x0: 0, y0: 0 });
        }
        function respawn(p: P, fx: number, fy: number) {
          p.life = 0; p.max = 0.8 + Math.random() * 0.6;
          p.x0 = fx + (Math.random() - 0.5) * cfg.spreadX;
          p.y0 = fy + Math.random() * cfg.bandY;
          p.vx = (Math.random() - 0.5) * 0.12;
        }
        return {
          obj: group,
          update(dt, fx, fy, fz) {
            for (const p of parts) {
              p.life += dt / p.max;
              if (p.life >= 1) respawn(p, fx, fy);
              const t = p.life; // 0..1
              p.sprite.position.set(p.x0 + p.vx * t + (fx - p.x0) * 0, p.y0 + t * cfg.riseHeight, fz + 0.02);
              // fade in fast, out slow; smaller as it rises
              const a = Math.sin(Math.min(1, t) * Math.PI) * cfg.alpha;
              p.sprite.material.opacity = a;
              p.sprite.scale.setScalar(cfg.size * (1 - t * 0.4));
            }
          },
          dispose() {
            for (const p of parts) p.sprite.material.dispose();
            scene.remove(group);
          },
        };
      }

      // per-figure spritesheet animation state (heroAnims chars only)
      // fps is PER SHEET: a thinned animation (every Nth frame kept) plays at a
      // proportionally lower rate so its real-time speed is unchanged
      type Sheet = { tex: any; frameCount: number; cols: number; rows: number; fps: number };
      // `pending` releases the spell's projectile when playback REACHES a frame
      // (the cast's release pose near the end) — not on a wall-clock timer, so
      // it stays in sync however fast/slow the animation actually plays.
      // `dir` is the yoyo playback direction (+1 forward / −1 rewinding).
      // `held` = a non-looping take (dead) that finished and is FROZEN on its
      // last frame instead of snapping back to idle.
      // `dirSheets`/`curDir` exist ONLY for a directional (4-way) character
      // (Flena) — `sheets` still holds exactly what startAnim()/
      // stepOneFrame() read every frame (one Sheet per AnimName), it's just a
      // REFERENCE into `dirSheets[curDir]` for a directional figure instead
      // of its own independent map — see setFigureDirection(). A non-
      // directional figure never sets either field, so nothing downstream
      // needs to know the difference.
      // (Dir4 now comes from ./approachEngine — same union, one home.)
      // yawSheets[dir][anim][tag] — ALL 5 render-yaw variants of a RANGED
      // attacker's spell (Flena, see SheetSpec.yawVariants/heroAnims.ts),
      // one full set PER DIRECTION (each direction's own render has its own
      // 5 tagged files). `sheets`/`dirSheets` keep holding exactly the ONE
      // currently-selected tag per anim (startAnim()/stepOneFrame() never
      // learn tags exist at all) — doInteractiveAttack() looks the resolved
      // tag up here and swaps it into dirSheets[dir][anim] before firing, the
      // SAME "swap what sheets already points at, don't touch the readers"
      // pattern setFigureDirection() already uses for direction itself.
      type AnimState = { name: AnimName; t: number; frame: number; dir: number; held: boolean; fps: number; sheets: Partial<Record<AnimName, Sheet>>; fade: number; ghost: any; flash: any; pending: { atFrame: number; fn: () => void } | null; dirSheets?: Partial<Record<Dir4, Partial<Record<AnimName, Sheet>>>>; curDir?: Dir4; yawSheets?: Partial<Record<Dir4, Partial<Record<AnimName, Partial<Record<string, Sheet>>>>>>; view?: ViewName | null };
      // `flashT`/`recoilT` are the masking timers (see MASK) — seconds remaining.
      type Fig = { id: string; kind: SlotKind; pivot: any; mesh: any; baseX: number; baseScale: number; phase: number; phase2: number; aura: Aura | null; anim?: AnimState; flashT: number; recoilT: number; shadow: any };
      const figs: Fig[] = [];

      /**
       * THE ELEMENTAL AURA — the streaks, the same ones the Variants tab and
       * the battle draw.
       *
       * This scene is a THIRD renderer: Test, Test Live and PVP Test all run
       * off this one effect, which builds its own Three.js scene and is
       * neither VariantBrowser's nor BattleSpriteScene's. The aura was wired
       * into those two and simply never reached here, which is why it was
       * missing rather than broken.
       *
       * Three, so it goes through createAuraSet — the same door the Variants
       * tab uses. No third copy of the maths.
       */
      const streakAuras = createAuraSet();
      /**
       * A figure's standing height in PIVOT-LOCAL units, which is the same
       * number for everybody: planeMetrics normalises every character to its
       * default targetH and puts the feet on the pivot's own origin. The
       * pivot's scale then carries depth and the developer's own size knob, and
       * the aura, being a child, follows both for free.
       */
      const AURA_BODY_H = 1.8;
      /** id -> its two aura quads, for the clip-follow and the death fade. */
      const auraQuadsOf = new Map<any, any[]>();
      /**
       * The baked aura shape sheets, one texture per URL however many figures
       * read it. Shared safely because the FRAME is a uniform here and not the
       * texture's own offset — two figures on one sheet at two frames do not
       * fight over it the way they would if this followed the sprite's habit.
       */
      const auraShapeTexCache = new Map<string, Promise<any>>();
      function auraShapeTexture(url: string): Promise<any> {
        const hit = auraShapeTexCache.get(url);
        if (hit) return hit;
        const p = textureLoader.loadAsync(url).then((t: any) => {
          t.colorSpace = THREE.NoColorSpace;   // a shape, not a colour
          t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
          t.magFilter = t.minFilter = THREE.LinearFilter;
          t.generateMipmaps = false;
          return t;
        });
        auraShapeTexCache.set(url, p);
        return p;
      }
      /** Nothing but a counter: two figures of the SAME character still need
       *  their own materials, because the shape frame lives in the uniforms. */
      let auraFigureSeq = 0;
      function attachStreakAura(pivot: any, char: string, fig?: any, metrics?: any, spec?: any) {
        const a = auraFor(char);
        if (!a) return;
        // Keyed on the ART id, and it MATTERS here in a way it does not in the
        // Variants tab: this scene stands different characters side by side, so
        // two of them on one element would otherwise share a material — and
        // the body profile lives in that material's uniforms.
        const art = artIdOf(char);
        // The frame's own padded box, in the same pivot-local units the figure
        // stands in. The pad is in packed-sheet px and the plane is the frame,
        // so one ratio converts. Every sheet of a character shares its crop
        // box, which is why this is computed once per figure and not per clip.
        // ONE scale converts heroAnims' packed-sheet pixels into this pivot's
        // units, because planeH IS the frame's height in them. The box itself
        // — how much of the frame the aura needs and where the figure sits in
        // it — is auraShapeFit's, shared with the battle and the Variants tab.
        const fit0 = fig?.anim && metrics && spec
          ? auraShapeFit(sheetKey(art, "idle", fig.anim.view ?? null), art, fig.anim.view ?? null)
          : null;
        const k0 = metrics && spec ? metrics.planeH / spec.frameHeight : 1;
        // No box means no baked shape, and no baked shape now means no aura
        // at all rather than a differently-shaped one — see auraQuad's setSheet.
        if (!fit0) return;
        const box = { w: fit0.w * k0, h: fit0.h * k0, cx: fit0.cx * k0, cy: fit0.cy * k0 };
        for (const q of streakAuras.quadsFor({
          element: a.element, bodyH: AURA_BODY_H, x: 0, footY: 0, z: 0,
          aspect: bodyAspectOf(art) ?? undefined,
          box,
          figureKey: `f${auraFigureSeq++}`,
        })) {
          // Layered with renderOrder rather than z, which is this scene's own
          // convention — the crossfade ghost (1) and the hit flash (2) already
          // sort that way. Behind the sprite (0) and in front of everything.
          q.renderOrder = q.position.z > 0 ? 3 : -1;
          q.position.z = 0;
          pivot.add(q);
          if (fig) (auraQuadsOf.get(fig) ?? auraQuadsOf.set(fig, []).get(fig))!.push(q);
        }
      }

      /**
       * Point a figure's aura at the clip it is now playing, and take it away
       * while that clip is `dead`.
       *
       * THE SHAPE. A corpse is not a stance, and the sheet knows its own
       * silhouette — its box and its baked field both move here.
       *
       * THE DEATH. The battle fades the aura out with the body and this scene
       * did not, which is why `dead` measured worst exactly where the developer
       * looks at it. Nothing glows on a corpse in either place now.
       */
      function auraFollowClip(f: Fig) {
        const quads = auraQuadsOf.get(f);
        if (!quads || !f.anim) return;
        // Hiding on `dead` is a POLICY and the shape below is STATE, so the
        // state is brought up to date either way and only the policy returns
        // early. The other order left a corpse's quads holding the shape of
        // whatever it was doing when it died — invisible, so harmless in the
        // scene, and a lie to anything that looks at them.
        for (const q of quads) q.visible = f.anim.name !== "dead";
        // auraFor, not ELEMENT_BY_ID: that map is this scene's own and does
        // not carry the heroes — reading it here returned undefined for every
        // one of them and the clip-follow gave up before it did anything.
        // The same function that decided this figure HAS an aura knows which
        // element it is in.
        const el = auraFor(f.id)?.element;
        if (!el) return;
        const art = artIdOf(f.id);
        const key = sheetKey(art, f.anim.name, f.anim.view ?? null);
        // Awaited rather than assumed present: the sheet is fetched once and
        // shared, so this is a resolved promise every time after the first.
        const baked = auraShapeForSheet(key);
        const fit = auraShapeFit(key, art, f.anim.view ?? null);
        const spec = specOf(art, f.anim.name);
        const metrics = spec ? planeMetrics(art, f.anim.view ?? null, spec, AURA_BODY_H) : null;
        if (!baked || !fit || !metrics || !spec) { streakAuras.setSheet(quads, null); return; }
        const k = metrics.planeH / spec.frameHeight;
        auraShapeTexture(baked.url).then((tex) => {
          if (disposed || auraQuadsOf.get(f) !== quads) return;
          const rect = auraFrameRect(f);
          if (!rect) return;
          streakAuras.setSheet(quads, {
            box: { w: fit.w * k, h: fit.h * k, cx: fit.cx * k, cy: fit.cy * k },
            bodyH: AURA_BODY_H, aspect: bodyAspectOf(art) ?? undefined, tex, rect,
          });
        }).catch(() => {
          // A shape sheet that will not load is a figure with no aura, not one
          // with a different aura. There is nothing else to draw.
          streakAuras.setSheet(quads, null);
        });
      }

      /** This figure's current frame, as its cell in the shape sheet. */
      function auraFrameRect(f: Fig): [number, number, number, number] | null {
        const A = f.anim!;
        const sh = A.sheets[A.name]!;
        const art = artIdOf(f.id);
        const fit = auraShapeFit(sheetKey(art, A.name, A.view ?? null), art, A.view ?? null);
        if (!fit) return null;
        // Up, because Three flips a texture on upload — see auraShapeRectDown
        // for the battle's mirror image of this.
        return auraShapeRectUp(fit, A.frame, sh.cols, sh.rows);
      }

      /**
       * Point every standing aura at the frame its figure is showing.
       *
       * In the tick and not in the frame stepper on purpose: a figure's frame
       * is moved from three places (the stepper, the dead hold, and a scrub),
       * and an aura left on the previous frame is the one failure that would
       * look like the shape being wrong rather than late.
       */
      function syncAuraFrames() {
        for (const [f, quads] of auraQuadsOf) {
          if (!f.anim || !quads.length || !quads[0].visible) continue;
          const m = quads[0].material;
          if (!m?.uniforms?.uAlphaFieldMix?.value) continue;
          const r = auraFrameRect(f);
          if (!r) continue;
          for (const q of quads) q.material.uniforms.uAlphaFieldRect.value.set(r[0], r[1], r[2], r[3]);
        }
      }
      const missingHeroes: string[] = [];
      const missingEnemies: string[] = [];

      /**
       * Switch an animated figure to `name`, dissolving out of the current one.
       *
       * `mask` fires the pose-jump masking (see MASK) — white fill flash,
       * recoil, camera shake — RIGHT HERE, in the same call that swaps the
       * texture, so they land on the SAME rendered frame as the switch. Firing
       * them from a timer/tween that resolves later would let the jump show
       * first, which is the whole thing being hidden.
       */
      function startAnim(f: Fig, name: AnimName, mask = false) {
        const A = f.anim; if (!A) return;
        const from = A.sheets[A.name], to = A.sheets[name];
        if (!to) return;
        if (from && from !== to && CROSSFADE_S > 0) {
          A.ghost.material.map = from.tex;
          A.ghost.material.needsUpdate = true;
          A.ghost.material.opacity = 1;
          A.ghost.visible = true;        // outgoing frame fades out on top
          A.fade = CROSSFADE_S;
        }
        A.name = name; A.frame = 0; A.t = 0; A.dir = 1; A.held = false;
        A.pending = null;   // switching animation cancels an unfired release
        f.mesh.material.map = to.tex;
        f.mesh.material.needsUpdate = true;
        // AFTER the swap: the aura reads its shape off the texture that is now
        // on the material, so calling it any earlier reads the outgoing clip.
        auraFollowClip(f);

        if (!mask || maskOff) return;
        // 1) white tint-fill over the silhouette — covers the pose jump
        f.flashT = MASK.flashS;
        A.flash.material.uniforms.map.value = to.tex;
        A.flash.material.uniforms.uOpacity.value = 1;
        A.flash.visible = true;
        // 2) recoil, and 3) camera shake — both start on this same frame.
        //    `dead` gets the flash only: the death fade already carries it, and
        //    a corpse recoiling/shaking the camera reads wrong.
        if (name !== "dead") {
          f.recoilT = MASK.recoilS;
          camShakeT = MASK.camShakeS;
        }
      }

      /**
       * A figure REACTS to being struck. `lethal` = this blow kills it, so it
       * plays `dead` straight away instead of hit-then-dead (two reactions for
       * one blow reads wrong, and the hit clip would be cut off by the death
       * anyway). Always masked — that's the whole point of the transition.
       */
      function playReaction(f: Fig, lethal: boolean) {
        const A = f.anim; if (!A) return;
        if (lethal && A.sheets.dead) startAnim(f, "dead", true);
        else if (A.sheets.hit) startAnim(f, "hit", true);
      }

      /**
       * Advance ONE animation frame and handle completion. `dead` FREEZES on its
       * last frame (repeat: 0) and starts the 400 ms corpse fade; every other
       * one-shot returns to the idle loop.
       *
       * Shared by the rAF loop AND the manual `stepAnim` debug stepper on
       * purpose — they used to carry separate copies of this rule, which is
       * exactly how the two drift apart.
       */
      function stepOneFrame(f: Fig): void {
        const A = f.anim; if (!A) return;
        const cur = A.sheets[A.name]!;
        // dead never ping-pongs — it has to END on its final pose
        const st = stepFrame(A.frame, A.dir, cur.frameCount,
          A.name === "dead" ? false : yoyoFor(f.id, A.name), A.name === "idle");
        A.frame = st.frame; A.dir = st.dir;
        if (st.done) {
          if (A.name === "dead") {
            A.held = true; A.frame = cur.frameCount - 1;
            const o0 = frameOffset(A.frame, cur.cols, cur.rows);
            cur.tex.offset.set(o0.x, o0.y);
            fade.set(f, { to: 0, cur: 1, ms: MASK.deathFadeMs });
            bars.get(f)?.fadeOut(MASK.deathFadeMs);
            return;
          }
          startAnim(f, "idle");
          return;
        }
        // release the spell on the cast's own release pose
        if (A.pending && A.frame >= A.pending.atFrame) {
          const fire = A.pending.fn; A.pending = null; fire();
        }
        const s = A.sheets[A.name]!;
        const o = frameOffset(A.frame, s.cols, s.rows);
        s.tex.offset.set(o.x, o.y);
      }

      // A generous, FIXED-size click target (independent of each sprite's own
      // texture-crop padding), centered on the character — the VISIBLE mesh's
      // OWN geometry is the exact crop-box rectangle, and for a character
      // whose union crop spans very different poses (e.g. a wide sword swing)
      // that rectangle can be considerably BIGGER than the character itself,
      // mostly transparent padding — which is exactly why raycasting the
      // visible mesh read as "the hitbox is offset/wrong size": it isn't
      // small, it's shaped like whatever the busiest animation happened to
      // need. `pickFig()` (below) raycasts ONLY against this dedicated plane
      // (collected in `hitboxMeshes`) — the visible sprite/ghost/flash meshes
      // are never click targets at all — so the clickable region is always
      // this same consistent, character-centered shape, hero or enemy alike,
      // regardless of any one animation's own crop padding. It's a child of
      // the pivot, so it scales with the figure's own depth-based size like
      // everything else does.
      const HITBOX_W = 1.6, HITBOX_H = 2.3;
      const hitboxMeshes: any[] = [];
      // `y` (the figure's own resting row) — NEW, added for the chessboard
      // formation's staggered depth rows: a hitbox is a pivot CHILD, so it
      // inherits pivot.scale like the visible sprite does — meaning a
      // FARTHER row's unit (depthScaleAt(y) < 1, correctly rendered smaller)
      // used to get a proportionally SMALLER click target too, on top of
      // already being visually smaller. Before the chessboard (one flat row
      // per team) every unit shared one depth, so this never showed. Now it
      // would make the back row of each team meaningfully harder to click
      // than the front row for no gameplay reason — so the geometry is built
      // INVERSELY scaled by this figure's OWN load-time depth factor, making
      // geometry×pivot.scale ≈ HITBOX_W×HITBOX_H (constant) regardless of
      // which row it's standing in. (Doesn't try to counteract LATER
      // transient scale changes — idle breath, an approach's falloffAt — the
      // same small, expected wobble the visible sprite gets too.)
      // Hero-kind figures NEVER get a click hitbox — a player only ever
      // SELECTS a target (an enemy); a hero's own hitbox was never anything
      // but a leftover of this file's own Viewer-mode drag/reposition system
      // (a completely separate mechanism, untouched by this — see the class
      // comment at the top of this file), and pickFig() already raycasts
      // hitboxMeshes exclusively, so simply never adding one for `kind ===
      // "hero"` is the whole fix: it can't be picked, dragged-via-click-
      // target, or targeted by the interactive-attack feature, matching how
      // the REAL in-game battle screen will only ever let the player click
      // an enemy too. `kind` defaults to "enemy" so every EXISTING call site
      // (which never used to pass it) keeps its prior behaviour unchanged.
      function addHitbox(pivot: any, y = 0, kind: SlotKind = "enemy") {
        if (kind === "hero") return null;
        const depthF = depthScaleAt(y) || 1;
        const w = HITBOX_W / depthF, h = HITBOX_H / depthF;
        const hb = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
        );
        hb.position.y = h / 2; // feet at the pivot origin, same as every visible mesh
        pivot.add(hb);
        hitboxMeshes.push(hb);
        return hb;
      }

      // URL -> the ONE base Texture every Sheet for that file clones from.
      // Scoped to this scene's own closure, so it dies with the scene exactly
      // like the textures it holds (sheet textures are never disposed
      // individually — renderer.dispose() frees them all at teardown).
      //
      // WHY a cache + clone(), and not a shared Texture or a sheetUrl alias:
      // TextureLoader.loadAsync() returns a BRAND NEW Texture per call, and
      // several Sheets legitimately point at the same file (spell1/spell2 are
      // packed from one source take for witch/gargoyle/zombie/skeleton, and a
      // figure re-loaded into another slot re-fetches everything) — each of
      // those was its own GPU upload, ~30-55MB per duplicated character.
      // Handing the SAME Texture object to two Sheets is not an option: the
      // animation stepper writes tex.offset every frame, so they'd fight over
      // the current frame. clone() is the exact middle ground — three's
      // Texture.copy() shares the `source` by reference, and WebGLTextures
      // keys its real WebGLTexture off (source, getTextureCacheKey(texture))
      // with a usedTimes refcount. Every clone here sets identical wrap/
      // filter/colorSpace (the only things in that cache key — repeat/offset
      // are shader uniforms, not GL sampler state), so all clones of one URL
      // resolve to ONE upload while keeping independent frame offsets.
      const sheetTexCache = new Map<string, Promise<any>>();

      // one loader shared by loadAnimatedSprite() AND doInteractiveAttack()'s
      // own lazy yaw-tag fetch (see the MEMORY comment below) — a missing
      // sheet must never crash the scene, just warn + skip that one anim.
      async function loadSheetTexture(char: string, a: AnimName, view: ViewName | null, yawTag?: string): Promise<Sheet | null> {
        const url = sheetUrl(char, a, view, yawTag);
        let base = sheetTexCache.get(url);
        if (!base) {
          base = textureLoader.loadAsync(url).then((tex: any) => {
            // configure the BASE once — clones inherit these via copy(), which
            // is what keeps every clone's texture cache key identical.
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
            return tex;
          });
          sheetTexCache.set(url, base);
        }
        let baseTex: any;
        try {
          baseTex = await base;
        } catch {
          sheetTexCache.delete(url); // don't cache a failure — a later retry may succeed
          console.warn(`[SpriteLab] missing sheet for ${char}/${a}/${view ?? "-"}${yawTag ? "/" + yawTag : ""} — expected ${url}`);
          return null;
        }
        if (disposed) return null;
        const tex = baseTex.clone();
        // grid-aware: a sheet may be cols×rows, not one long row
        const { cols, rows, frameCount } = gridOf(char, a, view, tex.image.width);
        tex.repeat.set(1 / cols, 1 / rows);
        const o0 = frameOffset(0, cols, rows);
        tex.offset.set(o0.x, o0.y);
        return { tex, frameCount, cols, rows, fps: fpsOf(char, a, view) };
      }

      // ── ANIMATED figure: a catalog id that has heroAnims spritesheets plays
      // its real 2D animation here (idle loop; Hit All → hit → back to idle).
      // Allies use the BACK view (facing the enemies), enemies the FRONT view
      // — UNLESS the character is `directional` (Flena), which instead
      // defaults to 'ne' (hero) / 'se' (enemy) and preloads ALL 4 direction
      // sheets (their DEFAULT yaw tag only — see the MEMORY comment below) so
      // setFigureDirection() can swap facing at runtime with no texture
      // fetch; a non-default yaw tag DOES fetch lazily, on first use.
      //
      // MEMORY — why yaw-tag variants are LAZY, not eager: a yaw-having anim
      // (spell1/2/3) has 5 tagged sheets, each the SAME size as idle/hit/dead
      // — at this file's real flena resolution (7939x7704 RGBA8) that's
      // ~233MB PER TEXTURE. Eager-loading all 5 tags x 3 spells x 4 directions
      // for one directional figure was 60 of those textures alone (~14GB) —
      // combined with idle/hit/dead's own 4-view load, one flena figure
      // was pulling roughly 16GB of GPU texture memory, which is exactly the
      // kind of thing that reads as "randomly glitches/crashes" rather than a
      // clean out-of-memory error. Fixed by loading ONLY the centre/no-offset
      // sheet eagerly here (the plain, untagged file — same footprint as a
      // non-yaw anim); every actual yaw-OFFSET tag (m45/m22/p22/p45) is
      // fetched on first real use by doInteractiveAttack's own inline
      // loadSheetTexture() call — a tag a player never triggers is simply
      // never uploaded to the GPU at all.
      async function loadAnimatedSprite(kind: SlotKind, i: number, char: string, transform?: SlotTransform) {
        const directional = isDirectional(char);
        const sheets: Partial<Record<AnimName, Sheet>> = {};
        let dirSheets: Partial<Record<Dir4, Partial<Record<AnimName, Sheet>>>> | undefined;
        let yawSheets: Partial<Record<Dir4, Partial<Record<AnimName, Partial<Record<string, Sheet>>>>>> | undefined;
        const startDir: Dir4 = kind === "hero" ? "ne" : "se";
        let metrics = { planeW: 1.8, planeH: 1.8, meshY: 0.9, meshX: 0 };
        // which of the 2 real camera angles (back/front) this figure is
        // actually SHOWING — set once, from idle's own resolved pickView,
        // for a non-directional character only (directional characters use
        // dirSheets/curDir instead, a completely separate facing system).
        // This is what FLIP_INVERT_VIEW below reads: back/front are 180°-
        // opposite renders of the same take (confirmed by measuring Ryass's
        // own idle frame 0 in both), so the correct mirror direction depends
        // on which one is bound to the mesh right now — NOT on kind. A hero
        // fielded in front view (today impossible for a character with both
        // views, since pickView's own `want` always finds "back" first when
        // kind==="hero" — but not a promise the loader makes forever) would
        // need the SAME inversion a front-view enemy needs; tying this to
        // kind would silently get that case wrong.
        let usedView: ViewName | null = null;

        if (directional) {
          dirSheets = {};
          yawSheets = {};
          for (const dir of DIRECTIONS as Dir4[]) {
            const bucket: Partial<Record<AnimName, Sheet>> = {};
            // seeded with the centre ("00") entry below as each anim loads;
            // every OTHER tag is filled lazily by doInteractiveAttack on
            // first real use (its own inline loadSheetTexture() call).
            yawSheets[dir] = {};
            for (const a of animsOf(char)) {
              // the centre/no-offset sheet ALWAYS lands in the plain bucket,
              // exactly like a non-yaw anim — every reader (startAnim/
              // stepOneFrame/generic playback) sees nothing different.
              // defaultYawTag() is always null now (see its own comment in
              // heroAnims.ts — there's no separate "00"-suffixed file to ask
              // for post-repack), so this is just the untagged load every
              // other anim already does. A ranged interactive attack
              // (doInteractiveAttack) is the ONLY thing that ever needs a
              // NON-centre tag, and it fetches that lazily — see the MEMORY
              // comment above.
              const tags = yawTagsOf(char, a);
              const tag = tags ? defaultYawTag(char, a) ?? undefined : undefined; // always undefined
              const sheet = await loadSheetTexture(char, a, dir, tag);
              if (disposed) return;
              if (!sheet) continue;
              bucket[a] = sheet;
              // mirror the ALREADY-LOADED centre sheet's own reference (not a
              // second load — same Sheet object) into yawSheets too, keyed
              // under "00" — the literal string nearestYawTag() (heroAnims.ts)
              // still returns for an attack angle near a direction's own
              // centre (a camera-angle-bucket label, unrelated to yawVariants
              // membership — see defaultYawTag()'s comment). Seeding it here
              // makes THAT common case a synchronous cache hit in
              // doInteractiveAttack, uniformly with every other tag, and lets
              // it correctly SWAP BACK to the centre sheet after a prior
              // attack left dirSheets pointed at some other tag.
              if (tags) (yawSheets[dir] ??= {})[a] = { "00": sheet };
              if (a === "idle" && dir === startDir) metrics = planeMetrics(char, dir, specOf(char, a)!);
            }
            dirSheets[dir] = bucket;
          }
          Object.assign(sheets, dirSheets[startDir]);
        } else {
          const want: ViewName = kind === "hero" ? "back" : "front";
          const pickView = (a: AnimName): ViewName | null => {
            const vs = viewsOf(char, a);
            return (vs.includes(want) ? want : vs[0]) as ViewName | null;
          };
          for (const a of animsOf(char)) {
            const view = pickView(a);
            const sheet = await loadSheetTexture(char, a, view);
            if (disposed) return;
            if (!sheet) continue;
            sheets[a] = sheet;
            if (a === "idle") { metrics = planeMetrics(char, view, specOf(char, a)!); usedView = view; }
          }
        }
        if (!Object.keys(sheets).length) {
          // EVERY sheet missing → magenta placeholder plane instead of a crash
          console.warn(`[SpriteLab] no sheets loaded for ${char} — showing a placeholder`);
          const mat0 = new THREE.MeshBasicMaterial({ color: 0xff00ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide });
          const mesh0 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.8), mat0);
          mesh0.position.y = 0.9;
          const pivot0 = new THREE.Group();
          const def0 = defaultSpot(kind, i);
          const x0 = transform?.x ?? def0.x, y0 = transform?.y ?? def0.y;
          pivot0.position.set(x0, y0, 0);
          pivot0.add(mesh0);
          addHitbox(pivot0, y0, kind);
          scene.add(pivot0);
          const f0v = (transform?.scaleMult ?? 1) * depthScaleAt(y0);
          pivot0.scale.setScalar(f0v);
          pivot0.position.z = (1 - depthT(y0)) * 2;
          const sh0 = new THREE.Mesh(shGeo, shMat);
          scene.add(sh0); // tick() positions/sizes it correctly from the very next frame
          figs.push({ id: char, kind, pivot: pivot0, mesh: mesh0, baseX: x0, baseScale: f0v, phase: 0, phase2: 0, aura: null, flashT: 0, recoilT: 0, shadow: sh0 });
          return;
        }
        const start: AnimName = sheets.idle ? "idle" : (animsOf(char)[0] ?? "idle");
        const mat = new THREE.MeshBasicMaterial({ map: sheets[start]!.tex, transparent: true, side: THREE.DoubleSide });
        // An ELEMENTAL VARIANT draws its base's sheets and is told apart only
        // by colour. Same call, same maths (RAMP_GLSL) as the Viewer and the
        // battle, so a variant looks the same in all three. This scene had the
        // aura wired and not this, which is worse than having neither: a
        // correctly coloured glow around a body in the wrong colours.
        applyRampToMaterial(mat, char);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(metrics.planeW, metrics.planeH), mat);
        // feet (NOT the frame's bottom edge) land on the pivot origin
        mesh.position.y = metrics.meshY;
        // horizontal twin of meshY: put the pivot on the column the character
        // actually stands on (heroAnims.ts's HeroSheets.originX), so the lab and
        // the battle agree on where a figure is. 0 = the old frame-centre behaviour.
        mesh.position.x = metrics.meshX ?? 0;
        // ghost = the OUTGOING animation's last frame, dissolved out under the
        // incoming one. It reuses that animation's own texture (no clone): only
        // the CURRENT animation's offset is advanced, so the old one stays
        // frozen on the frame it was showing.
        // The crossfade ghost is a second draw of the SAME character, so it
        // needs the same recolour — without it every animation change flashes
        // the base's colours for the length of the fade.
        const ghostMat = new THREE.MeshBasicMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide,
        });
        applyRampToMaterial(ghostMat, char);
        const ghost = new THREE.Mesh(mesh.geometry, ghostMat);
        ghost.position.copy(mesh.position);
        ghost.visible = false;
        // ghost is drawn ON TOP and fades out, while the incoming sprite stays
        // fully opaque underneath. Deliberate: if the render loop ever stalls
        // mid-fade (backgrounded tab), the character is still fully visible —
        // fading the incoming one up instead would leave it invisible.
        ghost.renderOrder = 1;
        mesh.renderOrder = 0;
        // FLASH = Phaser's setTintFill(0xffffff) ported. A MeshBasicMaterial
        // can't do it (its `color` MULTIPLIES the texture, so white is a no-op);
        // a fill needs the texture's ALPHA with a solid colour, which is 3 lines
        // of shader. uRepeat/uOffset mirror the sheet's own grid UVs (updated
        // per frame while the flash is up, since the animation keeps advancing).
        const flashMat = new THREE.ShaderMaterial({
          uniforms: {
            map: { value: null }, uOpacity: { value: 0 },
            uColor: { value: new THREE.Color(0xffffff) },
            uRepeat: { value: new THREE.Vector2(1, 1) }, uOffset: { value: new THREE.Vector2(0, 0) },
          },
          vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
          fragmentShader:
            "uniform sampler2D map; uniform float uOpacity; uniform vec3 uColor;" +
            "uniform vec2 uRepeat; uniform vec2 uOffset; varying vec2 vUv;" +
            "void main(){ float a = texture2D(map, vUv * uRepeat + uOffset).a;" +
            "gl_FragColor = vec4(uColor, a * uOpacity); }",
          transparent: true, depthWrite: false, side: THREE.DoubleSide,
        });
        const flash = new THREE.Mesh(mesh.geometry, flashMat);
        flash.position.copy(mesh.position);
        flash.visible = false;
        flash.renderOrder = 2;   // above both the sprite and the crossfade ghost
        const pivot = new THREE.Group();
        const def = defaultSpot(kind, i);
        const x = transform?.x ?? def.x, y = transform?.y ?? def.y;
        pivot.position.set(x, y, 0);
        pivot.add(ghost);
        pivot.add(mesh);
        pivot.add(flash);
        addHitbox(pivot, y, kind);
        scene.add(pivot);
        const f = (transform?.scaleMult ?? 1) * depthScaleAt(y);
        pivot.scale.setScalar(f);
        pivot.position.z = (1 - depthT(y)) * 2;
        const sh = new THREE.Mesh(shGeo, shMat);
        const sw = 1.5 * f * shadow.size;
        sh.scale.set(sw, sw * DEPTH_SCALE, 1); // matches tick()'s own per-frame value — no first-frame flicker
        // nudged to match THIS scene's own bg light direction — see the
        // SHADOW_LIGHT_OFFSET comment near the top of this file
        {
          const lo = shadowOffsetFor(sceneBg);
          sh.position.set(x + lo.dx * f, y + 0.02 + lo.dy * f, pivot.position.z - 0.01);
        }
        scene.add(sh);
        const fig = { id: char, kind, pivot, mesh, baseX: x, baseScale: f, phase: Math.random() * Math.PI * 2, phase2: 0, aura: castElementAura(ELEMENT_BY_ID[char]), flashT: 0, recoilT: 0, shadow: sh, anim: { name: start, t: 0, frame: 0, dir: 1, held: false, fps: 30, sheets, fade: 0, ghost, flash, pending: null, dirSheets, curDir: directional ? startDir : undefined, yawSheets, view: usedView } };
        figs.push(fig);
        // After the Fig exists, because the quads are kept against it — the
        // clip-follow needs to find them from whichever animation starts next.
        attachStreakAura(pivot, char, fig, metrics, specOf(char, "idle"));
        auraFollowClip(fig);
        if (directional) refreshDirectionsInfo();
      }

      async function loadSprite(kind: SlotKind, i: number, id: string, transform?: SlotTransform) {
        // heroAnims char (e.g. aqua) → play the real 2D animation instead of a still
        if (HERO_SHEETS[id] && animsOf(id).length) { await loadAnimatedSprite(kind, i, id, transform); return; }
        const entry = catalogOf(kind, id); if (!entry) return;
        const src = await resolveSpriteSrc(kind, entry, `${kind}${i}`);
        if (!src) { (kind === "hero" ? missingHeroes : missingEnemies).push(id); return; }
        const tex = await textureLoader.loadAsync(src);
        if (disposed) return;
        tex.colorSpace = THREE.SRGBColorSpace;
        const aspect = tex.image.width / tex.image.height;
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
        // A sprite from OUR render pipeline (active saved version or /sprites2d)
        // is a padded square frame → size the plane to that frame (2×RENDER_HALF)
        // + offset by RENDER_Y_OFF so the FIGURE inside renders at 1.8 (matching
        // the Viewer's GLB). Non-render catalog/fallback art keeps the plain
        // 1.8-tall plane (its own art fills the image, no padding).
        const isRender = src.startsWith("data:") || src.startsWith("/sprites2d/");
        let mesh: any;
        if (isRender) {
          const frame = 2 * RENDER_HALF; // 2.7 world units square = the render frustum
          mesh = new THREE.Mesh(new THREE.PlaneGeometry(frame, frame), mat);
          mesh.position.y = RENDER_Y_OFF; // frustum was centered RENDER_Y_OFF above the feet
        } else {
          const h = 1.8;
          mesh = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), mat);
          mesh.position.y = h / 2; // feet at the pivot origin
        }
        const pivot = new THREE.Group();
        const def = defaultSpot(kind, i);
        const x = transform?.x ?? def.x, y = transform?.y ?? def.y;
        pivot.position.set(x, y, 0);
        pivot.add(mesh);
        addHitbox(pivot, y, kind);
        scene.add(pivot);
        const f = (transform?.scaleMult ?? 1) * depthScaleAt(y);
        pivot.scale.setScalar(f);
        pivot.position.z = (1 - depthT(y)) * 2;
        const sh = new THREE.Mesh(shGeo, shMat);
        const sw = 1.5 * f * shadow.size;
        sh.scale.set(sw, sw * DEPTH_SCALE, 1); // matches tick()'s own per-frame value — no first-frame flicker
        // nudged to match THIS scene's own bg light direction — see the
        // SHADOW_LIGHT_OFFSET comment near the top of this file
        {
          const lo = shadowOffsetFor(sceneBg);
          sh.position.set(x + lo.dx * f, y + 0.02 + lo.dy * f, pivot.position.z - 0.01);
        }
        scene.add(sh);
        const aura = castElementAura(ELEMENT_BY_ID[id]);
        figs.push({ id, kind, pivot, mesh, baseX: x, baseScale: f, phase: Math.random() * Math.PI * 2, phase2: Math.random() * Math.PI * 2, aura, flashT: 0, recoilT: 0, shadow: sh });
      }

      const store = readStore();
      for (let i = 0; i < heroSlots.length; i++) { const id = heroSlots[i]; if (id) await loadSprite("hero", i, id, store.heroes[i] ?? undefined); }
      if (isPvp) {
        // PVP: the far side is the OPPOSING TEAM's heroes. kind "enemy" is what
        // gives them the front view + the far row, so they face you exactly
        // where the monsters normally stand. No transform is passed — they take
        // the enemy row's default spots and never touch this location's saved
        // enemy layout (see the pvpSlots note above).
        for (let i = 0; i < pvpSlots.length; i++) { const id = pvpSlots[i]; if (id) await loadSprite("enemy", i, id); }
      } else {
        const locLayout = store.locations[sceneKey];
        for (let i = 0; i < enemySlots.length; i++) { const id = enemySlots[i]; if (id) await loadSprite("enemy", i, id, locLayout?.enemies[i] ?? undefined); }
      }
      if (disposed) return;

      // ── HP + ATB status bars over every unit (unitBar.ts — the AFK-Arena-style
      // port of the developer's Phaser UnitStatusBar; the lab scene is Three.js so
      // the bars are a Canvas-2D overlay projected onto each figure's head). The
      // lab has no combat data, so bars carry a demo maxHp; Hit/Heal All drive them.
      const barLayer = document.createElement("div");
      barLayer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4";
      container.appendChild(barLayer);
      const DEMO_MAX = 10000;
      const bars = new Map<Fig, UnitBar>();
      // per-figure buff/debuff model (the developer's UnitEffects), synced into
      // the bar's icon row. The lab has no combat, so Hit/Heal All demo them.
      const effects = new Map<Fig, UnitEffects>();
      // fade a figure's 3D mesh alongside its bar (death/revive). Tracked here,
      // lerped in animate() — the bar handles its own canvas fade.
      const fade = new Map<Fig, { to: number; cur: number; ms?: number }>();
      function meshMat(f: Fig): any { return f.mesh?.material; }
      for (const f of figs) {
        // fx_icons.png/.json = a framed icon atlas (the frame is baked into the
        // art) — turn off the code-drawn backplate so it doesn't double up.
        // autoAtb:0 — the bar's own cosmetic "ambient auto-fill" (default
        // 3000ms cycle, meant to give an idle demo bar SOME motion when
        // nothing else drives it) would otherwise run underneath Test Live's
        // real per-turn `setATB(u.atb/ATB_THRESHOLD)` sync and blend a fake
        // animation into the real signal — the SPD bar here must show ONLY
        // the real engine's ATB, nothing invented on top of it.
        const bar = createUnitBar({
          maxHp: DEMO_MAX, hp: DEMO_MAX, barWidth: 108,
          iconBackplate: false, iconTexture: "fx_icons", iconSize: 22, autoAtb: 0,
        });
        barLayer.appendChild(bar.el);
        // DEATH: play the figure's own `dead` animation (if it has one), then
        // fade the mesh + bar together. onEmpty fires once when HP hits 0.
        // The fade is NOT scheduled on a wall-clock timer any more — the frame
        // stepper starts it the moment `dead` genuinely lands on its last frame
        // (and holds there), so a throttled/slow tab can't fade a corpse out
        // mid-animation. A lethal hit plays `dead` straight away (see hitAll),
        // so by the time this fires the animation is usually already running.
        bar.onEmpty = () => {
          if (f.anim?.sheets.dead) {
            if (f.anim.name !== "dead") startAnim(f, "dead", true);
          } else {
            fade.set(f, { to: 0, cur: 1, ms: MASK.deathFadeMs }); bar.fadeOut(MASK.deathFadeMs);
          }
        };
        bars.set(f, bar);
        effects.set(f, new UnitEffects(DEMO_MAX).attachBar(bar));
      }
      const _headV = new THREE.Vector3();
      function positionBars() {
        const w = container!.clientWidth, h = container!.clientHeight;
        for (const [f, bar] of bars) {
          // head ≈ pivot (feet) + character height (~1.8) × its depth scale, + margin.
          // heroes sit a touch lower (the developer's ask — bar just above the head).
          const headH = (f.kind === "hero" ? 1.9 : 2.05) * f.pivot.scale.y;
          _headV.set(f.pivot.position.x, f.pivot.position.y + headH, f.pivot.position.z);
          _headV.project(camera);
          bar.setScreenPos((_headV.x * 0.5 + 0.5) * w, (-_headV.y * 0.5 + 0.5) * h);
        }
      }

      // camera shake — seconds remaining; decays to 0 (see MASK.camShakeS)
      let camShakeT = 0;
      function applyCamera() {
        const aspect = container!.clientWidth / container!.clientHeight;
        const halfH = VIEW_H / 2 / cam.zoom;
        camera.left = -halfH * aspect; camera.right = halfH * aspect;
        camera.top = halfH; camera.bottom = -halfH;
        let sx = 0, sy = 0;
        if (camShakeT > 0) {
          // amplitude decays over the shake's own life, so it settles instead
          // of stopping dead mid-swing
          const k = (camShakeT / MASK.camShakeS) * MASK.camShakeAmp;
          sx = (Math.random() * 2 - 1) * k;
          sy = (Math.random() * 2 - 1) * k;
        }
        camera.position.set(cam.panX + sx, cam.panY + sy, 10);
        camera.updateProjectionMatrix();
        // the picture covers the view, the figures stay put - the Viewer's coverMap; from the
        // camera as set, without its shake, so the picture shakes with everything else
        const c = labMapPlane(cam, mapAspect, labStage);
        mapPlane.position.set(c.x, c.y, -3);
        mapPlane.scale.set(c.sx, c.sy, 1);
      }
      applyCamera();
      const onResize = () => { if (container && renderer) { applyCamera(); renderer.setSize(container.clientWidth, container.clientHeight); } };
      window.addEventListener("resize", onResize);

      // ── WAVE VFX ────────────────────────────────────────────────────────
      // One wave per target: each computes its OWN angle + distance-scaled
      // travel time, and its end size is multiplied by the TARGET's depth
      // scale, so a wave hitting a far enemy arrives smaller than one hitting
      // a near enemy. Layers are stacked copies trailing behind the leader.
      type Shot = { mesh: any; cfg: typeof VFX[VfxKind]; ar: number; t: number; dur: number; delay: number;
                    fx: number; fy: number; tx: number; ty: number; base: number;
                    px: number; py: number; a: number; hit: boolean; target: Fig | null };
      const shots: Shot[] = [];
      const shakes = new Map<Fig, number>();
      // RANGED shot recoil (RANGED_RECOIL_PX, see its own comment above) —
      // deliberately a SEPARATE map from f.recoilT/MASK.recoilX (the generic
      // swing-start pose-jump recoil every masked attack already gets):
      // this one fires later (on arrow release, not swing start), in a
      // DIRECTION computed per-attack (away from the real target), and at a
      // different, smaller magnitude — none of which the shared MASK system
      // is set up to vary, so extending it risked the existing hit-reaction
      // recoil every OTHER figure in the scene also uses. `t` decays 1→0
      // over SHOT_RECOIL_S (same yoyo shape as MASK's own recoil); dx/dy is
      // the away-from-target unit vector, captured HERE (not read off the
      // ApproachTween at apply-time) so the kick still finishes correctly
      // even in the rare case the approach itself has already ended.
      const shotRecoil = new Map<Fig, { t: number; dx: number; dy: number }>();
      const SHOT_RECOIL_S = 0.08;
      const vfxTex: Partial<Record<VfxKind, any>> = {};
      let quad: any = null;

      /** the z a thing standing at ground-height `y` should sort at */
      const zAt = (y: number) => (1 - depthT(y)) * 2;

      async function castSpell(caster: Fig, kind: VfxKind) {
        const cfg = VFX[kind];
        const enemies = figs.filter((f) => f.kind !== caster.kind);
        if (!enemies.length) return;
        // AoE hits everyone; a single-target spell picks one
        const targets = cfg.aoe ? enemies : [enemies[Math.floor(Math.random() * enemies.length)]!];
        if (!vfxTex[kind]) {
          const t = await textureLoader.loadAsync(cfg.tex);
          if (disposed) return;
          t.colorSpace = THREE.SRGBColorSpace;
          vfxTex[kind] = t;
          quad ??= new THREE.PlaneGeometry(1, 1);
        }
        const tex = vfxTex[kind];
        const ar = (tex.image.width || 1) / (tex.image.height || 1);
        const fx = caster.pivot.position.x;
        const fy = caster.pivot.position.y + cfg.fromY * caster.baseScale;
        targets.forEach((tgt, ti) => {
          const tx = tgt.pivot.position.x;
          const ty = tgt.pivot.position.y + cfg.hitY * tgt.baseScale;
          const ang = Math.atan2((ty - fy) * (cfg.ground ? cfg.squash : 1), tx - fx);
          const dist = Math.hypot(tx - fx, ty - fy);
          // further target = longer flight (constant-ish speed, not constant time)
          const dur = cfg.travelS * Math.max(0.5, dist / cfg.refDist);
          for (let l = 0; l < cfg.layers; l++) {
            const back = cfg.layers > 1 ? l / (cfg.layers - 1) : 0;
            const mat = new THREE.MeshBasicMaterial({
              map: tex, transparent: true, opacity: 0, depthWrite: false,
              depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
              color: new THREE.Color(cfg.tint),
            });
            const m = new THREE.Mesh(quad, mat);
            // the travel angle is measured in the SQUASHED (ground) space, so a
            // wave sliding "away" lies down instead of tilting up at the camera.
            // A `spin` projectile re-rotates every frame to its heading instead.
            if (!cfg.spin) m.rotation.z = ang;
            scene.add(m);
            const ox = -Math.cos(ang) * cfg.layerBack * l;
            const oy = -Math.sin(ang) * cfg.layerBack * l - cfg.layerLift * l;
            shots.push({
              mesh: m, cfg, ar, t: 0, dur, delay: ti * cfg.staggerS + l * 0.05,
              fx: fx + ox, fy: fy + oy, tx: tx + ox * 0.4, ty: ty + oy * 0.4,
              px: fx + ox, py: fy + oy,
              base: cfg.size * (1 - back * 0.18),
              a: cfg.alpha * (1 - back * 0.25),
              hit: false,
              // only the LEAD layer deals the reaction, so it fires once per target
              target: l === 0 ? tgt : null,
            });
          }
        });
      }

      /** The struck figure's reaction. No ring/flash — the developer wants the
       *  hit read only from the character itself. */
      function spawnImpact(tgt: Fig, _tint: number) {
        shakes.set(tgt, IMPACT.shakeS);
        const b = bars.get(tgt);
        playReaction(tgt, !!b && b.getHp() <= 0);
      }

      function stepWaves(dt: number) {
        for (let i = shots.length - 1; i >= 0; i--) {
          const w = shots[i]!;
          if (w.delay > 0) { w.delay -= dt; continue; }
          w.t += dt;
          const p = Math.min(1, w.t / w.dur);
          const e = p * p; // Quad.in — accelerates into the target
          const x = w.fx + (w.tx - w.fx) * e;
          // an ARC lifts the projectile at mid-flight (sin peaks at p=0.5)
          const arcLift = (w.cfg.arc ?? 0) * Math.sin(p * Math.PI);
          const y = w.fy + (w.ty - w.fy) * e + arcLift;
          // GROUND effects are re-scaled + re-sorted from the scene's own depth
          // band EVERY frame → they genuinely shrink into the distance and slide
          // behind figures standing further back, instead of floating flat.
          const depth = w.cfg.ground ? depthScaleAt(y) : 1;
          let sx = w.base * depth, sy = w.base * depth * w.cfg.squash;
          if (w.cfg.spin) {
            // rotate to the instantaneous heading + foreshorten as it flies into
            // the distance (more vertical travel = optically shorter)
            const dx = x - w.px, dy = y - w.py;
            if (dx || dy) {
              // texture points UP by default → offset the heading by −90°
              w.mesh.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
              const len = Math.hypot(dx, dy) || 1;
              const shorten = 1 - (Math.abs(dy) / len) * (w.cfg.foreshorten ?? 0);
              sy *= shorten;
            }
          }
          w.px = x; w.py = y;
          w.mesh.position.set(x, y, w.cfg.ground ? zAt(y) - 0.03 : zAt(y) + 0.5);
          w.mesh.renderOrder = w.cfg.ground ? 10 : 55;
          w.mesh.scale.set(sx * w.ar, sy, 1);
          // fade in over the first 20%, hold, then blow out on impact
          w.mesh.material.opacity = w.a * Math.min(1, p / 0.2);
          if (p >= 1) {
            if (!w.hit) { w.hit = true; if (w.target) spawnImpact(w.target, w.cfg.tint); }
            w.mesh.material.opacity *= 1 - Math.min(1, (w.t - w.dur) / 0.28);
            w.mesh.scale.x *= 1 + (w.t - w.dur) * 1.2;
            if (w.t - w.dur >= 0.28) {
              scene.remove(w.mesh); w.mesh.material.dispose(); shots.splice(i, 1);
            }
          }
        }
      }

      // attack lunge / hit flash + subtle idle "breath" (NO bob) + element auras
      const lunge = new Map<string, number>();
      // Test Live's own "skill-used" -> real attack/spell animation cycling
      // (see runLiveBattle below). Keyed by the Fig OBJECT, not `.id` — two
      // rostered instances of the SAME character (e.g. two Flena heroes)
      // must cycle independently, not share one counter.
      const actionAnimIdx = new Map<Fig, number>();

      // ── INTERACTIVE COMBAT (INTERACTIVE_ATTACKERS only) ─────────────────
      // Click an enemy, then Attack/Spell: the attacker walks up to that
      // ACTUAL target's position (not the generic +X `lunge` nudge above)
      // and strikes it, then walks back. Only ONE character id gets this —
      // every other figure is completely untouched.
      // The tween itself is ./approachEngine's ApproachState — every geometric
      // field (floor endpoints, from/to, awayX/awayY, distFloor, facingDir,
      // angDeg, flip) comes from planAttack(); this file only adds the payload
      // it needs to carry along, in `.data`:
      //   swingAnim — which clip to play on arrival
      //   target    — the Fig being attacked (for the strike/counter)
      //   onDone    — OPTIONAL completion callback. Present ONLY for an
      //               autoplay-driven approach: `runLiveBattle` awaits it so
      //               the next battle event can't start a second approach
      //               while this one is still walking (the developer's rule:
      //               two characters must never move at once). When absent, the
      //               `returned` handler falls back to triggerCounter(), i.e.
      //               the click path's own ping-pong, byte-for-byte unchanged.
      type ApproachPayload = { swingAnim: AnimName; target: Fig; onDone?: () => void };
      type ApproachTween = ApproachState<ApproachPayload>;
      const approaches = new Map<Fig, ApproachTween>();
      // the melee "moment of impact" as a fraction through the swing clip —
      // MEASURED per-clip by actually looking at the rendered frames (was
      // one shared, untuned 0.45 guess for all 4 swings — visibly wrong:
      // a silhouette-bbox-width "peak" heuristic tried first picked frame 23
      // of "attack" as the widest frame, which turned out to be a SHIELD
      // BLOCK pose with the sword out of view, not a strike).
      //
      // Keyed PER CHARACTER, not just per animation name — a real bug fixed
      // here: this table used to be `Partial<Record<AnimName, number>>`
      // (flat, no character key), so once a SECOND melee attacker
      // (memfis) with its own "spell2"/"spell3" animations existed,
      // memfis silently inherited the Memfis prototype's own fractions —
      // computed for a COMPLETELY different rig/clip/frame-count (68-105f
      // takes vs memfis's own Phase-3-repacked 36f clips). Confirmed
      // this was genuinely wrong, not just theoretically risky: extracted
      // every frame of memfis's spell2 (36f) and viewed them — the
      // borrowed spell2 fraction (33/68=0.485) lands on frame round(36*
      // 0.485)=17, which is a SHIELD-UP DEFENSIVE/landing pose (the spin-
      // attack's sword-extended strike already happened several frames
      // earlier) — the exact same class of bug the width-peak heuristic hit
      // originally, just reintroduced via table sharing instead.
      const MELEE_STRIKE_FRAC: Record<string, Partial<Record<AnimName, number>>> = {
        // The Memfis prototype had a 4-entry block here (attack/spell1/spell2/
        // spell3, each a visually-measured strike frame) and left with its
        // catalog row. Not migrated onto memfis: those fractions were
        // measured against the prototype's OWN 68/76/68/105-frame clips —
        // memfis's are 36-frame repacked takes, so the numbers would land
        // on the wrong pose (exactly the bug the memfis block below was
        // added to fix).
        memfis: {
          // Both clips here are the Phase-3-repacked, thinned 36-frame
          // versions (see heroAnims.ts's own memfis entry) — frame
          // indices below are against THAT 36-frame sequence, never
          // the prototype's own frame counts above.
          //   spell2 (36f): a spinning leap attack — sword raises overhead
          //     0-9, extends into a wide horizontal spin-slash 11-16 (full
          //     extension, blade brightest, around frame 13), then
          //     transitions into a shield-up landing/defensive pose 17-29 —
          //     frac 13/36. (The OLD, wrong, borrowed value landed on frame
          //     17 — already past the strike, mid-shield-raise.)
          spell2: 13 / 36,
          //   spell3 (36f): an approach + overhead windup (0-19), then a
          //     wide horizontal side-slash 20-28 (peak extension, blade
          //     longest/brightest, around frame 24), settling back to a low
          //     guard 29-35 — frac 24/36.
          spell3: 24 / 36,
        },
      };
      const MELEE_STRIKE_FRAC_DEFAULT = 0.45; // any (character, swing anim) not measured above
      // ANY figure whose id is registered in INTERACTIVE_ATTACKERS (see the
      // top of this file) is ELIGIBLE to be "the" attacker. Which one is
      // actually active is a plain index into this list — advanced either
      // automatically (triggerCounter, once a full attack cycle finishes) or
      // manually (the 🔁 Next attacker button) — so several different
      // eligible characters can visibly take turns through the SAME Attack/
      // Spell buttons instead of always being whichever figure happened to
      // load first. Index is intentionally NOT tied to a specific Fig
      // object — a roster edit can shift which figure sits at a given
      // position, and that's fine for a dev-tool cycling convenience; it's
      // re-clamped by modulo every read so it can never go out of range.
      const eligibleAttackers = (): Fig[] => figs.filter((f) => f.id in INTERACTIVE_ATTACKERS);
      let activeAttackerIdx = 0;
      const findAttacker = (): Fig | undefined => {
        const list = eligibleAttackers();
        if (list.length === 0) return undefined;
        activeAttackerIdx = ((activeAttackerIdx % list.length) + list.length) % list.length;
        return list[activeAttackerIdx];
      };
      function cycleAttacker() {
        const list = eligibleAttackers();
        if (list.length === 0) return;
        activeAttackerIdx = (activeAttackerIdx + 1) % list.length;
        const next = list[activeAttackerIdx];
        // the new attacker can't fight its own side — if the currently
        // selected target now shares its kind, drop it so the developer
        // picks a fresh, valid target for whichever character is now up.
        if (interactiveTargetFig && interactiveTargetFig.kind === next.kind) interactiveTargetFig = null;
        console.log("[interactive] cycled attacker →", next.id, `(${activeAttackerIdx + 1}/${list.length})`);
        syncInteractiveUI();
      }

      let interactiveTargetFig: Fig | null = null;
      function syncInteractiveUI() {
        interactiveHasAttacker = figs.some((f) => f.id in INTERACTIVE_ATTACKERS);
        interactiveTargetLabel = interactiveTargetFig
          ? `${interactiveTargetFig.kind === "hero" ? "Hero" : "Enemy"} · ${interactiveTargetFig.id}`
          : null;
        interactiveTargetDead = !!interactiveTargetFig && !!bars.get(interactiveTargetFig)?.isDead();
        const list = eligibleAttackers();
        activeAttackerCount = list.length;
        if (list.length > 0) {
          activeAttackerIdx = ((activeAttackerIdx % list.length) + list.length) % list.length;
          const a = list[activeAttackerIdx];
          activeAttackerLabel = `${a.kind === "hero" ? "Hero" : "Enemy"} · ${a.id} (${activeAttackerIdx + 1}/${list.length})`;
        } else {
          activeAttackerLabel = null;
        }
      }
      syncInteractiveUI();

      // simple red-ring "reticle" (a generated canvas texture, same convention
      // as the shadow blob / particle texture above) marking the current target
      const ringC = document.createElement("canvas"); ringC.width = ringC.height = 128;
      const ringCtx = ringC.getContext("2d")!;
      ringCtx.strokeStyle = "rgba(255,80,80,0.95)";
      ringCtx.lineWidth = 9;
      ringCtx.beginPath(); ringCtx.arc(64, 64, 50, 0, Math.PI * 2); ringCtx.stroke();
      const ringTex = new THREE.CanvasTexture(ringC); ringTex.colorSpace = THREE.SRGBColorSpace;
      const ringMat = new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, depthTest: false });
      const targetRing = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat);
      targetRing.visible = false;
      targetRing.renderOrder = 20;
      scene.add(targetRing);

      // debug: attacker→target vector (showVectorOn) — a plain line updated
      // every tick from the CURRENT attacker/target pair, independent of
      // whether an attack is actually in progress, so it can be used to
      // preview facing/angle before clicking Attack.
      const vectorMat = new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85 });
      const vectorGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const vectorLine = new THREE.Line(vectorGeo, vectorMat);
      vectorLine.visible = false;
      vectorLine.renderOrder = 21;
      scene.add(vectorLine);

      // ── turn-order "who's on turn" arrow — a generated downward-pointing
      // triangle (same canvas-texture-as-a-billboard convention as targetRing
      // above), floating above whichever figure runLiveBattle() marks as the
      // CURRENT actor, gently bobbing. Never squashed by DEPTH_SCALE like the
      // ring/shadow — those represent something lying flat on the ground, this
      // is a floating sign meant to read the same shape at any depth.
      const turnArrowC = document.createElement("canvas"); turnArrowC.width = turnArrowC.height = 64;
      const turnArrowCtx = turnArrowC.getContext("2d")!;
      turnArrowCtx.fillStyle = "#F5D696";
      turnArrowCtx.beginPath();
      turnArrowCtx.moveTo(10, 6); turnArrowCtx.lineTo(54, 6); turnArrowCtx.lineTo(32, 56);
      turnArrowCtx.closePath(); turnArrowCtx.fill();
      const turnArrowTex = new THREE.CanvasTexture(turnArrowC); turnArrowTex.colorSpace = THREE.SRGBColorSpace;
      const turnArrowMat = new THREE.MeshBasicMaterial({ map: turnArrowTex, transparent: true, depthWrite: false, depthTest: false });
      const turnArrow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), turnArrowMat);
      turnArrow.visible = false;
      turnArrow.renderOrder = 22;
      scene.add(turnArrow);
      let turnActiveFig: Fig | null = null;
      let turnNextFig: Fig | null = null;
      // reads the SAME dim/undim target already in flight (if any) so a
      // turn-indicator update never snaps a figure's opacity, only re-aims
      // whatever eased transition `fade`'s own per-frame loop is already doing.
      function setFigDimTarget(f: Fig, to: number) {
        const existing = fade.get(f);
        fade.set(f, { to, cur: existing ? existing.cur : (meshMat(f)?.opacity ?? 1) });
      }
      // called from runLiveBattle() every time the ATB engine hands out a new
      // actor (and once more, with nulls, whenever the battle stops/ends) — the
      // ONE place that decides who's highlighted. `active`/`next` are Fig
      // OBJECTS (already resolved from the engine's own ally-N/enemy-N ids via
      // getFig), never ids, so this never has to re-derive the mapping itself.
      function applyTurnIndicators(active: Fig | null, next: Fig | null) {
        turnActiveFig = active; turnNextFig = next;
        for (const f of figs) {
          const bar = bars.get(f);
          if (!active) { bar?.setTurnState("none"); setFigDimTarget(f, 1); continue; }
          if (f === active) { bar?.setTurnState("active"); setFigDimTarget(f, 1); }
          else if (f === next) { bar?.setTurnState("next", 2); setFigDimTarget(f, 0.75); }
          else { bar?.setTurnState("none"); setFigDimTarget(f, 0.75); }
        }
      }

      // ── FLOOR-SPACE PROJECTION (see the DEPTH_SCALE comment near the top of
      // this file) — the shared math doInteractiveAttack() below uses to
      // compute a physically-consistent stop distance/direction, plus the
      // debug grid that visualizes it. ──────────────────────────────────────
      // px (screen) → world units, using the LIVE canvas height so it adapts
      // to the container actually resizing (VIEW_H world-units always span
      // the canvas height, by construction of the ortho camera below).
      function pxToWorld(px: number): number {
        const h = renderer.domElement.clientHeight || 720;
        return (px / h) * VIEW_H;
      }
      // screen (x,y) → floor (fx,fy): x is unchanged (it runs ACROSS the
      // screen, never foreshortened); fy expands the compressed screen-y back
      // into a real floor distance.
      function toFloor(x: number, y: number) { return { fx: x, fy: y / DEPTH_SCALE }; }
      // floor (fx,fy) → screen (x,y): the inverse, for placing the result back.
      function toScreen(fx: number, fy: number) { return { x: fx, y: fy * DEPTH_SCALE }; }
      // The four bindings ./approachEngine needs from this scene, bundled once.
      // zAt is this file's own painted-perspective depth band (see its comment)
      // — the engine only ever asks "what depth belongs to this screen-y?".
      const floorSpace: FloorSpace = { toFloor, toScreen, zAt, pxToWorld };
      // Shrink factor, wired to this file's own debug checkbox + slider. The
      // rule itself (absolute, keyed on PROGRESS not on a y comparison) lives
      // in approachEngine.falloffAt — see its comment for why.
      function falloffAt(e: number): number {
        return falloffFor(e, scaleFalloff, scaleFalloffOn);
      }
      // FLOOR GRID debug overlay: horizontal lines evenly spaced in FLOOR
      // distance (so they bunch together toward the back on screen, exactly
      // like a real perspective floor — per DEPTH_SCALE), vertical lines
      // unscaled (x is never foreshortened). Toggled by floorGridOn; lets the
      // developer visually confirm figures stay ON this plane while walking.
      const floorGridGroup = new THREE.Group();
      floorGridGroup.visible = false;
      floorGridGroup.renderOrder = -1; // always behind the figures/map foreground
      scene.add(floorGridGroup);
      {
        const gridMat = new THREE.LineBasicMaterial({ color: 0x39ff88, transparent: true, opacity: 0.55 });
        for (let fy = -16; fy <= 6; fy += 1) {
          const y = fy * DEPTH_SCALE;
          const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-8, y, 1.4), new THREE.Vector3(8, y, 1.4)]);
          floorGridGroup.add(new THREE.Line(geo, gridMat));
        }
        for (const x of [-6, -4.2, -1.6, 1.6, 4.2, 6]) {
          const y0 = -16 * DEPTH_SCALE, y1 = 6 * DEPTH_SCALE;
          const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y0, 1.4), new THREE.Vector3(x, y1, 1.4)]);
          floorGridGroup.add(new THREE.Line(geo, gridMat));
        }
      }
      // mirror a figure's visible layers (mesh + its ghost/flash overlays)
      // horizontally toward the target — the two baked views (back/front) are
      // all we have, so this is the substitute for rotating to face an
      // arbitrary direction. Scale.x lives on the MESH/ghost/flash objects
      // themselves (never the pivot, which is reset to a uniform positive
      // scale every frame for depth/SCALE_FALLOFF), so it survives untouched.
      function setFlip(f: Fig, on: boolean) {
        const s = on ? -1 : 1;
        f.mesh.scale.x = s;
        if (f.anim) { f.anim.ghost.scale.x = s; f.anim.flash.scale.x = s; }
      }

      // ── DIRECTIONAL FACING (Flena) ───────────────────────────────────
      // A 4-way character has a REAL rendered atlas for each of ne/nw/se/sw —
      // mirroring one of them (setFlip) would show a backwards bow/quiver, so
      // this replaces setFlip entirely for a directional attacker; a plain
      // 2-view character (setFlip's own case) is completely untouched by any
      // of this.
      //
      // `dy` is divided by DEPTH_SCALE first — i.e. the angle is measured in
      // FLOOR space, same reasoning as toFloor()/pxToWorld() elsewhere in
      // this file (a step "up" the screen covers much more real ground than
      // a step sideways, so the raw on-screen angle would pick the wrong
      // quadrant for anything but a purely horizontal attack).
      //
      // FIXED (was `atan2(-dy, dx)` — a sign bug that made EVERY quadrant
      // wrong, not just a couple): confirmed by rendering test stills at
      // ne/nw/se/sw's own real yaws (160/200/340/20) and projecting the
      // character's OWN facing vector through the exact same Blender camera
      // sprite_cam_v6.py uses, via `world_to_camera_view` — i.e. measuring
      // what each render ACTUALLY shows on screen, not assuming it. Result:
      // ne(yaw160) faces screen up-right, nw(yaw200) up-left, se(yaw340)
      // down-left, sw(yaw20) down-right — standard atan2(dy,dx) (no
      // negation) applied to those 4 facing vectors gives centres almost
      // exactly 45°/135°/-135°/-45°. The OLD `atan2(-dy,dx)` formula mirrors
      // every target angle across the x-axis before bucketing, which (given
      // the un-mirrored bucket labels below) picked a render whose own
      // facing was typically 90°+ off from the real target direction — e.g.
      // a target genuinely up-and-right (the common hero-attacks-enemy case)
      // resolved to "se" (a down-left-facing render) under the old code.
      // Fixed by (a) dropping the negation and (b) swapping the se/sw
      // branches to match — together these correctly land every one of the
      // 4 verified centres in its own bucket (see the flena comment in
      // heroAnims.ts's DIR_CENTRE_DEG, swapped the same way for consistency
      // with nearestYawTag's own offset math).
      // (dirTo now lives in ./approachEngine — identical formula and bucket
      // boundaries, imported at the top of this file.)

      /** Swap a directional figure's ACTIVE sheet map to a different facing —
       *  `A.sheets` becomes a reference into `A.dirSheets[dir]` (never its own
       *  copy), so startAnim()/stepOneFrame() keep working completely
       *  unmodified; they always read `A.sheets[A.name]`, they just don't
       *  know it might be pointing at a different view's texture now. The
       *  CURRENT anim+frame index is preserved and re-applied onto the new
       *  view's texture immediately, so there's no blank/stale frame even for
       *  the one tick before the next stepOneFrame() call. No-op on a
       *  non-directional figure (no dirSheets at all). */
      function setFigureDirection(f: Fig, dir: Dir4) {
        const A = f.anim;
        if (!A || !A.dirSheets) return;
        const bucket = A.dirSheets[dir];
        if (!bucket) return;
        A.sheets = bucket;
        A.curDir = dir;
        const s = A.sheets[A.name];
        if (s) {
          f.mesh.material.map = s.tex;
          f.mesh.material.needsUpdate = true;
          const frame = Math.min(A.frame, s.frameCount - 1);
          const o = frameOffset(frame, s.cols, s.rows);
          s.tex.offset.set(o.x, o.y);
        }
        refreshDirectionsInfo();
      }

      /** Debug-panel readout — "ne"/"nw"/"se"/"sw" per directional figure
       *  currently on the roster. Called on load + every real facing change,
       *  not every frame (see directionsInfo's own $state comment). */
      function refreshDirectionsInfo() {
        directionsInfo = figs
          .filter((f) => f.anim?.curDir)
          .map((f) => ({ id: f.id, kind: f.kind, dir: f.anim!.curDir as string }));
      }

      function setInteractiveTarget(f: Fig | null) {
        interactiveTargetFig = f;
        syncInteractiveUI();
      }

      // click-to-target: pick any figure of the OPPOSING kind to the attacker
      // (whichever side it's fielded on — hero or enemy). Raycasts ONLY the
      // dedicated hitbox planes (`hitboxMeshes`) — never the visible sprite/
      // ghost/flash meshes — so the clickable region is always the same
      // fixed, character-centered shape regardless of how padded any one
      // animation's own texture crop is (see `addHitbox`'s own comment).
      const irRay = new THREE.Raycaster();
      const irNdc = new THREE.Vector2();
      function pickFig(clientX: number, clientY: number): Fig | null {
        scene.updateMatrixWorld(true);
        const rect = renderer.domElement.getBoundingClientRect();
        irNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        irNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        irRay.setFromCamera(irNdc, camera);
        const hits = irRay.intersectObjects(hitboxMeshes, false);
        if (!hits.length) return null;
        const hitMesh = hits[0]!.object;
        return figs.find((f) => hitMesh.parent === f.pivot) ?? null;
      }
      const onInteractiveClick = (ev: PointerEvent) => {
        const attacker = findAttacker();
        if (!attacker) return;
        const hit = pickFig(ev.clientX, ev.clientY);
        if (!hit || hit.kind === attacker.kind) return;
        setInteractiveTarget(hit);
      };
      renderer.domElement.addEventListener("pointerdown", onInteractiveClick);

      function doStrikeDamage(ap: ApproachTween) {
        const tb = bars.get(ap.data.target);
        if (!tb || tb.isDead()) return;
        const dmg = DEMO_MAX * (0.12 + Math.random() * 0.08);
        playReaction(ap.data.target, tb.getHp() - dmg <= 0);
        tb.applyDamage(dmg);
        shakes.set(ap.data.target, IMPACT.shakeS);
        syncInteractiveUI();
      }

      // ── RANGED PROJECTILE (Flena's arrow) ────────────────────────────
      // A completely separate, dedicated tween array from the generic VFX
      // `shots`/stepWaves() system above (which is cosmetic-only — its own
      // spawnImpact() never applies real damage, it's just the "Cast Spell"
      // demo button's look-test). This one is part of the interactive-attack
      // feature: `doStrikeDamage(ap)` — the SAME function melee calls
      // directly on its strike frame — fires only once the arrow's own
      // flight tween completes, never on release.
      type ArrowShot = {
        mesh: any; t: number; dur: number;
        fromFloorX: number; fromFloorY: number; toFloorX: number; toFloorY: number;
        heightWorld: number; // constant screen-Y offset, both ends "level"
        ap: ApproachTween; // .data.target is what doStrikeDamage(ap) needs on arrival
      };
      const arrows: ArrowShot[] = [];
      let arrowTex: any = null;
      // A generated placeholder (no arrow.png asset was supplied — see the
      // task's own output notes) — a thin canvas-drawn shaft + head +
      // fletching, same "draw it with Canvas2D" convention already used for
      // the target reticle/shadow blob elsewhere in this file. Swap this for
      // a real asset by pointing this at textureLoader.loadAsync(url)
      // instead; nothing else about spawnArrow()/stepArrows() would change.
      function buildArrowTexture(): any {
        const c = document.createElement("canvas"); c.width = 128; c.height = 32;
        const ctx = c.getContext("2d")!;
        ctx.strokeStyle = "#c9a35a"; ctx.lineWidth = 5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(10, 16); ctx.lineTo(108, 16); ctx.stroke();
        ctx.fillStyle = "#e8d9b0";
        ctx.beginPath(); ctx.moveTo(120, 16); ctx.lineTo(98, 4); ctx.lineTo(98, 28); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#8a8a92";
        ctx.beginPath(); ctx.moveTo(10, 16); ctx.lineTo(26, 4); ctx.lineTo(20, 16); ctx.lineTo(26, 28); ctx.closePath(); ctx.fill();
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      }

      /** Fires the arrow toward `ap.data.target` — called from the attack clip's
       *  own `pending` release (see doInteractiveAttack/tick()'s "out"-phase
       *  arrival), i.e. at ARROW_RELEASE_PROGRESS through the swing, never on
       *  a wall-clock timer. Flight duration is proportional to FLOOR
       *  distance (not raw screen distance — the same reasoning as every
       *  other distance in this feature, see the DEPTH_SCALE comment).
       *  `noProjectile` (debug checkbox) skips the flight and strikes
       *  immediately, for a quick side-by-side comparison. */
      function spawnArrow(caster: Fig, ap: ApproachTween) {
        if (noProjectile) { doStrikeDamage(ap); return; }
        if (!caster.pivot || disposed) return;
        arrowTex ??= buildArrowTexture();
        const target = ap.data.target;
        const fromX = caster.pivot.position.x, fromY = caster.pivot.position.y;
        const toX = target.pivot.position.x, toY = target.pivot.position.y;
        const aF = toFloor(fromX, fromY), bF = toFloor(toX, toY);
        const distFloor = Math.hypot(bF.fx - aF.fx, bF.fy - aF.fy) || 0.001;
        // ARROW_SPEED_PX_MS is a px-per-millisecond RATE; pxToWorld() scales
        // any px quantity by the same linear factor whether it's a distance
        // or a rate, so this correctly gives "world units of floor distance
        // covered per ms" without a separate conversion helper.
        const worldPerMs = pxToWorld(arrowSpeedPxMs) || 0.001;
        const durS = Math.max(0.05, distFloor / worldPerMs / 1000);
        const heightWorld = pxToWorld(ARROW_HEIGHT_OFFSET);
        const mat = new THREE.MeshBasicMaterial({
          map: arrowTex, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
        });
        quad ??= new THREE.PlaneGeometry(1, 1);
        const mesh = new THREE.Mesh(quad, mat);
        const ar = 128 / 32;
        mesh.scale.set(0.5 * ar, 0.5, 1);
        // rotation is set ONCE at spawn from the screen-space angle to the
        // target (a straight flight doesn't re-aim mid-air) — texture points
        // along +X by default, matching atan2(dy,dx) directly.
        mesh.rotation.z = Math.atan2(toY - fromY, toX - fromX);
        scene.add(mesh);
        arrows.push({
          mesh, t: 0, dur: durS,
          fromFloorX: aF.fx, fromFloorY: aF.fy, toFloorX: bF.fx, toFloorY: bF.fy,
          heightWorld, ap,
        });
        console.log("[interactive attack] arrow released", {
          distFloor: +distFloor.toFixed(3), speedPxMs: arrowSpeedPxMs, durationMs: Math.round(durS * 1000),
        });
      }

      function stepArrows(dt: number) {
        for (let i = arrows.length - 1; i >= 0; i--) {
          const a = arrows[i]!;
          a.t += dt;
          const p = Math.min(1, a.t / a.dur);
          const floorX = a.fromFloorX + (a.toFloorX - a.fromFloorX) * p;
          const floorY = a.fromFloorY + (a.toFloorY - a.fromFloorY) * p;
          const scr = toScreen(floorX, floorY);
          const groundZ = zAt(scr.y);
          a.mesh.position.set(scr.x, scr.y + a.heightWorld, groundZ + 0.5); // setDepth(y) every frame
          if (p >= 1) {
            doStrikeDamage(a.ap);
            scene.remove(a.mesh);
            a.mesh.material.dispose();
            arrows.splice(i, 1);
          }
        }
      }

      // the target's own simple "counter" — a plain generic nudge (+ its own
      // attack clip if it has one), never the special approach/strike this
      // file adds ONLY for the one attacker character.
      function triggerCounter(target: Fig, attacker: Fig) {
        const tb = bars.get(target);
        if (!tb || tb.isDead()) { interactiveBusy = false; cycleAttacker(); return; }
        if (target.anim?.sheets.attack) startAnim(target, "attack", true);
        lunge.set(target.id, 1);
        setTimeout(() => {
          if (disposed) return;
          const ab = bars.get(attacker);
          if (ab && !ab.isDead()) {
            const dmg = DEMO_MAX * (0.08 + Math.random() * 0.06);
            playReaction(attacker, ab.getHp() - dmg <= 0);
            ab.applyDamage(dmg);
            shakes.set(attacker, IMPACT.shakeS);
          }
          interactiveBusy = false;
          // a full attack cycle just finished — hand control to the next
          // eligible attacker automatically, so repeatedly clicking Attack/
          // Spell alternates through the roster instead of always acting
          // through the same character.
          cycleAttacker();
        }, 500);
      }

      /**
       * The whole attack MOVEMENT sequence, as one standalone function the
       * Attack/Spell buttons call directly — it never plugs into the ATB
       * combat engine or its turn order (there IS no engine coupling here at
       * all: this dev-tool's "Test Live" ATB battle and this interactive
       * attacker are two completely separate systems sharing the same scene).
       *
       * Distance/direction are computed in FLOOR space (see the DEPTH_SCALE
       * comment near the top of this file), not on raw x/y — Phaser's
       * Distance.Between()-on-raw-coordinates equivalent would treat a purely
       * vertical attack (same X, different row) as covering far LESS real
       * ground than a diagonal one of the same on-screen length, because
       * screen-Y is a compressed floor distance while screen-X is not.
       */
      async function doInteractiveAttack(anim: AnimName) {
        const attacker = findAttacker();
        if (!attacker || !attacker.anim) return;
        if (!interactiveTargetFig || interactiveTargetFig.kind === attacker.kind) return;
        if (approaches.has(attacker) || interactiveBusy) return;
        if (!attacker.anim.sheets[anim]) return;
        const target = interactiveTargetFig;
        const tb = bars.get(target);
        if (tb && tb.isDead()) return;
        interactiveBusy = true;
        await launchApproach(attacker, target, anim, INTERACTIVE_ATTACKERS[attacker.id]?.kind ?? "melee");
      }

      /**
       * The approach itself — plan, facing, yaw-tag pick, walk clip, tween
       * start. Extracted so the CLICK path (doInteractiveAttack above) and the
       * AUTOPLAY path (runLiveBattle's "skill-used" handler) share ONE
       * implementation; the only difference between them is the optional
       * `onDone`, which the caller owns. Assumes the caller has already
       * validated attacker/target/sheet.
       */
      async function launchApproach(
        attacker: Fig, target: Fig, anim: AnimName,
        attackKind: AttackKind, onDone?: () => void,
      ) {
        if (!attacker.anim) return;
        const directionalAttacker = !!attacker.anim.dirSheets;
        const fromX = attacker.pivot.position.x, fromY = attacker.pivot.position.y, fromZ = attacker.pivot.position.z;
        const targetX = target.pivot.position.x, targetY = target.pivot.position.y;

        // ── stop point, away-vector, facing — all decided by the engine ─────
        // planAttack is pure: it reads nothing from the scene except through
        // `floorSpace`, and mutates nothing. Melee gets an anchor pinned BESIDE
        // the target; ranged gets a stop point equal to its own start (it fires
        // from its slot — the only motion is the recoil kick on release).
        const plan = planAttack({
          from: { x: fromX, y: fromY, z: fromZ },
          target: { x: targetX, y: targetY },
          attackKind,
          floor: floorSpace,
        });
        const { toX, toY, awayX, awayY, distFloor } = plan;

        // ── facing, decided BEFORE the walk starts (not at the swing) so it
        //    doesn't change mid-approach. A DIRECTIONAL character (Flena)
        //    picks one of its 4 real atlases via dirTo() — setFlip would
        //    mirror an already-correct atlas (backwards bow/quiver), so it's
        //    skipped entirely for one. Every other (2-view) attacker keeps
        //    the original mirror-toward-target behaviour, unchanged. ───────
        let flip = false;
        let facingDir: Dir4 | null = null;
        if (directionalAttacker) {
          facingDir = plan.facingDir; // engine's dirTo() — same formula, one home
          setFigureDirection(attacker, facingDir);
          // ── RANGED yaw-tag pick (Flena's bow-aim fix) ────────────────
          // A melee swing has no yaw variants (yawTagsOf → null), so this
          // only ever does anything for a ranged attacker's spell1/2/3 — 5
          // renders spanning ±45° around each direction's own base facing
          // (tools/blender/render_character.py's ATTACK_YAWS). Pick whichever
          // one the RAW attacker→target angle (same floor-space formula as
          // dirTo() itself, not just its bucketed Dir4) sits closest to, and
          // swap it into dirSheets[dir][anim] IN PLACE — `A.sheets` already
          // equals `dirSheets[dir]` (same object, just reassigned above by
          // setFigureDirection), so this mutation is visible through it with
          // no separate write; startAnim()/stepOneFrame() never learn tags
          // exist. SIGN_FLIP in heroAnims.ts's nearestYawTag() is a best-
          // effort assumption verified only by eye on raw render frames, not
          // by live gameplay — if the bow still turns away from the target
          // instead of toward it, flip that one constant.
          if (attackKind === "ranged") {
            const tags = yawTagsOf(attacker.id, anim);
            if (tags) {
              // The fine sub-offset within whichever bucket dirTo() already
              // picked — angleToTargetDeg is literally dirTo's own formula
              // before bucketing, so the two can never disagree.
              const angDeg = plan.angDeg;
              const tag = nearestYawTag(facingDir, angDeg);
              // ONE uniform lazy-cache-or-fetch path for every tag, INCLUDING
              // the default — loadAnimatedSprite already mirrors the default
              // tag's ALREADY-LOADED sheet reference into yawSheets too (same
              // object, no second load), so the common case (tag === default)
              // is always a synchronous cache hit here, no await ever taken;
              // this is also what correctly SWAPS BACK to the default after a
              // prior attack left dirSheets pointed at some other tag — the
              // old code's own unconditional-swap-every-time behaviour, kept.
              // A genuinely NEW non-default tag pays exactly one texture-load
              // await, the first time that angle-bucket is ever attacked —
              // see loadAnimatedSprite's own MEMORY comment for why eager-
              // loading all 5 tags x every direction (the old behaviour) blew
              // one flena figure up to ~16GB of GPU texture memory.
              let tagged = attacker.anim.yawSheets?.[facingDir]?.[anim]?.[tag];
              if (!tagged) {
                tagged = (await loadSheetTexture(attacker.id, anim, facingDir, tag)) ?? undefined;
                if (tagged) {
                  const ys = (attacker.anim.yawSheets ??= {});
                  const dirBucket = (ys[facingDir] ??= {});
                  const animBucket = (dirBucket[anim] ??= {});
                  animBucket[tag] = tagged;
                }
              }
              if (tagged) {
                attacker.anim.dirSheets![facingDir]![anim] = tagged;
                console.log("[interactive attack] yaw tag", { anim, dir: facingDir, angDeg: +angDeg.toFixed(1), tag });
              } else {
                console.warn(`[interactive attack] no tagged sheet for ${attacker.id}/${anim}/${facingDir}/${tag} — using default`);
              }
            }
          }
        } else if (NO_FLIP.has(attacker.id)) {
          // Prop-bearing character — never mirror. See NO_FLIP's own doc
          // comment (next to RANGED_PROJECTILE, above) for why: a flip
          // swaps an asymmetric held item into the wrong hand, which reads
          // worse than always facing this render's own natural direction.
          // setFlip is deliberately never called here — the figure simply
          // stays at whatever orientation it already loaded in (mesh.scale.x
          // = 1, the default for a freshly-created figure).
          flip = false;
        } else {
          // engine's plan.flip is "target is to the left of the attacker" —
          // but that's only correct when the attacker's CURRENTLY BOUND
          // sheet is the `back` view. the front view looks left, the back one
          // looks right (measured off idle frame 0). So flip = (target on the left)
          // holds for `back` only; `front` needs the inverse.
          //
          // This branches on the figure's own resolved `view` (captured
          // once at load time in loadAnimatedSprite, from idle's own
          // pickView() call) — never on `kind` — so it stays correct even
          // for a hero shown in front view: nothing here assumes "enemy" ==
          // "front", it only ever asks which artwork is actually bound.
          // (loadIntoSlot/loadAnimatedSprite always give a hero-kind figure
          // the back view today, so that combination can't happen yet —
          // but if it ever does, this still resolves correctly, because it
          // was never keyed on kind to begin with.)
          flip = attacker.anim.view === "front" ? !plan.flip : plan.flip;
          setFlip(attacker, flip);
        }

        // ── walk during the approach; if this character has no "walk" take
        //    (none do today — it isn't a real AnimName anywhere in this
        //    project yet), leave whatever's already playing, which is
        //    guaranteed idle (a mid-swing attacker can't be re-clicked) ────
        const walkSheet = (attacker.anim.sheets as Record<string, Sheet | undefined>).walk;
        if (walkSheet) startAnim(attacker, "walk" as AnimName, false);

        console.log(onDone ? "[autoplay attack]" : "[interactive attack]", {
          attackerId: attacker.id, attackKind,
          distFloor: +distFloor.toFixed(3),
          distScreen: +Math.hypot(targetX - fromX, targetY - fromY).toFixed(3),
          anchorPx: attackKind === "melee" ? { x: MELEE_ANCHOR_X_PX, y: MELEE_ANCHOR_Y_PX } : null,
          rangedStaysPut: attackKind === "ranged",
          target: { x: +targetX.toFixed(2), y: +targetY.toFixed(2) },
          stopAt: { x: +toX.toFixed(2), y: +toY.toFixed(2) },
          flipX: flip, dir: facingDir, away: { x: +awayX.toFixed(3), y: +awayY.toFixed(3) },
        });

        approaches.set(attacker, startApproach(plan, attackKind, { swingAnim: anim, target, onDone }));
      }

      // The whole per-frame update, extracted from the rAF callback so it can
      // ALSO be driven manually (see interactiveStep on __spriteOfficial) —
      // this sandbox's tab runs `document.hidden`, which freezes rAF
      // entirely, so wall-clock waits alone can never advance the approach/
      // strike/return tween while testing here; a real, focused browser tab
      // never has this problem.
      function tick(dt: number, now: number) {
        if (camShakeT > 0) camShakeT = Math.max(0, camShakeT - dt);
        applyCamera();
        floorGridGroup.visible = floorGridOn;
        shMat.opacity = shadow.opacity; // shared material — one write covers every figure's shadow
        for (const f of figs) {
          // SCALE_FALLOFF multiplier for THIS figure this frame — stays 1
          // (no-op) unless the approach block below sets it. Declared before
          // the branch so the later `f.pivot.scale.setScalar(...)` call (deep
          // inside the shared anim-playback block) can read it regardless of
          // which branch ran.
          let scaleMul = 1;
          // INTERACTIVE approach/strike/return (INTERACTIVE_ATTACKERS only) — takes
          // over x/y/z while active; every other figure keeps the plain lunge.
          const ap = approaches.get(f);
          if (ap) {
            // The movement itself is ./approachEngine — this block only binds
            // it to the scene (write position/scale onto the pivot) and does
            // the scene-specific work at each phase boundary the engine
            // reports. Every geometric decision (floor-space interpolation,
            // the arc, depth from the CURRENT y, the exact snap-back to the
            // starting values) lives in the module, not here.
            // hudSpeed (the battle's own 1x/2x/3x) has to scale the WALK too,
            // not just the between-event pacing — sprite playback already
            // scales via effectiveFps, so without this the swing would finish
            // 3x sooner than the character finished walking to it.
            const evt = stepApproach(
              ap, dt * hudSpeed, floorSpace,
              {
                setPosition: (x, y, z) => { f.pivot.position.set(x, y, z); },
                setScaleMul: (m) => { scaleMul = m; },
              },
              {
                // the swing clip finished — stepOneFrame already auto-switched
                // it back to idle (the SAME one-shot→idle rule every animation
                // uses), which is this scene's definition of "done".
                isSwingDone: () => !!f.anim && f.anim.name === "idle",
                falloff: falloffAt,
              },
            );
            if (evt?.type === "arrived") {
              startAnim(f, ap.data.swingAnim, true); // arrival — the swing begins, masked
              if (f.anim) {
                const total = f.anim.sheets[ap.data.swingAnim]?.frameCount ?? 1;
                // MELEE strikes on a per-clip MEASURED frame (MELEE_STRIKE_
                // FRAC); RANGED releases the arrow at one shared, live-tunable
                // progress through the clip instead (a bow's own release moment
                // doesn't vary by animation the way a sword swing's point-of-
                // contact does) — the arrow's OWN flight then applies the actual
                // damage on its own arrival, not here (see spawnArrow/stepArrows).
                const frac = ap.attackKind === "ranged"
                  ? arrowReleaseProgress
                  : (MELEE_STRIKE_FRAC[f.id]?.[ap.data.swingAnim] ?? MELEE_STRIKE_FRAC_DEFAULT);
                f.anim.pending = {
                  atFrame: strikeFrameFor(total, frac),
                  fn: () => {
                    if (disposed) return;
                    // A ranged character WITHOUT projectile art (the witch —
                    // her spell VFX doesn't exist yet) still fires from her
                    // slot, she just applies the damage directly at her own
                    // strike frame instead of launching an arrow she has no
                    // business holding. See RANGED_PROJECTILE.
                    if (ap.attackKind === "ranged" && RANGED_PROJECTILE.has(f.id)) {
                      spawnArrow(f, ap);
                      shotRecoil.set(f, { t: SHOT_RECOIL_S, dx: ap.awayX, dy: ap.awayY });
                    }
                    else doStrikeDamage(ap);
                  },
                };
              }
            } else if (evt?.type === "returned") {
              // facing reverts once fully home, per spec — a directional
              // attacker goes back to its own kind default (ne ally / se
              // enemy), a plain 2-view one un-mirrors.
              if (f.anim?.dirSheets) setFigureDirection(f, f.kind === "hero" ? "ne" : "se");
              else setFlip(f, false);
              approaches.delete(f);
              // AUTOPLAY: the engine owns the turn order, so there is no
              // counter-attack to fake — just release runLiveBattle's gate.
              // CLICK: no onDone, so the original ping-pong runs unchanged.
              if (ap.data.onDone) ap.data.onDone();
              else triggerCounter(ap.data.target, f); // simple turn-based ping-pong
            }
          } else {
            // attack lunge (x only)
            const t = lunge.get(f.id) ?? 0;
            if (t > 0) { f.pivot.position.x = f.baseX + Math.sin((1 - t) * Math.PI) * 0.35; lunge.set(f.id, Math.max(0, t - 0.06)); }
            else f.pivot.position.x = f.baseX;
          }
          // MASK recoil: 80 ms out-and-back (yoyo), Quad.easeOut, away from the
          // opposing side (a hero is knocked left, an enemy right)
          if (f.recoilT > 0) {
            f.recoilT = Math.max(0, f.recoilT - dt);
            const p = 1 - f.recoilT / MASK.recoilS;          // 0 → 1 over the tween
            const yo = p < 0.5 ? p * 2 : (1 - p) * 2;        // yoyo: out then back
            const eased = 1 - (1 - yo) * (1 - yo);           // Quad.easeOut
            f.pivot.position.x += (f.kind === "hero" ? -1 : 1) * MASK.recoilX * eased;
          }
          // RANGED shot recoil: `t` is REMAINING seconds (same convention as
          // f.recoilT above, NOT a 0-1 progress) — same 80ms yoyo shape, but
          // a SEPARATE, small kick along the real attacker→target line (away
          // from the target), fired the instant the arrow releases (see
          // spawnArrow's call site).
          {
            const sr = shotRecoil.get(f);
            if (sr && sr.t > 0) {
              sr.t = Math.max(0, sr.t - dt);
              const p = 1 - sr.t / SHOT_RECOIL_S;              // 0 → 1 elapsed
              const yo = p < 0.5 ? p * 2 : (1 - p) * 2;        // yoyo: out then back
              const eased = 1 - (1 - yo) * (1 - yo);           // Quad.easeOut
              const mag = pxToWorld(RANGED_RECOIL_PX) * eased;
              f.pivot.position.x += sr.dx * mag;
              f.pivot.position.y += sr.dy * mag;
            }
          }
          // wave impact shake (decays; rides on top of whatever x is set above)
          const sh = shakes.get(f) ?? 0;
          if (sh > 0) {
            const left = Math.max(0, sh - dt);
            shakes.set(f, left);
            f.pivot.position.x += Math.sin(now / 18) * IMPACT.shakeAmp * (left / IMPACT.shakeS);
          }
          // MASK flash: white fill decays out over its 60 ms; its UVs track the
          // sheet's CURRENT frame (the animation keeps advancing underneath)
          if (f.flashT > 0 && f.anim) {
            f.flashT = Math.max(0, f.flashT - dt);
            const u = f.anim.flash.material.uniforms;
            u.uOpacity.value = f.flashT / MASK.flashS;
            const m = f.mesh.material.map;
            if (m) { u.map.value = m; u.uRepeat.value.copy(m.repeat); u.uOffset.value.copy(m.offset); }
            if (f.flashT === 0) f.anim.flash.visible = false;
          }
          if (f.anim) {
            // real spritesheet playback: advance frames; idle loops, hit plays
            // once then returns to the idle loop. No breath (the frames move it).
            const A = f.anim;
            // dissolve the previous animation out
            if (A.fade > 0) {
              A.fade = Math.max(0, A.fade - dt);
              A.ghost.material.opacity = A.fade / CROSSFADE_S;
              if (A.fade === 0) A.ghost.visible = false;
            }
            const spf = 1 / effectiveFps(A.sheets[A.name]?.fps, A.fps);
            // `dead` is FROZEN once it finishes (repeat: 0, hold the last frame)
            if (A.held) A.t = 0; else A.t += dt;
            let guard = 0;
            while (A.t >= spf && guard++ < 8) {
              A.t -= spf;
              stepOneFrame(f);
              if (A.held) break;
            }
            f.pivot.scale.setScalar(f.baseScale * scaleMul);
          } else {
            // idle breath: scaleY swells from the FEET (pivot origin), x/z fixed →
            // no vertical bob, feet planted
            const breath = 1 + Math.sin((now / IDLE_BREATH_MS) * Math.PI * 2 + f.phase) * IDLE_BREATH_AMP;
            f.pivot.scale.set(f.baseScale, f.baseScale * breath, f.baseScale);
            // micro lean at the feet (rotation.z) — very subtle
            if (IDLE_TILT_DEG) f.pivot.rotation.z = Math.sin((now / IDLE_TILT_MS) * Math.PI * 2 + f.phase2) * IDLE_TILT_DEG * Math.PI / 180;
          }
          // ── ground shadow: elliptical blob at the feet, refreshed EVERY
          // frame regardless of state (approach or resting) — this used to
          // be positioned once at figure-creation and never touched again,
          // so a moving figure's shadow stayed frozen at its old spot while
          // the sprite walked away from it: with no ground reference, a walk
          // toward the back read as a climb/flight, not depth. Width/height
          // are the developer's own spec — width = the figure's CURRENT
          // on-screen width × 0.5, height = width × DEPTH_SCALE (the same
          // constant that foreshortens screen-Y from floor-Y — i.e. a
          // physically correct squashed circle for this camera's 22° tilt).
          // Position is taken straight from pivot.position, never derived
          // by reading anything ELSE off the sprite — the shadow is a
          // SEPARATE top-level scene object (never a pivot child), so it
          // structurally cannot inherit the idle-breath scale.y swell or
          // the micro-tilt rotation.z above; both visibly wobble the
          // sprite's own silhouette without ever moving pivot.position.y
          // itself, and the shadow must stay flat/grounded through that.
          if (f.shadow) {
            const displayWidth = (f.mesh.geometry.parameters?.width ?? 1) * f.pivot.scale.x;
            const sw = displayWidth * 0.5 * shadow.size;
            f.shadow.scale.set(sw, sw * DEPTH_SCALE, 1);
            const lo = shadowOffsetFor(sceneBg);
            const df = f.pivot.scale.x; // depth factor, for the light-direction nudge (same as at creation)
            f.shadow.position.set(
              f.pivot.position.x + lo.dx * df,
              f.pivot.position.y + 0.02 + lo.dy * df,
              f.pivot.position.z - 0.01,
            );
          }
          // element aura follows the feet
          f.aura?.update(dt, f.pivot.position.x, f.pivot.position.y, f.pivot.position.z);
        }
        // target ring — follows whichever figure is currently selected.
        // Squash = DEPTH_SCALE (sin of the camera's own 22° elevation, the
        // SAME ratio the ground shadow already uses) — was a hardcoded 0.42
        // that didn't match the camera's real tilt, per the developer's own
        // "better hitboxes" ask (the selection ring is the visible half of a
        // unit's clickable footprint; a mismatched squash read as "off").
        if (interactiveTargetFig) {
          const tf = interactiveTargetFig;
          const rs = 1.05 * tf.pivot.scale.x;
          targetRing.scale.set(rs, rs * DEPTH_SCALE, 1);
          targetRing.position.set(tf.pivot.position.x, tf.pivot.position.y + 0.03, tf.pivot.position.z + 0.05);
          targetRing.visible = true;
        } else {
          targetRing.visible = false;
        }
        // turn-order arrow — floats above whichever figure runLiveBattle()
        // marked "active" (via applyTurnIndicators). Reuses the SAME
        // head-height formula positionBars() anchors the HP/ATB bar to, plus
        // a bit more world-space height (scaled the same way headH already
        // is) so the arrow sits clear above the bar, never overlapping it.
        // Bob: a full up-down cycle every 1200ms (600ms each way, yoyo).
        if (turnActiveFig) {
          const af = turnActiveFig;
          const headH = (af.kind === "hero" ? 1.9 : 2.05) * af.pivot.scale.y;
          const extraH = 0.4 * af.pivot.scale.y;
          const bob = Math.sin((now / 600) * Math.PI) * 0.09 * af.pivot.scale.y;
          const rs = 0.5 * af.pivot.scale.x;
          turnArrow.scale.set(rs, rs, 1);
          turnArrow.position.set(af.pivot.position.x, af.pivot.position.y + headH + extraH + bob, af.pivot.position.z + 0.06);
          turnArrow.visible = true;
        } else {
          turnArrow.visible = false;
        }
        // debug: attacker→target vector + angle/picked-direction readout
        {
          const va = showVectorOn ? findAttacker() : undefined;
          if (va && interactiveTargetFig) {
            const tf = interactiveTargetFig;
            const p0 = va.pivot.position, p1 = tf.pivot.position;
            vectorGeo.setFromPoints([new THREE.Vector3(p0.x, p0.y, p0.z + 0.06), new THREE.Vector3(p1.x, p1.y, p1.z + 0.06)]);
            vectorLine.visible = true;
            const dx = p1.x - p0.x, dyFloor = (p1.y - p0.y) / DEPTH_SCALE;
            const angDeg = (Math.atan2(-dyFloor, dx) * 180) / Math.PI;
            // dirTo() takes floor-space (fx,fy), not raw pivot.position —
            // floorSpace.toFloor() is the SAME conversion launchApproach()
            // feeds planAttack() (a no-op scale for SpriteLab's own y
            // convention, but keeps this debug readout on the one shared
            // contract instead of a raw-coordinate call that would silently
            // desync if that contract ever changes again).
            const f0 = floorSpace.toFloor(p0.x, p0.y), f1 = floorSpace.toFloor(p1.x, p1.y);
            vectorInfo = `${angDeg.toFixed(1)}° → ${dirTo(f0.fx, f0.fy, f1.fx, f1.fy)}`;
          } else {
            vectorLine.visible = false;
            vectorInfo = null;
          }
        }
        stepWaves(dt);
        stepArrows(dt);
        // one uniform write per element, however many figures are standing
        streakAuras.step(now / 1000);
        syncAuraFrames();
        // death/revive mesh fade (the bar fades its own canvas; this fades the
        // 3D sprite alongside it)
        for (const [f, fd] of fade) {
          // `ms` = a real timed fade (the death fade wants an exact 400 ms);
          // without it, the original exponential ease-in (revive etc.)
          if (fd.ms) fd.cur += (fd.to > fd.cur ? 1 : -1) * (dt * 1000) / fd.ms;
          else fd.cur += (fd.to - fd.cur) * Math.min(1, dt * 4);
          fd.cur = Math.max(0, Math.min(1, fd.cur));
          const mat = meshMat(f); if (mat) { mat.transparent = true; mat.opacity = fd.cur; }
          if (Math.abs(fd.cur - fd.to) < 0.02) { fd.cur = fd.to; if (fd.to === 1) fade.delete(f); }
        }
        renderer.render(scene, camera);
        positionBars();
        for (const bar of bars.values()) bar.update(now);
      }
      let lastT = performance.now();
      function animate() {
        raf = requestAnimationFrame(animate);
        const now = performance.now();
        const dt = Math.min(0.05, (now - lastT) / 1000); // seconds, clamped
        lastT = now;
        tick(dt, now);
      }
      animate();

      // ── "Test Live" — the REAL engine driving these bars ────────────────
      // Nothing here is a new combat/ATB system: `nextActor`/`runTurn` are the
      // exact functions that resolve every real battle (manual, auto,
      // autofarm). This just runs one, turn by turn, and mirrors each engine
      // event into the SAME bar/effects objects the demo buttons above use:
      //   - right after nextActor() advances the field, every unit's REAL atb
      //     is pushed into its bar (setATB) — an authentic ATB race, not a
      //     fabricated animation.
      //   - runTurn()'s own log entries for that turn (turn-start, effect-tick,
      //     turn-skipped/stun, damage, heal, effect-applied/expired) drive
      //     applyDamage/heal/effects.add/effects.remove — never re-derived.
      //   - effects.decrement() fires exactly once, on that unit's own
      //     turn-start (matching the engine's own "duration ticks once per the
      //     affected unit's own turn" rule) — purely cosmetic bookkeeping so
      //     the on-screen turn-count badge counts down; the DAMAGE itself
      //     always comes from the real `effect-tick`/`damage` log events, so
      //     nothing is ever double-applied.
      let liveStopped = true;
      async function runLiveBattle() {
        if (!liveStopped) return; // already running
        const heroFigs = figs.filter((f) => f.kind === "hero");
        const enemyFigs = figs.filter((f) => f.kind === "enemy");
        if (!heroFigs.length || !enemyFigs.length) {
          liveStatus = "Place at least 1 hero + 1 enemy first (Viewer tab)";
          return;
        }
        liveStopped = false;
        liveBusy = true;
        liveStatus = "Running…";
        hudElapsedSec = 0;
        hudBattleStartedAt = Date.now();
        if (hudTimerHandle) clearInterval(hudTimerHandle);
        hudTimerHandle = setInterval(() => { hudElapsedSec = Math.floor((Date.now() - hudBattleStartedAt) / 1000); }, 1000);
        const allyCfgs = heroFigs.map((_, i) => LIVE_HERO_POOL[i % LIVE_HERO_POOL.length]!);
        const enemyCfgs = enemyFigs.map((_, i) => LIVE_ENEMY_POOL[i % LIVE_ENEMY_POOL.length]!);
        const allFigs = [...heroFigs, ...enemyFigs];
        const allCfgs = [...allyCfgs, ...enemyCfgs];
        // rebase every participating bar to its REAL max HP (the demo buttons
        // use a flat DEMO_MAX; a real unit's hp is a few hundred/thousand) +
        // fresh state, and un-hide/un-fade anything a prior demo action killed.
        allFigs.forEach((f, i) => {
          const b = bars.get(f); if (!b) return;
          b.setMaxHp(allCfgs[i]!.stats.hp);
          b.revive(allCfgs[i]!.stats.hp, 1);
          b.setATB(0);
          fade.set(f, { to: 1, cur: 1 });
          if (f.anim) startAnim(f, "idle");
        });
        const getFig = (id: string): Fig | undefined => {
          const [side, idxStr] = id.split("-");
          const idx = Number(idxStr);
          return side === "ally" ? heroFigs[idx] : enemyFigs[idx];
        };
        const rng = new Rng(`spritelab-live-${Date.now()}`);
        const state = initState(allyCfgs, enemyCfgs, rng, 200);
        // Shared with Battle.svelte (web/src/lib/battleEvents.ts) — this loop's
        // own two-line `state.log.slice(logIdx)` was the original of that
        // module; it now calls it instead of keeping a second copy. Behaviour
        // is identical: the log only ever grows here (one engine, one battle),
        // which is exactly the case the queue's plain length check covers.
        const eventQueue = createEventQueue<BattleEvent>();
        const PACE_MS = 260;
        while (!liveStopped) {
          // Combat HUD pause — the gear button opens a real pause window
          // (spec: the fight pauses while it is open); wait right here, before
          // deciding anything about the next turn, for as long as it's open.
          // Same wait-for-resolve shape as liveStepMode's own step-pause,
          // just gated on the HUD's paused flag instead of a step click.
          while (hudPaused && !liveStopped) {
            await new Promise<void>((resolve) => { hudPauseResolver = resolve; });
          }
          if (liveStopped) break;
          // mirror resolveBattle's own loop head exactly: check win/lose/draw
          // BEFORE deciding the next actor — runTurn itself never emits
          // "battle-end" (only resolveBattle/resolveManual do, since either
          // can spawn another wave first), so stepping nextActor+runTurn by
          // hand needs this same check or the loop would run forever once one
          // side is wiped out.
          const decided = checkOutcome(state);
          if (decided) { liveStatus = `Battle over — ${decided.toUpperCase()}`; break; }
          if (state.turn >= state.maxTurns) { liveStatus = "Draw — turn limit reached"; break; }
          const actor = nextActor(state);
          // real ATB, mirrored straight from the engine — every living unit
          // right after the field advances (no interpolation, no invention).
          const nameOf = (id: string): string => {
            const [side, idxStr] = id.split("-");
            const idx = Number(idxStr);
            return (side === "ally" ? allyCfgs[idx] : enemyCfgs[idx])?.name ?? id;
          };
          for (const u of state.units) {
            const f = getFig(u.id); const b = f && bars.get(f);
            b?.setATB(u.atb / ATB_THRESHOLD);
          }
          // "next" comes from the ENGINE's own rule (peekNextActor), not from
          // "whoever has the highest atb right now" — those are different rules
          // (fewest ticks to 1000 vs. furthest along), and the approximation
          // this replaces was measurably wrong on 7.8% of real turns.
          const bestOtherId = peekNextActor(state)?.id ?? null;
          currentActorLabel = actor ? `${nameOf(actor.id)} (${actor.id})` : null;
          nextActorLabel = bestOtherId ? `${nameOf(bestOtherId)} (${bestOtherId})` : null;
          // arrow + border-recolour + dim — same actor/next pair the two
          // labels above already resolved, mapped from engine ids back to
          // the actual Fig objects via getFig (already computed above).
          applyTurnIndicators(actor ? getFig(actor.id) ?? null : null, bestOtherId ? getFig(bestOtherId) ?? null : null);
          // Combat HUD's 3 skill slots — the CURRENT actor's own real skills
          // (src/engine Skill[]) + real per-skill cooldowns (turns remaining,
          // 0 = ready), straight off the same `state.units` entry the ATB bar
          // above already reads. A unit with fewer than 3 skills leaves the
          // remaining slots "locked" (nothing invented for a slot that has no
          // real skill behind it).
          if (actor) {
            hudSkills = Array.from({ length: 3 }, (_, i) => {
              const sk = actor.skills[i];
              if (!sk) return { state: "locked" as const };
              const turns = actor.cooldowns[sk.id] ?? 0;
              return turns > 0 ? { state: "cooldown" as const, turns } : { state: "ready" as const };
            });
          }
          if (!actor) { liveStatus = "Draw — no unit can act"; break; }
          runTurn(state, actor, autoPolicy);
          const events: BattleEvent[] = eventQueue.consume(state.log);
          let ended = false;
          for (const ev of events) {
            if (liveStopped) break;
            switch (ev.type) {
              case "turn-start": {
                // once per that unit's own turn — matches the engine's own
                // tickDurations cadence (badge countdown only; no HP change).
                const f = getFig(ev.unitId);
                if (f) effects.get(f)?.decrement();
                break;
              }
              case "skill-used": {
                const f = getFig(ev.sourceId);
                if (f) {
                  // ── AUTOPLAY MOVEMENT ──────────────────────────────────
                  // A character listed in AUTOPLAY_ATTACK_KIND with a live
                  // ENEMY target walks/fires through the very same
                  // launchApproach() the click path uses — one
                  // implementation, ./approachEngine owns the geometry.
                  // Everything else (no entry in the table, or no enemy
                  // target at all — a self-buff, a heal) falls through to
                  // the plain lunge below, exactly as before.
                  const autoKind = AUTOPLAY_ATTACK_KIND[f.id];
                  const swing = f.anim
                    ? (["attack", "spell1", "spell2", "spell3"] as AnimName[])
                        .filter((a) => animsOf(f.id).includes(a))
                    : [];
                  const enemyTarget = autoKind && f.anim && swing.length
                    ? (ev.targetIds
                        .map(getFig)
                        .find((t): t is Fig => !!t && t.kind !== f.kind && !bars.get(t)?.isDead()) ?? null)
                    : null;
                  if (autoKind && enemyTarget && f.anim && !approaches.has(f)) {
                    const idx = (actionAnimIdx.get(f) ?? 0) % swing.length;
                    actionAnimIdx.set(f, idx + 1);
                    await launchApproach(f, enemyTarget, swing[idx]!, autoKind, () => {
                      approachGateResolve?.();
                    });
                    // ── THE GATE ─────────────────────────────────────────
                    // Hold the event loop until this figure is home again, so
                    // two characters can never move at once. ALWAYS bounded:
                    // a swallowed `returned` (a thrown handler, a stopped
                    // battle, a tab throttled so hard no further frame ever
                    // arrives) would otherwise wedge the battle forever. On
                    // timeout the figure is force-reset to its slot and the
                    // battle carries on — a skipped animation beats a frozen
                    // fight.
                    await new Promise<void>((resolve) => {
                      let done = false;
                      const finish = () => {
                        if (done) return;
                        done = true;
                        approachGateResolve = null;
                        clearTimeout(timer);
                        resolve();
                      };
                      const timer = setTimeout(() => {
                        const stuck = approaches.get(f);
                        if (stuck) {
                          console.warn("[autoplay attack] approach timed out — forcing", f.id, "home");
                          approaches.delete(f);
                          if (f.anim?.dirSheets) setFigureDirection(f, f.kind === "hero" ? "ne" : "se");
                          else setFlip(f, false);
                          // The tween's OWN recorded start — Fig has no baseY,
                          // and this is the exact triple stepApproach snaps
                          // back to on a normal `returned`, so a timeout lands
                          // the figure in precisely the same place.
                          f.pivot.position.set(stuck.fromX, stuck.fromY, stuck.fromZ);
                          f.pivot.scale.setScalar(f.baseScale);
                          if (f.anim && f.anim.name !== "idle") startAnim(f, "idle", false);
                        }
                        finish();
                      }, APPROACH_GATE_MS / hudSpeed);
                      approachGateResolve = finish;
                    });
                    break;
                  }
                  lunge.set(f.id, 1);
                  // real attack/spell1/spell2/spell3 animation, round-robin
                  // per figure so a real battle exercises EVERY one of the
                  // character's own combat clips over enough turns (the
                  // developer's ask to be able to try every animation on
                  // every character) — was just a lunge nudge before, no real clip ever
                  // played. Static (non-animated) monsters have no `f.anim`
                  // and are silently skipped — lunge alone is all they have.
                  if (f.anim) {
                    const pool = (["attack", "spell1", "spell2", "spell3"] as AnimName[])
                      .filter((a) => animsOf(f.id).includes(a));
                    if (pool.length) {
                      const idx = (actionAnimIdx.get(f) ?? 0) % pool.length;
                      actionAnimIdx.set(f, idx + 1);
                      startAnim(f, pool[idx]!, true);
                    }
                  }
                }
                break;
              }
              case "damage": {
                const f = getFig(ev.targetId); if (!f) break;
                const b = bars.get(f);
                // lethal → play `dead` right away, not hit-then-dead
                playReaction(f, !!b && b.getHp() - ev.amount <= 0);
                b?.applyDamage(ev.amount, { crit: ev.crit });
                break;
              }
              case "effect-tick": {
                const f = getFig(ev.targetId);
                if (f) bars.get(f)?.applyDamage(ev.amount);
                break;
              }
              case "heal": {
                const f = getFig(ev.targetId);
                if (f) bars.get(f)?.heal(ev.amount);
                break;
              }
              case "effect-applied": {
                const f = getFig(ev.targetId); if (!f) break;
                // real engine: "one instance per type, reapply refreshes" — so
                // remove+add rather than add() alone (which would stack).
                const fx = effects.get(f);
                fx?.remove(ev.effect as EffectKey);
                fx?.add(ev.effect as EffectKey, ev.duration);
                break;
              }
              case "effect-expired": {
                const f = getFig(ev.targetId);
                if (f) effects.get(f)?.remove(ev.effect as EffectKey);
                break;
              }
              case "turn-skipped": {
                const f = getFig(ev.unitId);
                liveStatus = `${f?.id ?? ev.unitId} is stunned — turn skipped`;
                break;
              }
              case "battle-end": {
                liveStatus = `Battle over — ${ev.outcome.toUpperCase()}`;
                ended = true;
                break;
              }
              default: break;
            }
            await new Promise((r) => setTimeout(r, PACE_MS / hudSpeed));
          }
          if (ended || liveStopped) break;
          // step-by-step: this ONE actor's turn (hero or enemy) just fully
          // resolved — pause and wait for an explicit click before letting
          // the next actor act, per the developer's ask.
          if (liveStepMode) {
            liveWaitingStep = true;
            await new Promise<void>((resolve) => { liveStepResolver = resolve; });
            if (liveStopped) break;
          }
        }
        liveBusy = false;
        liveWaitingStep = false;
        liveStopped = true;
        currentActorLabel = null; nextActorLabel = null;
        applyTurnIndicators(null, null); // battle over — clear arrow/highlight/dim on everyone
        if (hudTimerHandle) { clearInterval(hudTimerHandle); hudTimerHandle = null; }
        hudSkills = [];
      }
      function stopLiveBattle() {
        liveStopped = true;
        liveBusy = false;
        liveStatus = "Stopped";
        currentActorLabel = null; nextActorLabel = null;
        applyTurnIndicators(null, null);
        liveNextStep(); // release a pending step-wait so the loop can exit
        hudResumeIfWaiting(); // release a pending HUD pause-wait too, same reason
        // …and a pending autoplay approach gate, for the same reason: stopping
        // mid-walk would otherwise leave the loop parked on it until the
        // timeout expires.
        approachGateResolve?.();
        if (hudTimerHandle) { clearInterval(hudTimerHandle); hudTimerHandle = null; }
        hudSkills = [];
      }

      (window as any).__spriteOfficial = {
        scene, camera, renderer,
        figures: () => figs.map((f) => ({
          id: f.id, x: +f.pivot.position.x.toFixed(2), y: +f.pivot.position.y.toFixed(2),
          scale: +f.pivot.scale.x.toFixed(3),
          anim: f.anim && { name: f.anim.name, frame: f.anim.frame, held: f.anim.held,
            frames: f.anim.sheets[f.anim.name]?.frameCount ?? 0,
            releaseAt: f.anim.pending?.atFrame ?? null },
          // masking state, for verifying it fires on the SAME frame as the switch
          mask: { flashT: +f.flashT.toFixed(4), recoilT: +f.recoilT.toFixed(4),
            flashVisible: !!f.anim?.flash.visible,
            flashOpacity: +(f.anim?.flash.material.uniforms.uOpacity.value ?? 0).toFixed(3) },
          opacity: +(f.mesh.material.opacity ?? 1).toFixed(3),
        })),
        camShake: () => +camShakeT.toFixed(4),
        maskOff: () => maskOff,
        /**
         * Texture sharing report — the verification hook for loadSheetTexture's
         * URL cache. Two Sheets built from the same file must be DIFFERENT
         * Texture objects (each owns its own frame offset) sharing ONE `source`
         * (one GPU upload). `sources` counts distinct uploads; `sheets` counts
         * how many Sheets reference them — sheets > sources is the saving.
         */
        sheetTextures: () => {
          const bySource = new Map<string, { sheets: number; texUuids: Set<string>; where: string[] }>();
          for (const f of figs) {
            const A = f.anim; if (!A) continue; // a static 2D fig has no sheets
            for (const [name, sh] of Object.entries(A.sheets)) {
              const tex = (sh as any)?.tex; if (!tex) continue;
              const key = tex.source.uuid;
              let e = bySource.get(key);
              if (!e) { e = { sheets: 0, texUuids: new Set(), where: [] }; bySource.set(key, e); }
              e.sheets++; e.texUuids.add(tex.uuid); e.where.push(`${f.id}/${name}`);
            }
          }
          return {
            cacheEntries: sheetTexCache.size,
            sources: bySource.size,
            sheets: [...bySource.values()].reduce((n, e) => n + e.sheets, 0),
            glTextures: renderer?.info?.memory?.textures ?? null,
            shared: [...bySource.values()]
              .filter((e) => e.sheets > 1)
              .map((e) => ({ sheets: e.sheets, distinctTextures: e.texUuids.size, where: e.where })),
          };
        },
        // step the spritesheet playback by hand (the rAF loop freezes in a
        // backgrounded tab, same as stepWaves)
        stepAnim: (frames = 1) => figs.forEach((f) => {
          const A = f.anim; if (!A) return;
          // SAME stepper the rAF loop uses — dead holds, the rest return to idle
          for (let i = 0; i < frames; i++) { if (A.held) break; stepOneFrame(f); }
        }),
        /** advance the mask/fade timers by hand (rAF-frozen tab, see stepAnim) */
        stepMask: (dt = 1 / 60, steps = 1) => {
          for (let i = 0; i < steps; i++) {
            camShakeT = Math.max(0, camShakeT - dt);
            for (const f of figs) {
              if (f.flashT > 0 && f.anim) {
                f.flashT = Math.max(0, f.flashT - dt);
                f.anim.flash.material.uniforms.uOpacity.value = f.flashT / MASK.flashS;
                if (f.flashT === 0) f.anim.flash.visible = false;
              }
              if (f.recoilT > 0) f.recoilT = Math.max(0, f.recoilT - dt);
            }
            for (const [f, fd] of fade) {
              if (fd.ms) fd.cur += (fd.to > fd.cur ? 1 : -1) * (dt * 1000) / fd.ms;
              else fd.cur += (fd.to - fd.cur) * Math.min(1, dt * 4);
              fd.cur = Math.max(0, Math.min(1, fd.cur));
              const mat = meshMat(f); if (mat) { mat.transparent = true; mat.opacity = fd.cur; }
            }
          }
        },
        attackAll: () => figs.forEach((f) => lunge.set(f.id, 1)),
        // Play any animation on every animated figure (→ returns to the idle
        // loop when it finishes). Non-animated figs just flash red.
        playAll: (anim: AnimName) => figs.forEach((f) => {
          const sheet = f.anim?.sheets[anim];
          if (f.anim && sheet) {
            startAnim(f, anim);   // cross-fades out of whatever was playing
          } else {
            f.mesh.material.color.setHex(0xff5555); setTimeout(() => f.mesh.material.color.setHex(0xffffff), 150);
          }
          // does this character's animation carry a spell effect?
          // (aqua → spell1 = ground wave, spell2 = bolt)
          const kind = SPELL_VFX[f.id]?.[anim];
          if (kind && f.anim) {
            const total = f.anim.sheets[anim]?.frameCount ?? 1;
            // absolute override wins; else fire near the end. Clamped in-range.
            const override = SPELL_RELEASE_FRAME[f.id]?.[anim];
            const at = override ?? (total - 1 - RELEASE_BEFORE_END);
            f.anim.pending = {
              atFrame: Math.min(total - 1, Math.max(0, at)),
              fn: () => { if (!disposed) void castSpell(f, kind); },
            };
          }
        }),
        castSpell: (kind: VfxKind = "wave", id?: string) => {
          const f = id ? figs.find((x) => x.id === id) : figs.find((x) => x.kind === "hero");
          if (f) void castSpell(f, kind);
        },
        // manual tick — the wave VFX is driven by the rAF loop, which a
        // backgrounded/throttled tab freezes; this steps it by hand.
        stepWaves: (dt = 1 / 60) => { stepWaves(dt); renderer.render(scene, camera); },
        waveCount: () => shots.length,
        // Hit All: the hit animation + drive the HP bars. The lab has no combat
        // data, so a demo chunk with a random crit flag (grey number / red crit).
        // A unit that hits 0 plays its dead animation + fades (bar.onEmpty).
        hitAll: () => {
          const DEBUFFS: EffectKey[] = ["atk-down", "def-down", "spd-down", "dot-burn", "dot-poison", "dot-bleed", "stun"];
          figs.forEach((f) => {
            const b = bars.get(f); if (!b || b.isDead()) return;
            const crit = Math.random() < 0.3;
            const dmg = DEMO_MAX * (0.18 + Math.random() * 0.12) * (crit ? 1.6 : 1);
            // a LETHAL hit goes straight to `dead` — never hit-then-dead, which
            // reads as two separate reactions for one blow
            playReaction(f, b.getHp() - dmg <= 0);
            b.applyDamage(dmg, { crit });
            // demo: land a random debuff (in real combat this is gated by ACC vs RES)
            const key = DEBUFFS[Math.floor(Math.random() * DEBUFFS.length)];
            effects.get(f)?.add(key, 2 + Math.floor(Math.random() * 2), 1);
          });
        },
        // Heal All: revive any dead unit (+ un-fade its mesh), then heal all the
        // living for 25%. Heal ONLY heals — it does NOT touch debuffs (that's
        // Cleanse's job, a separate mechanic).
        healAll: () => {
          for (const [f, b] of bars) {
            if (b.isDead()) {
              b.revive(DEMO_MAX * 0.5);
              fade.set(f, { to: 1, cur: 0 });   // no `ms` → the original ease-in
              // clear the held `dead` freeze + any leftover mask state
              f.flashT = 0; f.recoilT = 0;
              if (f.anim) { f.anim.flash.visible = false; startAnim(f, "idle"); }
            }
            else b.heal(DEMO_MAX * 0.25);
          }
        },
        // Cleanse All: strip every living unit's debuffs, keeping buffs (a future
        // hero/boss skill — no healing, no other effect).
        cleanseAll: () => {
          for (const [f, b] of bars) { if (!b.isDead()) effects.get(f)?.cleanse(); }
        },
        // Buff All: demo a random buff on every living unit.
        buffAll: () => {
          const BUFFS: EffectKey[] = ["atk-up", "def-up", "spd-up"];
          for (const [f, b] of bars) {
            if (b.isDead()) continue;
            effects.get(f)?.add(BUFFS[Math.floor(Math.random() * BUFFS.length)], 3, 1);
          }
        },
        // Tick Turn: start-of-turn resolution — DoT damage + decrement all
        // durations. Returns per-figure {stunned, dot}. (In real combat a stunned
        // unit skips its action.)
        tickTurn: () => {
          const out: { id: string; stunned: boolean; dot: number }[] = [];
          for (const [f, fx] of effects) {
            const b = bars.get(f); if (!b || b.isDead()) continue;
            const stunned = fx.isStunned();
            const dot = fx.tick(); // DoT to apply + decrement + expire
            if (dot > 0) b.applyDamage(dot, { pop: true });
            out.push({ id: f.id, stunned, dot });
          }
          return out;
        },
        // "place first character, rest arranges by formation" — the developer's
        // own ask: repositions every ALREADY-LOADED fig (no reload, no art
        // fetch) to its own kind+index slot per defaultSpot() — i.e. the
        // chessboard when chessboardOn, or the original flat row when off.
        // Depth (z + the depth-derived scale) falls out of the NEW y for
        // free, same as a freshly-loaded figure would get.
        snapToFormation: () => {
          const heroFigs = figs.filter((f) => f.kind === "hero");
          const enemyFigs = figs.filter((f) => f.kind === "enemy");
          for (const list of [heroFigs, enemyFigs]) {
            list.forEach((f, i) => {
              const spot = defaultSpot(f.kind, i);
              f.pivot.position.x = spot.x;
              f.pivot.position.y = spot.y;
              f.pivot.position.z = zAt(spot.y);
              f.baseX = spot.x;
              f.baseScale = depthScaleAt(spot.y);
              f.pivot.scale.setScalar(f.baseScale);
            });
          }
          return { heroes: heroFigs.length, enemies: enemyFigs.length, chessboardOn };
        },
        // debug (rAF is throttled in the sandbox — step the bars by hand)
        stepBars: (now = performance.now()) => { for (const b of bars.values()) b.update(now); },
        // kill a figure outright — goes through the SAME lethal path as a real
        // killing blow, so it plays `dead` directly (never hit-then-dead)
        killOne: (idx = 0) => {
          const f = figs[idx]; const b = f && bars.get(f);
          if (!f || !b) return "no figure";
          playReaction(f, true);
          b.applyDamage(Math.max(DEMO_MAX, b.getHp()), { crit: true });
          return f.id;
        },
        barHp: () => [...bars.values()].map((b) => b.debug()),
        barFx: () => [...effects.entries()].map(([f, fx]) => ({ id: f.id, fx: fx.sorted() })),
        heroes: figs.filter((f) => f.kind === "hero").map((f) => f.id),
        enemies: figs.filter((f) => f.kind === "enemy").map((f) => f.id),
        missingHeroes, missingEnemies,
        runLive: () => { void runLiveBattle(); },
        stopLive: () => stopLiveBattle(),
        turnInfo: () => ({ current: currentActorLabel, next: nextActorLabel }),
        turnIndicators: () => ({
          active: turnActiveFig && { id: turnActiveFig.id, kind: turnActiveFig.kind },
          next: turnNextFig && { id: turnNextFig.id, kind: turnNextFig.kind },
          arrowVisible: turnArrow.visible,
          bars: figs.map((f) => {
            const d = bars.get(f)?.debug();
            return { id: f.id, opacity: +(meshMat(f)?.opacity ?? 1).toFixed(3), turnState: d?.turnState ?? null };
          }),
        }),
        interactiveHasAttacker: () => figs.some((f) => f.id in INTERACTIVE_ATTACKERS),
        interactiveAttack: (anim: AnimName) => doInteractiveAttack(anim),
        interactiveClearTarget: () => setInteractiveTarget(null),
        cycleAttacker: () => cycleAttacker(),
        activeAttacker: () => {
          const list = eligibleAttackers();
          const a = list[activeAttackerIdx];
          return a ? { id: a.id, kind: a.kind, idx: activeAttackerIdx, count: list.length } : null;
        },
        // debug-only: pick a target by kind+index without a real pointer click
        // (this sandbox's synthetic PointerEvents don't reliably reach Three's
        // raycaster) — same convenience class as killOne/stepAnim above.
        interactiveSetTargetByKind: (kind: SlotKind, idx = 0) => {
          const matches = figs.filter((f) => f.kind === kind);
          const t = matches[idx];
          if (t) setInteractiveTarget(t);
          return t ? t.id : null;
        },
        interactiveState: () => ({
          hasAttacker: figs.some((f) => f.id in INTERACTIVE_ATTACKERS),
          attacker: (() => {
            const list = eligibleAttackers();
            const a = list[activeAttackerIdx];
            return a ? { id: a.id, kind: a.kind, idx: activeAttackerIdx, count: list.length } : null;
          })(),
          target: interactiveTargetFig && { id: interactiveTargetFig.id, kind: interactiveTargetFig.kind },
          busy: interactiveBusy,
          approachesActive: approaches.size,
          arrowsActive: arrows.length,
          directions: directionsInfo,
          vector: vectorInfo,
        }),
        // manually drive the whole per-frame update (rAF is frozen in a
        // backgrounded/hidden tab — same convenience class as stepAnim/
        // stepMask/stepWaves above, just covering the FULL tick this time
        // since the interactive approach/strike/return tween needs every
        // sub-system — position, animation, mask — advancing together).
        interactiveStep: (dtSeconds = 1 / 60, steps = 1) => {
          for (let i = 0; i < steps; i++) tick(dtSeconds, performance.now());
        },
        // debug-only: drive `pickFig` (the SAME function the real pointerdown
        // handler calls) with arbitrary screen coords — this sandbox's
        // synthetic PointerEvents don't reliably reach Three's raycaster
        // (same documented limitation as the click-to-target hooks above),
        // so this is the reliable way to prove a click at a given point does
        // or doesn't register against a figure.
        debugPickAt: (clientX: number, clientY: number) => {
          const hit = pickFig(clientX, clientY);
          return hit ? { id: hit.id, kind: hit.kind } : null;
        },
        // debug-only: project a WORLD point to the screen coords `pickFig`/
        // real clicks expect — lets a test build "a point inside the old
        // visible-mesh bbox but outside the new hitbox" and hand it straight
        // to `debugPickAt`.
        debugWorldToScreen: (wx: number, wy: number, wz = 0) => {
          const rect = renderer.domElement.getBoundingClientRect();
          const v = new THREE.Vector3(wx, wy, wz).project(camera);
          return { clientX: rect.left + ((v.x + 1) / 2) * rect.width, clientY: rect.top + ((1 - v.y) / 2) * rect.height };
        },
        // debug-only: compare the new click hitbox against the old (visible-
        // mesh-only) click region, in world space — verifies "bigger + fixed
        // to the pivot's own feet" without needing a real pointer click.
        hitboxReport: () => {
          const box = new THREE.Box3();
          return figs.map((f) => {
            const hb = f.pivot.children.find((c: any) => c.type === "Mesh" && c.material && c.material.opacity === 0);
            box.setFromObject(hb);
            const hbSize = box.getSize(new THREE.Vector3());
            const hbCenter = box.getCenter(new THREE.Vector3());
            box.setFromObject(f.mesh);
            const visSize = box.getSize(new THREE.Vector3());
            const visCenter = box.getCenter(new THREE.Vector3());
            return {
              id: f.id, kind: f.kind,
              feet: { x: +f.pivot.position.x.toFixed(2), y: +f.pivot.position.y.toFixed(2) },
              hitbox: { w: +hbSize.x.toFixed(2), h: +hbSize.y.toFixed(2), cx: +hbCenter.x.toFixed(2), cy: +hbCenter.y.toFixed(2) },
              visibleMesh: { w: +visSize.x.toFixed(2), h: +visSize.y.toFixed(2), cx: +visCenter.x.toFixed(2), cy: +visCenter.y.toFixed(2) },
            };
          });
        },
      };
      cleanup = () => {
        liveStopped = true;
        window.removeEventListener("resize", onResize);
        renderer.domElement.removeEventListener("pointerdown", onInteractiveClick);
        ringTex.dispose(); ringMat.dispose(); targetRing.geometry.dispose();
        scene.remove(targetRing);
        vectorGeo.dispose(); vectorMat.dispose(); scene.remove(vectorLine);
        for (const line of floorGridGroup.children) { line.geometry.dispose(); }
        (floorGridGroup.children[0] as any)?.material?.dispose(); // one shared LineBasicMaterial
        scene.remove(floorGridGroup);
        for (const f of figs) f.aura?.dispose();
        streakAuras.dispose();
        for (const b of bars.values()) b.destroy();
        barLayer.remove();
        for (const w of shots) { scene.remove(w.mesh); w.mesh.material.dispose(); }
        quad?.dispose();
        for (const t of Object.values(vfxTex)) t?.dispose();
        for (const a of arrows) { scene.remove(a.mesh); a.mesh.material.dispose(); }
        arrowTex?.dispose();
      };
    })().catch((e) => console.error("[spritelab] official scene failed", e));

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      try { cleanup?.(); } catch { /* noop */ }
      try { renderer?.dispose(); } catch { /* noop */ }
      try { if (renderer?.domElement?.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement); } catch { /* noop */ }
      delete (window as any).__spriteOfficial;
    };
  });

  function healAll() { (window as any).__spriteOfficial?.healAll?.(); }
  function attackAll() { (window as any).__spriteOfficial?.attackAll?.(); }
  function hitAll() { (window as any).__spriteOfficial?.hitAll?.(); }
  function buffAll() { (window as any).__spriteOfficial?.buffAll?.(); }
  function cleanseAll() { (window as any).__spriteOfficial?.cleanseAll?.(); }
  function tickTurn() { (window as any).__spriteOfficial?.tickTurn?.(); }
  function toggleChessboard() { chessboardOn = !chessboardOn; }
  function snapToFormationRequest() { (window as any).__spriteOfficial?.snapToFormation?.(); }
  function playAll(a: AnimName) { (window as any).__spriteOfficial?.playAll?.(a); }
  function runLiveBattle() { (window as any).__spriteOfficial?.runLive?.(); }
  function stopLiveBattle() { (window as any).__spriteOfficial?.stopLive?.(); }
  // every animation the currently-rostered heroAnims characters can play
  const officialAnims = $derived.by(() => {
    const set = new Set<AnimName>();
    // in PVP the far side is pvpSlots, not enemySlots — include whichever is
    // actually on screen so the ▶ buttons match the fielded characters
    const far = mode === "pvp" ? pvpSlots : enemySlots;
    for (const id of [...heroSlots, ...far]) {
      if (id) for (const a of animsOf(id)) set.add(a);
    }
    return [...set];
  });
  // The lab is opened from the world map too (Adventure.svelte), inside its stacking context, where
  // the PC HUD - the top bar, the left menu, the quest tracker, the chat - stood over its panels
  // (2026-11-12). Moved to <body> it stands over the whole game UI wherever it was opened from.
  function toBody(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy() { node.remove(); } };
  }
</script>

<div class="wrap" use:toBody>
  <!-- both stages stand in the fight's box of the previewed window (labPort.ts labFrame) -->
  <div class="stage" bind:this={viewerContainer} class:hidden={mode !== "viewer"}
    style:left="{labFrameRect.left}px" style:top="{labFrameRect.top}px" style:width="{labFrameRect.width}px" style:height="{labFrameRect.height}px"></div>
  <div class="stage" bind:this={officialContainer} class:hidden={mode !== "official" && mode !== "live" && mode !== "pvp"}
    style:left="{labFrameRect.left}px" style:top="{labFrameRect.top}px" style:width="{labFrameRect.width}px" style:height="{labFrameRect.height}px"></div>
  {#if mode === "viewer" || mode === "official" || mode === "live" || mode === "pvp"}
    <!-- the box's outline, and the bands where the fight moves a figure in to keep its HP bar inside (a warning; the lab moves nothing) -->
    <div class="portguide" aria-hidden="true"
      style:left="{labFrameRect.left}px" style:top="{labFrameRect.top}px" style:width="{labFrameRect.width}px" style:height="{labFrameRect.height}px">
      {#if labBand}
        <div class="band l" style:width="{labBand.lo}%"></div>
        <div class="band r" style:left="{labBand.hi}%"></div>
      {/if}
      <span class="portlabel">{activePreview.label} · {activePreview.port ? `the fight's box ${Math.round(labStage.w)}x${Math.round(labStage.h)}` : "the whole 16:9 stage"}</span>
    </div>
  {/if}

  {#if mode === "variants"}
    <VariantBrowser />
  {/if}

  <!-- "spells" is the same kind of tab as "variants": its own component with
       its own renderer (Phaser, where the stages above are Three.js), drawing
       into neither shared stage container. See SpellLab.svelte's header. -->
  {#if mode === "spells"}
    <SpellLab />
  {/if}

  <!-- "tryspells" is the real battle over the whole screen (TrySpells.svelte),
       with its own bar and a way back. -->
  {#if mode === "tryspells"}
    <TrySpells onBack={() => (mode = "viewer")} />
  {/if}

  {#if mode === "live"}
    <!-- Combat HUD preview — corner controls only (own transparent Phaser
         canvas, layered above the Three.js stage above via .combathudlayer's
         own z-index inside THIS .wrap's stacking context — see that
         component's own header comment for why it needs its own canvas
         rather than being drawn into the Three.js scene). Placeholder data
         only, per the developer's ask (placeholders for now, only the logic
         matters) — the real wiring (real elapsed time,
         real per-actor skill/cooldown, real hc_speed-backed speed, a real
         pause gate on runLiveBattle's own loop) is what's actually being
         tested here, not the exact spell icon art. -->
    <CombatHudScene
      elapsedSec={hudElapsedSec}
      mapCurrent={1}
      mapTotal={1}
      speed={hudSpeed}
      autoUnlocked={hudAutoUnlocked}
      autoActive={false}
      skills={hudSkills}
      music={getSetting("music")}
      sound={getSetting("sound")}
      onSpeed={setHudSpeed}
      onToggleAuto={() => {}}
      onSetSetting={(key, value) => setSetting(key, value)}
      onPauseChange={hudOnPauseChange}
      onQuit={hudOnQuit}
    />
  {/if}

  {#if !webglOk}
    <div class="fallback">3D not supported in this browser (no WebGL context).</div>
  {/if}
  {#if loadError}
    <div class="loadbox err">Failed to load: {loadError}</div>
  {/if}

  <button class="close" onclick={onClose} aria-label="Close">✕</button>

  <div class="modebar" bind:clientHeight={barH}>
    <button class:active={mode === "viewer"} onclick={() => (mode = "viewer")}>🎯 Viewer</button>
    <button class:active={mode === "official"} onclick={() => (mode = "official")}>🎮 Test</button>
    <button class:active={mode === "live"} onclick={() => (mode = "live")}>🔴 Test Live</button>
    <button class:active={mode === "pvp"} onclick={openPvp}>🥊 PVP Test</button>
    <button class:active={mode === "variants"} onclick={() => (mode = "variants")}>🎨 Variants</button>
    <button class:active={mode === "spells"} onclick={() => (mode = "spells")}>✨ Spells</button>
    <button class:active={mode === "tryspells"} onclick={() => (mode = "tryspells")}>Try Spells</button>
    <span class="buildtag">build 73p · zoom {cam.zoom.toFixed(2)}×</span>
    <label class="labpreview" title="The window the scene is shown in: the fight's box on a PC window of that size, or the phone's whole 16:9 stage">Preview
      <select value={labPreviewId} onchange={(e) => setLabPreview((e.currentTarget as HTMLSelectElement).value)}>
        {#each LAB_PREVIEWS as p (p.id)}<option value={p.id}>{p.label}</option>{/each}
      </select>
    </label>
  </div>

  {#if mode === "viewer"}
    <div class="panel left" class:mini={leftMin} style:top="{barH}px" style:width="{leftMin ? COL_MINI : leftColW}px">
      <div class="panelbar">
        <span class="panelttl">Scene &amp; roster</span>
        <button class="minbtn" onclick={() => (leftMin = !leftMin)} title={leftMin ? "Expand" : "Minimize"}>{leftMin ? "▢" : "—"}</button>
      </div>
      {#if !leftMin}
      <div class="scenepick">
        <label>Dungeon
          <select value={dungeonId} onchange={(e) => switchScene({ dungeonId: (e.target as HTMLSelectElement).value })}>
            {#each DUNGEONS as d (d.id)}<option value={d.id}>{d.label}</option>{/each}
          </select>
        </label>
        <label>Location
          <select value={locationNo} onchange={(e) => switchScene({ locationNo: Number((e.target as HTMLSelectElement).value) })}>
            {#each Array(activeDungeon.locations) as _, i}<option value={i + 1}>{i + 1} · {locName(i + 1)}</option>{/each}
          </select>
        </label>
        <label>Part
          <select value={partNo} onchange={(e) => switchScene({ partNo: Number((e.target as HTMLSelectElement).value) })}>
            {#each Array(activeDungeon.parts) as _, i}<option value={i + 1}>Part {i + 1}{i + 1 > realWave.waveCount ? " · not fought here" : ""}</option>{/each}
          </select>
        </label>
      </div>
      <div class="realwave">
        {#if realWave.exists}
          <div><b>The battle here, wave {partNo} of {realWave.waveCount}{realWave.boss ? " (boss)" : ""}:</b>
            {realWave.enemies.map((e) => `${e.name} ${e.level}`).join(", ")}</div>
          {#if realWave.fallen.length}<div>Fallen from earlier waves (they stay down): {realWave.fallen.map((e) => `${e.name} ${e.level}`).join(", ")}</div>{/if}
          {#each realWave.raisers as r}<div>{r.name}'s {r.skill} raises the fallen of this wave at {r.revivePct}% HP - never an earlier wave's.</div>{/each}
          <button onclick={loadRealWave}>Load this wave's monsters</button>
        {:else}
          <div>A battle at this location has {realWave.waveCount} wave{realWave.waveCount === 1 ? "" : "s"}; it never reaches part {partNo}.</div>
        {/if}
      </div>
      <div class="pubstate">
        {#if !publishedDiff}
          <div>Nothing is published at {sceneKey}.</div>
        {:else if nothingUnpublished(publishedDiff)}
          <div>The published scene at {sceneKey} - what the player sees - is the one shown here.</div>
        {:else}
          <div><b>Shown here is not the published scene:</b>
            {[publishedDiff.heroes.length ? `heroes ${publishedDiff.heroes.map((i) => i + 1).join(", ")}` : "", publishedDiff.enemies.length ? `enemies ${publishedDiff.enemies.map((i) => i + 1).join(", ")}` : "", publishedDiff.setup.length ? publishedDiff.setup.join(", ") : ""].filter(Boolean).join("; ")} differ.</div>
          <button onclick={loadPublished} disabled={loadingPublished}>Load published</button>
        {/if}
        {#if pubNote}<div class="pubnote">{pubNote}</div>{/if}
      </div>
      {#if labWarnings.length}
        <div class="barwarn">
          <b>HP bar out of the box at {activePreview.label}</b> - the fight moves these in (nothing moves here):
          <ul>
            {#each labWarnings as w (w.side + w.slot)}
              <li>{w.side === "hero" ? "Hero" : "Enemy"} {w.slot + 1} ({w.id}): {Math.abs(w.movedPx).toFixed(1)} px {w.movedPx > 0 ? "right" : "left"}</li>
            {/each}
          </ul>
        </div>
      {/if}
      <label class="mappick">Map (background)
        <select value={sceneBg} onchange={(e) => onPickBg((e.target as HTMLSelectElement).value)}>
          {#each allBackgrounds as b (b.url)}<option value={b.url}>{b.label}</option>{/each}
          {#if !allBackgrounds.some((b) => b.url === sceneBg)}<option value={sceneBg}>Custom: {sceneBg}</option>{/if}
        </select>
      </label>
      <div class="custombg">
        <button class="addmaps" onclick={syncMaps}>🗺 Add maps from folder</button>
        {#if syncNote}<span class="syncnote">{syncNote}</span>{/if}
      </div>
      <div class="custombg">
        <input type="text" placeholder="/path/to/custom-map.jpg" bind:value={customBg} />
        <button onclick={() => { onPickBg(customBg.trim()); customBg = ''; }}>Use</button>
      </div>

      <input class="search" type="text" placeholder="Search heroes/enemies…" bind:value={search} />

      <div class="catlist">
        {#each filteredHero as e (e.id)}
          <div class="catrow">
            <span class="badge hero">H</span><span class="catlabel">{e.label}</span>
            <button disabled={!heroSlots.includes(null)} onclick={() => addToRoster("hero", e)}>+ Add</button>
          </div>
        {/each}
        {#each filteredEnemy as e (e.id)}
          <div class="catrow">
            <span class="badge enemy">E</span><span class="catlabel">{e.label}</span>
            <button disabled={!enemySlots.includes(null)} onclick={() => addToRoster("enemy", e)}>+ Add</button>
          </div>
        {/each}
      </div>

      <div class="roster">
        <div class="rosterrow">
          {#each heroSlots as id, i (i)}
            <span class="chip" class:filled={!!id}>
              {id ? (catalogOf("hero", id)?.label ?? id) : `Hero ${i + 1}`}
              {#if id}<button class="chipx" onclick={() => removeFromRoster("hero", i)} aria-label="Remove hero {i + 1}">✕</button>{/if}
            </span>
          {/each}
        </div>
        <div class="rosterrow">
          {#each enemySlots as id, i (i)}
            <span class="chip" class:filled={!!id}>
              {id ? (catalogOf("enemy", id)?.label ?? id) : `Enemy ${i + 1}`}
              {#if id}<button class="chipx" onclick={() => removeFromRoster("enemy", i)} aria-label="Remove enemy {i + 1}">✕</button>{/if}
            </span>
          {/each}
        </div>
      </div>
      {/if}
    </div>

    <div class="panel right" class:mini={rightMin} style:top="{barH}px" style:width="{rightMin ? COL_MINI : rightColW}px">
      <div class="panelbar">
        <span class="panelttl">Camera · ground · shadow</span>
        <button class="minbtn" onclick={() => (rightMin = !rightMin)} title={rightMin ? "Expand" : "Minimize"}>{rightMin ? "▢" : "—"}</button>
      </div>
      {#if !rightMin}
      <div class="sliders">
        <label>Zoom <input type="range" min="0.4" max="4" step="0.05" bind:value={cam.zoom} oninput={onCamInput} /><span>{cam.zoom.toFixed(2)}×</span></label>
        <label>Pan X <input type="range" min="-6" max="6" step="0.05" bind:value={cam.panX} oninput={onCamInput} /><span>{cam.panX.toFixed(2)}</span></label>
        <label>Pan Y <input type="range" min="-6" max="6" step="0.05" bind:value={cam.panY} oninput={onCamInput} /><span>{cam.panY.toFixed(2)}</span></label>
      </div>
      <div class="grouphead">Ground (per-map depth band — tune to the picture)</div>
      <div class="sliders">
        <label>Ground top (far) <input type="range" min="-5" max="5" step="0.05" bind:value={ground.groundTop} oninput={onGroundInput} /><span>{ground.groundTop.toFixed(2)}</span></label>
        <label>Ground bottom (near) <input type="range" min="-5" max="5" step="0.05" bind:value={ground.groundBottom} oninput={onGroundInput} /><span>{ground.groundBottom.toFixed(2)}</span></label>
        <label>Scale far <input type="range" min="0.2" max="1.5" step="0.01" bind:value={ground.scaleFar} oninput={onGroundInput} /><span>{ground.scaleFar.toFixed(2)}×</span></label>
        <label>Scale near <input type="range" min="0.5" max="2.5" step="0.01" bind:value={ground.scaleNear} oninput={onGroundInput} /><span>{ground.scaleNear.toFixed(2)}×</span></label>
      </div>
      <div class="grouphead">Shadow (per-location — soft blob under each figure)</div>
      <div class="sliders">
        <label>Opacity <input type="range" min="0" max="1" step="0.02" bind:value={shadow.opacity} oninput={onShadowInput} /><span>{shadow.opacity.toFixed(2)}</span></label>
        <label>Size <input type="range" min="0.3" max="2.5" step="0.05" bind:value={shadow.size} oninput={onShadowInput} /><span>{shadow.size.toFixed(2)}×</span></label>
      </div>
      <div class="readout">{JSON.stringify({ ...cam, ...ground, ...shadow })}</div>
      <div class="hint2">Layout auto-saves: hero slots share a spot/size/angle regardless of which hero (global by slot); enemies + ground + shadow are the fixed official set per location.</div>
      <div class="sel">{selectedLabel}</div>
      <div class="actions">
        <button onclick={() => rotateSel(-15)}>↺ Rotate</button>
        <button onclick={() => scaleSel(1 / 1.1)}>Size −</button>
        <button onclick={() => scaleSel(1.1)}>Size ＋</button>
        <button onclick={() => rotateSel(15)}>Rotate ↻</button>
        {#if selectedKind === "enemy" && selectedIndex !== null}
          {@const si = selectedIndex}
          <!-- This number is published nowhere; it exists for the
               Export-to-config text below, which the developer pastes into
               config.ts by hand. The battle takes a published figure's own
               `level` only when the scene file carries one (written outside
               this lab), else the config's sceneLevels, else the slot's config
               level (scene-dungeon.ts, 2026-10-28). Saying that on the control
               itself, because a number you can type that changes nothing is
               the same silent lie as a publish that never landed. -->
          <label class="lvl" title="Level for the Export-to-config text only (enemies only). Make live does not publish it: the BATTLE takes the published figure's own level if the scene file has one, else the dungeon config's (sceneLevels, then the slot's level - scene-dungeon.ts). Changing this does not change the fight.">
            Lv
            <input
              type="number" min="1" max="99" step="1"
              value={enemyLevels[si]}
              oninput={(e) => {
                const v = Math.max(1, Math.min(99, Number((e.target as HTMLInputElement).value) || DEFAULT_ENEMY_LEVEL));
                enemyLevels[si] = v;
                scheduleSave();
              }}
            />
            <span class="lvlnote">export only — the fight uses the dungeon's level</span>
          </label>
        {/if}
        <button onclick={resetSelected}>⌂ Reset selected</button>
        <button onclick={removeSelected}>✕ Remove selected</button>
      </div>
      <div class="actions">
        <button disabled={!selectedRow} onclick={toggleRow} title="Position, not side — whichever row this figure is standing on. Only feeds Match all to selected's own target (front = the reference's own height, back = × ROW_SCALE); never moves the figure itself.">
          Row: {selectedRow === "back" ? "Back (smaller)" : selectedRow === "front" ? "Front" : "—"}
        </button>
        <button
          class:primary={matchUnified}
          disabled={!selectedRow}
          onclick={toggleMatchToSelected}
          title={selectedRow
            ? `Drive every OTHER loaded figure's REAL on-screen height (alpha bbox, not frame size) to match the SELECTED figure's own — its own row gets exactly its height, the other row × ${ROW_SCALE}. The selected figure itself never changes. Only changes Size (scaleMult); click again to revert to what it was before.`
            : "Select a figure first — its own height becomes the target for everyone else."}
        >
          🎯 Match all to selected {matchUnified ? "(click to revert)" : ""}
        </button>
        <button
          onclick={doLineUp}
          title="Stand the figures side by side on ONE depth, at the tilt and gap below. The SELECTED figure stays where it is and its side lines up round it; with nothing selected, each side round its figure nearest the middle. Kept on the map; keeps each figure's size, rotation and row. The result is ordinary placement — it publishes exactly like dragging them there by hand."
        >📏 Line up</button>
        <label class="lvl" title="The gap between neighbours in a lined-up side, in % of the map's width.">
          Gap
          <input type="number" min="2" max="40" step="0.5" bind:value={lineUpGapPct} style="width:56px" />
          <span class="lvlnote">% of the map</span>
        </label>
        <label class="lvl" title="Row tilt in degrees: y = y0 + x * tan(angle). 0 is a flat row; the right angle depends on the map's own perspective, which is why it is a slider and not a constant.">
          Tilt
          <input type="range" min="-20" max="20" step="0.5" bind:value={lineUpTilt} />
          <input type="number" min="-20" max="20" step="0.5" bind:value={lineUpTilt} style="width:56px" />
          <span class="lvlnote">°</span>
        </label>
      </div>
      {#if lineUpStatus}<div class="status">{lineUpStatus}</div>{/if}
      {#if matchStatus}<div class="status">{matchStatus}</div>{/if}
      <div class="actions">
        <button onclick={resetCam}>↺ Reset view</button>
        <button onclick={resetGround}>⛰ Reset ground</button>
        <button onclick={copyConfig}>📋 Copy config {copiedNote}</button>
        <button class:primary={yoyoMode !== "auto"} onclick={toggleYoyo} title={YOYO_TITLE}>🔁 Yoyo {yoyoMode.toUpperCase()}</button>
        <button class:primary={maskOff} onclick={toggleMask} title="Turn the flash/recoil/shake off to see the raw clip-to-clip pose jump">
          🎭 Mask {maskOff ? "OFF" : "ON"}
        </button>
      </div>
      <div class="sliders">
        <label>Speed
          <input type="range" min={SPEED_MULT_MIN} max={SPEED_MULT_MAX} step="0.05" bind:value={speedMult} />
          <span>{speedMult.toFixed(2)}x</span>
        </label>
      </div>
      <div class="actions">
        <button class="primary" disabled={renderBusy} onclick={renderAndSaveAll}>💾 Render All → Save Official</button>
      </div>
      <div class="actions">
        <button disabled={renderBusy} onclick={renderSelected}>⬇ Download (selected)</button>
        <button disabled={renderBusy} onclick={renderAllFilled}>⬇ Download (all)</button>
      </div>
      {#if renderStatus}<div class="status">{renderStatus}</div>{/if}
      {#if renderVersions.length}
        <div class="grouphead">Saved renders ({renderVersions.length}) — used by Test Official</div>
        <div class="versions">
          {#each renderVersions as v (v.id)}
            <div class="verrow" class:active={v.id === activeRenderId}>
              <button class="verpick" onclick={() => useVersion(v.id)}>{v.id === activeRenderId ? "● " : ""}{v.label}</button>
              <button class="verdel" title="Delete" aria-label="Delete version" onclick={() => deleteVersion(v.id)}>✕</button>
            </div>
          {/each}
          {#if activeRenderId}<button class="verclear" onclick={clearActiveVersion}>Use folder art instead</button>{/if}
        </div>
      {/if}
      {/if}
    </div>
  <!-- "variants" and "spells" are self-contained tabs with their own
       renderer and their own panels; the Viewer/Test panel stack below
       belongs to the three Three.js modes and must not layer over them. -->
  {:else if mode !== "variants" && mode !== "spells" && mode !== "tryspells"}
    <!-- ...and the Test/Live/PVP panel for the other three. "variants" is
         neither: it is a full-width browser with its own list, so it must fall
         through both branches rather than inherit this one. Written as an
         exclusion rather than by listing the three modes positively, so a
         future scene mode still lands here by default. -->
    <div class="panel official" class:mini={officialMin} style:top="{barH}px" style:width="{officialMin ? COL_MINI : leftColW}px">
      <div class="panelbar">
        <span class="panelttl">{mode === "live" ? "Test Live" : mode === "pvp" ? "PVP Test" : "Test"}</span>
        <button class="minbtn" onclick={() => (officialMin = !officialMin)} title={officialMin ? "Expand" : "Minimize"}>{officialMin ? "▢" : "—"}</button>
      </div>
      {#if !officialMin}
      {#if mode === "pvp"}
        <div class="grouphead">Opposing team — heroes on the far side (front view)</div>
        <div class="actions">
          <button class="primary" onclick={mirrorPvpTeam}>⇄ Mirror my team</button>
          <button onclick={clearPvpTeam}>✕ Clear</button>
        </div>
        <div class="roster">
          <div class="rosterrow">
            {#each pvpSlots as id, i (i)}
              <span class="chip" class:filled={!!id}>
                {id ? (catalogOf("hero", id)?.label ?? id) : `Opp ${i + 1}`}
                {#if id}<button class="chipx" onclick={() => removePvpOpponent(i)} aria-label="Remove opponent {i + 1}">✕</button>{/if}
              </span>
            {/each}
          </div>
        </div>
        <div class="catlist pvpcat">
          {#each fightableHero as e (e.id)}
            <div class="catrow">
              <span class="badge hero">H</span><span class="catlabel">{e.label}</span>
              <button disabled={!pvpSlots.includes(null)} onclick={() => addPvpOpponent(e)}>+ Add</button>
            </div>
          {/each}
        </div>
        <div class="hint2">Your own line-up (the near row, back view) is the roster you set in <b>Viewer</b> — this panel only fills the FAR row. Opposing heroes load exactly the way monsters do (kind "enemy"), which is what gives them the front view and the far spots, so this is a true look-test of hero-vs-hero. Nothing here is saved into the location's scene — it can't affect what "Make changes live" publishes.</div>
      {/if}
      {#if mode === "live"}
        <div class="actions">
          <button class="primary" disabled={liveBusy} onclick={runLiveBattle}>▶ Run Real Battle</button>
          <button disabled={!liveBusy} onclick={stopLiveBattle}>⏹ Stop</button>
          <label class="stepmode"><input type="checkbox" bind:checked={liveStepMode} /> Step-by-step</label>
          <button class="primary" disabled={!liveWaitingStep} onclick={liveNextStep}>⏭ Next Turn</button>
        </div>
        {#if liveStatus}<div class="status">{liveStatus}{liveWaitingStep ? " — click ▶ Next Turn to continue" : ""}</div>{/if}
        {#if currentActorLabel}<div class="status">⏳ Turn: {currentActorLabel}{nextActorLabel ? ` · Next: ${nextActorLabel}` : ""}</div>{/if}
        <div class="hint2">Drives the REAL engine (src/engine — the same ATB/effects/damage that powers the actual game) against a small real hero/enemy fixture roster (cycled to match however many hero/enemy slots are filled here). Watch the yellow ATB bar fill by real SPD, buff/debuff icons count down by real turn duration, DoTs tick, stun skips a turn, and hits/heals pop real numbers. Check "Step-by-step" to pause after every single actor's turn (hero or enemy) until you click Next Turn.</div>
      {/if}
      {#if (mode === "live" || mode === "pvp") && interactiveHasAttacker}
        <div class="grouphead">⚔ Interactive battle</div>
        <div class="status">{activeAttackerLabel ? `Attacker: ${activeAttackerLabel}` : "No eligible attacker in the roster"}</div>
        <div class="status">{interactiveTargetLabel ? `Target: ${interactiveTargetLabel}${interactiveTargetDead ? " (dead)" : ""}` : "No target — click an enemy in the scene"}</div>
        <div class="actions">
          <button disabled={!interactiveTargetLabel || interactiveTargetDead || interactiveBusy} onclick={() => interactiveAttack("attack")}>⚔ Attack</button>
          <button disabled={!interactiveTargetLabel || interactiveTargetDead || interactiveBusy} onclick={() => interactiveAttack("spell1")}>🗡 Spell 1</button>
          <button disabled={!interactiveTargetLabel || interactiveTargetDead || interactiveBusy} onclick={() => interactiveAttack("spell2")}>🗡 Spell 2</button>
          <button disabled={!interactiveTargetLabel || interactiveTargetDead || interactiveBusy} onclick={() => interactiveAttack("spell3")}>🗡 Spell 3</button>
          <button onclick={interactiveClearTarget}>✕ Clear target</button>
          {#if activeAttackerCount > 1}
            <button disabled={interactiveBusy} onclick={cycleAttacker} title="Hand control to the next eligible attacker without attacking">🔁 Next attacker</button>
          {/if}
        </div>
        <div class="hint2">Click an enemy figure in the 3D scene to target it (a red ring marks it), then Attack/Spell — the attacker walks up to that actual target's spot (melee) or stops much farther out and fires an arrow (ranged/Flena), then walks back. A short automatic counter follows before you can act again. Once that full cycle finishes, control automatically hands to the NEXT eligible attacker character in the roster (round-robin) — so clicking Attack/Spell repeatedly makes different characters take turns, or use 🔁 Next attacker to switch without attacking. Scoped to the registered attacker characters only.</div>
        {#if directionsInfo.length}
          <div class="status">Facing: {directionsInfo.map((d) => `${d.id} (${d.kind}) → ${d.dir}`).join(" · ")}</div>
        {/if}
        <div class="actions">
          <label class="stepmode"><input type="checkbox" bind:checked={floorGridOn} /> Floor grid (verify the plane)</label>
          <label class="stepmode"><input type="checkbox" bind:checked={scaleFalloffOn} /> Scale falloff (shrink toward the back)</label>
          <label class="stepmode"><input type="checkbox" bind:checked={showVectorOn} /> Attacker→target vector + angle</label>
          <label class="stepmode"><input type="checkbox" bind:checked={noProjectile} /> No projectile (instant hit, for comparison)</label>
          <button class:primary={maskOff} onclick={toggleMask} title="Turn the flash/recoil/shake off to see the raw clip-to-clip pose jump">
            🎭 Mask {maskOff ? "OFF" : "ON"}
          </button>
          <button class:primary={chessboardOn} onclick={toggleChessboard} title="4v4 chessboard formation vs. the original flat single row per team">
            ♟ Formation {chessboardOn ? "ON" : "OFF"}
          </button>
          <button onclick={snapToFormationRequest} title="Re-arrange every filled slot to its own formation spot (chessboard ON) or flat row (OFF) — doesn't reload art, just repositions what's already loaded">
            🧲 Snap to formation
          </button>
        </div>
        {#if showVectorOn && vectorInfo}<div class="status">Vector: {vectorInfo}</div>{/if}
        <div class="sliders">
          <label>Scale falloff
            <input type="range" min="0" max="0.3" step="0.01" bind:value={scaleFalloff} />
            <span>{scaleFalloff.toFixed(2)}</span>
          </label>
          <label>Arrow speed (Flena)
            <input type="range" min="0.5" max="5" step="0.1" bind:value={arrowSpeedPxMs} />
            <span>{arrowSpeedPxMs.toFixed(1)} px/ms</span>
          </label>
          <label>Arrow release progress
            <input type="range" min="0" max="1" step="0.05" bind:value={arrowReleaseProgress} />
            <span>{arrowReleaseProgress.toFixed(2)}</span>
          </label>
        </div>
        <div class="hint2">Distance/direction are computed in FLOOR space (see DEPTH_SCALE at the top of SpriteLab.svelte) — attack details (floor vs. screen distance, target/stop position, flipX/dir) log to the console on every Attack/Spell click, and again ("arrow released") when a ranged attacker fires.</div>
      {/if}
      <div class="actions">
        <button onclick={attackAll}>⚔ Attack All</button>
        <button onclick={hitAll}>💥 Hit All</button>
        <button onclick={healAll}>💚 Heal All</button>
        <button onclick={buffAll}>🔷 Buff All</button>
        <button onclick={cleanseAll}>🧼 Cleanse All</button>
        <button onclick={tickTurn}>⏭ Tick Turn</button>
        {#each officialAnims.filter((a) => a !== "idle" && a !== "hit") as a (a)}
          <button onclick={() => playAll(a)}>▶ {a}</button>
        {/each}
        <!-- ping-pong playback: plays a take forwards then BACKWARDS instead of
             cutting back to frame 0. Applies to every animated figure, live. -->
        <button class:primary={yoyoMode !== "auto"} onclick={toggleYoyo} title={YOYO_TITLE}>🔁 Yoyo {yoyoMode.toUpperCase()}</button>
        <button class:primary={maskOff} onclick={toggleMask} title="Turn the flash/recoil/shake off to see the raw clip-to-clip pose jump">
          🎭 Mask {maskOff ? "OFF" : "ON"}
        </button>
      </div>
      <div class="sliders">
        <label>Speed
          <input type="range" min={SPEED_MULT_MIN} max={SPEED_MULT_MAX} step="0.05" bind:value={speedMult} />
          <span>{speedMult.toFixed(2)}x</span>
        </label>
      </div>
      {#if mode === "official"}
      <button class="makelive" onclick={makeLive}>🔴 Make changes live · Loc {locationNo} · Part {partNo}</button>
      {/if}
      {#if liveNote}<div class="livenote">{liveNote}</div>{/if}
      <div class="hint2">Publishes THIS location's background + camera + positions as the OFFICIAL scene for that dungeon stage. The real battle renders it (your combatants stand on these spots). Not published → the battle keeps its own arena.</div>

      <div class="grouphead">Export to config — enemy roster only, writes nothing anywhere</div>
      <button class="makelive" onclick={exportEnemyConfig}>📋 Export enemy config · {activeDungeon.label} Loc {locationNo} · all parts</button>
      <div class="hint2">Reads every part's saved enemy roster for this location and generates the real `enemies:`/`stages:` TypeScript shape — paste it straight into that dungeon's def in config.ts. Never touches config.ts, Battle.svelte, or the engine; heroes are ignored.</div>
      {#if exportedConfig}
        <textarea class="exportout" readonly value={exportedConfig}></textarea>
        <div class="actions">
          <button onclick={copyExportedConfig}>📋 Copy</button>
          {#if exportCopiedNote}<span class="status">{exportCopiedNote}</span>{/if}
        </div>
      {/if}

      {#if renderVersions.length}
        <div class="grouphead">Saved renders — click to preview here</div>
        <div class="versions">
          {#each renderVersions as v (v.id)}
            <div class="verrow" class:active={v.id === activeRenderId}>
              <button class="verpick" onclick={() => useVersion(v.id)}>{v.id === activeRenderId ? "● " : ""}{v.label}</button>
              <button class="verdel" title="Delete" aria-label="Delete version" onclick={() => deleteVersion(v.id)}>✕</button>
            </div>
          {/each}
          {#if activeRenderId}<button class="verclear" onclick={clearActiveVersion}>Use folder art instead</button>{/if}
        </div>
      {:else}
        <div class="hint2">No saved renders yet — go to Viewer, place figures + tune the angle, then hit <b>💾 Save render (all)</b>. It'll appear here to preview.</div>
      {/if}
      <div class="hint2">Same scene/positions/camera as the Viewer — figures are your 2D renders instead of the 3D models (the "is 2D good enough" test). Art = active saved render, else folder art, else existing 2D.</div>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* over the whole game UI (moved to <body> by toBody): above the HUD and the tutorial coach (965), below the error toast (1200) */
  .wrap { position: fixed; inset: 0; z-index: 1100; background: #04040a; overflow: hidden; }
  /* placed by labFrameRect (the fight's box of the previewed window); the box's outline drawn by .portguide */
  .stage { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
  .stage.hidden { display: none; }
  .portguide { position: absolute; z-index: 1; pointer-events: none; outline: 1px solid rgba(232,196,118,0.7); outline-offset: 0; }
  .portguide .band { position: absolute; top: 0; bottom: 0; background: rgba(255,70,70,0.14); }
  .portguide .band.l { left: 0; border-right: 1px dashed rgba(255,110,110,0.8); }
  .portguide .band.r { right: 0; border-left: 1px dashed rgba(255,110,110,0.8); }
  .portlabel { position: absolute; left: 50%; bottom: 4px; transform: translateX(-50%); white-space: nowrap;
    font: 700 10px Manrope, sans-serif; color: rgba(255,217,130,0.85); background: rgba(0,0,0,0.55); padding: 2px 7px; border-radius: 5px; }
  .labpreview { display: flex; align-items: center; gap: 5px; font: 700 11px Manrope, sans-serif; color: #cde;
    background: rgba(10,10,10,0.7); border: 1px solid rgba(232,196,118,0.3); border-radius: 8px; padding: 3px 8px; }
  .labpreview select { font: 700 11px Manrope, sans-serif; color: #f3e2bf; background: rgba(20,18,14,0.85);
    border: 1px solid rgba(232,196,118,0.45); border-radius: 6px; padding: 2px 4px; }
  .pubstate, .barwarn { margin: 4px 0; padding: 4px 6px; font-size: 11px; line-height: 1.35; border: 1px solid #555; border-radius: 4px; color: rgba(255,255,255,0.8); }
  .pubstate button { margin-top: 3px; }
  .pubnote { color: #ffd982; }
  .barwarn { border-color: rgba(255,110,110,0.7); }
  .barwarn ul { margin: 2px 0 0; padding-left: 16px; }
  .fallback, .loadbox {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    color: #f3e2bf; font: 700 14px Manrope, sans-serif; background: rgba(0,0,0,0.6);
    padding: 10px 16px; border-radius: 8px;
  }
  .loadbox.err { color: #ff9a9a; }
  .close {
    position: absolute; right: 16px; top: 16px; z-index: 5; width: 34px; height: 34px;
    border-radius: 50%; border: 1px solid rgba(232,196,118,0.5);
    background: rgba(10,10,10,0.7); color: #f3e2bf; font: 700 14px sans-serif; cursor: var(--cursor-pointer);
  }
  .modebar { position: absolute; left: 16px; top: 16px; z-index: 5; display: flex; gap: 6px; align-items: center; }
  .buildtag { font: 700 10px Manrope, sans-serif; color: rgba(255,217,130,0.75); background: rgba(0,0,0,0.5); padding: 3px 7px; border-radius: 6px; }
  .modebar button {
    font: 700 12px Manrope, sans-serif; color: #cde; cursor: var(--cursor-pointer);
    background: rgba(10,10,10,0.7); border: 1px solid rgba(232,196,118,0.3); border-radius: 8px; padding: 6px 10px;
  }
  .modebar button.active { color: #ffd982; border-color: rgba(232,196,118,0.85); }

  .panel {
    position: absolute; bottom: 16px; z-index: 5;
    background: rgba(8,8,6,0.85); border: 1px solid rgba(232,196,118,0.3); border-radius: 10px;
    padding: 12px; display: flex; flex-direction: column; gap: 8px;
  }
  /* LEFT (scene + roster): a touch wider. Capped + scrollable — without this,
     a tall roster/catalog in a normal (non-fullscreen) window grows past the
     top of the viewport and gets clipped invisible by .wrap's overflow:hidden
     instead of just scrolling. */
  .panel.left { left: 16px; width: min(324px, 44vw); max-height: calc(100dvh - 96px); overflow-y: auto; overflow-x: visible; }
  /* RIGHT (sliders): a touch narrower, keeps its scroll (lots of sliders). */
  .panel.right { right: 16px; width: min(276px, 38vw); max-height: calc(100dvh - 96px); overflow: auto; }
  /* header bar with the minimize button */
  .panelbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .panelttl { font: 800 11px Manrope, sans-serif; color: rgba(232,196,118,0.85); letter-spacing: 0.3px; }
  .minbtn { font: 800 12px monospace; color: #f3e2bf; cursor: var(--cursor-pointer); width: 22px; height: 20px;
    background: rgba(40,36,28,0.9); border: 1px solid rgba(232,196,118,0.45); border-radius: 5px;
    display: flex; align-items: center; justify-content: center; line-height: 1; }
  /* minimized → just the header bar, no scroll box */
  .panel.mini { max-height: none; overflow: visible; padding-bottom: 10px; }
  .panel label { font: 600 11px Manrope, sans-serif; color: rgba(255,255,255,0.75); display: flex; flex-direction: column; gap: 2px; }
  .panel select, .search {
    font: 700 12px Manrope, sans-serif; color: #f3e2bf; background: rgba(20,18,14,0.85);
    border: 1px solid rgba(232,196,118,0.45); border-radius: 6px; padding: 5px 8px;
  }
  .scenepick { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
  .mappick { margin-top: 2px; }
  .realwave { margin: 4px 0; padding: 4px 6px; font-size: 11px; line-height: 1.35; border: 1px solid #555; border-radius: 4px; }
  .realwave button { margin-top: 3px; }
  .custombg { display: flex; gap: 4px; align-items: stretch; }
  .custombg input { flex: 1; font: 600 11px Manrope, sans-serif; color: #f3e2bf; background: rgba(20,18,14,0.85); border: 1px solid rgba(232,196,118,0.35); border-radius: 6px; padding: 4px 6px; }
  .custombg button { font: 700 11px Manrope, sans-serif; color: #f3e2bf; background: rgba(40,36,28,0.9); border: 1px solid rgba(232,196,118,0.45); border-radius: 6px; padding: 4px 8px; cursor: var(--cursor-pointer); }
  .catlist { display: flex; flex-direction: column; gap: 4px; }
  /* PVP opponent picker sits inside the (uncapped) Test panel — cap just this
     list so a growing hero roster can't push the panel off-screen. */
  .catlist.pvpcat { max-height: 168px; overflow-y: auto; }
  .addmaps { flex: 1; font: 700 11px Manrope, sans-serif; color: #f3e2bf; cursor: var(--cursor-pointer);
    background: linear-gradient(180deg, rgba(40,36,28,0.9), rgba(20,18,14,0.9));
    border: 1px solid rgba(232,196,118,0.5); border-radius: 6px; padding: 5px 8px; }
  .syncnote { font: 600 10px Manrope, sans-serif; color: #9fe0a0; align-self: center; }
  .catrow { display: flex; align-items: center; gap: 6px; font: 600 11px Manrope, sans-serif; color: #f3e2bf; }
  .catlabel { flex: 1; }
  .badge { font: 800 9px monospace; width: 16px; height: 16px; border-radius: 4px; display: flex; align-items: center; justify-content: center; }
  .badge.hero { background: rgba(120,190,255,0.25); color: #9fe0ff; }
  .badge.enemy { background: rgba(255,120,120,0.25); color: #ff9a9a; }
  .catrow button {
    font: 700 10px Manrope, sans-serif; color: #f3e2bf; cursor: var(--cursor-pointer);
    background: linear-gradient(180deg, rgba(20,18,14,0.85), rgba(8,8,6,0.9));
    border: 1px solid rgba(232,196,118,0.45); border-radius: 6px; padding: 3px 6px;
  }
  .catrow button:disabled { opacity: 0.4; cursor: var(--cursor); }
  .roster { display: flex; flex-direction: column; gap: 4px; }
  .rosterrow { display: flex; flex-wrap: wrap; gap: 4px; }
  .chip {
    font: 600 10px Manrope, sans-serif; color: rgba(255,255,255,0.5); background: rgba(255,255,255,0.05);
    border: 1px dashed rgba(255,255,255,0.2); border-radius: 999px; padding: 3px 8px;
    display: flex; align-items: center; gap: 4px;
  }
  .chip.filled { color: #ffd982; background: rgba(232,196,118,0.12); border: 1px solid rgba(232,196,118,0.4); }
  .chipx { background: none; border: none; color: inherit; cursor: var(--cursor-pointer); font: 700 10px sans-serif; padding: 0; }
  .sliders { display: flex; flex-direction: column; gap: 6px; }
  .sliders label { display: grid; grid-template-columns: 1fr 2fr auto; align-items: center; gap: 8px; font-size: 11px; }
  .sliders span { color: #ffd982; font: 700 11px monospace; text-align: right; }
  .readout {
    font: 10px/1.4 monospace; color: rgba(200,220,255,0.7); background: #050504;
    border-radius: 6px; padding: 6px 8px; max-height: 44px; overflow: auto; word-break: break-all;
  }
  .exportout {
    width: 100%; box-sizing: border-box; resize: vertical;
    font: 11px/1.5 monospace; color: #d8f0d8; background: #050504;
    border: 1px solid rgba(232,196,118,0.35); border-radius: 6px; padding: 8px;
    min-height: 90px; white-space: pre;
  }
  .sel { font: 600 11px Manrope, sans-serif; color: #cde; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .actions button {
    font: 700 11px Manrope, sans-serif; color: #f3e2bf; cursor: var(--cursor-pointer);
    background: linear-gradient(180deg, rgba(20,18,14,0.85), rgba(8,8,6,0.9));
    border: 1px solid rgba(232,196,118,0.45); border-radius: 8px; padding: 6px 10px;
  }
  .actions button:disabled { opacity: 0.5; cursor: var(--cursor); }
  .actions button.primary { background: linear-gradient(180deg, #ffd982, #cf8a2a); color: #201607; border-color: #ffe6a8; }
  .lvl {
    display: flex; align-items: center; gap: 5px;
    font: 700 11px Manrope, sans-serif; color: #f3e2bf;
    background: linear-gradient(180deg, rgba(20,18,14,0.85), rgba(8,8,6,0.9));
    border: 1px solid rgba(232,196,118,0.45); border-radius: 8px; padding: 5px 8px;
  }
  .lvl input { width: 38px; font: 700 11px Manrope, sans-serif; color: #f3e2bf; background: rgba(0,0,0,0.35); border: 1px solid rgba(232,196,118,0.3); border-radius: 5px; padding: 3px 4px; }
  .lvlnote { font: 600 9px Manrope, sans-serif; color: rgba(243,226,191,0.6); max-width: 120px; line-height: 1.15; }
  /* pre-line: both of these carry a "⚠ ..." line per finding now, one per
     line. Without it every warning runs into the last one. */
  .status { font: 600 11px Manrope, sans-serif; color: #b8ffb0; white-space: pre-line; }
  .makelive {
    font: 800 12px Manrope, sans-serif; color: #fff; cursor: var(--cursor-pointer); text-align: left;
    background: linear-gradient(180deg, #d3382f, #8f1f1a); border: 1px solid #ff6a5a;
    border-radius: 8px; padding: 8px 11px; box-shadow: 0 0 0 1px rgba(0,0,0,0.3);
  }
  .makelive:hover { filter: brightness(1.12); }
  .livenote { font: 700 11px Manrope, sans-serif; color: #ffd982; white-space: pre-line; }
  /* OFFICIAL (Test/Test Live/PVP Test actions): plenty of content (attack
     buttons, roster, sliders, saved renders) — same cap+scroll as the other
     two, for the same reason (never clipped invisible in a short window). */
  .panel.official { left: 16px; width: min(420px, 60vw); max-height: calc(100dvh - 96px); overflow-y: auto; overflow-x: visible; }
  .hint2 { font: 500 11px/1.5 Manrope, sans-serif; color: rgba(255,255,255,0.65); }
  .versions { display: flex; flex-direction: column; gap: 4px; }
  .verrow { display: flex; gap: 4px; align-items: stretch; }
  .verrow.active .verpick { border-color: #ffd982; color: #ffe6a8; }
  .verpick {
    flex: 1; text-align: left; font: 700 11px Manrope, sans-serif; color: #f3e2bf; cursor: var(--cursor-pointer);
    background: rgba(16,15,12,0.7); border: 1px solid rgba(232,196,118,0.35); border-radius: 6px; padding: 5px 8px;
  }
  .verdel {
    font: 700 11px Manrope, sans-serif; color: #ff9a9a; cursor: var(--cursor-pointer);
    background: rgba(30,10,10,0.6); border: 1px solid rgba(255,120,120,0.4); border-radius: 6px; padding: 5px 8px;
  }
  .verclear {
    font: 600 10px Manrope, sans-serif; color: rgba(255,255,255,0.7); cursor: var(--cursor-pointer);
    background: transparent; border: 1px dashed rgba(255,255,255,0.3); border-radius: 6px; padding: 4px 8px; margin-top: 2px;
  }
  /* COMPACT dev chrome (2026-11-11): the lab's own controls kept small, flush
     to the window's edges and see-through until hovered, so they cover as
     little of the fight's box as possible. Layout and behaviour unchanged;
     these rules only override sizes set above. */
  .close { right: 4px; top: 4px; width: 24px; height: 24px; font-size: 11px; }
  /* THE LAB'S LAYOUT (2026-11-12): the mode bar is a strip along the top (its height, bound to barH,
     moves everything below it), the panels are columns below it at the window's sides - the full
     height, scrolling inside themselves - and the stage stands whole in the room between them
     (labFit). The columns' widths are set inline from leftColW / rightColW. */
  .modebar { left: 0; top: 0; right: 32px; padding: 4px; gap: 3px; flex-wrap: wrap; box-sizing: border-box; }
  .modebar button { font-size: 10px; padding: 2px 6px; border-radius: 5px; }
  .buildtag { font-size: 9px; padding: 2px 5px; }
  .labpreview, .labpreview select { font-size: 10px; padding: 1px 4px; border-radius: 5px; }
  .panel { bottom: 0; padding: 0 6px 6px; gap: 4px; border-radius: 0; box-sizing: border-box;
    background: rgba(8,8,6,0.94); max-height: none; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; }
  .panel.left, .panel.official { left: 0; border-left: none; max-height: none; overflow-x: hidden; overflow-y: auto; }
  .panel.right { right: 0; border-right: none; max-height: none; overflow-x: hidden; overflow-y: auto; }
  .panel.mini.left, .panel.mini.official, .panel.mini.right { overflow: visible; }
  /* a scrollbar you can see and grab when a panel's content is taller than the window */
  .panel { scrollbar-width: auto; scrollbar-color: rgba(232,196,118,0.7) rgba(255,255,255,0.08); }
  .panel::-webkit-scrollbar { width: 10px; }
  .panel::-webkit-scrollbar-track { background: rgba(255,255,255,0.08); }
  .panel::-webkit-scrollbar-thumb { background: rgba(232,196,118,0.7); border-radius: 5px; }
  .panel .panelbar { position: sticky; top: 0; z-index: 2; background: rgba(8,8,6,0.98); padding: 5px 0 3px; }
  /* folded: a thin strip, the button on top and the title down it */
  .panel.mini { bottom: auto; padding: 0 3px 6px; overflow: visible; }
  .panel.mini .panelbar { flex-direction: column; gap: 6px; }
  .panel.mini .minbtn { order: -1; }
  .panel.mini .panelttl { writing-mode: vertical-rl; white-space: nowrap; }
  .panelttl { font-size: 10px; }
  .minbtn { width: 18px; height: 16px; font-size: 10px; border-radius: 4px; }
  .panel label { font-size: 10px; gap: 1px; }
  .panel select, .search { font-size: 10px; padding: 2px 4px; border-radius: 4px; }
  .panel button { font-size: 10px; }
  .scenepick { gap: 3px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .scenepick label { min-width: 0; }
  .scenepick select { width: 100%; min-width: 0; }
  .pubstate, .barwarn, .realwave { margin: 1px 0; padding: 2px 4px; font-size: 10px; line-height: 1.25; }
  .barwarn ul { padding-left: 12px; }
  .custombg input, .custombg button, .addmaps { font-size: 10px; padding: 2px 5px; border-radius: 4px; }
  .catlist { gap: 1px; }
  .catrow { gap: 4px; font-size: 10px; }
  .catrow button { font-size: 9px; padding: 1px 4px; border-radius: 4px; }
  .badge { width: 13px; height: 13px; font-size: 8px; }
  .roster { gap: 2px; }
  .rosterrow { gap: 2px; }
  .chip { font-size: 9px; padding: 1px 5px; }
  .sliders { gap: 2px; }
  .sliders label { grid-template-columns: 70px 1fr auto; gap: 4px; font-size: 10px; }
  .sliders input[type="range"] { height: 12px; margin: 0; min-width: 0; }
  .sliders span { font-size: 9px; }
  .readout { font-size: 9px; padding: 2px 4px; max-height: 30px; }
  .exportout { font-size: 10px; padding: 4px; min-height: 60px; }
  .sel { font-size: 10px; }
  .actions { gap: 3px; }
  .actions button { font-size: 10px; padding: 2px 6px; border-radius: 5px; }
  .panel label.lvl, .panel label.stepmode { flex-direction: row; align-items: center; }
  .lvl { font-size: 10px; padding: 1px 5px; gap: 3px; border-radius: 5px; }
  .lvl input { width: 32px; font-size: 10px; padding: 1px 2px; }
  .lvl input[type="range"] { width: 60px; }
  .lvlnote { font-size: 8px; max-width: 80px; }
  .status, .livenote { font-size: 10px; }
  .makelive { font-size: 10px; padding: 4px 7px; border-radius: 5px; }
  .hint2 { font-size: 9px; line-height: 1.3; }
  .verpick, .verdel { font-size: 10px; padding: 2px 5px; }
  .verclear { font-size: 9px; padding: 2px 5px; }
  .panel .grouphead { font-size: 10px; margin: 0; }
</style>
