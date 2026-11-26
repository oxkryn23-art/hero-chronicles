/**
 * Online and last seen are the server's (FriendRow.presence,
 * GuildMemberView.presence) - never a hash of the id, which said "online" for
 * the same half of the friends for ever, and never an invented roster for a
 * guild that sent none (2026-11-12).
 *
 * Each window is drawn twice with the SAME ids and different presence: if the
 * words came from the id, both renders would read the same.
 */
import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installPcLayout, PC_QUERY } from "../pcLayout";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Friends from "./Friends.svelte";
import PcGuildHall from "./PcGuildHall.svelte";
import GuildDetail from "./GuildDetail.svelte";
import { agoText, friendStatus, presenceDot, presenceLine } from "./presence";
import type { FriendsView, GuildView, Presence } from "../api";

const MIN = 60_000;
const ON: Presence = { online: true, lastSeenAgoMs: 0 };
const AGO: Presence = { online: false, lastSeenAgoMs: 3 * 60 * MIN + 7 * MIN };
const UNKNOWN: Presence = { online: false, lastSeenAgoMs: null };

describe("the words", () => {
  it("say only what the server sent", () => {
    expect(agoText(4 * MIN)).toBe("4 min. ago");
    expect(agoText(0)).toBe("1 min. ago");
    expect(agoText(3 * 60 * MIN + 7 * MIN)).toBe("3 hr. ago");
    expect(agoText(50 * 60 * MIN)).toBe("2 days ago");
    expect(presenceLine(ON)).toBe("Online now");
    expect(presenceLine(AGO)).toBe("Last seen 3 hr. ago");
    expect(presenceLine(AGO, { prefix: false })).toBe("3 hr. ago");
    expect(presenceLine(UNKNOWN)).toBe("Offline");
    expect(presenceLine(undefined), "no presence: nothing at all").toBe("");
    expect(friendStatus(ON)).toBe("online");
    expect(friendStatus(AGO)).toBe("3 hr. ago");
    expect(friendStatus(UNKNOWN)).toBe("offline");
    expect(friendStatus(undefined)).toBeNull();
    expect(presenceDot(undefined)).toBeNull();
    expect(presenceDot(UNKNOWN)).toBe("off");
  });
});

const friendsView = (p: (Presence | undefined)[]): FriendsView =>
  ({
    maxIncoming: 10, incoming: [], outgoing: [],
    friends: p.map((presence, i) => ({ id: `f-${i}`, name: `Friend${i}`, level: 7, avatarUrl: null, ...(presence ? { presence } : {}) })),
  }) as FriendsView;

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;

describe("the Friends window", () => {
  it("PC: draws each friend's presence from the row, not from the id", () => {
    pc(true);
    const a = render(Friends, { props: { friends: friendsView([ON, AGO, UNKNOWN, undefined]), myName: "Me" } });
    expect(document.documentElement.classList.contains("pc") || !!a.container.querySelector(".fr-who"), "the PC rows are drawn").toBe(true);
    const textA = a.container.textContent ?? "";
    expect(textA).toContain("Lv 7 · online");
    expect(textA).toContain("Lv 7 · 3 hr. ago");
    expect(textA).toContain("Lv 7 · offline");
    expect(a.container.querySelectorAll(".fr-dot")).toHaveLength(3);
    // green - the dot and the line - only for the one the server says is online
    const green = (el: Element) => /106, ?200, ?122|#6ac87a/i.test((el as HTMLElement).style.cssText);
    expect([...a.container.querySelectorAll(".fr-dot")].filter(green)).toHaveLength(1);
    expect([...a.container.querySelectorAll(".fr-who span")].filter(green)).toHaveLength(1);
    a.unmount();
    const b = render(Friends, { props: { friends: friendsView([UNKNOWN, UNKNOWN, UNKNOWN, UNKNOWN]), myName: "Me" } });
    expect(b.container.textContent).not.toContain("online");
    expect([...b.container.querySelectorAll(".fr-dot, .fr-who span")].filter(green), "nobody online: nothing green").toHaveLength(0);
  });

  it("phone: draws each friend's presence from the row, not from the id", () => {
    const a = render(Friends, { props: { friends: friendsView([ON, AGO, UNKNOWN, undefined]), myName: "Me" } });
    const textA = a.container.textContent ?? "";
    expect(textA).toContain("Lv 7 · online");
    expect(textA).toContain("Lv 7 · 3 hr. ago");
    expect(textA).toContain("Lv 7 · offline");
    expect(a.container.querySelectorAll(".fr-dot")).toHaveLength(3); // no dot for the friend the server said nothing about
    a.unmount();
    // The same ids, everyone offline: an id-derived answer could not change.
    const b = render(Friends, { props: { friends: friendsView([UNKNOWN, UNKNOWN, UNKNOWN, UNKNOWN]), myName: "Me" } });
    expect(b.container.textContent).not.toContain("online");
  });
});

const guild = (members: { id: string; name: string; presence?: Presence }[]): GuildView =>
  ({
    id: "g1", name: "Knights", tag: "KN", level: 5, elo: 1000, memberCount: members.length || 7, memberCap: 20,
    leaderId: "m0", leaderName: "Aldric", joinPolicy: "open", description: "", createdAt: 0,
    members: members.map((m, i) => ({ ...m, level: 3, role: i === 0 ? "leader" : "member", isLeader: i === 0, avatarUrl: null, elo: 1000 })),
  }) as GuildView;

describe("the guild windows", () => {
  const people = [
    { id: "m0", name: "Aldric", presence: ON },
    { id: "m1", name: "Caius", presence: AGO },
    { id: "m2", name: "Draven", presence: UNKNOWN },
  ];

  it("PC: online and last seen per member, from the server", () => {
    const r = render(PcGuildHall, { props: { guild: guild(people), isMine: false, myAccountId: "x", initialTab: "members" } });
    const text = r.container.textContent ?? "";
    expect(text).toContain("Online now");
    expect(text).toContain("3 hr. ago");
    expect(text).toContain("Offline");
    expect(r.container.querySelectorAll(".pg-dot-on-pic")).toHaveLength(3);
    expect(r.container.querySelectorAll(".pg-dot-on-pic.pg-dot-off")).toHaveLength(2);
  });

  it("phone: the same, and no contribution figure (the server has no such counter)", () => {
    const r = render(GuildDetail, { props: { guild: guild(people), isMine: false, myAccountId: "x", initialTab: "members" } });
    const text = r.container.textContent ?? "";
    expect(text).toContain("Online now");
    expect(text).toContain("Last seen 3 hr. ago");
    expect(text).toContain("Offline");
    expect(text.toLowerCase()).not.toContain("contribution");
  });

  it("a guild that sent no member list gets no made-up roster", () => {
    const pc = render(PcGuildHall, { props: { guild: guild([]), isMine: false, myAccountId: "x", initialTab: "members" } });
    for (const invented of ["Brannor", "Sylvane", "Kestrel", "Online now", "hr. ago"]) expect(pc.container.textContent).not.toContain(invented);
    pc.unmount();
    const phone = render(GuildDetail, { props: { guild: guild([]), isMine: false, myAccountId: "x", initialTab: "members" } });
    expect(phone.container.textContent).toContain("No members yet.");
    for (const invented of ["Brannor", "Sylvane", "Kestrel", "Online now"]) expect(phone.container.textContent).not.toContain(invented);
  });
});
