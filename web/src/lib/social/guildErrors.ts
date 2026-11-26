import { ApiError } from "../api";
import { playerErrorText } from "../playerError";

/**
 * What the toast says when founding a guild is refused. The profanity
 * filter's refusal (src/game/profanity.ts, GUILD_NAME_INAPPROPRIATE) is a
 * short sentence of the client's own, as a refused player name is
 * (NameEntry's nameErrorText); every other refusal keeps the server's message,
 * which already says what to change (a length, a taken name, the gold).
 */
export function guildErrorText(err: unknown): string {
  if (err instanceof ApiError && err.code === "GUILD_NAME_INAPPROPRIATE") return "That guild name is not allowed";
  return playerErrorText(err);
}
