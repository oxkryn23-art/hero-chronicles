// The shape of shared.js for the TypeScript side: its constants and pure
// functions exactly, its Phaser builders loosely (the module never imports
// Phaser, and the tests drive the builders with recording stubs, not a real
// scene). Keep in step with the .js file.
import type { GearSlot, Rarity } from "../../../../src/game/types";

export { DESIGN_W, DESIGN_H, GOLD_HEX } from "../ui/designSpace";
export { ELEMENT_GLOW } from "../elementGlow";

/** A Phaser scene, a container/group, or a game object, as these builders take them. */
type PhaserScene = any;
type PhaserGroup = any;
type PhaserObject = any;

export interface Box { x: number; y: number; w: number; h: number }

export declare const INSET: number;
export declare const GEAR_TILE_SIZE: number;
export declare const GEAR_TILE_SPACING: number;
export declare const ITEM_ICON_SIZE: number;
export declare const TILE_CAPTION_H: number;

export declare const DEPTH_CONTENT_MAX: number;
export declare const DEPTH_MODAL_OVERLAY: number;
export declare const DEPTH_MODAL_WINDOW: number;
export declare const DEPTH_DIALOG_OVERLAY: number;
export declare const DEPTH_DIALOG: number;
export declare const DEPTH_CONFIRM_OVERLAY: number;
export declare const DEPTH_CONFIRM: number;

export declare const GOLD: number;
export declare const GOLD_ACTIVE: number;
export declare const GOLD_TEXT_DARK: string;
export declare const TEXT_PRIMARY: string;
export declare const TEXT_SECONDARY: string;
export declare const TEXT_UNIFIED: string;
export declare const GOLD_DIM: number;
export declare const TEXT_DIM: string;
export declare const DIFF_POSITIVE: string;
export declare const DIFF_NEGATIVE: string;
export declare const BADGE_RED: number;
export declare const BADGE_TEXT: string;

// Looked up by whatever rarity string a piece or hero carries, a fallback after
// it: every rarity is there, and any other string reads undefined.
type ByRarity<V> = Readonly<Record<Rarity, V>> & Readonly<Record<string, V>>;
export declare const RARITY_COLOR: ByRarity<string>; // rarityGlow.ts
export declare const RARITY_RANK: ByRarity<number>;

/** "#RRGGBB" -> 0xRRGGBB. */
export declare function hexToInt(hex: string | number): number;

/** The pieces the gear selector lists for one slot of one hero: the hero's own class only, best first. */
export declare function gearForSelector<
  T extends { slot: string; class?: string | null; rarity?: string | null; requiredLevel?: number; level?: number },
>(gear: readonly T[], slot: string, heroClass: string | null | undefined): T[];

export declare const CLASS_ATK_LABEL: Readonly<Record<string, string>>;
export declare const GEAR_STAT_LABEL: Readonly<Record<string, string>>;

export interface Substat { stat: string; percent?: boolean; value: number }
export declare function labelForSubstat(sub: Substat, gearClass?: string | null): string;
export declare function formatSubstatValue(sub: Substat): string;

export type StatKey = "hp" | "atk" | "def" | "spd" | "critRate" | "critDmg" | "acc" | "res";
export declare const STAT_KEYS: StatKey[];

/** A hero's full 8-stat block from its pre-gear base plus equipped pieces: gear.ts's applyGear, ported. */
export declare function simulateStats(
  baseStats: Partial<Record<StatKey, number>>,
  equippedPieces: readonly ({ substats?: readonly Substat[]; baseDamage?: number } | null | undefined)[],
): Record<StatKey, number>;

export declare const GEAR_SLOT_LABEL: Readonly<Record<GearSlot, string>> & Readonly<Record<string, string>>;
/** "Legendary Ring". */
export declare function gearDisplayName(g: { rarity?: string; slot: string }): string;

export declare const ELEMENT_TINT: Readonly<Record<"water" | "fire" | "wind" | "light" | "dark", number>>;

/** cap-height -> fontSize (Cinzel/Manrope cap ratio ~0.72). */
export declare const fsFromCap: (cap: number) => number;

