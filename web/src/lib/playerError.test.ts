/**
 * What the player reads when something failed (lib/playerError.ts): a short
 * English sentence, never a code, an id, "HTTP 502" or "Failed to fetch", and
 * the press that cures it where there is one.
 */
import { describe, it, expect } from "vitest";
import { ApiError, CONNECTION_LOST, CONNECTION_LOST_MESSAGE } from "./api";
import { GENERIC_TEXT, RATE_LIMITED_TEXT, SERVER_DOWN_TEXT, asSentence, looksTechnical, playerError } from "./playerError";
import { spendEnergy } from "../../../src/game/energy";
import { RunError, type Account } from "../../../src/game/types";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { formatDuration } from "./energyInfo";

/** The server's refusal as the client receives it (mapRunError: its text and code, a 400). */
function refused(fn: () => void): ApiError {
  try {
    fn();
  } catch (e) {
    if (e instanceof RunError) return new ApiError(e.message, e.code, 400);
    throw e;
  }
  throw new Error("the server did not refuse");
}

const api = (code: string, message: string, status = 400) => new ApiError(message, code, status);

describe("playerError", () => {
  it("reads the energy refusal the SERVER wrote, and offers the refill", () => {
    // spendEnergy's own text, not a copy: a changed server sentence that stops
    // parsing shows here
    const e = refused(() => spendEnergy({ energy: 2 } as Account, 6));
    const n = playerError(e);
    expect(n.text).toBe(`Not enough energy. Enough in about ${formatDuration(4 * DEFAULT_CONFIG.energy.regenMs).replace(/ /g, "\u00a0")}.`);
    expect(n.action).toEqual({ label: "REFILL", to: "refill" });
  });

  it.each([
    ["NOT_ENOUGH_GOLD", "need 5000 gold, have 1200", "Not enough gold. You need 5,000."],
    ["NOT_ENOUGH_GOLD", "founding a guild costs 100000 gold", "Not enough gold. You need 100,000."],
    ["NOT_ENOUGH_GOLD", "this costs 4000 gold, you have 120", "Not enough gold. You need 4,000."],
    ["SPEND_REQUEST_REUSED", "this request was already used for another purchase", GENERIC_TEXT],
    ["NO_SCROLLS", "no summon scrolls", "No summon scrolls left."],
    ["SACRIFICE_LOCKED", "the Sacrifice Hall unlocks at player level 10 (you are 3)", "Unlocks at level 10."],
    ["QUICKPLAY_LOCKED", "beat Whispering Forest I 3× first to unlock quickplay (cleared 1)", "Win here 3 times to unlock quick play."],
    ["AUTOPLAY_LOCKED", "autoplay unlocks at player level 5 (you are 2)", "Unlocks at level 5."],
    ["SPELL_LEVEL_LOCKED", "spell 3 needs level 20 (hero is 7)", "Unlocks at hero level 20."],
    ["DAILY_SHOP_NO_REFRESHES", "no refreshes left today (3 a day)", "No refreshes left today."],
    ["PURCHASE_CAP_REACHED", "daily limit reached", "Daily limit reached. Back tomorrow."],
    ["DUNGEON_LOCKED", "Nelychbo - Old Mill (normal) is locked: clear Whispering Forest first", "Locked. Clear Whispering Forest first."],
    ["PVP_COOLDOWN", "you left too many ranked matches early - ranked opens again in 12 min", "You left too many ranked matches early. Ranked opens again in 12 min."],
    ["FRIEND_LIMIT", "friend list is full (max 50)", "Friend list is full (max 50)."],
    ["UNOWNED_HERO", "account does not own hero 3f2a9c1e-77b0-4c4e-9d0e-1a2b3c4d5e6f", GENERIC_TEXT],
    ["RATE_LIMITED", "slow down", RATE_LIMITED_TEXT],
    ["INTERNAL", "something went wrong", SERVER_DOWN_TEXT],
  ])("%s: %j -> %j", (code, message, text) => {
    expect(playerError(api(code, message)).text).toBe(text);
  });

  it("offers nothing to buy for gold: it is earned in play", () => {
    expect(playerError(api("NOT_ENOUGH_GOLD", "this costs 4000 gold, you have 120")).action).toBeUndefined();
    expect(playerError(api("NOT_ENOUGH_GOLD", "need 5000 gold, have 1200")).action).toBeUndefined();
  });

  it("never shows a proxy's status line or the browser's own network text", () => {
    expect(playerError(new ApiError("HTTP 502", null, 502)).text).toBe(SERVER_DOWN_TEXT);
    expect(playerError(new ApiError(CONNECTION_LOST_MESSAGE, CONNECTION_LOST, 0)).text).toBe(CONNECTION_LOST_MESSAGE);
    expect(playerError(new TypeError("Failed to fetch")).text).toBe(CONNECTION_LOST_MESSAGE);
    expect(playerError(new ApiError("HTTP 400", null, 400)).text).toBe(GENERIC_TEXT);
    expect(playerError(new Error("Unexpected error")).text).toBe(GENERIC_TEXT);
  });

  it("tidies any other server text into a sentence, and keeps a client sentence as it is", () => {
    expect(playerError(api("GUILD_FULL", "Ironclad is full (30)")).text).toBe("Ironclad is full (30).");
    expect(playerError(api("SOCIAL_LOCKED", "play a dungeon run before adding friends")).text).toBe("Play a dungeon run before adding friends.");
    expect(playerError("Upload failed.").text).toBe("Upload failed.");
  });

  it("asSentence and looksTechnical", () => {
    expect(asSentence("you have bought this once today - it is back tomorrow")).toBe("You have bought this once today. It is back tomorrow.");
    expect(asSentence("name must be 3-16 chars")).toBe("Name must be 3-16 chars.");
    expect(looksTechnical("unknown dungeon forest-9")).toBe(true);
    expect(looksTechnical("bad user json")).toBe(true);
    expect(looksTechnical("friend list is full (max 50)")).toBe(false);
  });
});
