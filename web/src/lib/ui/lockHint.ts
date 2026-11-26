/**
 * A control the player cannot use right now, the way games show it: greyed,
 * not pressable, and a short line saying why - on hover with a mouse, on a
 * long press (or a tap) on a touch screen, on keyboard focus.
 *
 *   <button use:lockHint={reason} onclick={...}>
 *
 * `reason` is a string while the control is locked and null while it is not.
 * A locked control's click never reaches its handler: the press is stopped on
 * the node itself, in the capture phase, before Svelte's delegated `onclick`
 * (which listens on the root) can see it. So nothing is asked of the server,
 * App's `error` stays empty and no error sound plays - the red toast is for
 * real failures only (a server or network refusal the client could not have
 * known about). The server still checks everything; this only stops a press
 * the client already knows is pointless.
 *
 * Why not the `disabled` attribute: a disabled button gets no pointer events,
 * so it could never show its own tooltip on hover.
 *
 * One tooltip element serves every locked control. It is a `position: fixed`
 * child of #app, so on a phone it is placed in the landscape stage's own
 * coordinates (stageBox()).
 */
import { stageBox } from "../landscapeStage";

export type LockReason = string | null | undefined | false;
/**
 * A reason, or a reason with `dim: false` - a control that keeps its full
 * look and only refuses the press with its reason - or a reason with
 * `redirect`: a control that keeps its full look, shows its reason on hover
 * and sends its press to where the player can fix the reason instead of to
 * its own handler - or a
 * reason with `pass`: no lock at all, a word on hover over a control that still
 * works (what a limit has left, on a control the limit has not closed).
 */
export type LockParam = LockReason | { reason: LockReason; dim?: boolean; redirect?: () => void; pass?: boolean };

/** The reason alone, whatever form the param came in. */
export function lockReasonOf(p: LockParam): string | null {
  const l = read(p);
  return l.pass ? null : l.reason;
}

interface Lock {
  reason: string | null;
  dim: boolean;
  redirect: (() => void) | null;
  pass: boolean;
}

function read(p: LockParam): Lock {
  if (p && typeof p === "object") {
    const redirect = p.redirect ?? null;
    return { reason: p.reason || null, dim: !redirect && !p.pass && p.dim !== false, redirect, pass: !!p.pass };
  }
  return { reason: p || null, dim: true, redirect: null, pass: false };
}

/** How long a finger has to stay down before the hint shows (a tap shows it too). */
export const LONG_PRESS_MS = 400;
/** How long a hint opened by touch stays up after the finger lifts. */
export const TOUCH_HINT_MS = 1800;

const MARGIN = 8;
const GAP = 8;

let tip: HTMLDivElement | null = null;
let owner: HTMLElement | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;

function tipEl(): HTMLDivElement {
  if (tip && tip.isConnected) return tip;
  tip = document.createElement("div");
  tip.className = "lock-tip";
  tip.setAttribute("role", "tooltip");
  tip.id = "lock-tip";
  (document.getElementById("app") ?? document.body).appendChild(tip);
  return tip;
}

function clearHideTimer(): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