export declare const PANEL: { x: number; y: number; w: number; h: number };
export declare const HERO_BLOCK: {
  x: number;
  nameY: number; nameCap: number;
  rarityY: number; rarityCap: number;
  chipY: number; chipH: number;
  chip1X: number; chip1W: number;
  chip2X: number; chip2W: number;
};
export declare const HEROES_BAR: {
  headingX: number; headingY: number; headingCap: number;
  dividerX: number; dividerY: number; dividerW: number;
  tileX: number; tileY: number; tileSize: number;
  spacing: number;
  tileCount: number;
  chevronX: number; chevronW: number;
  chevronPrevX: number;
};

export declare const AURA_ALPHA: number;
export declare const FRAME_FILL_INSET: number;
export declare const FRAME_LINE_RADIUS: number;
export declare const FRAME_FILL_RADIUS: number;

// ---- Phaser builders: typed loosely, see the header.

export declare function addOverlayBlocker(scene: PhaserScene, depth?: number): PhaserObject;
export declare function buildNotificationBadge(scene: PhaserScene, group: PhaserGroup, x: number, y: number, count: number): void;
export declare function buildHomeButton(scene: PhaserScene, group: PhaserGroup | null, x: number, y: number, size: number, onClick: () => void): PhaserObject;
export declare function buildBackButton(scene: PhaserScene, group: PhaserGroup | null, x: number, y: number, size: number, onClick: () => void): PhaserObject;
export declare const PADLOCK_TEXTURE: string;
export declare function drawPadlock(
  scene: PhaserScene,
  group: PhaserGroup | null,
  cx: number,
  cy: number,
  opts?: { scale?: number; color?: number; alpha?: number },
): PhaserObject;
export declare function fitImage(img: PhaserObject, boxW: number, boxH?: number): PhaserObject;
export declare function nineFrame(scene: PhaserScene, x: number, y: number, w: number, h: number, key: string): PhaserObject;
export declare function applyTileAura(
  scene: PhaserScene,
  group: PhaserGroup | null,
  x: number,
  y: number,
  size: number,
  colorHex: string | number | null | undefined,
  opts?: { inset?: number; alpha?: number },
): PhaserObject | null;
export declare function rarityGlowKey(scene: PhaserScene, rarity: string, w: number, h: number): string;
export declare function buildItemTile(
  scene: PhaserScene,
  group: PhaserGroup | null | undefined,
  x: number,
  y: number,
  size: number,
  item: { rarity?: string; iconKey?: string } | null | undefined,
  opts?: { frameTint?: number; iconSize?: number; iconOffsetY?: number },
): PhaserObject;
export declare function buildPanelBackdrop(scene: PhaserScene, group: PhaserGroup | null, x: number, y: number, w: number, h: number): PhaserObject;
export declare function maskRounded(scene: PhaserScene, group: PhaserGroup | null, img: PhaserObject, boxes: Box | Box[], radius?: number): PhaserObject;
export declare function createFramedPanel(
  scene: PhaserScene,
  group: PhaserGroup | null,
  x: number,
  y: number,
  w: number,
  h: number,
  frameKey: string,
  fillOptions?: { backdrop?: boolean; color?: number; alpha?: number; inset?: number; radius?: number } | null | false,
): PhaserObject;
export declare function buildMainPanel(scene: PhaserScene, group: PhaserGroup | null): PhaserObject;
export declare function buildChip(
  scene: PhaserScene,
  group: PhaserGroup,
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: {
    active?: boolean;
    iconKey?: string | null;
    iconSize?: number;
    iconTint?: number;
    text?: string;
    bold?: boolean;
    fontSize?: number;
    color?: string;
    missing?: Set<string>;
    missingLabel?: string;
  },
): PhaserObject;
export declare function buildHeroBlock(scene: PhaserScene, group: PhaserGroup, hero: any, missing?: Set<string>): void;
export declare function buildTile(scene: PhaserScene, group: PhaserGroup | null, x: number, y: number, size: number, selected: boolean, tint?: number): PhaserObject;
export declare function buildHeroTile(
  scene: PhaserScene,
  group: PhaserGroup | null,
  x: number,
  y: number,
  size: number,
  hero: any,
  selected: boolean,
  onClick: (() => void) | null,
  showDot?: boolean,
  opts?: { dim?: boolean; inset?: number; aura?: boolean; glyphSize?: number },
): void;
export declare function setupClickOutsideToClose(scene: PhaserScene, onClose: () => void, isBlocked?: () => boolean): void;
export declare function setupHeroesBarSwipe(scene: PhaserScene, onSwipeNext: () => void, isBlocked?: () => boolean): void;
