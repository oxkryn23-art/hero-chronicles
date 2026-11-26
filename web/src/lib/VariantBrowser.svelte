<script lang="ts">
  // ── VARIANTS — a BROWSER, not an editor.
  //
  // Sprite Lab's four hero slots exist to compose a scene: pick a dungeon,
  // place figures, tune the camera, publish. That is a different job from
  // "what does this character look like", and with eight longbos in the
  // registry the second question stopped being answerable by placing them one
  // at a time into a scene.
  //
  // A TAB rather than a separate screen, because Sprite Lab already switches
  // between four modes off one `mode` variable and hides the stages it is not
  // using — adding a fifth costs a button and a block, while a second top-level
  // screen would need its own entry point, its own close button and its own
  // place in Adventure's menu.
  //
  // WHY EIGHT FIT WITHOUT TOUCHING THE SLOT SYSTEM. A battle line-up has four
  // slots a side and eight variants do not fit into four — but the slot system
  // belongs to the battle scene, and this is not the battle scene. Having its
  // own Three.js scene means there are no slots to fight in the first place:
  // the figures stand where this file puts them, and the battle's layout code
  // is not touched, not extended and not even read. Two rows of four is a nod
  // to how a fight looks, not a use of it.
  //
  // Its own renderer, not the lab's, for the same reason: the lab's scene holds
  // the developer's placed figures, ground band, background and camera, and
  // borrowing it would mean saving and restoring all of that — one bug in the
  // restore silently eats a composition he was working on.
  //
  // The RECOLOUR is not reimplemented — applyRampToMaterial is the same call
  // the lab's own figures go through, so a variant that looks right here looks
  // right in a fight.
  import * as THREE from "three";
   import { firstBackdrop } from "./battleBackdrop";
 import { DEFAULT_CONFIG } from "../../../src/game/config";
  import {
    heroIds, animsOf, viewsOf, sheetUrl, specOf, gridOf, frameOffset, stepFrame,
    planeMetrics, artIdOf, isVariant, fpsOf, yoyoOf, bodyAspectOf,
    sheetKey, auraShapeForSheet, auraShapeFit, auraShapeRectUp,
  } from "./heroAnims";
  import type { AuraShapeFit } from "./heroAnims";
  import type { ViewName } from "./heroAnims";
  import { applyRampToMaterial } from "./combat/threeRamp";
  import { createAuraSet, AURA, fromProto, toProto } from "./combat/auraQuad";
  import { overridesOf, toStore, fromStore } from "./devSettings";
  import type { AuraSet, ProtoSettings } from "./combat/auraQuad";

  /**
   * The recolour floor this BROWSER draws with, which is not the one the game
   * ships.
   *
   * With an aura standing around the figure, the recolour no longer has to say
   * which element this is on its own — measured on the packed sheets, dropping
   * from 0.70 to 0.10 takes hanca's dark clothing from 52.8 to 7.8 units of
   * a*b* movement while her trim stays at 56.3, and leaves 396% of her
   * material differences intact against 120%. This is here so the developer can
   * see that and the aura together before either is decided.
   *
   * VIEWER-ONLY, and deliberately not written into any character's row: the
   * battle and the lab's own scenes still draw everyone at their declared
   * floor. The hanca FAMILY is exempt so there is something at 0.70 left to
   * compare against — that is the whole point of showing it here first.
   */
  const BROWSER_FLOOR = 0.1;
  const FLOOR_EXEMPT_ART = "hanca";

  type Row = { id: string; name: string; element: string; art: string; variant: boolean };

  /**
   * Everything the sprite registry can draw, described from the CHARACTER
   * registry.
   *
   * The element is read off DEFAULT_CONFIG.heroes, never from a list written
   * here: a hand-kept copy is exactly how a label ends up saying "water" about
   * a character somebody re-elemented last month. A character with sheets but
   * no template is skipped rather than labelled "unknown" — it has no element
   * to show, and inventing one is the same lie in a different shape.
   */
  const ROWS: Row[] = (() => {
    const heroes = DEFAULT_CONFIG.heroes as Record<string, { name?: string; element?: string }>;
    const rows: Row[] = [];
    for (const id of heroIds()) {
      const t = heroes[id];
      if (!t?.element) continue;
      rows.push({ id, name: t.name ?? id, element: t.element, art: artIdOf(id), variant: isVariant(id) });
    }
    // Base first, then its variants, so the ones sharing a set of sheets stand
    // together in the list. A fixed order, not a control.
    return rows.sort((a, b) =>
      a.art === b.art
        ? Number(a.variant) - Number(b.variant) || a.name.localeCompare(b.name)
        : a.art.localeCompare(b.art));
  })();

  /** Everyone drawn from one character's sheets: the base and its variants. */
  const familyOf = (art: string) => ROWS.filter((r) => r.art === art);

  let selectedArt = $state<string>(ROWS[0]?.art ?? "");
  let stage = $state<HTMLDivElement | null>(null);
  let status = $state("");
  /** Screen-space caption boxes, recomputed whenever the size changes. */
  let labels = $state<{ id: string; kind: "name" | "view"; text: string; x: number; y: number }[]>([]);
  /** What the GPU actually holds, so "variants share one sheet" is a number. */
  let texCount = $state(0);

  const family = $derived(familyOf(selectedArt));

  // ---- AURA TUNING -------------------------------------------------------
  // The sliders are in the PROTOTYPE's units, because that is the page the
  // developer tuned on and those are the numbers he reads and sends: reach 9,
  // not 0.072. `fromProto`/`toProto` own the conversion, so nothing here has
  // to know it.
  //
  // The readout below prints both — his line to compare against, and the
  // literal to paste into AURA once a setting is decided. Nothing here writes
  // to a character's row or to any config; this is a dev knob and its whole
  // persistence is one localStorage key.
  // v2, and the bump matters. v1 stored the WHOLE settings object, and a whole
  // object spread over the defaults overrides every one of them — so once
  // anybody had touched a single slider, no change to AURA in the source ever
  // reached them again, with nothing on screen to say so. That cost a round of
  // "the aura is gone" that was really "you are looking at last week's
  // numbers". v2 stores ONLY the knobs whose value differs from the default,
  // so an untouched knob follows the code and a touched one is shown as
  // overridden below. A v1 blob is dropped rather than migrated: there is no
  // way to tell, after the fact, which of its ten values were a choice and
  // which were merely the defaults of the day.
  const AURA_KEY = "hc_spritelab_aura_v2";
  const AURA_PROTO_DEFAULT: ProtoSettings = toProto(AURA);

  /** The seven, with the range each was given on the prototype page. */
  const KNOBS: { key: keyof ProtoSettings; min: number; max: number; step: number; hint: string }[] = [
    { key: "count",  min: 10,  max: 320, step: 5,    hint: "lines across the column" },
    { key: "reach",  min: 0,   max: 60,  step: 1,    hint: "how far past the body, in the prototype's px" },
    { key: "width",  min: 0.3, max: 3,   step: 0.05, hint: "line thickness" },
    { key: "height", min: 0.15, max: 1.2, step: 0.05, hint: "line length, in figure heights" },
    { key: "vreach", min: 0, max: 0.6, step: 0.01, hint: "how far above the head and below the feet, in figure heights" },
    { key: "vspread", min: 0, max: 1, step: 0.02, hint: "how much the lines' own tops and bottoms differ; 0 gives them a shared edge" },
    { key: "drift", min: 0, max: 1, step: 0.05, hint: "sideways sway as a line travels, in cell widths" },
    { key: "speed",  min: 0,   max: 3,   step: 0.05, hint: "0 stands still" },
    { key: "front",  min: 0,   max: 1,   step: 0.05, hint: "how much crosses the figure" },
    { key: "spread", min: 0,   max: 1,   step: 0.02, hint: "how ragged the outer edge is; 0 draws a straight one" },
  ];

  function readAura(): ProtoSettings {
    let raw: string | null = null;
    try { raw = localStorage.getItem(AURA_KEY); } catch { /* private mode */ }
    return fromStore(AURA_PROTO_DEFAULT, raw);
  }

  /** Which knobs are NOT what the source says — the whole point of v2. */
  const overridden = $derived(overridesOf(auraProto, AURA_PROTO_DEFAULT));

  let auraProto = $state<ProtoSettings>(readAura());
  /** The live set, published by the scene effect so the sliders can reach it. */
  let auraApi = $state<AuraSet | null>(null);

  const auraLine = $derived(
    KNOBS.map((k) => `${k.key} ${auraProto[k.key].toFixed(k.step < 1 ? 2 : 0)}`).join(" · "));
  // Built by walking the object rather than by naming its fields, so a knob
  // added to AuraSettings shows up here instead of being silently left out of
  // the line the developer pastes back.
  const auraCode = $derived((() => {
    const a = fromProto(auraProto) as unknown as Record<string, number>;
    const body = Object.keys(a)
      .map((k) => `${k}: ${Math.round(a[k]! * 1e4) / 1e4}`)
      .join(", ");
    return `{ ${body} }`;
  })());

  // Retuning is uniforms and a mesh scale, so it must NOT go through the scene
  // effect — that one tears the whole thing down and reloads every sheet, and
  // it would do it on every step of a slider drag.
  $effect(() => { auraApi?.apply(fromProto(auraProto)); });
  $effect(() => {
    // ONLY the differences. Storing the whole object is what made a change to
    // AURA invisible to anyone who had ever moved a slider; storing the
    // differences means an untouched knob keeps following the source.
    const diff = toStore(auraProto, AURA_PROTO_DEFAULT);
    try {
      if (overridden.length) localStorage.setItem(AURA_KEY, JSON.stringify(diff));
      else localStorage.removeItem(AURA_KEY);
    } catch { /* private mode */ }
  });

  // The background comes from the same folder the lab's own picker reads, so
  // this shows art the scenes are really built from rather than a swatch
  // invented here; the shipped dungeon plate is the fallback when that synced
  // folder is empty.
  const BG_INDEX = "/bg/official/index.json";
  // The first map in the developer's own pool — the three arena JPGs this
  // used to name are parked in web/_legacy_prerepack/bg/.
  const BG_FALLBACK = firstBackdrop() ?? "";

  /**
   * The two views to stand side by side, in the order they are drawn.
   *
   * `front`/`back` for the two-view characters, which is nearly everyone. A
   * DIRECTIONAL character has ne/nw/se/sw and no front or back at all, so it
   * gets the pair the rest of the project treats as the same thing: `se` is
   * what an enemy slot shows and `ne` what a hero slot shows
   * (spriteLabCatalog's viewForSlot). A front-only monster returns ONE view
   * and stands alone rather than being paired with a copy of itself.
   *
   * The names are returned as they are, never relabelled to "front"/"back" —
   * a caption that says front about an `se` sheet is a caption that will be
   * believed.
   */
  function viewsFor(id: string): (ViewName | null)[] {
    const have = viewsOf(id, animsOf(id)[0] ?? "idle");
    for (const pair of [["front", "back"], ["se", "ne"]] as ViewName[][]) {
      if (pair.every((v) => have.includes(v))) return pair;
    }
    return have.length ? have.slice(0, 2) : [null];
  }

  $effect(() => {
    const art = selectedArt;
    const host = stage;
    if (!host || !art) return;

    const members = familyOf(art);
    let disposed = false;
    let raf = 0;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    const scene = new THREE.Scene();
    // Owned by this scene, so switching family or closing the tab takes its
    // materials with it.
    // Built at the defaults; the tuning effect above applies the developer's
    // stored values on the next tick, and any quad made after that reads them.
    const auras = createAuraSet();
    auraApi = auras;
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.set(0, 0, 10);
    host.appendChild(renderer.domElement);

    // ---- layout ------------------------------------------------------------
    // PAIRS, four per row, two rows: each character stands next to itself.
    //
    // The three shapes that were on the table: a front row and a back row, a
    // front/back toggle, or pairs. Rows lose the pairing — with eight
    // characters the front of one and the back of the same one end up four
    // columns apart, and telling which is whose is exactly the work this tab
    // exists to remove. A toggle keeps the figures big but puts the comparison
    // a click apart, and comparing is the whole ask. Pairs keep both readings
    // at once: a tight pair reads as ONE character seen twice, and the gap
    // between pairs is what separates characters.
    //
    // The cost is size. Sixteen figures at an even spacing would be half the
    // width each; tightening the pair and spending the space BETWEEN pairs
    // instead gets it back to about two thirds, which is the trade being made
    // here deliberately rather than discovered later.
    const PER_ROW = 4;                 // pairs per row, not figures
    const CHAR_H = 1.15;
    const PAIR_W = 0.52;               // gap inside a pair
    const COL_W = 1.55;                // pitch between pairs
    const FAR_SCALE = 0.86;
    const FAR_Y = 1.2;
    const nearPairs = Math.min(PER_ROW, Math.ceil(members.length / (members.length > PER_ROW ? 2 : 1)));
    const farPairs = members.length - nearPairs;

    /** Where one character's pair stands. Far row first, so near draws over. */
    function place(i: number) {
      const far = i < farPairs;
      const idx = far ? i : i - farPairs;
      const count = far ? farPairs : nearPairs;
      const scale = far ? FAR_SCALE : 1;
      return {
        x: (idx - (count - 1) / 2) * COL_W * scale,
        footY: far ? FAR_Y : 0,
        z: far ? -1 : 0,
        scale,
      };
    }

    // ---- backdrop ----------------------------------------------------------
    const VIEW_H = 4.4;
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x0a1018 });
    const bgPlane = new THREE.Mesh(new THREE.PlaneGeometry(VIEW_H * 1.78, VIEW_H), bgMat);
    bgPlane.position.set(0, VIEW_H * 0.26, -3);
    scene.add(bgPlane);

    // one soft blob-shadow texture and material, shared by every figure
    const sc = document.createElement("canvas");
    sc.width = sc.height = 128;
    const sctx = sc.getContext("2d")!;
    const grad = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, "rgba(0,0,0,0.85)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.45)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(sc);
    shadowTex.colorSpace = THREE.SRGBColorSpace;
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.5, depthWrite: false });
    const shadowGeo = new THREE.PlaneGeometry(1, 1);

    (async () => {
      let url = BG_FALLBACK;
      try {
        const list = await fetch(BG_INDEX).then((r) => r.json());
        if (Array.isArray(list) && list[0]?.url) url = list[0].url;
      } catch { /* the synced folder is optional */ }
      try {
        const tex = await new THREE.TextureLoader().loadAsync(url);
        if (disposed) { tex.dispose(); return; }
        tex.colorSpace = THREE.SRGBColorSpace;
        const aspect = tex.image ? tex.image.width / tex.image.height : 16 / 9;
        bgPlane.geometry.dispose();
        bgPlane.geometry = new THREE.PlaneGeometry(VIEW_H * aspect, VIEW_H);
        bgMat.map = tex;
        bgMat.color.set(0xffffff);
        bgMat.needsUpdate = true;
      } catch { /* keep the flat colour rather than nothing */ }
    })();

    // ---- figures -----------------------------------------------------------
    type Fig = {
      id: string; view: ViewName | null; mesh: any; tex: any;
      x: number; footY: number; pairX: number; single: boolean;
      cols: number; rows: number; frames: number; fps: number; yoyo: boolean;
      frame: number; dir: number; acc: number;
      /** This figure's own two aura quads, kept so the stepper can hand them
       *  the frame it just moved to. */
      auraQuads: any[]; fit: AuraShapeFit | null;
    };
    const figs: Fig[] = [];

    /**
     * ONE texture per SHEET, not per figure.
     *
     * Eight variants of one character are eight rows in the registry and ONE
     * set of files: sheetUrl() resolves through artIdOf, so all eight ask for
     * the same PNG. TextureLoader would still hand back eight independent
     * Textures and eight GPU uploads. clone() is the middle ground the lab
     * already uses for the same reason — Texture.copy shares the `source` by
     * reference and WebGLTextures keys its real GL texture off (source, cache
     * key), so every clone resolves to one upload while keeping its own frame
     * offset. Sharing the Texture object itself is not an option: the stepper
     * below writes tex.offset every frame and eight figures would fight over
     * which frame is showing.
     */
    const sheetCache = new Map<string, Promise<any>>();
    function sheetTex(url: string) {
      let p = sheetCache.get(url);
      if (!p) {
        p = new THREE.TextureLoader().loadAsync(url).then((t: any) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
          t.magFilter = t.minFilter = THREE.LinearFilter;
          return t;
        });
        sheetCache.set(url, p);
      }
      return p.then((t: any) => t.clone());
    }

    /**
     * The baked aura shape sheets — SHARED, not cloned, unlike the colour
     * sheets above. That clone exists because the stepper writes `tex.offset`
     * and eight figures would fight over which frame is showing; the shape's
     * frame is a uniform on each figure's own material instead, so one texture
     * serves all of them.
     */
    const shapeCache = new Map<string, Promise<any>>();
    function shapeTex(url: string) {
      const hit = shapeCache.get(url);
      if (hit) return hit;
      const p = new THREE.TextureLoader().loadAsync(url).then((t: any) => {
        t.colorSpace = THREE.NoColorSpace;   // a shape, not a colour
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.magFilter = t.minFilter = THREE.LinearFilter;
        t.generateMipmaps = false;
        return t;
      });
      shapeCache.set(url, p);
      return p;
    }
    /** Two figures of one character still need their own materials: the shape
     *  frame lives in the uniforms. */
    let figureSeq = 0;

    (async () => {
      for (let i = 0; i < members.length; i++) {
        const m = members[i]!;
        const anim = animsOf(m.id)[0] ?? "idle";
        const views = viewsFor(m.id);
        const spec = specOf(m.id, anim);
        if (!spec) continue;
        const p = place(i);
        for (let k = 0; k < views.length; k++) {
          const view = views[k]!;
          let tex: any;
          try {
            tex = await sheetTex(sheetUrl(m.id, anim, view));
          } catch {
            status = `missing sheet: ${sheetUrl(m.id, anim, view)}`;
            continue;
          }
          if (disposed) return;
          const g = gridOf(m.id, anim, view, tex.image.width);
          tex.repeat.set(1 / g.cols, 1 / g.rows);
          const o = frameOffset(0, g.cols, g.rows);
          tex.offset.set(o.x, o.y);

          const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
          applyRampToMaterial(mat, m.id, m.art === FLOOR_EXEMPT_ART ? undefined : BROWSER_FLOOR);

          // Both halves of a pair stand on the pair own spot, offset by half
          // the inner gap. A lone view (a front-only monster) stands centred
          // rather than off to one side as if its partner were still loading.
          const dx = views.length === 1 ? 0 : (k - (views.length - 1) / 2) * PAIR_W * p.scale;
          // planeMetrics normalises every character to one standing height and
          // puts its FEET on y = 0, which is what makes a row of them share a
          // floor instead of each floating at its own level.
          const pm = planeMetrics(m.id, view, spec, CHAR_H * p.scale);
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pm.planeW, pm.planeH), mat);
          mesh.position.set(p.x + dx + (pm.meshX ?? 0), p.footY + pm.meshY, p.z);
          scene.add(mesh);

          const sh = new THREE.Mesh(shadowGeo, shadowMat);
          sh.scale.set(0.42 * p.scale, 0.13 * p.scale, 1);
          sh.position.set(p.x + dx, p.footY + 0.02, p.z - 0.01);
          scene.add(sh);

          // BOTH halves of the pair get one, not just the front view: a back
          // sheet is the same character and would look unbuffed standing next
          // to itself. The quads carry `aura` so the teardown below can tell
          // them from the figures, whose geometry and material it owns.
          // THE AURA'S SHAPE comes from this sheet's own alpha, baked by
          // repack_sheets.py --pack-aura-shape. The quad is that sheet's own
          // box so the shape's cell maps across it one to one.
          const key = sheetKey(m.art, anim, view);
          const baked = auraShapeForSheet(key);
          // One scale from heroAnims' packed-sheet pixels into this scene's
          // units — planeH is the frame's height in them. The box is
          // auraShapeFit's, the same one the lab and the battle draw into.
          const fit = auraShapeFit(key, m.art, view);
          const toLocal = pm.planeH / spec.frameHeight;
          const box = fit
            ? { w: fit.w * toLocal, h: fit.h * toLocal,
                cx: fit.cx * toLocal, cy: fit.cy * toLocal }
            : undefined;
          // No baked shape means no aura at all now, not a differently-shaped
          // one — see auraQuad's setSheet.
          if (!box || !fit) { resize(); continue; }
          const auraQuads = auras.quadsFor({
            element: m.element, bodyH: CHAR_H * p.scale,
            x: p.x + dx, footY: p.footY, z: p.z,
            // The character's own measured width, keyed on the ART id: every
            // member of this family draws the same sheets and so has the same
            // body. It sets the line PITCH, which is why it outlived the
            // eight-band profile it used to sit beside.
            aspect: bodyAspectOf(m.art) ?? undefined,
            box,
            figureKey: `v${figureSeq++}`,
          });
          for (const q of auraQuads) {
            q.userData.aura = true;
            scene.add(q);
          }

          const fig = {
            id: m.id, view, mesh, tex, x: p.x + dx, footY: p.footY,
            pairX: p.x, single: views.length === 1,
            cols: g.cols, rows: g.rows, frames: g.frameCount,
            fps: fpsOf(m.id, anim, view, 30), yoyo: yoyoOf(m.id, anim),
            frame: 0, dir: 1, acc: 0, auraQuads, fit: box ? fit : null,
          };
          figs.push(fig);
          if (baked) {
            shapeTex(baked.url).then((t: any) => {
              if (disposed) return;
              auras.setSheet(auraQuads, {
                box, bodyH: CHAR_H * p.scale, aspect: bodyAspectOf(m.art) ?? undefined,
                tex: t, rect: auraShapeRectUp(fit, 0, g.cols, g.rows),
              });
            }).catch(() => auras.setSheet(auraQuads, null));
          }
          resize();
        }
      }
      resize();
    })();

    function resize() {
      const w = host!.clientWidth || 640, h = host!.clientHeight || 420;
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(w, h, false);
      const aspect = w / h;
      // Fit whichever is binding: the two rows' height, or the widest row.
      const halfWanted = (farPairs ? 1.5 : 1.05) * CHAR_H;
      // A row is PAIRS wide, and the outermost figure sticks out half an inner
      // gap past its pair centre.
      const needHalfW = (Math.max(nearPairs, farPairs) * COL_W) / 2 + PAIR_W / 2 + 0.25;
      const half = Math.max(halfWanted, needHalfW / aspect);
      camera.left = -half * aspect; camera.right = half * aspect;
      camera.top = half; camera.bottom = -half;
      camera.position.y = half * 0.66;
      camera.updateProjectionMatrix();
      // Captions sit under the feet, in screen space (HTML rather than 3D text
      // so they stay legible whatever the stage size). TWO levels, because a
      // pair is one character seen twice: the NAME goes under the pair, and
      // each figure gets its own VIEW name directly under it. The view name is
      // the real one off the sheet registry, so a directional character reads
      // "se"/"ne" instead of being told it is front and back.
      const v = new THREE.Vector3();
      const project = (x: number, y: number, z: number) => {
        v.set(x, y, z).project(camera);
        return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
      };
      const out: typeof labels = [];
      const named = new Set<string>();
      for (const f of figs) {
        const row = ROWS.find((r) => r.id === f.id)!;
        const at = project(f.x, f.footY, f.mesh.position.z);
        out.push({ id: `${f.id}:${f.view}`, kind: "view", text: String(f.view ?? "-"), x: at.x, y: at.y });
        if (!named.has(f.id)) {
          named.add(f.id);
          const c = project(f.pairX, f.footY, f.mesh.position.z);
          out.push({ id: f.id, kind: "name", text: `${row.name} (${row.element})`, x: c.x, y: c.y });
        }
      }
      labels = out;
    }

    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let last = performance.now();
    let lastCount = 0;
    function tick(now: number) {
      if (disposed) return;
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      for (const f of figs) {
        if (f.frames <= 1) continue;
        f.acc += dt;
        const spf = 1 / Math.max(1, f.fps);
        while (f.acc >= spf) {
          f.acc -= spf;
          const s = stepFrame(f.frame, f.dir, f.frames, f.yoyo, true);
          f.frame = s.frame;
          f.dir = s.dir;
        }
        const o = frameOffset(f.frame, f.cols, f.rows);
        f.tex.offset.set(o.x, o.y);
        // The aura's shape is this frame's, not this sheet's — the whole point
        // of baking one per frame. Four floats per quad, no geometry.
        if (f.fit) {
          const r = auraShapeRectUp(f.fit, f.frame, f.cols, f.rows);
          for (const q of f.auraQuads) {
            q.material.uniforms.uAlphaFieldRect.value.set(r[0], r[1], r[2], r[3]);
          }
        }
      }
      // One uniform write per element, however many figures are standing.
      auras.step(now / 1000);
      renderer.render(scene, camera);
      // Sampled HERE, not when the meshes are built: renderer.info counts what
      // has actually been UPLOADED, and before the first render that is zero
      // for everything. Once a second is enough for a figure nobody watches
      // change.
      if (now - lastCount > 1000) { lastCount = now; texCount = renderer.info.memory.textures; }
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      scene.traverse((o: any) => {
        if (o.userData?.aura) return;   // the aura set owns these; see below
        if (o.geometry && o.geometry !== shadowGeo) o.geometry.dispose?.();
        if (o.material && o.material !== shadowMat) {
          o.material.map?.dispose?.();
          o.material.dispose?.();
        }
      });
      auras.dispose();
      if (auraApi === auras) auraApi = null;
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  });
</script>

