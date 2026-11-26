/**
 * SpellIconArt (black floor, the art filling the tile) painted onto a 2D canvas,
 * for a Phaser scene that cannot draw the DOM one - the phone's single summon
 * result and battle skill slots, whose frames are the scene's own. The same box
 * (spellIconFit.ts), so the two read as one.
 */
import { spellIconBox } from "./spellIconFit";

export function paintSpellIcon(icon: HTMLImageElement | null, size: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return c;
  g.fillStyle = "#000";
  g.fillRect(0, 0, size, size);
  if (icon && icon.naturalWidth) {
    const b = spellIconBox(icon.src);
    g.drawImage(icon, (b.left / 100) * size, (b.top / 100) * size, (b.size / 100) * size, (b.size / 100) * size);
  }
  return c;
}
