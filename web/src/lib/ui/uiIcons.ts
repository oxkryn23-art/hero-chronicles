/**
 * The UI glyphs: painted pictures, transparent, 128 px (shown at 12-60 px).
 * From the icon pack the developer approved on 2026-10-28 ("the icons are
 * better, we use them"); each replaced a shape drawn in SVG, CSS or Phaser
 * Graphics, or a text character. One place for their URLs, so a new
 * picture at the same name is a bumped `?v=` here and nowhere else.
 */
export const UI_ICON = {
  padlock: "/ui/icons/padlock.png",
  hourglass: "/ui/icons/hourglass.png",
  bestRibbon: "/ui/icons/best-ribbon.png",
  notifyBadge: "/ui/icons/notify-badge.png",
  favouriteMark: "/ui/icons/favourite-mark.png",
  downPointer: "/ui/icons/down-pointer.png",
  checkmark: "/ui/icons/checkmark.png",
  arrowKey: "/ui/icons/arrow-key.png",
  rotateDevice: "/ui/icons/rotate-device.png",
  /** The kit's own settings gear (equipment_v3/icons_ui/icon_settings.png)
   *  baked into the house gold - the CSS filter Profile drew it with, applied
   *  once to the file (sepia 0.6, saturate 1.6, hue-rotate -6deg, brightness
   *  0.58). */
  settingsGold: "/ui/icons/settings-gold.png",
} as const;

/** The painted padlock's picture is 128 px with the lock 83 px tall in it:
 *  the box that makes the lock as tall as the drawn one was (31 px at scale 1). */
export const PADLOCK_BOX = 48;
