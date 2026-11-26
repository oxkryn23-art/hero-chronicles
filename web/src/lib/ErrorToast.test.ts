/**
 * The error notice: what a player sees when an action fails - one look, one
 * place, a fight included (2026-11-11; the fight had its own red line).
 *
 * It used to sit in the page flow, under every overlay screen, with a "retry"
 * that reloaded the whole game instead of retrying anything; then it stayed
 * until the player closed it.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushSync } from "svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ErrorToast, { NOTICE_ACTION_MS, NOTICE_MS } from "./ErrorToast.svelte";

describe("ErrorToast", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("announces the sentence as an alert", () => {
    render(ErrorToast, { props: { notice: { text: "Not enough gold." }, onDismiss: () => {} } });
    expect(screen.getByRole("alert").textContent).toContain("Not enough gold.");
  });

  it("closes with its X and offers no retry", () => {
    const onDismiss = vi.fn();
    render(ErrorToast, { props: { notice: { text: "Not enough gold." }, onDismiss } });
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Dismiss"]);
    fireEvent.click(buttons[0]!);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("goes by itself, later with a press to offer, and not while the pointer is on it", async () => {
    const onDismiss = vi.fn();
    render(ErrorToast, { props: { notice: { text: "Not enough gold." }, onDismiss } });
    vi.advanceTimersByTime(NOTICE_MS - 100);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    const onDismiss2 = vi.fn();
    render(ErrorToast, { props: { notice: { text: "Not enough energy.", action: { label: "REFILL", to: "refill" } }, onDismiss: onDismiss2, onAction: () => {} } });
    vi.advanceTimersByTime(NOTICE_MS + 100);
    expect(onDismiss2, "a press to reach stays longer").not.toHaveBeenCalled();
    const box = screen.getAllByRole("alert")[1]!;
    await fireEvent.pointerEnter(box);
    flushSync();
    vi.advanceTimersByTime(NOTICE_ACTION_MS * 2);
    expect(onDismiss2, "held under the pointer").not.toHaveBeenCalled();
    await fireEvent.pointerLeave(box);
    flushSync();
    vi.advanceTimersByTime(NOTICE_ACTION_MS + 100);
    expect(onDismiss2).toHaveBeenCalledTimes(1);
  });

  it("its press closes it and opens the cure", async () => {
    const onDismiss = vi.fn();
    const onAction = vi.fn();
    render(ErrorToast, { props: { notice: { text: "No premium scrolls left.", action: { label: "SHOP", to: "premium" } }, onDismiss, onAction } });
    await fireEvent.click(screen.getByRole("button", { name: "SHOP" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith("premium");
  });

  it("is how App shows every error, a fight's too, and the fight draws none of its own", () => {
    // From the repo, not from import.meta.url: vitest does not hand this file
    // a file:// URL (same note as auraPipeline.test.ts).
    const app = readFileSync(resolve(process.cwd(), "src/App.svelte"), "utf8");
    const battle = readFileSync(resolve(process.cwd(), "src/lib/Battle.svelte"), "utf8");
    expect(app).toMatch(/\{#if error\}[\s\S]{0,400}?<ErrorToast\s+notice=\{error\}\s+onDismiss=\{\(\) => \(error = null\)\}/);
    expect(app).not.toMatch(/<Battle[\s\S]{0,200}?notice=\{error\}/);
    expect(battle).not.toMatch(/role="alert"/);
    // every failure the App shows is the player's sentence, never the raw message
    expect(app).not.toMatch(/\berror = \(e as Error\)\.message/);
    expect(app).not.toMatch(/\berror = e\.message/);
    // The old retry re-ran the whole game load from anywhere in the game.
    expect(app).not.toMatch(/onclick=\{load\}/);
    expect(app).not.toMatch(/class="error"/);
  });
});
