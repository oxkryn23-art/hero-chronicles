import { render, fireEvent, screen } from "@testing-library/svelte";
import { beforeEach, describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import NameEntry, { nameErrorText } from "./NameEntry.svelte";

beforeEach(() => { localStorage.clear(); });

const RULE = /3–15 characters/;
const CHARS = "No special characters";

// The developer, 2026-10-12: a small window over the landing page, "Choose your
// name" on one line, no counter and no text to read - what a name may be is
// said only when the one typed is not that.
describe("NameEntry", () => {
  it("says only its title until the name is wrong", () => {
    const { container } = render(NameEntry, { props: { onSubmit: () => {} } });
    expect(screen.getByRole("heading").textContent).toBe("Choose your name");
    expect(container.textContent).not.toMatch(/summoner/i);
    expect(container.textContent).not.toMatch(/\d+\s*\/\s*15/); // the old 0/15 counter
    expect(screen.queryByText(RULE)).toBeNull();
    expect(container.querySelectorAll("p")).toHaveLength(0);
  });

  it("a name too short is told the rule when it is tried, and not sent", async () => {
    let submitted: string | null = null;
    render(NameEntry, { props: { onSubmit: (n: string) => (submitted = n) } });
    const input = screen.getByRole("textbox") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "ab" } });
    expect(screen.queryByText(RULE), "not while still typing").toBeNull();
    await fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(RULE)).toBeTruthy();
    expect(submitted).toBeNull();
    // typing again takes it away until the next try
    await fireEvent.input(input, { target: { value: "abc" } });
    expect(screen.queryByText(RULE)).toBeNull();
  });

  it("a character no name may have is told at once, in three plain words", async () => {
    const { container } = render(NameEntry, { props: { onSubmit: () => {} } });
    await fireEvent.input(screen.getByRole("textbox"), { target: { value: "Hero!" } });
    expect(screen.getByRole("alert").textContent).toBe(CHARS);
    // the developer, 2026-10-12: no list of allowed characters, no rule internals
    expect(container.textContent).not.toMatch(/letters|digits|_ or -/);
  });

  it("the length is said as the length alone", async () => {
    render(NameEntry, { props: { onSubmit: () => {} } });
    await fireEvent.input(screen.getByRole("textbox"), { target: { value: "ab" } });
    await fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("alert").textContent).toBe("3–15 characters");
  });

  it("submits the trimmed name", async () => {
    let submitted: string | null = null;
    render(NameEntry, { props: { onSubmit: (n: string) => (submitted = n) } });
    await fireEvent.input(screen.getByRole("textbox"), { target: { value: "  Hero99 " } });
    await fireEvent.click(screen.getByRole("button"));
    expect(submitted).toBe("Hero99");
    expect(screen.queryByText(RULE)).toBeNull();
  });

  it("has no age window and no legal links - the name and its button are the whole window", () => {
    const { container } = render(NameEntry, { props: { onSubmit: () => {} } });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/terms|privacy|years or older/i);
  });

  it("has no X (the developer, 2026-11-04); closes back to the landing by Esc and a press on the dimmed page - never a press inside the window", async () => {
    let closed = 0;
    const { container } = render(NameEntry, { props: { onSubmit: () => {}, onClose: () => closed++ } });
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(container.querySelector(".x")).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(closed).toBe(1);
    const dim = container.querySelector(".name")!;
    await fireEvent.pointerDown(dim);
    await fireEvent.click(dim);
    expect(closed).toBe(2);
    // inside the window, and a press that began in the field and was let go over the dim (a text selection)
    const card = container.querySelector(".card")!;
    await fireEvent.pointerDown(card);
    await fireEvent.click(card);
    await fireEvent.pointerDown(screen.getByRole("textbox"));
    await fireEvent.click(dim);
    expect(closed).toBe(2);
  });

  it("does not close while the name is on its way", async () => {
    let closed = 0;
    render(NameEntry, { props: { busy: true, onSubmit: () => {}, onClose: () => closed++ } });
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(closed).toBe(0);
  });

  it("shows a server error (e.g. name taken)", () => {
    render(NameEntry, { props: { error: "that name is already taken", onSubmit: () => {} } });
    expect(screen.getByText(/already taken/)).toBeTruthy();
  });

  it("every look is the same window", () => {
    for (const look of ["blue", "graphite", "violet"] as const) {
      const { container, unmount } = render(NameEntry, { props: { look, onSubmit: () => {} } });
      expect(container.querySelector(`.name.${look}`), look).not.toBeNull();
      expect(container.querySelector("input"), look).not.toBeNull();
      expect(container.querySelector("button")?.textContent?.trim(), look).toBe("Enter the game");
      unmount();
    }
  });
});

// A refused name is told by its code in a plain sentence: the server's own
// message ("name must be 3-15 chars (letters, digits, space, _ or -)") names
// the rule's internals and never reaches the window.
describe("nameErrorText", () => {
  it("says each refusal plainly", () => {
    expect(nameErrorText("NAME_TAKEN")).toBe("That name is taken");
    expect(nameErrorText("NAME_INVALID")).toBe("Choose a different name");
    expect(nameErrorText("RATE_LIMITED")).toBe("Too many tries, wait a moment");
    // The profanity filter's own refusal (src/game/profanity.ts).
    expect(nameErrorText("NAME_INAPPROPRIATE")).toBe("That name is not allowed");
    // A name that reads as the game or its staff (src/game/reservedNames.ts).
    expect(nameErrorText("NAME_RESERVED")).toBe("That name is reserved");
  });

  it("anything else is one generic line, never a technical one", () => {
    for (const code of [null, undefined, "INTERNAL", "HTTP 500"]) {
      expect(nameErrorText(code)).toBe("Something went wrong, try again");
    }
  });

  it("App shows the code's sentence, not the error's message", () => {
    const app = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8");
    expect(app).toContain("nameError = nameErrorText(e instanceof ApiError ? e.code : null);");
    expect(app).not.toMatch(/nameError = \(e as Error\)\.message/);
  });
});