/** Shows `text` next to `node` (above it, or below when there is no room). */
export function showLockTip(node: HTMLElement, text: string): void {
  clearHideTimer();
  const el = tipEl();
  el.textContent = text;
  el.dataset.shown = "true";
  owner = node;
  node.setAttribute("aria-describedby", el.id);
  const r = node.getBoundingClientRect();
  const view = stageBox();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  let top = r.top - GAP - h;
  if (top < view.top + MARGIN) top = r.bottom + GAP;
  left = Math.max(view.left + MARGIN, Math.min(left, view.left + view.width - w - MARGIN)) - view.left;
  top = Math.max(view.top + MARGIN, Math.min(top, view.top + view.height - h - MARGIN)) - view.top;
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

/** Hides the tooltip if `node` owns it (any owner when `node` is omitted). */
export function hideLockTip(node?: HTMLElement, afterMs = 0): void {
  if (node && owner !== node) return;
  const go = () => {
    hideTimer = null;
    if (node && owner !== node) return;
    owner?.removeAttribute("aria-describedby");
    owner = null;
    if (tip) delete tip.dataset.shown;
  };
  clearHideTimer();
  if (afterMs > 0) hideTimer = setTimeout(go, afterMs);
  else go();
}

export function lockHint(node: HTMLElement, initial: LockParam) {
  let { reason, dim, redirect, pass } = read(initial);
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  // A long press is a question ("why?"), not a press: the release that ends it
  // does not follow a redirect.
  let longPressed = false;

  // Whether `aria-disabled` is this action's own. A control can carry it for
  // another reason (Box's plain `disabled`), and an unlocked lock must not
  // take that away - it did, and a test caught it (2026-10-19).
  let ownsAria = false;
  const apply = () => {
    if (pass) {
      if (ownsAria) node.removeAttribute("aria-disabled");
      ownsAria = false;
      node.classList.remove("is-locked", "is-locked-soft");
      delete node.dataset.lockReason;
      if (owner === node && reason) showLockTip(node, reason);
    } else if (reason) {
      // A redirect is a press that does something, so it is neither disabled
      // to a screen reader nor drawn as refusing.
      if (!redirect && !node.hasAttribute("aria-disabled")) {
        node.setAttribute("aria-disabled", "true");
        ownsAria = true;
      } else if (redirect && ownsAria) {
        node.removeAttribute("aria-disabled");
        ownsAria = false;
      }
      node.classList.toggle("is-locked", dim);
      node.classList.toggle("is-locked-soft", !dim && !redirect);
      node.dataset.lockReason = reason;
      if (owner === node) showLockTip(node, reason);
    } else {
      if (ownsAria) node.removeAttribute("aria-disabled");
      ownsAria = false;
      node.classList.remove("is-locked", "is-locked-soft");
      delete node.dataset.lockReason;
      hideLockTip(node);
    }
  };

  const cancelPress = () => {
    if (pressTimer !== null) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  };

  // The press itself: stopped here, so the control's own handler never runs.
  const onClick = (e: MouseEvent) => {
    if (!reason || pass) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (redirect && !longPressed) {
      hideLockTip(node);
      redirect();
      return;
    }
    longPressed = false;
    // A tap (or Enter/Space on a focused control) shows why, briefly.
    showLockTip(node, reason);
    hideLockTip(node, TOUCH_HINT_MS);
  };
  const onEnter = (e: PointerEvent) => {
    if (reason && e.pointerType === "mouse") showLockTip(node, reason);
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType === "mouse") hideLockTip(node);
  };
  const onDown = (e: PointerEvent) => {
    longPressed = false;
    if (!reason || e.pointerType === "mouse") return;
    cancelPress();
    pressTimer = setTimeout(() => {
      pressTimer = null;
      longPressed = true;
      if (reason) showLockTip(node, reason);
    }, LONG_PRESS_MS);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    cancelPress();
    if (owner === node) hideLockTip(node, TOUCH_HINT_MS);
  };
  // A long press on a phone would otherwise open the browser's own menu.
  const onContext = (e: Event) => {
    if (reason) e.preventDefault();
  };
  const onFocus = () => {
    if (reason) showLockTip(node, reason);
  };
  const onBlur = () => hideLockTip(node);

  node.addEventListener("click", onClick, true);
  node.addEventListener("pointerenter", onEnter);
  node.addEventListener("pointerleave", onLeave);
  node.addEventListener("pointerdown", onDown);
  node.addEventListener("pointerup", onUp);
  node.addEventListener("pointercancel", onUp);
  node.addEventListener("contextmenu", onContext);
  node.addEventListener("focus", onFocus);
  node.addEventListener("blur", onBlur);
  apply();

  return {
    update(next: LockParam) {
      ({ reason, dim, redirect, pass } = read(next));
      apply();
    },
    destroy() {
      cancelPress();
      hideLockTip(node);
      node.removeEventListener("click", onClick, true);
      node.removeEventListener("pointerenter", onEnter);
      node.removeEventListener("pointerleave", onLeave);
      node.removeEventListener("pointerdown", onDown);
      node.removeEventListener("pointerup", onUp);
      node.removeEventListener("pointercancel", onUp);
      node.removeEventListener("contextmenu", onContext);
      node.removeEventListener("focus", onFocus);
      node.removeEventListener("blur", onBlur);
    },
  };
}

/** The first reason that applies, or null - for a control locked for several. */
export function firstLock(...reasons: LockReason[]): string | null {
  for (const r of reasons) if (r) return r;
  return null;
}
