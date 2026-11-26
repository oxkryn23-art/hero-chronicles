/**
 * pvp_table.cjs - pvp_scenes.cjs's runs side by side: for every size, map and figure, its feet (x, y) and its body
 * height as shares of the picture, in the first run and the second, and the difference. A figure is named by its
 * side and its place in the row from the left (A1..A4 the player's, E1..E4 the opponent's).
 *
 *   node tools/battle_viewport/pvp_table.cjs DIR old now [--md FILE] [--tol 1] [--title "Dungeon scenes"]
 *
 * It reads pve_scenes.cjs's runs as well (the dungeons' scenes, one per wave).
 *
 * --tol: the difference in % of the picture (x, y) and in % of the old height (h) a figure may show; a map with a
 * figure past it is marked. Exits 1 when any is.
 */
const fs = require("node:fs");
const path = require("node:path");
const [dir, a, b, ...rest] = process.argv.slice(2);
let md = null, tol = 1, title = "PvP maps";
for (let i = 0; i < rest.length; i++) { if (rest[i] === "--md") md = rest[++i]; else if (rest[i] === "--tol") tol = Number(rest[++i]); else if (rest[i] === "--title") title = rest[++i]; }
const A = JSON.parse(fs.readFileSync(path.join(dir, `${a}.json`), "utf8"));
const B = JSON.parse(fs.readFileSync(path.join(dir, `${b}.json`), "utf8"));
const named = (m) => {
  const out = {};
  for (const side of ["ally", "enemy"]) {
    m.figs.filter((f) => f.side === side).sort((x, y) => x.x - y.x).forEach((f, i) => { out[`${side === "ally" ? "A" : "E"}${i + 1}`] = f; });
  }
  return out;
};
const pc = (v) => (v * 100).toFixed(1);
const sg = (v) => (v >= 0 ? "+" : "") + v.toFixed(1);
const lines = [];
let bad = 0;
const summary = [];
for (const tag of Object.keys(A)) {
  if (!B[tag]) continue;
  lines.push(`\n## ${tag}\n`);
  lines.push(`| map | figure | ${a} x/y/h % | ${b} x/y/h % | dx | dy | dh % | |`);
  lines.push(`|---|---|---|---|---|---|---|---|`);
  for (const key of Object.keys(A[tag].scenes)) {
    const ma = A[tag].scenes[key], mb = B[tag].scenes[key];
    if (!ma || !mb) { lines.push(`| ${key} | - | ${ma ? "ok" : "none"} | ${mb ? "ok" : "none"} | | | | MISSING |`); bad++; continue; }
    const na = named(ma), nb = named(mb);
    let worst = 0;
    for (const n of Object.keys(na)) {
      const fa = na[n], fb = nb[n];
      if (!fb) { lines.push(`| ${key} | ${n} | ${pc(fa.x)}/${pc(fa.y)}/${pc(fa.h)} | - | | | | MISSING |`); bad++; continue; }
      const dx = (fb.x - fa.x) * 100, dy = (fb.y - fa.y) * 100, dh = (fb.h / fa.h - 1) * 100;
      const off = Math.abs(dx) > tol || Math.abs(dy) > tol || Math.abs(dh) > tol * 2;
      worst = Math.max(worst, Math.abs(dx), Math.abs(dy), Math.abs(dh) / 2);
      if (off) bad++;
      lines.push(`| ${key} | ${n} ${fa.char === fb.char ? fa.char : fa.char + "/" + fb.char} | ${pc(fa.x)}/${pc(fa.y)}/${pc(fa.h)} | ${pc(fb.x)}/${pc(fb.y)}/${pc(fb.h)} | ${sg(dx)} | ${sg(dy)} | ${sg(dh)} | ${off ? "**DIFF**" : ""} |`);
    }
    summary.push(`${tag} ${key}: worst ${worst.toFixed(2)} ${worst > tol ? "DIFF" : "ok"}`);
  }
}
const text = `# ${title}: ${a} against ${b}\n\nShares of the picture (the \`.ortho-map\` rect): x and y of the feet, h the standing body. dx, dy in % of the picture, dh in % of the ${a} height. Tolerance ${tol} % (h ${tol * 2} %).\n` + lines.join("\n") + "\n";
if (md) fs.writeFileSync(md, text);
console.log(summary.join("\n"));
console.log(bad ? `${bad} figures past the tolerance` : "every figure within the tolerance");
process.exit(bad ? 1 : 0);
