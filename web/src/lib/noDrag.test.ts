import { describe, it, expect, afterEach } from "vitest";
import { installNoDrag } from "./noDrag";

function drag(el: Element): boolean {
  const e = new Event("dragstart", { bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e.defaultPrevented;
}

describe("installNoDrag", () => {
  let off = () => {};
  afterEach(() => { off(); document.body.innerHTML = ""; });

  it("stops the native drag of a picture and of text", () => {
    off = installNoDrag();
    document.body.innerHTML = `<img id="i" src="x.png"><p id="p">words</p>`;
    expect(drag(document.getElementById("i")!)).toBe(true);
    expect(drag(document.getElementById("p")!)).toBe(true);
  });

  it("leaves an element that opts in with draggable=true alone", () => {
    off = installNoDrag();
    document.body.innerHTML = `<div draggable="true"><img id="i" src="x.png"></div>`;
    expect(drag(document.getElementById("i")!)).toBe(false);
  });

  it("does nothing once uninstalled", () => {
    installNoDrag()();
    document.body.innerHTML = `<img id="i" src="x.png">`;
    expect(drag(document.getElementById("i")!)).toBe(false);
  });
});
