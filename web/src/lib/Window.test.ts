import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import Window from "./Window.svelte";
import type { AccountView } from "./api";

const account = { gold: 500, energy: 60, energyCap: 120 } as AccountView;

describe("Window", () => {
  it("renders the title + a resource readout, and ✕ calls onClose", async () => {
    let closed = 0;
    render(Window, { props: { title: "🛒 Shop", account, onClose: () => closed++ } });
    expect(screen.getByText("🛒 Shop")).toBeTruthy();
    expect(screen.getByText(/500/)).toBeTruthy(); // gold (icon + value) shown where it fits
    expect(screen.getByText(/60\/120/)).toBeTruthy(); // energy

    await fireEvent.click(screen.getByTitle("Back to village"));
    expect(closed).toBe(1);
  });
});
