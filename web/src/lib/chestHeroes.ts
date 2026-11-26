/**
 * What the victory chest's hero panels draw for each hero of the run.
 *
 * The head avatar, as on the Heroes bar and in team select: the variant's own
 * colours on its element's aura, painted as a plain square that sits under
 * `/chest/avatar-frame.png` (the frame's interior is transparent, so the square
 * fills the whole box and the carving masks its edge). A hero with no avatar
 * gets null here and the panel keeps its portrait.
 */
import { avatarOf, avatarMaskOf } from "./heroArt";
import type { AvatarSpec } from "./ui/heroAvatar";

/** Painted size in design px; the panel's box is 7cqw, ~112 px at 1600 wide. */
export const CHEST_AVATAR_PX = 128;

/** `id` is the hero's template id - a variant's own, which seeds its aura. */
export function chestAvatarSpec(h: { id: string; element: string | null }): AvatarSpec | null {
  const avatarUrl = avatarOf(h.id);
  if (!avatarUrl) return null;
  return {
    avatarUrl,
    avatarMaskUrl: avatarMaskOf(h.id),
    seedId: h.id,
    element: h.element ?? null,
    size: CHEST_AVATAR_PX,
    framed: false,
  };
}
