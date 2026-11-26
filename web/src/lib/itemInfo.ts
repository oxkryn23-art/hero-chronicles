/**
 * The ONE item-detail panel, shared by every screen that shows a piece of gear:
 * Equipment, the Shop (Phaser scenes) and the dungeon reward
 * panel (DOM). It is a DOM component (ItemInfo.svelte, modelled on SkillInfo),
 * so a Phaser scene cannot draw it — it asks for it here instead, and the one
 * ItemInfoHost mounted in App.svelte draws it on top of every canvas.
 *
 * Two panels can be open at once, the way Equipment compares items:
 *   pinned  — the clicked item, with its actions;
 *   preview — the hovered item, never with actions; beside the pinned one
 *             when both are open.
 *
 * Every request names its `owner`, so a screen closing its own panels never
 * closes another screen's.
 *
 * The same panel describes everything that is NOT gear (a request with `item`
 * instead of `gear`): summon scrolls, currencies, shop goods, materials — name,
 * icon and the text from itemDescriptions.ts, no stats.
 */
import { get, writable } from "svelte/store";
import type { Rarity } from "./api";
import { blockCanvas } from "./tutorial/blockCanvas";

export interface ItemInfoGear {
  slot: string;
  rarity: Rarity;
  /** The class the piece is restricted to — relabels its "atk" substat. */
  class?: string | null;
  requiredLevel?: number;
  /** Catalog art id (web/public/items/<itemId>.png). */
  itemId?: string | null;
  baseDamage?: number;
  substats?: { stat: string; percent: boolean; value: number }[];
  /** Overrides the name the catalog art gives the piece. */
  name?: string;
}

/**
 * Where the panel goes.
 *  canvas  — a point in the canvas's own design space (a Phaser scene's
 *            coordinates): the panel's top-left, or its centre with `center`.
 *  stage   — the same thing for a DOM window, whose design space is a scaled
 *            element rather than a canvas buffer (web/src/lib/ui/Stage.svelte).
 *            `designW` is that space's own width, so the element's measured
 *            width gives the scale exactly as the canvas's buffer width does.
 *  element — beside a DOM element (the reward panel's item slot).
 */
export type ItemInfoAnchor =
  | { canvas: HTMLCanvasElement; x: number; y: number; center?: boolean }
  | { stage: HTMLElement; designW: number; x: number; y: number; center?: boolean }
  | { element: Element };

export interface ItemInfoAction {
  label: string;
  onClick: () => void;
  primary?: boolean;
  /** Greyed out and not pressable (Equip on a piece the hero cannot wear). */
  disabled?: boolean;
}

/**
 * A thing that is NOT gear — a summon scroll, a currency, a shop good, a
 * material. The panel shows its name, icon and description from the one
 * table, itemDescriptions.ts, looked up by `id`; no stats.
 */
export interface ItemInfoNonGear {
  /** An id itemDescriptions.ts knows (`scrolls`, `gold`, `energyRefill`, ...). */
  id: string;
  /** The icon the card the player pointed at shows, when it is not the table's. */
  iconUrl?: string | null;
  /** How many, when the place it was pointed at shows a count. */
  amount?: number | null;
}

export interface ItemInfoBuy {
  price: number;
  currency: string;
  soldOutLabel?: string | null;
  /** Why BUY cannot be pressed right now (lockHint.ts), or null. */
  lock?: import("./ui/lockHint").LockParam;
  onClick: () => void;
}

export interface ItemInfoRequest {
  owner: string;
  /** Exactly one of `gear` and `item`. */
  gear?: ItemInfoGear;
  item?: ItemInfoNonGear;
  anchor: ItemInfoAnchor;
  /** The hero the piece would go on: a required level above it shows in red. */
  heroLevel?: number | null;
  /** That hero's class: a piece made for another class shows its requirement in red too. */
  heroClass?: string | null;
  actions?: ItemInfoAction[];
  /** A short refusal shown under the actions, across the panel's width. */
  error?: string | null;
  /** The name of another hero wearing this piece: equipping it here takes it
   *  off them, so the panel says so - on a hover as well as a press. */
  wornBy?: string | null;
  /** SELL, with the Gold the sale returns shown under the button. */
  sell?: { amount: number; onClick: () => void; lock?: string | null } | null;
  /** BUY with the price; a sold-out offer shows its label instead. Goods sold
   *  by more than one route pass each, and get a BUY each. */
  buy?: ItemInfoBuy | readonly ItemInfoBuy[] | null;
  /** A preview opened while a pinned panel is up sits beside it. */
  besidePinned?: boolean;
  /**
   * For an owner with no scene tracking its own clicks (the DOM reward panel):
   * a click outside the panel, or Escape, closes it.
   */
  dismissOnOutsideClick?: boolean;
  onDismiss?: () => void;
}

