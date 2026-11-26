import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { GUILD_EMBLEMS, PLAYER_PORTRAITS, guildEmblem, playerAvatar } from "./socialArt";

// From the repo, not from import.meta.url (same note as auraPipeline.test.ts).
const pub = (url: string) => resolve(process.cwd(), "public", url.replace(/^\//, "").split("?")[0]!);

describe("the social windows' stand-in pictures", () => {
  it("every emblem and portrait the helpers can hand out is a real file", () => {
    for (const url of [...GUILD_EMBLEMS, ...PLAYER_PORTRAITS]) expect(existsSync(pub(url)), url).toBe(true);
  });

  it("a guild keeps its emblem: the same id always gets the same picture", () => {
    expect(guildEmblem("guild-mtt3j5fe-1")).toBe(guildEmblem("guild-mtt3j5fe-1"));
  });

  it("the picks spread over the set rather than piling onto one picture", () => {
    const guilds = new Set(Array.from({ length: 64 }, (_, i) => guildEmblem(`guild-x-${i}`)));
    const players = new Set(Array.from({ length: 64 }, (_, i) => playerAvatar({ id: `guest:${i}` })));
    expect(guilds.size).toBe(GUILD_EMBLEMS.length);
    expect(players.size).toBe(PLAYER_PORTRAITS.length);
  });

  it("an uploaded photo wins over the stand-in", () => {
    expect(playerAvatar({ id: "guest:1", avatarUrl: "/api/avatars/x.png" })).toBe("/api/avatars/x.png");
    expect(PLAYER_PORTRAITS).toContain(playerAvatar({ id: "guest:1", avatarUrl: null }));
  });
});
