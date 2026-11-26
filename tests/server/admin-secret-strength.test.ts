/**
 * Admin secrets must be strong enough to stand guessing.
 *
 * Nothing checked their strength - the CLI's own examples use ADMIN_SECRET=dev,
 * and a secret like that would fall to the ten tries per 15 minutes the lockout
 * still allows. A real deployment (the production signals seed-salt.ts uses)
 * now refuses to start with an admin secret under 32 characters; a dev machine
 * only warns. Tested through the explicit `env` argument: under vitest the
 * refusal is deliberately off.
 */
import { describe, expect, it, vi } from "vitest";
import { requireStrongAdminSecrets, WeakAdminSecretError, ADMIN_SECRET_MIN_LENGTH } from "../../src/server/audit";

const env = (vars: Record<string, string>) => vars as NodeJS.ProcessEnv;
const strong = "x".repeat(32);

describe("requireStrongAdminSecrets", () => {
  it("the minimum is 32 characters", () => {
    expect(ADMIN_SECRET_MIN_LENGTH).toBe(32);
  });

  it("refuses a short secret on a real deployment, naming the credential but never the secret", () => {
    let err: unknown;
    try {
      requireStrongAdminSecrets([{ name: "alice", secret: strong }, { name: "bob", secret: "hunter2" }], env({ NODE_ENV: "production" }), () => {});
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(WeakAdminSecretError);
    expect((err as Error).message).toContain("bob");
    expect((err as Error).message).not.toContain("hunter2");
  });

  it("accepts secrets of 32 characters and more", () => {
    expect(() => requireStrongAdminSecrets([{ name: "alice", secret: strong }], env({ NODE_ENV: "production" }), () => {})).not.toThrow();
  });

  it("only warns on a dev machine", () => {
    const warn = vi.fn();
    expect(() => requireStrongAdminSecrets([{ name: "admin", secret: "dev" }], env({}), warn)).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
  });
});
