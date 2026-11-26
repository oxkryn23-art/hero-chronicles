// ===========================================================================
//  mapStatic.js - the world map's per-pixel work: where the sea is, who owns
//  each piece of land, the darkened islands, the waves. Plain data in, plain
//  canvases out, no Phaser and no DOM of its own (`makeCanvas` is the caller's),
//  so the same code runs on the page (Start.js, a boot with no map prepared) and
//  in mapStatic.worker.js, off the main thread: on the page it held the village
//  still for over a second (measured 2026-10-30).
// ===========================================================================

import { REGIONS } from "./worldRegions.js";

/** The measuring grid every result below is in. */
export const WORK_W = 2048;
// An open island's hover light (Start.js setHover).
const HOVER_COLOR = '#ffd98a';

// Colours MUST match region_painter.html, in REGIONS order.
const PALETTE = [
    [162,108,255], [84,182,255], [224,180,106], [159,216,255], [255,122,60],
    [140,224,106], [127,143,90], [255,77,60],   [255,233,168], [201,201,214],
];

// Locked-island darkening. Strengthened ~a third (the developer's own ask):
// brightness 0.46->0.30 (~35% dimmer) and tintA 0.30->0.40 (~33% more of the
// cool tint shows through) — same tintR/G/B/saturate/contrast, so this is
// purely "darker + more cool cast," not a hue change. Waves/sea are a
// completely separate render path (WAVE_A/B/seaMaskCanvas below) and are
// untouched by this constant.
const DARK = { saturate: 0.05, brightness: 0.30, contrast: 0.85, tintR: 34, tintG: 46, tintB: 46, tintA: 0.40 };

// How many px (at the measuring resolution) the darkening spills from an island
// into the water. Without it the darkening stops exactly at the shore and the
// bright shallows next to a dark island look like they glow. 0 = no spill.
const SEA_HALO = 8;

// How strong the darkening over water is compared to land. 1 = the same, 0 = none.
// A lower number = the spill into the sea is only a hint and the mask shows less there.
const WATER_DARK = 0.35;


const isSea = (r, g, b) => b > 95 && b > r + 30 && r < 110 && g >= 0.6 * b && g < b + 25;

// The original sets from Adventure.svelte — a soft gamma makes patches rather
// than sharp edges, and only the interference of two layers moving AGAINST EACH
// OTHER creates the swelling and fading into mist. The numbers must be whole,
// otherwise the tile does not wrap seamlessly.
const WAVE_A = { size: 512, waves: [[3, 1, 1], [-2, 3, 0.7], [1, 4, 0.5]], gamma: 2.2, alpha: 0.85 };
const WAVE_B = { size: 256, waves: [[5, 2, 1], [-3, 4, 0.8], [2, -5, 0.5]], gamma: 2.8, alpha: 0.7 };
// ---------------------------------------------------------------------
// Static asset processing — cached across scene (re)boots (optimization
// pass, no visual/behavioral change). Everything computed below depends
// ONLY on the static map/mask/paint PNGs' own pixels + the fixed WORK_W
// measuring resolution + the WAVE_A/WAVE_B configs — NEVER on the current
// viewport size. Before this cache existed, create() redid this ENTIRE
// multi-megapixel canvas pass (sea/land classification, two blur passes,
// region-ownership classification, the darkened/tinted map, a per-region
// crop+alpha for all 10 regions, the sea mask, and both wave textures) from
// scratch on EVERY scene boot — including every window-resize-triggered
// reboot of the whole Phaser.Game (see WorldMapScene.svelte's own
// ResizeObserver). None of that output ever changes between boots (same
// input assets, same constants), so it's computed once into plain
// <canvas> elements (NOT Phaser textures, so they survive a Game
// destroy()/recreate cycle — only a full page reload clears this module-
// level cache) and every later boot just blits (`drawImage`, cheap) the
// cached pixels into fresh Phaser CanvasTextures instead of recomputing
// them. Per-viewport POSITION/SIZE of the resulting game objects is
// UNCHANGED — still computed fresh in create() every boot from the
// current W/H, exactly as before.
const domCanvas = (w, h) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    return cv;
};

function renderWaveCanvas(cfg, makeCanvas) {
    const size = cfg.size;
    const cv = makeCanvas(size, size);
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(size, size);
    const TAU = Math.PI * 2;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let v = 0, wsum = 0;
            for (const [kx, ky, w] of cfg.waves) {
                v += w * Math.sin((TAU * (kx * x + ky * y)) / size + kx * 7 + ky * 13);
                wsum += w;
            }
            const crest = Math.pow((v / wsum + 1) / 2, cfg.gamma);
            const i = (y * size + x) * 4;
            img.data[i]     = 205 + 50 * crest;
            img.data[i + 1] = 232 + 23 * crest;
            img.data[i + 2] = 255;
            img.data[i + 3] = Math.round(cfg.alpha * 255 * crest);
        }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
}

