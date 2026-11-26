/**
 * What a player is told when the server fails on something that was not a
 * refusal (not a RunError): a fixed text and the error's id, never the thrown
 * message.
 *
 * That message is the server's own - "req.name.trim is not a function", or a
 * driver's error with a path or an RPC URL in it - and it reached the player
 * whenever a route got a body of the wrong shape: `{"name":5}` was enough on
 * about twenty routes (2026-10-18). The real message stays in the crash
 * report and on the server log line (crash.ts recordError), under the id the
 * player is shown - the id is what a player can quote and the operator can find.
 */
import type { Context } from "hono";
import { recordError } from "./crash";

export const INTERNAL_ERROR_TEXT = "internal error";
export const INTERNAL_ERROR = { error: INTERNAL_ERROR_TEXT, code: "INTERNAL" } as const;

/** The body of a 500: the fixed text with the id in it (the client shows `error`), and the id on its own. */
export function internalErrorBody(errorId: string) {
  return { error: `${INTERNAL_ERROR_TEXT} (ref ${errorId})`, code: INTERNAL_ERROR.code, errorId };
}

/** Record `err` (crash.ts) and answer 500 with its id and nothing of its text. */
export function internalError(c: Context, err: unknown) {
  return c.json(internalErrorBody(recordError(c.req.path, 500, err)), 500);
}
