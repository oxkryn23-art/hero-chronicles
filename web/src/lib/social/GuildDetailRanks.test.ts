/**
 * Guild ranks in the GUILD DETAIL window (the developer, 2026-10-17): every row
 * shows its member's rank; a row's MANAGE opens that member's own buttons; a
 * kick and a hand-over ask first, a promotion does not; REQUESTS is for whoever
 * may answer them, the join policy for the leader and a deputy; the
 * description is written by the leader or a deputy and read by everyone;
 * DISBAND is the leader's; "Founded" is gone.
 *
 * The viewer's rank comes from the server's `myRole`, as in the real window.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import GuildDetail from "./GuildDetail.svelte";
import Guild from "./Guild.svelte";
import { ASK } from "./socialConfirm";
import type { AccountView, GuildRole, GuildView } from "../api";

const MEMBERS: { id: string; name: string; role: GuildRole }[] = [
  { id: "lead", name: "Aldric", role: "leader" },
  { id: "dep", name: "Brannor", role: "deputy" },
  { id: "off", name: "Caius", role: "officer" },
  { id: "mem", name: "Draven", role: "member" },
];

function guildAs(myRole: GuildRole, extra: Partial<GuildView> = {}): GuildView {
  return {
    id: "g1", name: "Knights", tag: "KN", level: 5, elo: 1000, memberCount: 4, memberCap: 20,
    leaderId: "lead", leaderName: "Aldric", joinPolicy: "request", description: "We raid at dusk.", myRole,
    members: MEMBERS.map((m) => ({ ...m, level: 3, isLeader: m.role === "leader", avatarUrl: null })),
    ...(myRole === "member" ? {} : { joinRequests: [{ accountId: "ask", name: "Elowen", level: 2, avatarUrl: null, at: 0 }] }),
    ...extra,
  } as GuildView;
}

const meOf: Record<GuildRole, string> = { leader: "lead", deputy: "dep", officer: "off", member: "mem" };

function open(myRole: GuildRole, props: Record<string, unknown> = {}) {
  const spies = {
    onKick: vi.fn(), onSetRole: vi.fn(), onTransfer: vi.fn(), onDisband: vi.fn(), onSetPolicy: vi.fn(),
    onSetDescription: vi.fn(() => Promise.resolve(null)),
  };
  render(GuildDetail, {
    props: { guild: guildAs(myRole), isMine: true, myAccountId: meOf[myRole], ...spies, ...props },
  });
  return spies;
}

const tab = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const manage = (who: string) => screen.queryByRole("button", { name: `Manage ${who}` });

describe("GUILD MEMBERS", () => {
  it("shows every member's rank", async () => {
    open("member");
    await tab(/GUILD MEMBERS/);
    for (const label of ["LEADER", "DEPUTY", "OFFICER", "MEMBER"]) expect(screen.getByText(label)).toBeTruthy();
  });

  it("a member and an officer get no MANAGE on any row", async () => {
    for (const r of ["member", "officer"] as const) {
      const { unmount } = render(GuildDetail, { props: { guild: guildAs(r), isMine: true, myAccountId: meOf[r] } });
      await tab(/GUILD MEMBERS/);
      for (const m of MEMBERS) expect(manage(m.name)).toBeNull();
      unmount();
    }
  });

  it("a deputy manages the officer and the member, never the leader or themselves", async () => {
    open("deputy");
    await tab(/GUILD MEMBERS/);
    expect(manage("Aldric")).toBeNull();
    expect(manage("Brannor")).toBeNull();
    expect(manage("Caius")).toBeTruthy();
    expect(manage("Draven")).toBeTruthy();
  });

  it("MANAGE opens the row's own buttons; a promotion goes at once", async () => {
    const { onSetRole } = open("leader");
    await tab(/GUILD MEMBERS/);
    await fireEvent.click(manage("Draven")!);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "");
    expect(names.filter((n) => n.endsWith("- Draven"))).toEqual([
      "MAKE OFFICER - Draven", "TRANSFER LEADERSHIP - Draven", "KICK - Draven",
    ]);
    await fireEvent.click(screen.getByRole("button", { name: "MAKE OFFICER - Draven" }));
    expect(onSetRole).toHaveBeenCalledWith("mem", "officer");
  });

  it("a kick and a hand-over ask first, and call nothing until YES", async () => {
    const { onKick, onTransfer } = open("leader");
    await tab(/GUILD MEMBERS/);
    await fireEvent.click(manage("Caius")!);
    await fireEvent.click(screen.getByRole("button", { name: "KICK - Caius" }));
    expect(onKick).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.kick("Caius"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onKick).toHaveBeenCalledWith("off");

    await fireEvent.click(manage("Brannor")!);
    await fireEvent.click(screen.getByRole("button", { name: "TRANSFER LEADERSHIP - Brannor" }));
    expect(onTransfer).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.transferLeadership("Brannor"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onTransfer).toHaveBeenCalledWith("dep");
  });
});

describe("REQUESTS and the join policy", () => {
  it("an officer answers the queue but cannot change how players get in; a deputy can", async () => {
    const { unmount } = render(GuildDetail, { props: { guild: guildAs("officer"), isMine: true, myAccountId: "off" } });
    await tab(/REQUESTS/);
    expect(screen.getByRole("button", { name: "Accept Elowen" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "OPEN TO ALL" })).toBeNull();
    unmount();
    open("deputy");
    await tab(/REQUESTS/);
    expect(screen.getByRole("button", { name: "OPEN TO ALL" })).toBeTruthy();
  });

  it("a member has no REQUESTS tab at all", () => {
    open("member");
    expect(screen.queryByRole("button", { name: /REQUESTS/ })).toBeNull();
  });
});

describe("GUILD INFO", () => {
  it("has no Founded row, and shows the description to everyone", () => {
    open("member");
    expect(screen.queryByText("Founded")).toBeNull();
    expect(screen.getByText("We raid at dusk.")).toBeTruthy();
  });

  it("EDIT is the leader's and a deputy's; SAVE sends the text", async () => {
    for (const r of ["officer", "member"] as const) {
      const { unmount } = render(GuildDetail, { props: { guild: guildAs(r), isMine: true, myAccountId: meOf[r], onSetDescription: vi.fn() } });
      expect(screen.queryByRole("button", { name: "Edit the description" })).toBeNull();
      unmount();
    }
    const { onSetDescription } = open("deputy");
    await fireEvent.click(screen.getByRole("button", { name: "Edit the description" }));
    await fireEvent.input(screen.getByLabelText("Guild description"), { target: { value: "New words." } });
    await fireEvent.click(screen.getByRole("button", { name: "Save the description" }));
    expect(onSetDescription).toHaveBeenCalledWith("New words.");
  });

  it("DISBAND is the leader's alone, and asks first", async () => {
    for (const r of ["deputy", "officer", "member"] as const) {
      const { unmount } = render(GuildDetail, { props: { guild: guildAs(r), isMine: true, myAccountId: meOf[r], onDisband: vi.fn() } });
      expect(screen.queryByRole("button", { name: "Disband the guild" })).toBeNull();
      unmount();
    }
    const { onDisband } = open("leader");
    await fireEvent.click(screen.getByRole("button", { name: "Disband the guild" }));
    expect(onDisband).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.disband("Knights"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onDisband).toHaveBeenCalledTimes(1);
  });
});

describe("the GUILD window's LEAVE", () => {
  const account = { id: "lead", heroes: [], gold: 0 } as unknown as AccountView;

  it("a leader with others in the guild is told to hand over first, and YES opens the member list", async () => {
    const onLeave = vi.fn();
    const onShowDetail = vi.fn();
    const myGuild = guildAs("leader");
    render(Guild, { props: { account, myGuild, onLeave, onShowDetail } });
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    expect(screen.getByText(ASK.leaderLeave("Knights"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onLeave).not.toHaveBeenCalled();
    expect(onShowDetail).toHaveBeenCalledWith(myGuild, true, "members");
  });

  it("anyone else leaves as before", async () => {
    const onLeave = vi.fn();
    render(Guild, { props: { account: { ...account, id: "mem" }, myGuild: guildAs("member"), onLeave } });
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    expect(screen.getByText(ASK.leaveGuild("Knights", false))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});
