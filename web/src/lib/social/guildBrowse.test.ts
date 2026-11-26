/**
 * What a browse row offers. The button has to match the guild's own rule, or
 * every press on a "request only" guild is just a refusal the player cannot
 * see coming.
 */
import { describe, it, expect } from "vitest";
import { browseButton, browseRows, inviteBadge, policyBadge } from "./guildBrowse";

const NOW = 1_700_000_000_000;
const base = {
  joinPolicy: "open" as const,
  memberCount: 3,
  memberCap: 20,
  pending: [] as Array<{ guildId: string; requestedAt: number }>,
  guildId: "g1",
  inAGuild: false,
  requestCap: 3,
};

describe("the line under the name says how a guild lets people in", () => {
  it("names both modes, and never leaves the row silent", () => {
    expect(policyBadge("open")).toBe("OPEN");
    expect(policyBadge("request")).toBe("REQUEST ONLY");
  });

  it("adds how long this player has been waiting, when they have asked", () => {
    // The STATE belongs in the text; the button carries the action. A chip
    // reading "ASKED" that does nothing is how a mistaken request became
    // permanent — three pending is the whole allowance.
    expect(policyBadge("request", { requestedAt: NOW - 5 * 60_000 }, NOW))
      .toBe("REQUEST ONLY · asked 5 min ago");
    expect(policyBadge("open", undefined, NOW)).toBe("OPEN");
  });
});

describe("the button offers what will actually work", () => {
  it("JOIN on an open guild, REQUEST on a request-only one", () => {
    expect(browseButton(base)).toEqual({ label: "JOIN", action: "join", disabled: false });
    expect(browseButton({ ...base, joinPolicy: "request" }))
      .toEqual({ label: "REQUEST", action: "request", disabled: false });
  });

  it("offers to take the request BACK once this player has asked — and only there", () => {
    const asked = {
      ...base, joinPolicy: "request" as const,
      pending: [{ guildId: "g1", requestedAt: NOW }],
    };
    expect(browseButton(asked)).toEqual({ label: "CANCEL", action: "cancel", disabled: false });
    expect(browseButton({ ...asked, guildId: "g2" }).action, "a different guild still offers").toBe("request");
  });

  it("offers nothing while the player is already in a guild", () => {
    // The server refuses with ALREADY_IN_GUILD either way; the row should not
    // invite the press.
    expect(browseButton({ ...base, inAGuild: true }).disabled).toBe(true);
    expect(browseButton({ ...base, joinPolicy: "request", inAGuild: true }).disabled).toBe(true);
  });

  it("says FULL rather than offering a join or a request nobody can honour", () => {
    const full = { ...base, memberCount: base.memberCap };
    expect(browseButton(full)).toEqual({ label: "FULL", action: "none", disabled: true });
    expect(browseButton({ ...full, joinPolicy: "request" }).label).toBe("FULL");
  });

  it("...but a request already sent can still be taken back from a full guild", () => {
    // The request stays in the queue when a guild fills up (a seat may free
    // up), so the player must be able to free one of their own three.
    const full = {
      ...base, memberCount: base.memberCap, joinPolicy: "request" as const,
      pending: [{ guildId: "g1", requestedAt: NOW }],
    };
    expect(browseButton(full)).toEqual({ label: "CANCEL", action: "cancel", disabled: false });
  });
});

describe("browse rows with invitations", () => {
  const g = (id: string) => ({ id, name: id, tag: id.toUpperCase(), leaderName: "L", memberCount: 1, memberCap: 20, level: 1, elo: 200, joinPolicy: "open" as const });
  const inv = (guildId: string) => ({ guildId, guildName: `${guildId}-name`, tag: "INV", leaderName: "Aldric", memberCount: 2, memberCap: 20, level: 5, elo: 300, joinPolicy: "request" as const, invitedAt: NOW });

  it("puts invited guilds first, drops the sample's copy of one, and keeps the count", () => {
    const rows = browseRows([g("a"), g("b"), g("c")], [inv("b")], false, 3);
    expect(rows.map((r) => r.guild.id)).toEqual(["b", "a", "c"]);
    expect(rows[0]!.invite?.guildId).toBe("b");
    expect(rows[0]!.guild.name, "the invite's own fields, not the sample's").toBe("b-name");
    expect(rows[1]!.invite).toBeNull();
  });

  it("shows no invitation to a player already in a guild", () => {
    const rows = browseRows([g("a")], [inv("b")], true, 3);
    expect(rows.map((r) => r.guild.id)).toEqual(["a"]);
  });

  it("never shows more rows than fit, even with more invitations", () => {
    expect(browseRows([g("a")], [inv("x"), inv("y"), inv("z"), inv("w")], false, 3).map((r) => r.guild.id)).toEqual(["x", "y", "z"]);
  });

  it("the badge names the leader and the age", () => {
    expect(inviteBadge({ leaderName: "Aldric", invitedAt: NOW - 2 * 3_600_000 }, NOW)).toBe("INVITED BY ALDRIC · 2 h ago");
  });
});
