import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiError } from "../api";
import { guildErrorText } from "./guildErrors";

describe("guildErrorText", () => {
  it("says the profanity filter's refusal in a short sentence of its own", () => {
    const err = new ApiError("that guild name or tag is not allowed", "GUILD_NAME_INAPPROPRIATE", 400);
    expect(guildErrorText(err)).toBe("That guild name is not allowed");
  });

  it("says every other refusal as the player's sentence (playerError)", () => {
    expect(guildErrorText(new ApiError("founding a guild costs 5000 gold", "NOT_ENOUGH_GOLD", 400))).toBe("Not enough gold. You need 5,000.");
  });

  it("is what App's guild actions show", () => {
    const app = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8");
    const action = app.slice(app.indexOf("async function guildAction"), app.indexOf("const createGuild"));
    expect(action).toContain("error = { text: guildErrorText(e) };");
  });
});
