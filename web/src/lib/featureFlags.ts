// One place to flip client-side feature switches.

/**
 * The Music/Sound volume sliders (social/Settings.svelte's own AUDIO section,
 * CombatHudScene.js's in-battle Pause window) render while this is true.
 * They now control something: `web/src/lib/audio/` reads both values and the
 * engine re-reads them on every settings change (2026-09-08). What they do NOT
 * yet control are real recordings — every cue is a placeholder tone. This flag only governs whether the sliders are SHOWN. Was `false` (hidden — dragging a slider
 * connected to nothing is its own real UI defect) until 2026-09-01, when
 * the developer explicitly asked to have them back regardless. settingsStore.ts's
 * `music`/`sound` values, their persistence, and their tests are all left
 * fully intact either way — only the two RENDER call sites are gated — so
 * flipping this is always a one-line change, not a rebuild. Both consuming
 * scenes collapse their layout around the hidden section when this is false
 * rather than leaving an empty gap.
 */
export const AUDIO_SETTINGS_ENABLED = true;

/**
 * The PC layout's world map stands in the village's own screen: ADVENTURE swaps
 * the island for the map under the same HUD, with no loading and no scene switch
 * (world/sharedMap.ts, MapLayer.svelte). False gives the PC the screen it had
 * before, the one the phone keeps either way: this one line.
 */
export const ADVENTURE_IN_VILLAGE = true;

/**
 * The PC fight fills the world map's rectangle, with the top bar, the side menu and the
 * chat around it (combat/battlePort.ts). On in every build, the release too: the developer
 * approved it for the official test (2026-11-01). The phone keeps the whole
 * screen either way. False gives the PC the fight on the whole screen: this one line.
 */
export const BATTLE_IN_VIEWPORT: boolean = true;

/**
 * The kit's looks of three windows, kept in reserve (the developer, 2026-11-01: he
 * liked the older art better). True gives a window back the kit's look of 138d551d,
 * each with this one line; off the PC layout they never change. Drop Info (DropInfo.svelte), the region menu
 * (Adventure.svelte), the unit's window and the spell window (UnitStats.svelte,
 * SkillInfo.svelte).
 */
export const KIT_DROP_INFO: boolean = false;
export const KIT_REGION_MENU: boolean = false;
export const KIT_UNIT_WINDOW: boolean = false;

/**
 * What the chapter card (LocationIntro.svelte) shows under itself: the fight's real
 * scene - its map, its monsters and the heroes, the HUD still hidden - either
 * "soft", a little blurred and darkened so the words stand off it (the default,
 * the developer's 2026-11-02 brief), or "sharp", the scene as it is with only a
 * band of shade behind the words. This one line.
 */
export const CHAPTER_CARD_BACKDROP: "soft" | "sharp" = "soft";

/**
 * The Profile's achievements: the PC window's grid and the phone's row of tiles with its heading. Off by the
 * developer's call of 2026-11-12: all eight are hard-coded padlocks, there is no achievement system (no backend, no
 * conditions, no rewards). Off, the PC window shrinks to the player's column and the phone window ends under the
 * cards - no empty room, no heading. The tiles' code and the pictures in ui/achievements/ stay; true brings them
 * back once a real system lights them.
 */
export const ACHIEVEMENTS_VISIBLE: boolean = false;
