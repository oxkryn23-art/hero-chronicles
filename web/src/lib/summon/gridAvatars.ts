/**
 * What the ×10 summon result grid draws for each pull.
 *
 * The head avatar on its element's aura - the tile team select and the
 * victory chest draw - painted as a plain square the size of the tile's
 * interior (SummonResultScene.js puts it inside a frame_slot at an 8 px
 * inset, exactly where the portrait went). A pull whose hero has no avatar
 * gets null here and the tile keeps its portrait.
 */
import { avatarOf, avatarMaskOf } from "../heroArt";
import type { AvatarSpec } from "../ui/heroAvatar";

/**
 * A baked kind (bakedArt.ts): the old 128 tile less its 8 px inset on both
 * sides. The tile is 96 since 2026-11-12; the scene draws this one at its 80.
 */
export const GRID_AVATAR_PX = 128 - 8 * 2;

/** `heroId` is the pulled hero's template id - a variant's own, which seeds its aura. */
export function gridAvatarSpec(p: { heroId: string; element: string | null }): AvatarSpec | null {
  const avatarUrl = avatarOf(p.heroId);
  if (!avatarUrl) return null;
  return {
    avatarUrl,
    avatarMaskUrl: avatarMaskOf(p.heroId),
    seedId: p.heroId,
    element: p.element ?? null,
    size: GRID_AVATAR_PX,
    framed: false,
  };
}
