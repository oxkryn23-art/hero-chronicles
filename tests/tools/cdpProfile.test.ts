/**
 * tools/cdp/cdp.cjs - every Chrome it starts runs on a throwaway
 * profile in the temp dir, and 31 of them (1.9 GB) had piled up there by
 * 2026-10-04. Now close() waits for Chrome to really end and deletes the
 * profile trying again while it is held, and the first launch in a process
 * deletes the profiles older than a day that no running Chrome uses.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const require = createRequire(import.meta.url);
type Sweep = { removed: string[]; kept: string[] };
const cdp = require("../../tools/cdp/cdp.cjs") as {
  launch: (o: { width?: number; height?: number; port?: number }) => Promise<{
    pid: number; userDataDir: string; close: () => Promise<void>;
  }>;
  removeProfile: (dir: string, o?: { tries?: number; pauseMs?: number }) => Promise<boolean>;
  sweepStaleProfiles: (o: { root?: string; maxAgeMs?: number; now?: number; commandLines: () => Promise<string[]> }) => Promise<Sweep>;
  chromeCommandLines: () => Promise<string[]>;
  chromeProcesses: () => Promise<{ pid: number; commandLine: string }[]>;
  runsOnProfile: (commandLine: string, userDataDir: string) => boolean;
  endProfileProcesses: (userDataDir: string, o?: { timeoutMs?: number; pauseMs?: number }) => Promise<boolean>;
  chromeArgs: (o: { width: number; height: number; port: number; userDataDir: string; headless: boolean; env?: Record<string, string | undefined> }) => string[];
  PROFILE_PREFIX: string;
  CHROME: string;
};

const DAY = 24 * 3600 * 1000;

/** A scratch root with profile-looking dirs, each `ageDays` old. */
function fakeRoot(dirs: Record<string, number>): string {
  const root = mkdtempSync(join(tmpdir(), "cdp-sweep-test-"));
  for (const [name, ageDays] of Object.entries(dirs)) {
    mkdirSync(join(root, name));
    writeFileSync(join(root, name, "Local State"), "{}");
    const t = (Date.now() - ageDays * DAY) / 1000;
    utimesSync(join(root, name), t, t);
  }
  return root;
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe("a throwaway profile is deleted even while something still holds it", () => {
  // on Windows a process sitting in a dir blocks deleting it - as Chrome's
  // helper processes do for a moment after the browser process ends
  it.skipIf(process.platform !== "win32")("one attempt fails, the retries get it once the holder ends", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cdp-hold-test-"));
    writeFileSync(join(dir, "f"), "x");
    // The holder sits in the dir until the test ends it - not for a fixed
    // 1200 ms, which a loaded run spent before the single attempt even ran,
    // so the attempt found the dir free. Nor from 'spawn' on: Windows opens a
    // new process's cwd while the process starts up, after 'spawn' under load.
    // It says so itself once its own code runs.
    const holder = spawn(process.execPath, ["-e", "process.stdout.write('up'); setInterval(() => {}, 1000)"],
      { cwd: dir, stdio: ["ignore", "pipe", "ignore"] });
    try {
      await new Promise((ok, bad) => { holder.stdout!.once("data", ok); holder.once("error", bad); holder.once("exit", bad); });
      expect(await cdp.removeProfile(dir, { tries: 1 }), "a single attempt, as before").toBe(false);
      expect(existsSync(dir)).toBe(true);
      // it ends while the retries are already running
      setTimeout(() => holder.kill(), 500);
      expect(await cdp.removeProfile(dir)).toBe(true);
      expect(existsSync(dir)).toBe(false);
    } finally {
      holder.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);
});

describe("the start-up sweep", () => {
  const P = "variants-probe-";

  it("deletes only profiles older than a day that no running Chrome names", async () => {
    const root = fakeRoot({ [`${P}old1`]: 3, [`${P}busy`]: 3, [`${P}fresh`]: 0.5, "not-a-profile": 3 });
    try {
      const r = await cdp.sweepStaleProfiles({ root, commandLines: async () => [`chrome.exe --user-data-dir=C:\\T\\${P}busy`] });
      expect(cdp.PROFILE_PREFIX).toBe(P);
      expect(r.removed).toEqual([`${P}old1`]);
      expect(r.kept).toEqual([`${P}busy`]);
      expect(existsSync(join(root, `${P}old1`))).toBe(false);
      for (const n of [`${P}busy`, `${P}fresh`, "not-a-profile"]) expect(existsSync(join(root, n)), n).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("deletes nothing when the running Chromes cannot be listed, and lists none when nothing is old", async () => {
    const root = fakeRoot({ [`${P}old1`]: 3 });
    try {
      const r = await cdp.sweepStaleProfiles({ root, commandLines: async () => { throw new Error("no ps"); } });
      expect(r.removed).toEqual([]);
      expect(existsSync(join(root, `${P}old1`))).toBe(true);
      let asked = 0;
      await cdp.sweepStaleProfiles({ root, maxAgeMs: 10 * DAY, commandLines: async () => { asked++; return []; } });
      expect(asked).toBe(0);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

// 2026-10-08, the designer: "the sound of the automated tests plays through my speakers" - the tutorial walk's
// summon in every check run, Try Spells captures, recorded battles. Every Chrome the tools start is muted; CDP_AUDIO
// turns it back on to hear a run.
describe("a tool's Chrome is silent unless asked", () => {
  const args = (env: Record<string, string | undefined>) => cdp.chromeArgs({ width: 10, height: 10, port: 0, userDataDir: "x", headless: true, env });
  it("muted by default", () => {
    expect(args({})).toContain("--mute-audio");
    expect(args({ CDP_AUDIO: "0" })).toContain("--mute-audio");
    expect(args({ CDP_AUDIO: "yes please" }), "anything but 1/true stays silent").toContain("--mute-audio");
  });
  it("audible with CDP_AUDIO=1 or true", () => {
    expect(args({ CDP_AUDIO: "1" })).not.toContain("--mute-audio");
    expect(args({ CDP_AUDIO: "true" })).not.toContain("--mute-audio");
  });
});

// 2026-10-09: under a full test run a closed Chrome's GPU process and renderers stayed listed after the browser had
// ended, so the sweep right after close() still saw the profile in use. close() now ends every process that runs on
// its profile - and only those: never the user's own Chrome, never another run's.
describe("close() ends every process on its own profile, and nothing else", () => {
  const own = join(tmpdir(), `${cdp.PROFILE_PREFIX}own-test`);
  it("a process runs on a profile only when its last --user-data-dir is exactly that path", () => {
    expect(cdp.runsOnProfile(`chrome.exe --user-data-dir=${own} about:blank`, own), "bare, as the browser writes it").toBe(true);
    expect(cdp.runsOnProfile(`chrome.exe --type=renderer --user-data-dir="${own}" /prefetch:2`, own), "quoted, as a renderer").toBe(true);
    expect(cdp.runsOnProfile(`chrome.exe --user-data-dir=${own}x`, own), "a longer name starting with it").toBe(false);
    expect(cdp.runsOnProfile(`chrome.exe --user-data-dir="C:\\Users\\me\\Chrome\\User Data" --note=${own}`, own), "only mentioned").toBe(false);
    expect(cdp.runsOnProfile(`chrome.exe --user-data-dir=${own} --user-data-dir=C:\\other`, own), "Chrome uses the last one").toBe(false);
    expect(cdp.runsOnProfile(`chrome.exe ${own}`, own), "no --user-data-dir at all").toBe(false);
  });

  it("refuses anything that is not a throwaway profile", async () => {
    await expect(cdp.endProfileProcesses("C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\User Data")).rejects.toThrow(/not a throwaway profile/);
    await expect(cdp.endProfileProcesses(`${cdp.PROFILE_PREFIX}relative`)).rejects.toThrow(/not a throwaway profile/);
  });

  // copies of node named chrome.exe: listed as Chromes, and in no browser's tree - orphans. Raw command lines, so the
  // quoting is exactly what Chrome writes.
  it.skipIf(process.platform !== "win32")("an orphan on its profile is ended; another run's Chrome and the user's own survive", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cdp-orphan-test-"));
    const mine = join(dir, `${cdp.PROFILE_PREFIX}orphan-${process.pid}`);
    const exe = join(dir, "chrome.exe");
    copyFileSync(process.execPath, exe);
    const childProfile = join(dir, `${cdp.PROFILE_PREFIX}child`);
    // `script` runs in the process; the default only keeps it alive
    const start = (tail: string, script = "setInterval(()=>{},1000)") => {
      const p = spawn(exe, [`-e eval(process.env.CDP_TEST_SCRIPT) -- ${tail}`], {
        stdio: "ignore", windowsVerbatimArguments: true,
        env: { ...process.env, CDP_TEST_SCRIPT: script, CDP_TEST_CHILD: `--user-data-dir=${childProfile}` },
      });
      return { p, gone: new Promise((r) => { p.once("exit", r); p.once("error", r); }) };
    };
    const procs = {
      // its child runs on another profile: a tree kill (taskkill /T) of this one would take the child with it.
      // `detached`, or node's own job object would end the child with its parent anyway
      bare: start(`--remote-debugging-port=0 --user-data-dir=${mine} about:blank`, "setInterval(()=>{},1000); "
        + "require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)', '--', process.env.CDP_TEST_CHILD], { stdio: 'ignore', detached: true })"),
      quoted: start(`--type=renderer --user-data-dir="${mine}" /prefetch:2`),
      otherSession: start(`--remote-debugging-port=0 --user-data-dir=${mine}x about:blank`),
      otherSessionChild: start(`--type=gpu-process --user-data-dir="${join(dir, `${cdp.PROFILE_PREFIX}AbCdEf`)}"`),
      developer: start(`--user-data-dir="${join(dir, "User Data")}" --flag-switches-begin --note=${mine}`),
    };
    try {
      const listed = async () => (await cdp.chromeProcesses()).filter((l) => l.commandLine.includes(dir));
      for (let i = 0; i < 40 && (await listed()).length < 6; i++);
      expect((await listed()).length, "all six are listed as Chromes").toBe(6);
      const child = (await listed()).find((l) => cdp.runsOnProfile(l.commandLine, childProfile))!;
      expect(child, "the child of the process on the profile").toBeTruthy();
      expect(await cdp.endProfileProcesses(mine, { timeoutMs: 10000 })).toBe(true);
      await procs.bare.gone;
      await procs.quoted.gone;
      expect(alive(procs.bare.p.pid!), "on the profile, bare: ended").toBe(false);
      expect(alive(procs.quoted.p.pid!), "on the profile, quoted: ended").toBe(false);
      for (const k of ["otherSession", "otherSessionChild", "developer"] as const) expect(alive(procs[k].p.pid!), `${k} survives`).toBe(true);
      expect(alive(child.pid), "the child on another profile survives its parent's kill").toBe(true);
      expect((await listed()).length, "the four others still listed").toBe(4);
    } finally {
      for (const { p } of Object.values(procs)) p.kill();
      for (const l of await cdp.chromeProcesses()) if (cdp.runsOnProfile(l.commandLine, childProfile)) process.kill(l.pid);
      await Promise.all(Object.values(procs).map((x) => x.gone));
      // a killed process holds its exe a moment longer
      await cdp.removeProfile(dir);
    }
  }, 60000);
});

describe("with a real Chrome", () => {
  it.skipIf(!existsSync(cdp.CHROME))("close() ends the process and deletes the profile; a live one is never swept", async () => {
    const chrome = await cdp.launch({ port: 0, width: 400, height: 300 });
    const name = basename(chrome.userDataDir);
    // its profile, as an old dir in a scratch root, swept with the REAL list of running Chromes
    const root = fakeRoot({ [name]: 3 });
    try {
      expect(existsSync(chrome.userDataDir)).toBe(true);
      expect((await cdp.chromeCommandLines()).some((l) => l.includes(name)), "the live Chrome is listed").toBe(true);
      // the Chrome launch() really started is the muted one, not just the args a test builds
      if (!/^(1|true)$/i.test(process.env.CDP_AUDIO ?? "")) {
        expect((await cdp.chromeCommandLines()).some((l) => l.includes(name) && l.includes("--mute-audio")), "started muted").toBe(true);
      }
      expect((await cdp.sweepStaleProfiles({ root, commandLines: cdp.chromeCommandLines })).kept).toEqual([name]);
      await chrome.close();
      expect(alive(chrome.pid), "the browser process ended").toBe(false);
      expect(existsSync(chrome.userDataDir), "the profile is gone").toBe(false);
      expect((await cdp.sweepStaleProfiles({ root, commandLines: cdp.chromeCommandLines })).removed).toEqual([name]);
    } finally {
      await chrome.close();
      rmSync(root, { recursive: true, force: true });
    }
    // launch, then close() bounded at 60 s while its processes end (cdp.cjs endProfileProcesses)
  }, 150000);
});
