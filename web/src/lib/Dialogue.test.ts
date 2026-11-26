/** SW-style dialogue: renders the speaker + Skip, Skip ends it, and tapping
 * completes-then-advances each line until onDone fires. */

import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import Dialogue from "./Dialogue.svelte";

const lines = [
  { speaker: "Aria", text: "Hello there." },
  { text: "Second line." },
];

describe("Dialogue", () => {
  it("renders the speaker and a Skip button", () => {
    render(Dialogue, { props: { lines, onDone: () => {} } });
    expect(screen.getByText("Aria")).toBeTruthy();
    expect(screen.getByText(/Skip/)).toBeTruthy();
  });

  it("Skip calls onDone immediately", async () => {
    let done = 0;
    render(Dialogue, { props: { lines, onDone: () => done++ } });
    await fireEvent.click(screen.getByText(/Skip/));
    expect(done).toBe(1);
  });

  it("tapping completes then advances each line, then calls onDone", async () => {
    let done = 0;
    const { container } = render(Dialogue, { props: { lines, onDone: () => done++ } });
    const dlg = container.querySelector(".dlg") as Element;
    // 2 taps per line (complete typewriter, then advance); 2 lines → onDone on the 4th.
    await fireEvent.click(dlg);
    await fireEvent.click(dlg);
    await fireEvent.click(dlg);
    expect(done).toBe(0);
    await fireEvent.click(dlg);
    expect(done).toBe(1);
  });

  // The tutorial's lines arrive with the account, which is re-fetched every
  // few seconds: the same words in a NEW array. That must not restart the line
  // (it did, and on a slow machine no line ever finished).
  it("a new array with the same words keeps the line where it is", async () => {
    const { container, rerender } = render(Dialogue, { props: { lines, onDone: () => {} } });
    const dlg = container.querySelector(".dlg") as Element;
    await fireEvent.click(dlg); // completes the typewriter
    expect(container.querySelector(".text p .shown")?.textContent).toBe("Hello there.");
    await rerender({ lines: lines.map((l) => ({ ...l })), onDone: () => {} });
    // the SHOWN part: the whole line is always laid out, its untyped rest hidden
    expect(container.querySelector(".text p .shown")?.textContent).toBe("Hello there.");
  });

  it("with skippable=false there is no Skip, and Escape does nothing", async () => {
    let done = 0;
    render(Dialogue, { props: { lines, onDone: () => done++, skippable: false } });
    expect(screen.queryByText(/Skip/)).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(done).toBe(0);
  });

  it("draws a portrait image when the line has one, instead of the drawn stand-in", () => {
    const { container } = render(Dialogue, {
      props: { lines: [{ speaker: "Aria", sprite: "Cleric", portrait: "/ui/portraits/guide.webp?v=2", text: "Hi." }], onDone: () => {} },
    });
    const img = container.querySelector("img.pimg") as HTMLImageElement | null;
    expect(img?.getAttribute("src")).toBe("/ui/portraits/guide.webp?v=2");
    expect(container.querySelector("svg.sprite")).toBeNull();
  });
});
