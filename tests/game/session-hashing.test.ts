/**
 * Session tokens are not stored.
 *
 * The store kept the token itself as its key, so every live token was written
 * into <DATA_DIR>/state-stores/ and into every backup in plain text: whoever
 * read one of those files held working sessions, without any password or key.
 *
 * Only a SHA-256 of the token is kept now - enough to recognise the token a
 * client presents, useless to anyone reading the file.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { InMemorySessionStore } from "../../src/game/repository";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

describe("stored sessions", () => {
  it("the snapshot holds no token, only its hash", () => {
    const store = new InMemorySessionStore();
    const token = store.create("p1");
    const snapshot = JSON.stringify(store.serialize());
    expect(snapshot).not.toContain(token);
    expect(snapshot).toContain(sha256(token));
  });

  it("the token still resolves, and still resolves after a restart", () => {
    const store = new InMemorySessionStore();
    const token = store.create("p1");
    expect(store.resolve(token)).toBe("p1");

    const restarted = new InMemorySessionStore();
    restarted.hydrate(JSON.parse(JSON.stringify(store.serialize())));
    expect(restarted.resolve(token)).toBe("p1");
    expect(restarted.resolve(sha256(token)), "the stored hash is not itself a token").toBeUndefined();
  });

  it("dropping and dropping by account still work", () => {
    const store = new InMemorySessionStore();
    const a = store.create("p1");
    const b = store.create("p1");
    store.drop(a);
    expect(store.resolve(a)).toBeUndefined();
    expect(store.resolve(b)).toBe("p1");
    expect(store.dropByAccount("p1")).toBe(1);
    expect(store.resolve(b)).toBeUndefined();
  });
});
