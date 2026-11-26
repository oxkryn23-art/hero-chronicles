/**
 * EVERY PAINTED PICTURE IS CUT OUT CLEANLY (2026-10-08, round 7, the developer:
 * "the cut-outs must be clean - no rectangle or square of background may show
 * round any asset. Add an automatic test: alpha on the edge = 0 and no weak
 * rectangular fill. Go through every asset in the game, not only Mohan's").
 *
 * The same reasoning as vfxFrameEdges.test.ts (the older sheets): artwork that
 * runs to its picture's edge stops there in a straight line - round 6's
 * streams were trimmed through their own flame and showed it - and a faint
 * haze filling the frame draws the frame itself as a pale box. tools/painted_alpha.py measures every
 * file in web/src/assets/vfx/painted frame by frame (a strip as PAINTED says,
 * a still as one frame), and this decides.
 *
 * It needs Python with Pillow and fails hard without it, as vfxFrameEdges does.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { PAINTED } from "./paintedVfx";

const REPO = resolve(process.cwd(), "..");
const DRIVER = join(REPO, "tools", "painted_alpha.py");
const DIR = join(REPO, "web", "src", "assets", "vfx", "painted");

/** How far in from each edge must be empty, as for the sheets. */
const MARGIN = 2;
/** The most of a frame's outer band (a tenth on each side) that may be faintly there. */
const MAX_FAINT_BAND = 0.25;

const PROBE_OK = "PAINTED_ALPHA_PROBE_OK";
const CANDIDATES = [process.env.VFX_EDGES_PYTHON, process.env.PACK_MASKS_PYTHON, process.env.PYTHON, "python", "py", "python3"]
  .filter((c): c is string => !!c)
  .map((c) => { const [cmd = "", ...args] = c.trim().split(/\s+/); return { cmd, args }; })
  .filter((c) => c.cmd.length > 0);

function resolvePython(): { cmd: string; args: string[] } {
  const tried: string[] = [];
  for (const c of CANDIDATES) {
    const r = spawnSync(c.cmd, [...c.args, "-c", `import PIL; print("${PROBE_OK}")`], { encoding: "utf8" });
    if (r.status === 0 && (r.stdout ?? "").includes(PROBE_OK)) return c;
    tried.push(`${[c.cmd, ...c.args].join(" ")}: ${(r.stderr || r.stdout || String(r.error ?? `exit ${r.status}`)).trim().split("\n")[0]}`);
  }
  throw new Error("no Python with Pillow, so the painted pictures cannot be read:\n" + tried.map((t) => `  - ${t}`).join("\n"));
}

type Frame = { frame: number; top: number; bottom: number; left: number; right: number; faint: number };
type File = { name: string; known: boolean; width: number; height: number; frames: number; edges: Frame[] };