<div class="vb">
  <div class="list">
    <div class="listttl">Characters &amp; variants <span class="count">{ROWS.length}</span></div>
    {#each ROWS as r (r.id)}
      <button class="row" class:active={r.art === selectedArt} class:isvar={r.variant}
              onclick={() => (selectedArt = r.art)}>
        <span class="nm">{r.name}</span>
        <span class="el">({r.element})</span>
      </button>
    {/each}
  </div>

  <div class="view">
    <div class="cap">
      <b>{family[0]?.name ?? ""}</b>
      {#if family.length > 1}<span class="el">+ {family.length - 1} variant{family.length === 2 ? "" : "s"}</span>{/if}
      <span class="hint">{family.length} character{family.length === 1 ? "" : "s"}, {texCount} texture{texCount === 1 ? "" : "s"} on the GPU</span>
    </div>
    <!-- AURA knobs. A dev control: nothing here reaches a character's row, a
         config or the battle — it moves uniforms on the tab's own materials
         and remembers the numbers in one localStorage key. -->
    <div class="tune">
      {#each KNOBS as k (k.key)}
        <label title={k.hint} class:over={auraProto[k.key] !== AURA_PROTO_DEFAULT[k.key]}>
          <span class="kn">{k.key}</span>
          <input type="range" min={k.min} max={k.max} step={k.step}
                 bind:value={auraProto[k.key]} />
          <output>{auraProto[k.key].toFixed(k.step < 1 ? 2 : 0)}</output>
        </label>
      {/each}
      <button class="reset" onclick={() => (auraProto = { ...AURA_PROTO_DEFAULT })}>Reset</button>
      <!-- The knob being different from the source has to be VISIBLE. A stored
           setting that silently wins over a changed default is exactly how an
           afternoon goes into "the aura is gone" when the answer was "you are
           looking at last week's numbers". -->
      {#if overridden.length}
        <span class="over-note" title="stored in this browser, not what AURA says">
          {overridden.length} of {KNOBS.length} not from the source
        </span>
      {:else}
        <span class="over-note src">straight from AURA</span>
      {/if}
    </div>
    <div class="readout">
      <code>{auraLine}</code>
      <code class="code">AURA = {auraCode}</code>
    </div>
    <!-- The canvas host holds NOTHING else. Appending the renderer's own
         element into a div that Svelte also fills with an {#each} block let
         Svelte's block anchors take the canvas out with them on the first
         label update — figures gone, captions still there, no error. The
         overlay is a sibling for that reason, not for tidiness. -->
    <div class="stage">
      <div class="canvasbox" bind:this={stage}></div>
      <div class="tags">
        {#each labels as l (l.id)}
          <span class="tag {l.kind}" style="left:{l.x}px; top:{l.y}px">{l.text}</span>
        {/each}
      </div>
    </div>
    {#if status}<div class="status">{status}</div>{/if}
  </div>
</div>

<style>
  .vb { position: absolute; inset: 56px 0 0 0; display: flex; gap: 12px; padding: 12px; box-sizing: border-box; }
  .list { width: 218px; flex: none; overflow-y: auto; background: rgba(8, 10, 18, 0.82);
          border: 1px solid rgba(120, 140, 180, 0.22); border-radius: 8px; padding: 6px; }
  .listttl { font: 700 12px/1.6 Manrope, sans-serif; color: #cbd6e6; padding: 4px 6px 8px; letter-spacing: 0.4px; }
  .count { color: #7d8ba3; font-weight: 500; }
  .row { display: block; width: 100%; text-align: left; background: transparent; border: 0; cursor: var(--cursor-pointer);
         color: #d7e0ec; font: 500 13px/1.35 Manrope, sans-serif; padding: 5px 8px; border-radius: 5px; }
  .row:hover { background: rgba(120, 150, 200, 0.14); }
  .row.active { background: rgba(214, 176, 108, 0.18); color: #f5d696; }
  .row.isvar { padding-left: 18px; }
  .nm { font-weight: 600; }
  .el { color: #8c9cb6; }
  .view { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
  .cap { font: 500 14px/1.4 Manrope, sans-serif; color: #d7e0ec; padding: 2px 4px; }
  .hint { color: #5c6a80; font-size: 12px; margin-left: 10px; }
  .tune { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center;
          padding: 6px 8px; border-radius: 8px; background: rgba(8, 10, 18, 0.72);
          border: 1px solid rgba(120, 140, 180, 0.18); }
  .tune label { display: flex; align-items: center; gap: 6px; cursor: var(--cursor-pointer); }
  .kn { font: 500 11px/1.2 Manrope, sans-serif; color: #8c9cb6; min-width: 44px; }
  /* an overridden knob reads differently from one following the source */
  .tune label.over .kn { color: #f0b45e; font-weight: 700; }
  .tune label.over .kn::after { content: " *"; }
  .over-note { font: 600 11px/1.2 Manrope, sans-serif; color: #f0b45e; }
  .over-note.src { color: #5c6a80; font-weight: 500; }
  .tune input[type="range"] { width: 108px; accent-color: #d6b06c; }
  .tune output { font: 500 11px/1.2 ui-monospace, monospace; color: #e6ecf5;
                 min-width: 34px; text-align: right; }
  .reset { background: rgba(120, 150, 200, 0.14); border: 1px solid rgba(120, 140, 180, 0.25);
           color: #d7e0ec; border-radius: 5px; font: 500 11px/1.2 Manrope, sans-serif;
           padding: 4px 9px; cursor: var(--cursor-pointer); }
  .reset:hover { background: rgba(214, 176, 108, 0.22); }
  /* Selectable on purpose: the second line is meant to be copied into AURA. */
  .readout { display: flex; flex-direction: column; gap: 2px; padding: 0 4px; user-select: text; }
  .readout code { font: 500 11px/1.35 ui-monospace, monospace; color: #8fa0b8;
                  overflow-x: auto; white-space: nowrap; }
  .readout .code { color: #d6b06c; }
  .stage { position: relative; flex: 1; min-height: 0; border-radius: 8px; overflow: hidden;
           background: rgba(6, 9, 16, 0.6); border: 1px solid rgba(120, 140, 180, 0.18); }
  .canvasbox { position: absolute; inset: 0; }
  .tags { position: absolute; inset: 0; pointer-events: none; }
  .tag { position: absolute; white-space: nowrap; pointer-events: none;
         text-shadow: 0 1px 3px #000, 0 0 6px #000; }
  /* the view sits right under its own figure, the name under the pair below it */
  .tag.view { transform: translate(-50%, 1px); font: 500 10px/1.2 Manrope, sans-serif; color: #9fb0c6; }
  .tag.name { transform: translate(-50%, 15px); font: 600 12px/1.2 Manrope, sans-serif; color: #f0e6d2; }
  .status { color: #d98a6a; font: 500 12px/1.4 Manrope, sans-serif; padding: 0 4px 4px; }
</style>
