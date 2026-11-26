/**
 * tools/tutorial_walk/walk.cjs - the options it takes, and the one thing it
 * must never do: walk the developer's own servers. Every walk makes a new guest
 * account in the data of the server it walks, so :5173 and :8787 are refused
 * whichever way they are named. The walk itself needs a browser and a running
 * stack and is not run here (`node tools/tutorial_walk/walk.cjs --stack`, see
 * docs/ARCHITECTURE.md, Testing).
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { createServer, type Server } from "node:net";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { parseArgs, consoleText, OPERATOR_PORTS, portFree, pickFreePort, stackViteEnv, serverNews, pathProblems, REQUIRED_STEPS } = require("../../tools/tutorial_walk/walk.cjs") as {
  parseArgs: (argv: string[]) => {
    base: string | null; stack: boolean; apiPort: number | null; vitePort: number | null; cdpPort: number | null;
    browsers: number; clickDelay: number; jitter: number; reloadAt: string[]; stepTimeout: number; cpuThrottle: number;
    phone: { width: number; height: number } | null; window: { width: number; height: number } | null; shots: string | null; idleAt: string[]; typing: string | null;
    net: string | null;
  };
  consoleText: (args: Array<{ type: string; value?: unknown; description?: string }>) => string;
  OPERATOR_PORTS: number[];
  portFree: (port: number) => Promise<boolean>;
  pickFreePort: (avoid?: number[]) => Promise<number>;
  stackViteEnv: (env: Record<string, string>, vitePort: number, apiPort: number, data: string) => Record<string, string>;
  serverNews: (text: string) => string[];
  pathProblems: (w: { steps: string[]; arena: Array<{ path: string; status: number; code?: string }> | null; account: unknown }) => string[];
  REQUIRED_STEPS: string[];
};

/** A server holding `port` (0: any) on `host` alone. */
const hold = (host: string, port = 0) => new Promise<Server>((ok, bad) => {
  const s = createServer().once("error", bad);
  s.listen({ port, host, exclusive: true }, () => ok(s));
});
const portOf = (s: Server) => (s.address() as { port: number }).port;
const close = (s: Server) => new Promise<void>((ok) => s.close(() => ok()));

describe("tutorial_walk's options", () => {
  it("refuses the developer's own servers, as a base or as a stack's ports", () => {
    expect(OPERATOR_PORTS).toEqual([5173, 8787]);
    expect(() => parseArgs(["--base", "http://localhost:5173"])).toThrow(/developer/);
    expect(() => parseArgs(["--base", "http://127.0.0.1:8787/"])).toThrow(/developer/);
    expect(() => parseArgs(["--stack", "--api-port", "8787"])).toThrow(/developer/);
    expect(() => parseArgs(["--stack", "--vite-port", "5173"])).toThrow(/developer/);
  });

  it("takes exactly one of --base or --stack", () => {
    expect(() => parseArgs([])).toThrow(/exactly one/);
    expect(() => parseArgs(["--stack", "--base", "http://127.0.0.1:5186"])).toThrow(/exactly one/);
  });

  it("reads timing, reloads and browsers", () => {
    const o = parseArgs(["--stack", "--browsers", "3", "--click-delay", "0", "--jitter", "400",
      "--reload-at", "pick-team", "--reload-at", "outro", "--step-timeout", "60"]);
    expect(o).toMatchObject({ stack: true, browsers: 3, clickDelay: 0, jitter: 400, reloadAt: ["pick-team", "outro"], stepTimeout: 60 });
    // no fixed ports: left out, every one is picked free at run time
    expect([o.apiPort, o.vitePort, o.cdpPort]).toEqual([null, null, null]);
    expect(parseArgs(["--stack", "--api-port", "8801", "--vite-port", "5301", "--cdp-port", "9501"]))
      .toMatchObject({ apiPort: 8801, vitePort: 5301, cdpPort: 9501 });
    expect(() => parseArgs(["--stack", "--click-delay", "soon"])).toThrow(/number/);
    expect(() => parseArgs(["--stack", "--frobnicate"])).toThrow(/unknown option/);
  });

  it("slows the pages' connection only when asked, and only to a known profile", () => {
    expect(parseArgs(["--stack"]).net).toBe(null);
    expect(parseArgs(["--base", "http://127.0.0.1:5391", "--net", "slow"]).net).toBe("slow");
    expect(() => parseArgs(["--stack", "--net", "3g"])).toThrow(/--net needs one of slow/);
    expect(() => parseArgs(["--stack", "--net"])).toThrow(/needs a value/);
  });

  it("throttles the pages' CPU only when asked", () => {
    expect(parseArgs(["--stack"]).cpuThrottle).toBe(1);
    expect(parseArgs(["--stack", "--cpu-throttle", "4"]).cpuThrottle).toBe(4);
    expect(() => parseArgs(["--stack", "--cpu-throttle", "fast"])).toThrow(/number/);
  });
});