function run(): { files: File[] } {
  const py = resolvePython();
  const r = spawnSync(py.cmd, [...py.args, DRIVER, "--dir", DIR, "--margin", String(MARGIN), "--geometry", JSON.stringify(PAINTED)],
    { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`painted_alpha.py exited ${r.status}\n${(r.stderr || r.stdout || "").trim()}`);
  return JSON.parse(r.stdout);
}

describe("every painted picture in the game is cut out cleanly", () => {
  const report = run();

  it("reads every file in the folder, each a name PAINTED knows", () => {
    const pngs = readdirSync(DIR).filter((f) => f.endsWith(".png"));
    expect(report.files.length).toBe(pngs.length);
    expect(pngs.length).toBeGreaterThan(60);
    expect(report.files.filter((f) => !f.known).map((f) => f.name), "files PAINTED does not name").toEqual([]);
    for (const f of report.files) expect(f.edges.length, `${f.name}: frames walked`).toBe(f.frames);
  });

  it(`has nothing but transparency in the outer ${MARGIN} px of any frame`, () => {
    const bad: string[] = [];
    for (const f of report.files) for (const e of f.edges) for (const side of ["top", "bottom", "left", "right"] as const) {
      if (e[side] !== 0) bad.push(`${f.name} frame ${e.frame} ${side} edge: alpha ${e[side]} - the artwork is cut off there`);
    }
    expect(bad).toEqual([]);
  });

  it(`fills no more than ${MAX_FAINT_BAND * 100} % of any frame's outer band faintly (no pale rectangle)`, () => {
    const bad = report.files.flatMap((f) => f.edges.filter((e) => e.faint > MAX_FAINT_BAND)
      .map((e) => `${f.name} frame ${e.frame}: ${(e.faint * 100).toFixed(0)} % of the outer band faintly there`));
    expect(bad).toEqual([]);
  });
});

/**
 * NO SHAPE DRAWN IN CODE COMES BACK INTO AN EFFECT (round 9, the developer:
 * "extend the rules test so it guards that new drawn shapes do not return to
 * the effects - a list of the allowed exceptions in code"). Every drawn
 * texture named in web/src/lib (a "fx_..." key; fx_glow and fx_soft are the
 * plain soft glow the rule allows, and the contact shadow is "ground_shadow",
 * not a drawn key) is counted per file and must match DRAWN_ALLOWED: a new
 * one fails here until it is painted or listed with its reason; one taken out
 * fails until its count here is lowered, so the list stays true.
 * combat/not_used is never imported and is not read.
 */
const MADE = "where the drawn textures are made (FX_TEXTURES, make())";
const FALLBACK = "drawn only without its painted file";
const NOT_LISTED = "the heal of anyone but Lena and the death knight (the shaman's Mend) - not on round 9's list, kept as it was";
type Allowed = Record<string, Record<string, [number, string]>>;
const DRAWN_ALLOWED: Allowed = {
  "SpriteLab.svelte": { fx_icons: [1, "the HUD's icon atlas, a picture file - no drawn shape"] },
  "unitBar.ts": { fx_icons: [1, "the HUD's icon atlas, a picture file - no drawn shape"] },
  "combat/celestialLife.ts": {
    fx_ring: [1, `the dark body's radiating darkness, ${FALLBACK} (puff_dark)`],
    fx_streak: [1, "the lightning arcs round Mohan's lightning ball - the developer: leave them (round 9)"],
  },
  "combat/elementFx.ts": {
    fx_ball: [2, `earth's bits (ELEMENT_BITS) and the drawn rocky beam, ${FALLBACK}`],
    fx_crescent: [1, `wind's bits (ELEMENT_BITS), ${FALLBACK}`],
    fx_drop: [1, `the drawn flowing beam, ${FALLBACK}`],
    fx_flame: [2, `fire's bits (ELEMENT_BITS) and the drawn burning beam, ${FALLBACK}`],
    fx_shard: [2, `ice's bits (ELEMENT_BITS) and the drawn sharp beam, ${FALLBACK}`],
    fx_slash_: [1, `the cut's sheet (fx_slash_<shape>), ${FALLBACK} (slash_<shape>)`],
    fx_star: [1, `light's bits (ELEMENT_BITS), ${FALLBACK}`],
    fx_streak: [2, `lightning's bits (ELEMENT_BITS) and the drawn streak (STREAK), ${FALLBACK}`],
  },
  "combat/elementShot.ts": { fx_streak: [2, `the drawn bolt and stream, ${FALLBACK}`] },
  "combat/monsterFx.ts": {
    fx_ball: [1, `the gargoyle's stones, ${FALLBACK} (mon_dirt)`],
    fx_drop: [1, `the zombie's drops, ${FALLBACK} (mon_poison)`],
  },
  "combat/spellLooks.ts": {
    fx_ball: [1, `the drawn orb's motes (CELESTIAL_MOTE), ${FALLBACK}`],
    fx_drop: [1, `the drawn orb's motes (CELESTIAL_MOTE), ${FALLBACK}`],
    fx_flame: [1, `the drawn orb's motes (CELESTIAL_MOTE), ${FALLBACK}`],
    fx_shard: [1, `the drawn orb's motes (CELESTIAL_MOTE), ${FALLBACK}`],
    fx_streak: [1, `the drawn orb's motes (CELESTIAL_MOTE), ${FALLBACK}`],
    fx_sym_axe: [1, `a buff's symbol (BUFF_SYMBOLS), ${FALLBACK}`],
    fx_sym_cannon: [1, `a buff's symbol (BUFF_SYMBOLS), ${FALLBACK}`],
    fx_sym_fist: [1, `a buff's symbol (BUFF_SYMBOLS), ${FALLBACK}`],
    fx_sym_shield: [1, `a buff's symbol (BUFF_SYMBOLS), ${FALLBACK}`],
    fx_sym_sword: [1, `a buff's symbol (BUFF_SYMBOLS), ${FALLBACK}`],
    fx_sym_boneshield: [1, `the bone golem's ward's symbol (BUFF_SYMBOLS), ${FALLBACK} (buff_boneshield)`],
  },
  "combat/spellFx.ts": {
    fx_arrow: [2, `${MADE}; the debuff's arrows, ${FALLBACK}`],
    fx_ball: [4, `${MADE}; the after-splash, the cannonball and the orb body, ${FALLBACK}`],
    fx_beam: [3, `${MADE}; the pillar of light - a stretched soft glow, the glow the rule allows`],
    fx_bubble: [2, `${MADE}; the poison tick, ${FALLBACK}`],
    fx_chevron: [2, `${MADE}; the buff's arrows, ${FALLBACK}`],
    fx_crescent: [4, `${MADE}; the after-splash and Memfis 2's front (its sweep and, since 2026-10-11, its wave from his cut), ${FALLBACK}`],
    fx_drop: [3, `${MADE}; the bleed tick and the after-splash, ${FALLBACK}`],
    fx_flame: [3, `${MADE}; the burn tick and the after-splash, ${FALLBACK}`],
    fx_halo_back: [3, `${MADE}; ${NOT_LISTED}; Lena's rings, ${FALLBACK}`],
    fx_halo_front: [3, `${MADE}; ${NOT_LISTED}; Lena's rings, ${FALLBACK}`],
    fx_ring: [10, `${MADE}; ${NOT_LISTED}; Lena's floor, the buff, the debuff, the charge, the stamp, Ryass 3's burst, the drawn moon and the crit, ${FALLBACK}`],
    fx_rune: [3, `${MADE}; Ryass 1's rune, ${FALLBACK}`],
    fx_shard: [4, `${MADE}; the after-splash, an arrow's point and Grayet 3's sparks, ${FALLBACK}`],
    fx_slash_cross: [1, MADE],
    fx_slash_diag: [1, MADE],
    fx_slash_flat: [1, MADE],
    fx_star: [3, `${MADE}; Lena's sparkles and the stun's stars, ${FALLBACK}`],
    fx_streak: [4, `${MADE}; the after-splash and Grayet 3's ribbon, ${FALLBACK}`],
    fx_sym_axe: [1, MADE],
    fx_sym_cannon: [1, MADE],
    fx_sym_fist: [1, MADE],
    fx_sym_shield: [1, MADE],
    fx_sym_sword: [1, MADE],
    fx_sym_boneshield: [1, MADE],
  },
};

const LIB = join(REPO, "web", "src", "lib");
/** A drawn key in quotes, or its start in a template (`fx_slash_${shape}`). */
const DRAWN_KEY = /["'`](fx_[a-z_]*?)(?:["'`]|\$\{)/g;
const GLOWS = new Set(["fx_glow", "fx_soft"]);

/** Every drawn key named under `dir`, counted per file (relative to `dir`) - tests and combat/not_used left out. */
function drawnKeysIn(dir: string, skip = "not_used"): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { if (name !== skip) walk(p); continue; }
      if (!/\.(ts|js|svelte)$/.test(name) || /\.test\./.test(name)) continue;
      const rel = p.slice(dir.length + 1).split(sep).join("/");
      for (const m of readFileSync(p, "utf8").matchAll(DRAWN_KEY)) {
        const key = m[1]!;
        if (GLOWS.has(key)) continue;
        const per = (out[rel] ??= {});
        per[key] = (per[key] ?? 0) + 1;
      }
    }
  };
  walk(dir);
  return out;
}

