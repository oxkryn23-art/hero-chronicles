/**
 * The GUILD MEMBERS row's buttons. A button drawn for someone who cannot use
 * it is worse than none - every press would be a refusal - so the row offers
 * exactly what the server's rules allow the viewer's rank.
 *
 * The expected buttons are written out by hand from the developer's brief, not
 * read from guildRoles.ts.
 */
import { describe, it, expect } from "vitest";
import { rowActions, rowButtons, hasAny } from "./guildMemberActions";
import type { GuildRole } from "../api";

const ME = "acc-me";
const THEM = "acc-them";
const row = (viewerRole: GuildRole, memberRole: GuildRole) =>
  rowButtons(rowActions({ isMine: true, viewerId: ME, viewerRole, memberId: THEM, memberRole })).map((b) => b.label);

describe("what each rank is offered on another member's row", () => {
  it("the leader: everything, on everyone", () => {
    expect(row("leader", "member")).toEqual(["MAKE OFFICER", "TRANSFER LEADERSHIP", "KICK"]);
    expect(row("leader", "officer")).toEqual(["MAKE DEPUTY", "DEMOTE", "TRANSFER LEADERSHIP", "KICK"]);
    expect(row("leader", "deputy")).toEqual(["DEMOTE TO OFFICER", "TRANSFER LEADERSHIP", "KICK"]);
  });

  it("a deputy: officers and members only, never a deputy, never the leader", () => {
    expect(row("deputy", "member")).toEqual(["MAKE OFFICER", "KICK"]);
    expect(row("deputy", "officer")).toEqual(["DEMOTE", "KICK"]);
    expect(row("deputy", "deputy")).toEqual([]);
    expect(row("deputy", "leader")).toEqual([]);
  });

  it("an officer and a member: nothing on any row (an officer's right is the request queue)", () => {
    for (const viewer of ["officer", "member"] as const) {
      for (const target of ["leader", "deputy", "officer", "member"] as const) {
        expect(row(viewer, target)).toEqual([]);
      }
    }
  });
});

describe("rows that offer nothing at all", () => {
  const base = { isMine: true, viewerId: ME, viewerRole: "leader" as const, memberId: THEM, memberRole: "member" as const };

  it("the viewer's own row - leaving is its own button", () => {
    expect(hasAny(rowActions({ ...base, memberId: ME }))).toBe(false);
  });

  it("someone else's guild, and a state still loading", () => {
    expect(hasAny(rowActions({ ...base, isMine: false }))).toBe(false);
    expect(hasAny(rowActions({ ...base, viewerId: null }))).toBe(false);
    expect(hasAny(rowActions({ ...base, viewerRole: undefined }))).toBe(false);
  });

  it("the seeded preview rows, which are not accounts", () => {
    expect(hasAny(rowActions({ ...base, memberId: "placeholder-member-2" }))).toBe(false);
    expect(hasAny(rowActions({ ...base, memberId: "fixture-7" }))).toBe(false);
  });
});
