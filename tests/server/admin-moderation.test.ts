/**
 * The operator's two levers on one account that is not a ban: the chat mute
 * (`POST /api/admin/chatban`) and taking a name away (`POST
 * /api/admin/force-rename`, alpha.4.1, 2026-10-18).
 *
 * The mute answered 200 having done nothing on a mistyped id or a router
 * built without chat. A forced rename must take the name away AT ONCE, make
 * the web ask for a new one (accountNeedsName), refuse the old one to that
 * account, skip the rename cooldown - and must not make the account look
 * like an untouched trial the pruner deletes.
 */
import { describe, expect, it, vi } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { Hono } from "hono";
import { createAdminRouter } from "../../src/server/admin";
import { AdminService } from "../../src/game/admin";
import { ChatService, ChatStore } from "../../src/game/chat";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryBanStore, InMemoryIdempotencyStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { accountNeedsName, RunError } from "../../src/game/types";
import { isPruneCandidate } from "../../src/server/prune";
import { NO_SCENES } from "../game/scenes.fixture";

vi.mock("../../src/server/world", () => {
  throw new Error("admin.ts must not import ./world");
});

const SECRET = "moderation-test-secret-0123456789";
const DAY = 24 * 60 * 60 * 1000;

function setup(withChat = true) {
  process.env.ADMIN_SECRET = SECRET;
  let now = 100 * DAY;
  const clock = { now: () => now };
  const accounts = new InMemoryAccountRepository();
  const bans = new InMemoryBanStore();
  const player = createAccount("guest:p", 1, DEFAULT_CONFIG, undefined, "Shitlord");
  player.nameSet = true;
  player.nameSetAt = now - DAY; // renamed yesterday: inside the cooldown
  player.createdAt = 0;
  accounts.save(player);
  const admin = new AdminService({ accounts, bans, clock, config: DEFAULT_CONFIG });
  const chat = new ChatService({ accounts, bans, store: new ChatStore(DEFAULT_CONFIG.chat.max), clock, config: DEFAULT_CONFIG });
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock, config: DEFAULT_CONFIG, officialScenes: NO_SCENES });
  const app = new Hono();
  const router = createAdminRouter(admin, withChat ? chat : undefined);
  app.route("/api/admin", router!);
  const post = (path: string, body: unknown) =>
    app.request(`/api/admin/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-admin-secret": SECRET },
      body: JSON.stringify(body),
    });
  return { accounts, chat, game, post, tick: (ms: number) => (now += ms) };
}

const codeOf = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (err) {
    return err instanceof RunError ? err.code : "THREW";
  }
};

describe("POST /api/admin/chatban", () => {
  it("mutes and unmutes the account", async () => {
    const { chat, post } = setup();
    expect((await post("chatban", { accountId: "guest:p", muted: true })).status).toBe(200);
    expect(chat.isMuted("guest:p")).toBe(true);
    expect((await post("chatban", { accountId: "guest:p", muted: false })).status).toBe(200);
    expect(chat.isMuted("guest:p")).toBe(false);
  });

  it("refuses an id no account has, instead of muting no one", async () => {
    const { chat, post } = setup();
    expect((await post("chatban", { accountId: "guest:typo", muted: true })).status).toBe(404);
    expect(chat.isMuted("guest:typo")).toBe(false);
  });

  it("refuses when the router has no chat, instead of answering 200", async () => {
    const { post } = setup(false);
    expect((await post("chatban", { accountId: "guest:p", muted: true })).status).toBe(503);
  });
});

describe("POST /api/admin/force-rename", () => {
  it("takes the name away at once and makes the web ask for a new one", async () => {
    const { accounts, post } = setup();
    const res = await post("force-rename", { accountId: "guest:p" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { previousName: string; name: string };
    expect(body.previousName).toBe("Shitlord");
    const a = accounts.get("guest:p")!;
    expect(a.name).toBe(body.name);
    expect(a.name).toBe(`Player${a.publicCode!.replace("-", "")}`);
    expect(accounts.findByName("Shitlord")).toBeUndefined();
    expect(accountNeedsName(a)).toBe(true);
  });

  it("refuses the old name to that account, and lets a new one in at once, cooldown or not", async () => {
    const { accounts, game, post } = setup();
    await post("force-rename", { accountId: "guest:p" });
    expect(codeOf(() => game.setName({ accountId: "guest:p", name: "shitlord" }))).toBe("NAME_INAPPROPRIATE");
    expect(codeOf(() => game.setName({ accountId: "guest:p", name: "Brightblade" }))).toBe(null);
    const a = accounts.get("guest:p")!;
    expect(a.name).toBe("Brightblade");
    expect(accountNeedsName(a)).toBe(false);
    // From here the ordinary cooldown is back.
    expect(codeOf(() => game.setName({ accountId: "guest:p", name: "Otherblade" }))).toBe("NAME_COOLDOWN");
  });

  it("does not turn the account into a prune candidate", async () => {
    const { accounts, post } = setup();
    const before = isPruneCandidate(accounts.get("guest:p")!, 100 * DAY, false);
    await post("force-rename", { accountId: "guest:p" });
    expect(before).toBe(false);
    expect(isPruneCandidate(accounts.get("guest:p")!, 100 * DAY, false)).toBe(false);
  });

  it("refuses an unknown account and a body without an id", async () => {
    const { post } = setup();
    expect((await post("force-rename", { accountId: "guest:typo" })).status).toBe(404);
    expect((await post("force-rename", { accountId: 5 })).status).toBe(400);
  });
});