describe("tutorial_walk prints what the page said", () => {
  // The world map's "[worldmap] reboot failed" carries its Error as the second
  // argument, which CDP hands over with a description and no value: printed
  // by value alone, the reason a boot failed was lost.
  it("an Error argument comes out as its description", () => {
    expect(consoleText([
      { type: "string", value: "[worldmap] reboot failed" },
      { type: "object", description: "Error: scene boot timeout" },
    ])).toBe("[worldmap] reboot failed Error: scene boot timeout");
    expect(consoleText([{ type: "number", value: 0 }, { type: "undefined" }])).toBe("0 undefined");
  });
});

describe("tutorial_walk picks its ports free", () => {
  it("a port held on ANY local address is not free - ::1 alone too", async () => {
    for (const host of ["127.0.0.1", "::1"]) {
      const s = await hold(host);
      const port = portOf(s);
      expect(await portFree(port), `held on ${host}`).toBe(false);
      await close(s);
      expect(await portFree(port), `released on ${host}`).toBe(true);
    }
  });

  it("picks a port that is free everywhere, never the developer's and never one to avoid", async () => {
    const a = await pickFreePort();
    const b = await pickFreePort([a]);
    expect(a).not.toBe(b);
    for (const p of [a, b]) {
      expect(OPERATOR_PORTS).not.toContain(p);
      expect(await portFree(p)).toBe(true);
    }
  });
});

describe("tutorial_walk's stack", () => {
  it("gives its Vite a deps folder inside the stack's own temp dir, never the checkout's", () => {
    const data = join("C:", "tmp", "tutorial-walk-Xq3");
    const env = stackViteEnv({ PATH: "p", VITE_CACHE_DIR: "/somebody-elses/vite" }, 50123, 50456, data);
    expect(env.VITE_CACHE_DIR).toBe(join(data, "vite"));
    expect(env.VITE_DEV_PORT).toBe("50123");
    expect(env.VITE_API_TARGET).toBe("http://127.0.0.1:50456");
    expect(env.PATH).toBe("p");
  });
});

describe("tutorial_walk's server output", () => {
  it("keeps what explains a lost module - a deps rebuild, a reload, an error - and drops the rest", () => {
    const out = [
      "  VITE v5.4.21  ready in 900 ms",
      "12:01:02 [vite] new dependencies optimized: three",
      "12:01:02 [vite] optimized dependencies changed. reloading",
      "12:01:03 [vite-plugin-svelte] src/lib/UnitStats.svelte:126:2 Non-interactive element",
      "12:01:04 [vite] Internal server error: ENOENT deps/phaser.js",
      "",
    ].join("\r\n");
    expect(serverNews(out)).toEqual([
      "12:01:02 [vite] new dependencies optimized: three",
      "12:01:02 [vite] optimized dependencies changed. reloading",
      "12:01:04 [vite] Internal server error: ENOENT deps/phaser.js",
    ]);
  });
});

