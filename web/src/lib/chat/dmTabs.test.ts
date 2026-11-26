import { describe, it, expect } from "vitest";
import { mergeDmTabs, stepDm, focusDm, dmBadge, type DmTab } from "./dmTabs";
import type { DmConversation } from "../api";

const conv = (id: string, unread = 0, lastAt = 0): DmConversation => ({ id, name: id.toUpperCase(), unread, lastAt });
const tab = (id: string, unread = 0): DmTab => ({ id, name: id.toUpperCase(), unread });
const ids = (t: DmTab[]) => t.map((x) => x.id);

describe("mergeDmTabs", () => {
  it("keeps the order it has when the server's newest-first order changes", () => {
    // b just wrote, so the server now lists it first: the arrows must not move.
    const merged = mergeDmTabs([tab("a"), tab("b")], [conv("b", 1), conv("a")], new Map());
    expect(ids(merged)).toEqual(["a", "b"]);
    expect(merged[1]!.unread).toBe(1);
  });

  it("adds a new conversation at the end, and drops one the server no longer lists", () => {
    const merged = mergeDmTabs([tab("a"), tab("b")], [conv("c", 1), conv("a")], new Map());
    expect(ids(merged)).toEqual(["a", "c"]);
  });

  it("first load: newest conversation last in line", () => {
    expect(ids(mergeDmTabs([], [conv("new"), conv("mid"), conv("old")], new Map()))).toEqual(["old", "mid", "new"]);
  });

  it("keeps a conversation opened from Friends while it is still empty", () => {
    const opened = new Map([["x", "Xan"]]);
    const merged = mergeDmTabs([], [conv("a")], opened);
    expect(merged).toEqual([tab("a"), { id: "x", name: "Xan", unread: 0 }]);
    // Once it has a message the server's row takes over, in the same place.
    expect(ids(mergeDmTabs(merged, [conv("x", 0, 5), conv("a")], opened))).toEqual(["a", "x"]);
  });
});

describe("stepDm", () => {
  const tabs = [tab("a"), tab("b"), tab("c")];
  it("wraps both ways", () => {
    expect(stepDm(tabs, "c", 1)).toBe("a");
    expect(stepDm(tabs, "a", -1)).toBe("c");
    expect(stepDm(tabs, "a", 1)).toBe("b");
  });
  it("starts at the first when nothing is active, and gives nothing for no tabs", () => {
    expect(stepDm(tabs, null, 1)).toBe("a");
    expect(stepDm([], "a", 1)).toBeNull();
  });
});

describe("focusDm", () => {
  const tabs = [tab("a"), tab("b"), tab("c")];
  it("stays on the conversation being read, whatever arrives", () => {
    expect(focusDm(tabs, "a", true, [conv("c", 3)])).toBe("a");
  });
  it("otherwise names the newest unread one", () => {
    expect(focusDm(tabs, "a", false, [conv("c", 3), conv("b", 1), conv("a")])).toBe("c");
  });
  it("with nothing unread keeps what it named, else the last in line", () => {
    expect(focusDm(tabs, "b", false, [conv("a")])).toBe("b");
    expect(focusDm(tabs, "gone", false, [])).toBe("c");
    expect(focusDm([], null, false, [])).toBeNull();
  });
});

describe("dmBadge", () => {
  const tabs = [tab("a", 2), tab("b", 3)];
  it("counts everything unread when the player is not reading", () => {
    expect(dmBadge(tabs, "a", false)).toBe(5);
  });
  it("leaves out the conversation being read", () => {
    expect(dmBadge(tabs, "a", true)).toBe(3);
  });
});