export function buildStaticData({ map: src, landMask, regionsPaint }, makeCanvas = domCanvas) {
    const mapW = src.width, mapH = src.height;
    const workH = Math.round(WORK_W * mapH / mapW);
    const N = WORK_W * workH;

    const scratch = makeCanvas(WORK_W, workH);
    const sc = scratch.getContext('2d', { willReadFrequently: true });

    // --- where the sea is (verbatim from the old create()) ------------------------
    const seaBin = new Uint8Array(N);
    if (landMask) {
        sc.clearRect(0, 0, WORK_W, workH);
        sc.drawImage(landMask, 0, 0, WORK_W, workH);
        const d = sc.getImageData(0, 0, WORK_W, workH).data;
        for (let i = 0, p = 0; i < N; i++, p += 4) seaBin[i] = d[p] > 128 ? 0 : 1;
    } else {
        sc.clearRect(0, 0, WORK_W, workH);
        sc.drawImage(src, 0, 0, WORK_W, workH);
        const d = sc.getImageData(0, 0, WORK_W, workH).data;
        for (let i = 0, p = 0; i < N; i++, p += 4) {
            seaBin[i] = isSea(d[p], d[p + 1], d[p + 2]) ? 1 : 0;
        }
        // ocean = only water connected to the edge; enclosed blue areas = land
        const open = new Uint8Array(N);
        const st = new Int32Array(N);
        let sp = 0;
        const seed = i => { if (seaBin[i] && !open[i]) { open[i] = 1; st[sp++] = i; } };
        for (let x = 0; x < WORK_W; x++) { seed(x); seed((workH - 1) * WORK_W + x); }
        for (let y = 0; y < workH; y++) { seed(y * WORK_W); seed(y * WORK_W + WORK_W - 1); }
        while (sp > 0) {
            const i = st[--sp], x = i % WORK_W;
            if (x > 0) seed(i - 1);
            if (x < WORK_W - 1) seed(i + 1);
            if (i >= WORK_W) seed(i - WORK_W);
            if (i < N - WORK_W) seed(i + WORK_W);
        }
        seaBin.set(open);
    }

    // --- soft land alpha (for a smooth edge at the water) ---------------------
    const landCv = makeCanvas(WORK_W, workH);
    const lctx = landCv.getContext('2d');
    const lImg = lctx.createImageData(WORK_W, workH);
    for (let i = 0, p = 0; i < N; i++, p += 4) {
        if (!seaBin[i]) { lImg.data[p] = lImg.data[p+1] = lImg.data[p+2] = 255; lImg.data[p+3] = 255; }
    }
    lctx.putImageData(lImg, 0, 0);

    const landAlpha = new Uint8Array(N);
    {
        // hard land, only slightly softened
        sc.clearRect(0, 0, WORK_W, workH);
        sc.filter = 'blur(2px)';
        sc.drawImage(landCv, 0, 0);
        sc.filter = 'none';
        const hard = sc.getImageData(0, 0, WORK_W, workH).data.slice();

        // halo: blurred land spilling into the water
        let halo = null;
        if (SEA_HALO > 0) {
            sc.clearRect(0, 0, WORK_W, workH);
            sc.filter = `blur(${SEA_HALO}px)`;
            sc.drawImage(landCv, 0, 0);
            sc.filter = 'none';
            halo = sc.getImageData(0, 0, WORK_W, workH).data;
        }

        for (let i = 0, p = 0; i < N; i++, p += 4) {
            const a = Math.max(hard[p + 3], halo ? halo[p + 3] : 0);
            // over water the darkening is only a hint, so the mask does not show there
            landAlpha[i] = seaBin[i] ? Math.round(a * WATER_DARK) : a;
        }
    }

    // --- ownership from regions_paint.png ------------------------------------
    const owner = new Uint8Array(N);     // 0 = no one, otherwise region index + 1

    if (regionsPaint) {
        sc.clearRect(0, 0, WORK_W, workH);
        sc.drawImage(regionsPaint, 0, 0, WORK_W, workH);
        const d = sc.getImageData(0, 0, WORK_W, workH).data;
        for (let i = 0, p = 0; i < N; i++, p += 4) {
            if (d[p] + d[p+1] + d[p+2] < 30) continue;      // black = no one's
            let best = 0, bd = 1e9;
            for (let k = 0; k < PALETTE.length; k++) {
                const c = PALETTE[k];
                const dd = Math.abs(d[p]-c[0]) + Math.abs(d[p+1]-c[1]) + Math.abs(d[p+2]-c[2]);
                if (dd < bd) { bd = dd; best = k + 1; }
            }
            if (bd <= 90) owner[i] = best;
        }
    }

    // Ownership comes only from the location masks. Land that no mask
    // colours stays unowned = permanently visible.
    // That covers the tiny islets that are no longer in the masks.

    // --- dark version of the map ----------------------------------------------
    const darkCv = makeCanvas(WORK_W, workH);
    const dctx = darkCv.getContext('2d');
    dctx.filter = `saturate(${DARK.saturate}) brightness(${DARK.brightness}) contrast(${DARK.contrast})`;
    dctx.drawImage(src, 0, 0, WORK_W, workH);
    dctx.filter = 'none';
    dctx.globalCompositeOperation = 'source-atop';
    dctx.fillStyle = `rgba(${DARK.tintR},${DARK.tintG},${DARK.tintB},${DARK.tintA})`;
    dctx.fillRect(0, 0, WORK_W, workH);
    dctx.globalCompositeOperation = 'source-over';

    // --- waves -----------------------------------------------------------------
    const waveACanvas = renderWaveCanvas(WAVE_A, makeCanvas);
    const waveBCanvas = renderWaveCanvas(WAVE_B, makeCanvas);

    // --- sea mask (for the wave mask) -----------------------------------------
    const seaMaskCanvas = makeCanvas(WORK_W, workH);
    {
        const tmp = makeCanvas(WORK_W, workH);
        const c = tmp.getContext('2d');
        const im = c.createImageData(WORK_W, workH);
        for (let y = 1; y < workH - 1; y++) {
            for (let x = 1; x < WORK_W - 1; x++) {
                const i = y * WORK_W + x;
                if (seaBin[i] && seaBin[i-1] && seaBin[i+1]
                    && seaBin[i-WORK_W] && seaBin[i+WORK_W]) {
                    const p = i * 4;
                    im.data[p] = im.data[p+1] = im.data[p+2] = im.data[p+3] = 255;
                }
            }
        }
        c.putImageData(im, 0, 0);
        const stx = seaMaskCanvas.getContext('2d');
        stx.filter = 'blur(1.5px)';
        stx.drawImage(tmp, 0, 0);
    }

    // --- location darkening: bounds + cropped transparent canvas per region ---
    const bounds = REGIONS.map(() => ({ x0: 1e9, y0: 1e9, x1: -1, y1: -1 }));
    for (let i = 0; i < N; i++) {
        const o = owner[i];
        if (!o || seaBin[i]) continue;
        const b = bounds[o - 1];
        const x = i % WORK_W, y = (i / WORK_W) | 0;
        if (x < b.x0) b.x0 = x;
        if (x > b.x1) b.x1 = x;
        if (y < b.y0) b.y0 = y;
        if (y > b.y1) b.y1 = y;
    }

    const regionCanvases = {};
    REGIONS.forEach((r, ri) => {
        const b = bounds[ri];
        if (b.x1 < 0) return;
        const sw = b.x1 - b.x0 + 1;
        const sh = b.y1 - b.y0 + 1;

        const cv = makeCanvas(sw, sh);
        const ctx = cv.getContext('2d');
        ctx.drawImage(darkCv, b.x0, b.y0, sw, sh, 0, 0, sw, sh);

        const idata = ctx.getImageData(0, 0, sw, sh);
        const px = idata.data;
        for (let yy = 0; yy < sh; yy++) {
            const rowSrc = (b.y0 + yy) * WORK_W + b.x0;
            const rowDst = yy * sw;
            for (let xx = 0; xx < sw; xx++) {
                const i = rowSrc + xx;
                // The mask decides OWNERSHIP ONLY. How dark the dimming is comes from the
                // neighbour's mask alone, so the whole island darkens evenly and the only
                // soft part is the fade into the water. The name plaque is NOT cut out of this
                // — it darkens with the rest of the island; readability on a
                // darkened plaque is handled by the label's own color/shadow
                // instead (see PLAQUE_COLOR_LOCKED/_UNLOCKED in buildPlaques()).
                const a = (owner[i] === ri + 1) ? landAlpha[i] : 0;
                px[(rowDst + xx) * 4 + 3] = a;
            }
        }
        ctx.putImageData(idata, 0, 0);
        // The hover light (setHover): the same land, in one warm colour - a
        // veil laid over the island at a low alpha, so it reads as lit.
        const veil = makeCanvas(sw, sh);
        const vctx = veil.getContext('2d');
        vctx.fillStyle = HOVER_COLOR;
        vctx.fillRect(0, 0, sw, sh);
        vctx.globalCompositeOperation = 'destination-in';
        vctx.drawImage(cv, 0, 0);
        regionCanvases[r.id] = { canvas: cv, veil, sw, sh, bx0: b.x0, by0: b.y0 };
    });

    // The whole island as a press target (buildIslandHits): which region owns
    // each LAND pixel of the measuring grid, 0 for the sea and for no one.
    const landOwner = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (!seaBin[i]) landOwner[i] = owner[i];

    return { mapW, mapH, workH, waveACanvas, waveBCanvas, seaMaskCanvas, regionCanvases, landOwner };
}