// What a walk must have DONE, not just clicked through: the Arena refused
// mid-tutorial, the team that fought at the 2nd spell's level, a 2nd spell
// unlocked. A walk that reaches the end without any of them fails.
describe("tutorial_walk's check of the path it walked", () => {
  const tiers = [{ requiredLevel: 5, goldCost: 800 }];
  const good = {
    steps: ["intro", ...REQUIRED_STEPS, "outro"],
    arena: [{ path: "/api/pvp/casual/start", status: 400, code: "PVP_LOCKED" }],
    account: {
      spellTiers: tiers, activeTeam: ["a", "b"],
      heroes: [{ instanceId: "a", level: 5, unlockedSpells: 2 }, { instanceId: "b", level: 5, unlockedSpells: 1 }, { instanceId: "c", level: 1, unlockedSpells: 1 }],
    },
  };

  it("finds nothing wrong with a walk that did all of it", () => {
    expect(pathProblems(good)).toEqual([]);
  });

  it("fails a walk the Arena let into a fight mid-tutorial, or that never asked", () => {
    expect(pathProblems({ ...good, arena: [{ path: "/api/pvp/casual/start", status: 200 }] }).join()).toMatch(/casual\/start answered 200/);
    expect(pathProblems({ ...good, arena: null }).join()).toMatch(/never asked the Arena/);
  });

  it("fails a walk whose team did not reach the 2nd spell's level, or that unlocked nothing", () => {
    const low = { ...good.account, heroes: good.account.heroes.map((h) => (h.instanceId === "b" ? { ...h, level: 4 } : h)) };
    expect(pathProblems({ ...good, account: low }).join()).toMatch(/not at level 5: 5, 4/);
    const none = { ...good.account, heroes: good.account.heroes.map((h) => ({ ...h, unlockedSpells: 1 })) };
    expect(pathProblems({ ...good, account: none }).join()).toMatch(/no hero unlocked/);
  });

  it("fails a walk that never met a step of the new stretch", () => {
    expect(pathProblems({ ...good, steps: ["intro", "outro"] })).toHaveLength(REQUIRED_STEPS.length);
  });
});

describe("tutorial_walk as a phone held sideways", () => {
  it("takes a landscape size and a folder for the step shots", () => {
    const o = parseArgs(["--stack", "--phone", "844x390", "--shots", "shots"]);
    expect(o.phone).toEqual({ width: 844, height: 390 });
    expect(o.shots).toBe("shots");
    expect(parseArgs(["--stack"]).phone).toBeNull();
  });

  it("refuses a phone held upright, or a size that is not WxH", () => {
    expect(() => parseArgs(["--stack", "--phone", "390x844"])).toThrow(/sideways/);
    expect(() => parseArgs(["--stack", "--phone", "big"])).toThrow(/sideways/);
  });
});

describe("tutorial_walk in a smaller (or larger) desktop window", () => {
  it("takes a WxH window for the PC layout", () => {
    expect(parseArgs(["--stack", "--window", "1366x768"]).window).toEqual({ width: 1366, height: 768 });
    expect(parseArgs(["--stack", "--window", "2560x1440"]).window).toEqual({ width: 2560, height: 1440 });
    expect(parseArgs(["--stack"]).window).toBeNull();
  });

  it("refuses a window under the PC layout's least, a size that is not WxH, and a phone with it", () => {
    expect(() => parseArgs(["--stack", "--window", "1279x720"])).toThrow(/1280x680/);
    expect(() => parseArgs(["--stack", "--window", "1366x600"])).toThrow(/1280x680/);
    expect(() => parseArgs(["--stack", "--window", "big"])).toThrow(/1280x680/);
    expect(() => parseArgs(["--stack", "--window", "1366x768", "--phone", "844x390"])).toThrow(/not both/);
  });
});

describe("tutorial_walk's idle steps and its typing measurement", () => {
  it("takes the steps to leave alone and a file for the typing numbers", () => {
    const o = parseArgs(["--stack", "--idle-at", "hero-stats", "--idle-at", "review-rewards", "--typing", "t.json"]);
    expect(o.idleAt).toEqual(["hero-stats", "review-rewards"]);
    expect(o.typing).toBe("t.json");
    expect(parseArgs(["--stack"])).toMatchObject({ idleAt: [], typing: null });
  });

});

