/**
 * Nothing in the game is dragged out of the page: a press-and-drag on a
 * picture or on selected text starts no native drag (the developer,
 * 2026-10-11). app.css does it for Chromium (`-webkit-user-drag: none`);
 * Firefox has no such property, so the drag is stopped where it starts.
 * An element that opts in with `draggable="true"` keeps its drag.
 */
export function stopNativeDrag(e: DragEvent): void {
  const t = e.target;
  if (t instanceof Element && t.closest('[draggable="true"]')) return;
  e.preventDefault();
}

export function installNoDrag(target: Document = document): () => void {
  target.addEventListener("dragstart", stopNativeDrag);
  return () => target.removeEventListener("dragstart", stopNativeDrag);
}