export interface ItemInfoState {
  pinned: ItemInfoRequest | null;
  preview: ItemInfoRequest | null;
}

export const itemInfo = writable<ItemInfoState>({ pinned: null, preview: null });

export function showItemInfo(kind: "pinned" | "preview", request: ItemInfoRequest): void {
  itemInfo.update((s) => ({ ...s, [kind]: request }));
}

/** Close one panel, or both; only an `owner`'s own when one is given. */
export function hideItemInfo(kind?: "pinned" | "preview", owner?: string): void {
  itemInfo.update((s) => {
    const next = { ...s };
    for (const k of kind ? [kind] : (["pinned", "preview"] as const)) {
      if (!owner || next[k]?.owner === owner) next[k] = null;
    }
    return next;
  });
}

export interface ItemInfoTriggerParam {
  /** The non-gear item id (itemDescriptions.ts). */
  id: string;
  owner: string;
  iconUrl?: string | null;
  amount?: number | null;
}

/**
 * The non-gear item panel on any DOM element that shows such an item (a
 * currency chip, a scroll card's icon, a quest's reward): hovering it
 * previews the panel beside the element, clicking pins it there until a
 * click anywhere else or Escape — the reward panel's own gear-slot
 * behaviour, packaged so every place behaves the same.
 *
 * The element also stops the press AND the release from reaching a Phaser
 * canvas under it (`blockCanvas`): the village HUD's chips sit over the
 * village scene, whose buildings act on release.
 */
export function itemInfoTrigger(node: HTMLElement, initial: ItemInfoTriggerParam | null) {
  let param = initial;
  let pinnedHere = false;
  // The host closes a pinned panel on the window-capture pointerdown, BEFORE
  // this element's own click: without this, a click on the element whose
  // panel is pinned would close it and reopen it at once. Same trick as the
  // reward panel's slots (ChestReward.svelte).
  let dismissedAt = -Infinity;
  let swallowClick = false;
  const request = (p: ItemInfoTriggerParam): ItemInfoRequest => ({
    owner: p.owner,
    item: { id: p.id, iconUrl: p.iconUrl ?? null, amount: p.amount ?? null },
    anchor: { element: node },
  });
  const enter = () => {
    if (!param || pinnedHere) return;
    showItemInfo("preview", request(param));
  };
  const leave = () => { if (param) hideItemInfo("preview", param.owner); };
  const down = () => {
    swallowClick = performance.now() - dismissedAt < 50;
    dismissedAt = -Infinity;
  };
  const click = (e: MouseEvent) => {
    if (!param) return;
    if (swallowClick) { swallowClick = false; return; }
    // A control inside the element (the HUD's "+" beside a balance) does its
    // own thing; its click is not a click on the item.
    const control = (e.target as Element | null)?.closest?.("button, a");
    if (control && control !== node && node.contains(control)) return;
    hideItemInfo("preview", param.owner);
    pinnedHere = true;
    showItemInfo("pinned", {
      ...request(param),
      dismissOnOutsideClick: true,
      onDismiss: () => { pinnedHere = false; dismissedAt = performance.now(); },
    });
  };
  node.addEventListener("pointerenter", enter);
  node.addEventListener("pointerleave", leave);
  node.addEventListener("pointerdown", down);
  node.addEventListener("click", click);
  const shield = blockCanvas(node);
  return {
    update(next: ItemInfoTriggerParam | null) { param = next; },
    destroy() {
      node.removeEventListener("pointerenter", enter);
      node.removeEventListener("pointerleave", leave);
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("click", click);
      shield.destroy();
      // A panel anchored here would follow a detached node; the host drops
      // it anyway, this just does it at once.
      const s = get(itemInfo);
      const here = (r: ItemInfoRequest | null) => !!r && "element" in r.anchor && r.anchor.element === node;
      if (here(s.preview)) hideItemInfo("preview", s.preview!.owner);
      if (here(s.pinned)) hideItemInfo("pinned", s.pinned!.owner);
    },
  };
}
