/** api session helpers: set / report / clear (persisted in localStorage). */

import { describe, it, expect } from "vitest";
import { setSession, clearSession, hasSession } from "./api";

describe("api session", () => {
  it("sets, reports, and clears the session token", () => {
    clearSession();
    expect(hasSession()).toBe(false);

    setSession("tok-123");
    expect(hasSession()).toBe(true);
    expect(localStorage.getItem("hc_session")).toBe("tok-123");

    clearSession();
    expect(hasSession()).toBe(false);
    expect(localStorage.getItem("hc_session")).toBeNull();
  });
});
