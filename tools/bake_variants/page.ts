/**
 * page.ts - paints the baked files for a few heroes, through the painter the
 * game used to run (web/src/lib/bake/paintArt.ts), and hands them to bake.ts
 * as PNG data urls. Nothing here paints anything of its own.
 *
 *   /page.html?ids=lena,walyn&what=avatars,bodies
 *   /page.html?ids=skeleton,witch&what=monsters
 */
import { paintAvatar, paintBody, paintMonster, paintPlatform } from "@web/lib/bake/paintArt";
import { AVATAR_KINDS, MONSTER_AVATAR_KINDS, kindName } from "@web/lib/bakedArt";
import { avatarOf, avatarMaskOf } from "@web/lib/heroArt";
import { monsterHeadOf, monsterMaskOf, monsterBackdropOf } from "@web/lib/monsterArt";
import { DEFAULT_CONFIG } from "@game/game/config";

declare global { interface Window { __bake?: { ok: boolean; error?: string; out?: Record<string, string> } } }
const q = new URLSearchParams(location.search);
const ids = (q.get("ids") ?? "").split(",").filter(Boolean);
const what = new Set((q.get("what") ?? "avatars,bodies").split(","));

/**
 * A painted avatar as a PNG, encoded the way the game encoded it: the canvas
 * attached to the page, two frames and a beat to settle, then toBlob. Encoding
 * it straight off a detached canvas came out 1 off on a few edge pixels of the
 * framed and dimmed tiles (premultiplied alpha, rounded on another path) -
 * measured against the game's own output on 2026-10-02, and this is what makes
 * the two identical.
 */
let host: HTMLDivElement | null = null;
const frame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()));
async function encodeAll(canvases: HTMLCanvasElement[]): Promise<string[]> {
  if (!host) {
    host = document.createElement("div");
    host.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0.01;pointer-events:none;contain:strict";
    document.body.appendChild(host);
  }
  for (const c of canvases) { c.style.cssText = "display:block;width:1px;height:1px"; host.appendChild(c); }
  await frame(); await frame(); await new Promise((r) => setTimeout(r, 150));
  const out: string[] = [];
  for (const c of canvases) {
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
    if (!blob) throw new Error("toBlob gave nothing");
    out.push(await asData(URL.createObjectURL(blob)));
    c.remove();
  }
  return out;
}

/** Any url as a PNG data url: a painted one already is, a plain front is fetched. */
async function asData(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const blob = await res.blob();
  return await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = bad; r.readAsDataURL(blob); });
}

(async () => {
  try {
    const out: Record<string, string> = {};
    for (const id of ids) {
      if (what.has("monsters")) {
        const head = monsterHeadOf(id);
        if (!head) throw new Error(`${id} is not a monster with a head avatar`);
        for (const k of MONSTER_AVATAR_KINDS) {
          const c = await paintMonster(head, monsterMaskOf(id), monsterBackdropOf(id), id, k.size);
          out[`monsters/${id}/${kindName(k)}`] = (await encodeAll([c]))[0]!;
        }
        continue;
      }
      const element = (DEFAULT_CONFIG.heroes as Record<string, { element?: string }>)[id]?.element ?? null;
      const head = avatarOf(id);
      if (!head) throw new Error(`${id} has no head avatar`);
      if (what.has("avatars")) {
        // one at a time, as the game painted them: several canvases on the
        // page together still left one pixel 1 off
        for (const k of AVATAR_KINDS) {
          const c = await paintAvatar({ avatarUrl: head, avatarMaskUrl: avatarMaskOf(id), seedId: id, element, size: k.size, framed: k.framed, dim: k.dim });
          out[`avatars/${id}/${kindName(k)}`] = (await encodeAll([c]))[0]!;
        }
      }
      if (what.has("bodies")) {
        const body = await paintBody(id);
        out[`bodies/${id}`] = await asData(body);
        out[`platforms/${id}`] = await asData(await paintPlatform(id, body));
      }
    }
    window.__bake = { ok: true, out };
  } catch (e) {
    window.__bake = { ok: false, error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) };
  }
})();
