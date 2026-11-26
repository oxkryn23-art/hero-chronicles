/**
 * The pictures the social windows put beside a guild or a player: a guild's
 * emblem and a player's portrait.
 *
 * No guild has an emblem of its own yet - there is no field for one and
 * nothing to pick it with - and most accounts have no uploaded photo. Until
 * there is, each gets one of a small set of pictures (Leonardo, tools/social/
 * leonardo_social.py, until 2026-10-28; the icon pack the developer approved
 * since), picked by its id: the SAME guild or player always gets
 * the same picture, on every screen and every reload, never a random one per
 * render.
 *
 * An uploaded photo always wins over the stand-in (`avatarUrl`, served by the
 * server's avatarUrlOf).
 */

/** The files' version: the icon pack of 2026-10-28 overwrote the Leonardo
 *  emblems and portraits at the same names, and a browser holding the old
 *  bytes would keep showing them. Bump it with every new set. */
const SOCIAL_ART_VERSION = 2;

/** The guild emblems, transparent, 160 px. */
export const GUILD_EMBLEMS = Array.from({ length: 8 }, (_, i) => `/social/emblems/emblem_${String(i).padStart(2, "0")}.png?v=${SOCIAL_ART_VERSION}`);

/** The player portraits, opaque squares, 160 px. */
export const PLAYER_PORTRAITS = Array.from({ length: 8 }, (_, i) => `/social/avatars/portrait_${String(i).padStart(2, "0")}.png?v=${SOCIAL_ART_VERSION}`);

/** FNV-1a over the id: stable across reloads and machines, spread well over
 *  ids that differ in one character (guild-mtt3j5fe-1 / -2). */
export function idHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A guild's emblem. */
export function guildEmblem(guildId: string): string {
  return GUILD_EMBLEMS[idHash(guildId) % GUILD_EMBLEMS.length]!;
}

/** A player's picture: their uploaded photo, else their stand-in portrait. */
export function playerAvatar(player: { id: string; avatarUrl?: string | null }): string {
  return player.avatarUrl || PLAYER_PORTRAITS[idHash(player.id) % PLAYER_PORTRAITS.length]!;
}