const typing = require("../../tools/tutorial_walk/typing.cjs") as {
  RECORDER: string;
  dueAt: (text: string, n: number) => number;
  delayAfter: (ch: string) => number;
  CHAR_MS: number; PAUSE_COMMA_MS: number; PAUSE_STOP_MS: number;
  lineSummary: (line: { start: number; text: string; done: boolean; frames: number[][] }) => {
    chars: number; due: number; took: number; lag: number; stall: number; burst: number; jumps: number; frame: number;
  } | null;
  summarize: (recs: Array<{ lines: unknown[]; longtasks: number[][] }>) => { lines: number; stallMax: number; jumps: number };
};

describe("tutorial_walk's typing measurement", () => {
  // The measurement repeats the client's rhythm (CommonJS cannot import the
  // TypeScript): held against the client's own module, so the two cannot drift.
  it("judges a line by the client's own rhythm", async () => {
    // through a variable: the root typecheck must not follow the web client's audio imports (DOM types)
    const client = "../../web/src/lib/typewriter";
    const tw = (await import(/* @vite-ignore */ client)) as { CHAR_MS: number; PAUSE_COMMA_MS: number; PAUSE_STOP_MS: number; delayAfter: (ch: string) => number };
    expect([typing.CHAR_MS, typing.PAUSE_COMMA_MS, typing.PAUSE_STOP_MS]).toEqual([tw.CHAR_MS, tw.PAUSE_COMMA_MS, tw.PAUSE_STOP_MS]);
    for (const ch of ["a", ",", ".", "!", "?", "…", ";", ":", " "]) expect(typing.delayAfter(ch), ch).toBe(tw.delayAfter(ch));
  });

  it("says when each character is due: one CHAR_MS for the first, then the beat after each", () => {
    expect(typing.dueAt("ab", 1)).toBe(12);
    expect(typing.dueAt("a.b", 3)).toBe(12 + 12 + 192);
  });

  /** A line typed on time, one character a frame at its own rhythm. */
  const onTime = (text: string, start = 1000) => ({
    start, text, done: true,
    frames: [[start, 0, 500, 16], ...Array.from(text, (_, i) => [start + typing.dueAt(text, i + 1), i + 1, 500, 16])],
  });

  it("finds nothing wrong with a line typed on time", () => {
    expect(typing.lineSummary(onTime("Hello, there."))).toMatchObject({ chars: 13, lag: 0, stall: 0, burst: 1, jumps: 0 });
  });

  it("measures a wait for the next character past what the rhythm asks, and the lag it leaves", () => {
    const line = onTime("abcdefgh");
    // the 5th character 300 ms late, and everything after it with it
    for (const f of line.frames) if (f[1]! >= 5) f[0]! += 300;
    expect(typing.lineSummary(line)).toMatchObject({ stall: 300, lag: 300 });
  });

  it("counts the box moving while the line types, and the most characters one frame added", () => {
    const line = onTime("abcdefgh");
    for (const f of line.frames) if (f[1]! >= 4) f[2] = 476; // a second row pushed the box up
    line.frames.splice(3, 2); // two frames lost: the next one shows three more
    expect(typing.lineSummary(line)).toMatchObject({ jumps: 1, burst: 3 });
  });

  it("leaves out a line that was tapped through or never finished", () => {
    expect(typing.lineSummary({ ...onTime("abc"), done: false })).toBeNull();
    expect(typing.summarize([{ lines: [onTime("abcd"), { ...onTime("x") }], longtasks: [] }]).lines).toBe(1);
  });

  it("reads the shown text without a hidden rest or the caret", () => {
    expect(typing.RECORDER).toContain(".rest");
    expect(typing.RECORDER).toContain("\u25BC");
  });
});