describe("no shape drawn in code comes back into an effect", () => {
  const found = drawnKeysIn(LIB);

  it("every drawn key in the code is an allowed exception, exactly as many times as listed", () => {
    const bad: string[] = [];
    for (const [file, keys] of Object.entries(found)) for (const [key, n] of Object.entries(keys)) {
      const allowed = DRAWN_ALLOWED[file]?.[key]?.[0] ?? 0;
      if (n > allowed) bad.push(`${file}: "${key}" ${n}x, allowed ${allowed} - paint it (web/src/assets/vfx/painted), or list it in DRAWN_ALLOWED with its reason`);
    }
    for (const [file, keys] of Object.entries(DRAWN_ALLOWED)) for (const [key, [n]] of Object.entries(keys)) {
      const now = found[file]?.[key] ?? 0;
      if (now < n) bad.push(`${file}: "${key}" ${now}x, DRAWN_ALLOWED still allows ${n} - lower it`);
    }
    expect(bad).toEqual([]);
  });

  it("reads the effects, and leaves combat/not_used out though it names drawn keys", () => {
    expect(found["combat/spellFx.ts"]?.fx_ring, "the scan reads the effects").toBeGreaterThan(0);
    expect(Object.keys(found).some((f) => f.includes("not_used")), "the retired code is not read").toBe(false);
    expect(Object.keys(drawnKeysIn(join(LIB, "combat", "not_used"), "")).length, "...though it does name drawn keys").toBeGreaterThan(0);
  });

  it("gives every exception its reason", () => {
    for (const keys of Object.values(DRAWN_ALLOWED)) for (const [key, [, why]] of Object.entries(keys)) expect(why.length, key).toBeGreaterThan(10);
  });
});
