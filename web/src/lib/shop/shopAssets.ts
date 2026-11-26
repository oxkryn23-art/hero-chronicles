/**
 * Every image the Shop scene draws, as `{ textureKey: url }`. One list for the
 * Shop wrapper (ShopScene.svelte) and the idle-time window preload
 * (windowPreload.ts), so the two can never load different sets.
 */
import { itemIconSources } from "../itemIcons";

const KIT_BASE = "/ui/equipment_v3";

export function shopImageSources(): Record<string, string> {
  return {
    frame_rect: `${KIT_BASE}/frames/frame_rect.png`,
    frame_rect_fill: `${KIT_BASE}/frames/frame_rect_fill.png`,
    frame_slot: `${KIT_BASE}/frames/frame_slot.png`,
    frame_button: `${KIT_BASE}/frames/frame_button.png`,
    icon_home: `${KIT_BASE}/icons_ui/icon_home.png`,
    // Currency icons (top-right pills + card price buttons).
    energy: "/hud/energy.png",
    gold: "/hud/gold.png",
    "arena-points": "/hud/arena-points.png",
    event: "/hud/event.png",
    character: "/hud/character.png",
    adventure: "/hud/adventure.png",
    // Every item icon: the Daily offers are drawn from the item catalog.
    ...itemIconSources(),
  };
}
