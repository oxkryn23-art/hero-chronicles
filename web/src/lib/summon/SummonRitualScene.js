import { separateAddBlend } from "../phaserBlend";
import { rarityInt, rarityFxInt } from "../rarityGlow";
import { uiPicture } from "../sheetFormat";

const GOLD = 0xd6b06c;
const TXT = '#d7e0ec';
const TXT2 = '#8c9cb6';

const RARITIES = ['common', 'rare', 'epic', 'legendary', 'mythical'];

// color = the UI and card colour (the game palette)
// fx    = a more saturated twin for effects; ADD blend washes colour out,
//         so without this the rarities would be hard to tell apart
const SUMMON_FX = {
    common:    { charge: 2100, color: rarityInt('common'), fx: rarityFxInt('common'), shocks: 1, shake: 0,     label: 'COMMON' },
    rare:      { charge: 2700, color: rarityInt('rare'), fx: rarityFxInt('rare'), shocks: 1, shake: 0,     label: 'RARE' },
    epic:      { charge: 3400, color: rarityInt('epic'), fx: rarityFxInt('epic'), shocks: 2, shake: 0.003, label: 'EPIC' },
    legendary: { charge: 4300, color: rarityInt('legendary'), fx: rarityFxInt('legendary'), shocks: 3, shake: 0.006, label: 'LEGENDARY' },
    mythical:  { charge: 5000, color: rarityInt('mythical'), fx: rarityFxInt('mythical'), shocks: 4, shake: 0.010, label: 'MYTHICAL' },
};

const SCROLLS = {
    basic:   { key: 'scroll_basic',   tint: 0xd6b06c, label: 'BASIC SCROLL' },
    premium: { key: 'scroll_premium', tint: 0x6ac87a, label: 'PREMIUM SCROLL' },
};

const ELEMENTS = [
    { name: 'WIND',  color: 0x8fd46b },
    { name: 'WATER', color: 0x4fd3e8 },
    { name: 'FIRE',  color: 0xff5533 },
    { name: 'LIGHT', color: 0xebd277 },
    { name: 'DARK',  color: 0xa06be0 },
];

// ═══════════════════════════════════════════════════════
//  TIMING
// ═══════════════════════════════════════════════════════
// The burst (B) lands at SCROLL_BURN_MS + SCROLL_HANDOFF_MS + cfg.charge after the click:
//   common 3.66 s · rare 4.26 s · epic 4.96 s · legendary 5.86 s · mythical 6.56 s
// Everything else (sound and visuals alike) is derived from B, so changing these
// values or cfg.charge moves the whole summon consistently.
const SCROLL_BURN_MS    = 1140;
const SCROLL_HANDOFF_MS = 420;
const CHARGE_START_S    = (SCROLL_BURN_MS + SCROLL_HANDOFF_MS) / 1000;  // 1.56
const REVEAL_DELAY_MS   = 280;   // the hero, after the burst
const CARD_DELAY_MS     = 620;   // karta po hrdinovi
// skip: where the timeline is wound to
const SKIP_BEFORE_BOLT_S  = 0.30;  // before the last big bolt (legendary+)
const SKIP_BEFORE_BURST_S = 0.60;  // before the burst (rarities with no big bolts)
// common / rare / epic after a skip: a couple of small bolts with sound before the burst
// (times from the skip point; the last must finish before the burst, i.e. < 0.6 s)
const SKIP_MINI_BOLTS_S = [0.08, 0.33];

// ═══════════════════════════════════════════════════════
//  AUDIO
// ═══════════════════════════════════════════════════════
//
// The sounds are files in src/assets/summon/sfx (ogg + m4a, one URL each, hashed by
// the build); the scene fetches the one format the browser plays. Every stem is exported at
// the volume it reaches at the END of its ramp in the approved MIX_mythical_preview;
// the code only ramps the volume from a fraction up to 1.0.
//
//   amb_wind_soft     <- wind_desert_01            soft wind, every rarity
//   amb_wind_strong   <- wind_blustery_08          strong wind, legendary+
//   amb_thunder_soft  <- thunder_clap_04           soft bolts (thunder), every rarity
//   loop_crackle      <- ElectricityLoop33         crackle underneath, every rarity (looped)
//   bless_low         <- blessing2                 the build - lower phrase
//   bless_high        <- blessing (1.8 s)          the build - higher phrase
//   bolt_strong       <- electric_surge_blast_04   strong bolt, legendary 2x, mythical 3x
//   bolt_soft         <- electric_surge_blast_04   small bolt: damped (lowpass 1.8 kHz), -12 dB, shortened
//   impact_boom       <- E_impact                  the burst
//   impact_electric   <- Impact_Electricity25      the final sound, with the hero
//   ui_click / ui_hover                           UI
//   ui_card_blip                                  a synthetic blip (the card's UI sound)
/** Every stem's URL by its path, `../../assets/summon/sfx/<key>.<ogg|m4a>`. */
const SFX_URLS = import.meta.glob('../../assets/summon/sfx/*.{ogg,m4a}', { eager: true, query: '?url', import: 'default' });
const sfxBytesKey = key => `sfx_bytes_${key}`;

const SFX_FILES = [
    'amb_wind_soft', 'amb_wind_strong', 'amb_thunder_soft', 'loop_crackle',
    'bless_low', 'bless_high', 'bolt_strong', 'bolt_soft', 'impact_boom', 'impact_electric',
    'ui_click', 'ui_hover', 'ui_card_blip',
];

// measured off the stems
const BLESS_LOW_S   = 1.773;
const BLESS_HIGH_S  = 1.80;
const BLESS_OVERLAP = 0.25;
// thunder onsets in amb_thunder_soft, converted to summon time (the stem plays from 0.4 s
// and starts at 0.40 s of the source, so source time = summon time). The small bolts sit on these.
const THUNDER_START_S = 0.40;
// (thunder onsets measured every 5 ms out of amb_thunder_soft)
const THUNDER_CLAPS_S = [0.46, 0.92, 2.105, 2.705, 3.665, 5.57];
// the small bolt's impact sound (bolt_soft is 12 dB quieter than bolt_strong and damped above 1.8 kHz)
const SMALL_BOLT_VOL = 0.8;

// The platform's sign (the coloured deck) measured off platform_sign.png:
// outer edge 0.310 of the platform's width, centre at 0.470 of its height, squash 0.627.
// The halo's main circle has a radius of 345 px at a width of 1024 in holy_halo.png (= radius/width).
const SIGN_RX_FRAC   = 0.310;
const SIGN_CX_FRAC   = 516.5 / 1024;   // the sign's centre is not on the image's own axis
const SIGN_CY_FRAC   = 0.470;
const SIGN_SQUASH    = 0.627;
const HALO_RING_FRAC = 345 / 1024;
// The main circle of arcs in deck_arcs.png has a radius of ~330 px at a width of 1024.
const ARCS_RING_FRAC = 330 / 1024;

// Strong bolts: [share of the charge, volume]. The charge runs from CHARGE_START_S to the burst.
const STRONG_BOLTS = {
    legendary: [[0.55, 0.40], [0.80, 0.50]],
    mythical:  [[0.44, 0.32], [0.64, 0.40], [0.80, 0.50]],
};
const IMPACT_BOOM_VOL     = 0.55;
const IMPACT_ELECTRIC_VOL = 0.60;
// the full-throated version (strong wind + strong bolts) only from legendary up
const HERO_HEIGHT_PX = 270;   // how tall the summoned hero stands, in stage px
// A FULL-BODY FRONT (heroArt.ts FRONT_FIGURE, 1216x1152) carries the body
// from the top of its head at 20% to its soles at 96% of its height, with the
// feet on its centre line, the same for every hero. So a front is stood by its
// FEET on the sign's centre and sized by the BODY, not the canvas - mohan's
// hair no longer makes him small, nor grayet's staff or lena's raised hand.
// Anything else (an old full-body PNG) keeps the canvas-bottom anchor.
const FRONT_W = 1216, FRONT_H = 1152, FRONT_HEAD = 0.2, FRONT_FEET = 0.96;
// ...and a front stands about a third SMALLER than the old art did: the
// developer's call (2026-10-01), on the full screen - at 270 the whole figure
// crowded the platform and the result window beside it.
const FRONT_HEIGHT_PX = Math.round(HERO_HEIGHT_PX * 0.65);
const EPIC_TIER = new Set(['legendary', 'mythical']);

// ═══════════════════════════════════════════════════════
//  VISUALS - new textures (white + alpha, tinted per rarity)
// ═══════════════════════════════════════════════════════
const VFX_FILES = [
    'holy_rays', 'holy_column', 'holy_halo', 'wind_wisp', 'deck_arcs',
    'bolt_small_01', 'bolt_small_02', 'bolt_small_03',
    'bolt_big_01', 'bolt_big_02', 'bolt_big_03',
    'holy_burst', 'shockwave', 'hero_pillar',
];
const SMALL_BOLTS = ['bolt_small_01', 'bolt_small_02', 'bolt_small_03'];
const BIG_BOLTS   = ['bolt_big_01', 'bolt_big_02', 'bolt_big_03'];

/** Mixes a colour with white (k = 0 -> the colour, 1 -> white). Holy lights are lighter than the rarity. */
function lighten(color, k) {
    const r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
    const m = (v) => Math.round(v + (255 - v) * k);
    return (m(r) << 16) | (m(g) << 8) | m(b);
}


export class SummonRitual extends Phaser.Scene {

    constructor() {
        super('SummonRitual');
    }

    preload() {
        // the general textures the new visuals still use (glow, sparks)
        this.load.image('fx_glow', '/summon/fx/fx_glow.png');
        this.load.image('fx_soft', '/summon/fx/fx_soft.png');

        VFX_FILES.forEach(key => this.load.image(key, `/summon/vfx/${key}.png`));

        this.load.image('platform',       '/summon/platform_base.png');
        this.load.image('platform_sign',  '/summon/platform_sign.png');
        this.load.image('scroll_basic',   '/summon/scroll-basic.png');
        this.load.image('scroll_premium', uiPicture('/summon/scroll-premium.png'));

        // The sounds' bytes come with the scene's own files, one format only: they were
        // inlined into this scene's chunk in both formats (2.2 MB of base64, ~1.6 MB over
        // the wire, the whole of it waited for before the ritual could start - 2026-11-02).
        // They are decoded in create(), as they were before, async (~hundreds of ms);
        // until then playSfx() silently skips the sound.
        if (this.sound.decodeAudio) {
            const fmt = this.sys.game.device.audio.ogg ? 'ogg' : 'm4a';
            SFX_FILES.forEach(key => this.load.binary(sfxBytesKey(key), SFX_URLS[`../../assets/summon/sfx/${key}.${fmt}`]));
        } else {
            console.warn('[summon] Web Audio unavailable — summon runs without sound');
        }
    }

    create() {
        if (this.sound.decodeAudio) {
            const have = SFX_FILES.filter(key => this.cache.binary.exists(sfxBytesKey(key)));
            this.sound.decodeAudio(have.map(key => ({ key, data: this.cache.binary.get(sfxBytesKey(key)) })));
            have.forEach(key => this.cache.binary.remove(sfxBytesKey(key)));
        }

        // The ONE additive blend this client uses, never Phaser's own: on a
        // transparent canvas that formula eats destination alpha under the
        // whole quad and its edge shows as a rectangle - see phaserBlend.js,
        // which was written for a bug found on this very screen. The helper
        // registers the mode once per GAME, so a scene restart cannot grow the
        // renderer's blend table.
        this.ADD = separateAddBlend(this);

        this.cx = 640;

        // -- the layout is derived from the platform image --
        // If you swap the asset, change only these values.
        // deckRatio / deckRadius / deckSquash are measured off platform_cut.png
        // (the glowing deck: centre at 48.2% of the height, semi-axes 1060x669 px out of 3124x2794)
        this.platformW      = 420;   // how wide the platform should be
        this.platformBottom = 570;   // where its bottom edge should end
        this.deckRatio      = 0.482; // where the deck (the glowing circle) is from the top, 0..1
        this.deckRadius     = 0.325; // the deck's radius as a share of the width
        this.deckSquash     = 0.64;  // the deck's perspective squash (ry / rx)
        this.signIdleColor  = 0x8a5cff; // the sign's colour while nothing is being summoned

        this.ritualY = 200;          // where the scroll floats
        // altarY, heroFeetY and orbitRX/RY are derived in drawPlatform()

        this.busy = false;
        this.timers = [];
        this.t0 = 0;              // where the summon's timeline runs from (> 0 after a skip)
        this.gen = 0;             // the timeline's generation - a skip raises it and drops the old steps
        this.timelineStartMs = 0;
        this.skipUsed = false;
        this.scrollType = 'basic';

        // the charge visuals - everything that lives only during a summon
        this.aura = null;      // { rays, column, haloCont, halo, arcsCont, arcs, wisps[] }
        this.auraObjs = [];    // objects outside the containers (own depth) - cleared in one go
        this.auraState = { halo: 0, haloSpin: 0.15, arcs: 0, wispSpeed: 0.4, wispAlpha: 0 };
        this.arcFlickerAcc = 0;
        this.fxObjs = [];      // transient burst / hero effects with a depth of their own

        // one summon's sounds - a skip or a new summon silences them together
        this.summonSounds = [];
        this.bed = {};         // the bed sounds, which are pulled down at the burst
        this.missingSfxWarned = {};
        this.events.once('shutdown', () => this.stopSummonAudio(0));

        // background comes from the DOM summon screen

        this.dim = this.add.rectangle(0, 0, 1280, 720, 0x02060e, 0)
            .setOrigin(0).setDepth(4);

        this.fxBack = this.add.container(0, 0).setDepth(5);    // za platformou
        this.drawPlatform();
        this.heroLayer = this.add.container(0, 0).setDepth(9);
        this.fxFront = this.add.container(0, 0).setDepth(12);  // in front of everything
        this.cardLayer = this.add.container(0, 0).setDepth(20);

        // DEMO UI, REPLACED BY THE GAME'S OWN. drawScrollPicker() and
        // drawButtons() stay in this file but are never called: the scroll is
        // chosen by the DOM cards in Summon.svelte and the rarity comes from
        // the server, not from a test button. The fields they would have
        // filled are set empty here rather than left undefined, because
        // setUIEnabled(), pickScroll() and finish() all iterate them and would
        // throw on the first summon.
        this.scrollCards = {};
        this.buttons = [];

        this.skipZone = this.add.zone(0, 0, 1280, 720)
            .setOrigin(0).setDepth(9999).setInteractive();
        this.skipZone.on('pointerdown', () => this.skipToResult());
        this.skipZone.disableInteractive();
    }

    // ═══════════════════════════════════════════════════════
    //  audio - helpers
    // ═══════════════════════════════════════════════════════

    /**
     * Plays a sound. A missing file never brings the animation down - it warns
     * to the console once and returns null.
     * track=true -> the sound belongs to the summon and stopSummonAudio() silences it.
     */
    playSfx(key, opts = {}, track = true) {
        if (!this.cache.audio.exists(key)) {
            if (!this.missingSfxWarned[key]) {
                console.warn('[summon] missing sfx:', key);
                this.missingSfxWarned[key] = true;
            }
            return null;
        }
        const snd = this.sound.add(key);
        snd.play({
            volume: opts.volume ?? 1,
            seek:   Math.max(0, opts.seek ?? 0),
            rate:   opts.rate ?? 1,
            detune: opts.detune ?? 0,
            loop:   !!opts.loop,
        });
        if (!opts.loop) snd.once('complete', () => this.releaseSfx(snd));
        if (track) this.summonSounds.push(snd);
        return snd;
    }

    releaseSfx(snd) {
        const i = this.summonSounds.indexOf(snd);
        if (i >= 0) this.summonSounds.splice(i, 1);
        // a bed sound that finished before the burst (a stalled browser tab, say)
        // must not stay in this.bed - stopBed() would then tween a destroyed sound
        for (const k in this.bed) if (this.bed[k] === snd) delete this.bed[k];
        this.tweens.killTweensOf(snd);
        snd.destroy();
    }

    fadeOutSfx(snd, ms) {
        if (!snd || !snd.manager) return;   // already destroyed (finished) - nothing to pull down
        this.tweens.killTweensOf(snd);
        if (ms <= 0) { snd.stop(); this.releaseSfx(snd); return; }
        this.tweens.add({
            targets: snd, volume: 0, duration: ms, ease: 'Quad.easeOut',
            onComplete: () => { snd.stop(); this.releaseSfx(snd); },
        });
    }

    /** Silences everything the summon is playing (a short fade against a click). */
    stopSummonAudio(fadeMs = 60) {
        const all = this.summonSounds;
        this.summonSounds = [];
        all.forEach(snd => {
            this.tweens.killTweensOf(snd);
            if (fadeMs <= 0) { snd.stop(); snd.destroy(); return; }
            this.tweens.add({
                targets: snd, volume: 0, duration: fadeMs,
                onComplete: () => { snd.stop(); snd.destroy(); },
            });
        });
        this.bed = {};
    }

    // ═══════════════════════════════════════════════════════
    //  audio - the summon's plan
    // ═══════════════════════════════════════════════════════

    /**
     * Runs fn at summon time `sec` (from the click). The timeline may start
     * partway through (skip -> this.t0 > 0): anything before t0 is skipped.
     * Every restart raises this.gen, so old scheduled steps do nothing.
     */
    at(sec, fn) {
        const delay = sec - this.t0;
        if (delay < -1e-6) return;
        const gen = this.gen;
        this.timers.push(this.time.delayedCall(Math.max(0, delay * 1000), () => {
            if (this.gen !== gen) return;
            // A THROW HERE WOULD END THE GAME, not skip a beat. Phaser 3.88 asks
            // for the next animation frame AFTER the step it is in the middle of
            // (dom/RequestAnimationFrame.js), so an exception inside a timer
            // stops the loop for good: the canvas freezes on its last frame and
            // Act 5 - the only thing that emits `ritual-complete` - is never
            // reached. That is the shape of the bug the developer hit twice. One
            // act failing now costs that act and nothing else; the pull still
            // finishes and the player still gets their Heroes.
            try {
                fn();
            } catch (e) {
                console.error('[ritual] an act failed - the summon carries on without it', e);
            }
        }));
    }

    /** How many seconds of the summon have passed (the skipped part included). */
    nowS() {
        return (this.time.now - this.timelineStartMs) / 1000 + this.t0;
    }

    /**
     * A stepped volume: steps = [[target, ms, ease], ...], one step after another.
     * If the sound is destroyed meanwhile (a skip), releaseSfx() kills this tween too.
     */
    rampVolume(snd, steps) {
        if (!snd || !snd.manager || !steps.length) return;
        const [to, ms, ease] = steps[0];
        this.tweens.add({
            targets: snd, volume: to, duration: Math.max(1, ms), ease: ease || 'Linear',
            onComplete: () => { if (snd.isPlaying) this.rampVolume(snd, steps.slice(1)); },
        });
    }

    /**
     * A volume envelope in absolute time: pts = [[t, v], [t, v, 'in'], ...];
     * 'in' = the segment ending at this point runs Quad.easeIn (as in the approved mix).
     */
    envAt(pts, t) {
        if (t <= pts[0][0]) return pts[0][1];
        for (let i = 1; i < pts.length; i++) {
            const [t0, v0] = pts[i - 1], [t1, v1, ez] = pts[i];
            if (t <= t1) {
                const u = (t - t0) / Math.max(t1 - t0, 1e-6);
                return v0 + (v1 - v0) * (ez === 'in' ? u * u : u);
            }
        }
        return pts[pts.length - 1][1];
    }

    /**
     * A bed sound with an envelope. When the timeline starts after its own start
     * (a skip), it plays from the matching point of the file and at the right volume.
     */
    playBed(name, key, startT, len, pts, loop = false) {
        const begin = (from) => {
            const seek = loop ? (from - startT) % len : from - startT;
            const snd = this.playSfx(key, { volume: this.envAt(pts, from), seek, loop });
            if (!snd) return;
            this.bed[name] = snd;
            const steps = [];
            let prev = from;
            pts.filter(p => p[0] > from).forEach(([t, v, ez], i) => {
                // the first segment after a skip starts halfway - linear, so it does not jump
                steps.push([v, (t - prev) * 1000, i === 0 && from > startT ? 'Linear' : (ez === 'in' ? 'Quad.easeIn' : 'Linear')]);
                prev = t;
            });
            this.rampVolume(snd, steps);
        };
        if (this.t0 <= startT) this.at(startT, () => begin(startT));
        else if (loop || this.t0 - startT < len) begin(this.t0);
    }

    /**
     * The build out of the blessings: a lower -> higher pair, stacked backwards
     * from the burst. The last higher phrase peaks exactly at the burst; older pairs
     * are 7 dB quieter. Shorter rarities get only the end of the row.
     */
    blessingSlots(B) {
        const slots = [];
        let t = B - BLESS_HIGH_S;
        const quiet = 0.447;   // −7 dB
        slots.push({ key: 'bless_high', t, vol: 1.0, len: BLESS_HIGH_S });
        t -= BLESS_LOW_S - BLESS_OVERLAP;
        slots.push({ key: 'bless_low', t, vol: 1.0, len: BLESS_LOW_S });
        t -= BLESS_HIGH_S - BLESS_OVERLAP;
        slots.push({ key: 'bless_high', t, vol: quiet, len: BLESS_HIGH_S });
        t -= BLESS_LOW_S - BLESS_OVERLAP;
        slots.push({ key: 'bless_low', t, vol: quiet, len: BLESS_LOW_S });
        return slots.reverse();
    }

    strongBoltTimes(rarity, B) {
        return (STRONG_BOLTS[rarity] || []).map(([frac, vol]) =>
            ({ t: CHARGE_START_S + frac * (B - CHARGE_START_S), vol }));
    }

    startSummonAudio(rarity, B) {
        const epic = EPIC_TIER.has(rarity);

        // soft wind - the whole charge
        this.playBed('windSoft', 'amb_wind_soft', 0, 8.6, [[0, 0], [1.0, 0.316], [B, 1.0, 'in']]);
        // strong wind - legendary+
        if (epic) this.playBed('windStrong', 'amb_wind_strong', 0.8, 7.6, [[0.8, 0.1], [B, 1.0, 'in']]);
        // soft bolts (thunder)
        this.playBed('thunder', 'amb_thunder_soft', THUNDER_START_S, 7.0, [[THUNDER_START_S, 1.0]]);
        // crackle - looped, rising to the burst
        this.playBed('crackle', 'loop_crackle', 0.5, 9.12, [[0.5, 0], [1.1, 0.447], [B, 1.0, 'in']], true);

        // the build - blessing phrases, and a flash of the holy aura on each
        this.blessingSlots(B).forEach(s => {
            if (s.t >= this.t0) {
                this.at(s.t, () => {
                    this.playSfx(s.key, { volume: s.vol });
                    this.pulseHoly(s.key === 'bless_high' ? 0.9 * s.vol : 0.6 * s.vol);
                });
            } else if (s.t + s.len > this.t0) {
                this.playSfx(s.key, { volume: s.vol, seek: this.t0 - s.t });   // fading out from halfway
            }
        });

        // strong bolts - legendary+ (sound and visuals off the same time)
        this.strongBoltTimes(rarity, B).forEach(({ t, vol }, i) => {
            this.at(t, () => this.playSfx('bolt_strong', { volume: vol }));
            this.at(t + 0.04, () => this.strikeBig(i));   // the blast has a ~40 ms attack
        });
    }

    /** The bed is pulled down at the burst (each layer at its own rate, as in the mix). */
    stopBed() {
        this.fadeOutSfx(this.bed.windSoft, 1000);
        this.fadeOutSfx(this.bed.windStrong, 900);
        this.fadeOutSfx(this.bed.thunder, 300);
        this.fadeOutSfx(this.bed.crackle, 350);
        this.bed = {};
    }

    // ═══════════════════════════════════════════════════════
    //  the static scene
    // ═══════════════════════════════════════════════════════

    drawBackground() {
        const g = this.add.graphics().setDepth(0);
        for (let i = 0; i < 72; i++) {
            const t = i / 71;
            g.fillStyle(Phaser.Display.Color.GetColor(
                Math.round(4 + t * 3), Math.round(22 - t * 14), Math.round(46 - t * 28)
            ), 1);
            g.fillRect(0, Math.floor(t * 720), 1280, 11);
        }
    }

    drawPlatform() {
        this.platform = this.add.image(this.cx, 0, 'platform').setDepth(6);
        const sc = this.platformW / this.platform.width;
        this.platform.setScale(sc);

        // the image's centre, placed so the bottom edge sits where we want it
        const ph = this.platform.height * sc;
        this.altarY = this.platformBottom - ph / 2;
        this.platform.y = this.altarY;

        // the deck is at deckRatio of the image's height, not at its half
        this.heroFeetY = this.altarY + (this.deckRatio - 0.5) * ph;
        // the centre of the coloured sign (the halo sits on it) - measured off platform_sign.png
        this.signCenterX = this.cx + (SIGN_CX_FRAC - 0.5) * this.platformW;
        this.signCenterY = this.altarY + (SIGN_CY_FRAC - 0.5) * ph;

        // the orbit radii, derived from the deck's real size
        this.orbitRX = this.platformW * this.deckRadius;
        this.orbitRY = this.orbitRX * this.deckSquash;

        // The sign is cut into a white texture of its own (platform_sign.png) so it
        // can be tinted with setTint. In platform_base.png its place is only dark
        // grooved stone - had the purple stayed baked in there, it would have shown
        // through ADD into every colour of the ramp and mythical would come out pink.
        this.sign = this.add.image(this.cx, this.altarY, 'platform_sign')
            .setScale(sc).setBlendMode(this.ADD)
            .setTint(this.signIdleColor).setAlpha(0.85).setDepth(6);

        this.signPulse = this.tweens.add({
            targets: this.sign, alpha: 0.95,
            duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
        });

        this.idleGlow = this.add.image(this.cx, this.heroFeetY + 12, 'fx_soft')
            .setTint(0x8a5cff).setBlendMode(this.ADD)
            .setScale(1.5, 0.44).setAlpha(0.18).setDepth(5);

        this.tweens.add({
            targets: this.idleGlow, alpha: 0.30,
            duration: 2200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
        });
    }

    drawScrollPicker() {
        this.scrollCards = {};
        const w = 168, h = 190;

        Object.keys(SCROLLS).forEach((key, i) => {
            const cfg = SCROLLS[key];
            const x = i === 0 ? 132 : 1148;
            const c = this.add.container(x, 320).setDepth(30);

            const g = this.add.graphics();
            g.fillStyle(0x101d2f, 0.92);
            g.fillRoundedRect(-w / 2, -h / 2, w, h, 10);
            g.lineStyle(2, cfg.tint, 1);
            g.strokeRoundedRect(-w / 2, -h / 2, w, h, 10);

            const img = this.add.image(0, -18, cfg.key);
            img.setScale(110 / img.width);

            const t = this.add.text(0, 62, cfg.label, {
                fontFamily: 'Georgia, serif', fontSize: '13px', color: TXT,
            }).setOrigin(0.5);

            c.add([g, img, t]);
            c.setSize(w, h).setInteractive({ useHandCursor: true });
            c.on('pointerdown', () => {
                if (!this.busy) this.playSfx('ui_click', { volume: 0.6 }, false);
                this.pickScroll(key);
            });
            c.on('pointerover', () => {
                if (!this.busy) this.playSfx('ui_hover', { volume: 0.35 }, false);
            });

            this.scrollCards[key] = { container: c, graphics: g, cfg, w, h };
        });

        this.pickScroll('basic');
    }

    pickScroll(key) {
        if (this.busy) return;
        this.scrollType = key;
        Object.entries(this.scrollCards).forEach(([k, card]) => {
            const on = k === key;
            card.graphics.clear();
            card.graphics.fillStyle(0x101d2f, on ? 0.98 : 0.7);
            card.graphics.fillRoundedRect(-card.w / 2, -card.h / 2, card.w, card.h, 10);
            card.graphics.lineStyle(on ? 3 : 2, card.cfg.tint, on ? 1 : 0.5);
            card.graphics.strokeRoundedRect(-card.w / 2, -card.h / 2, card.w, card.h, 10);
            card.container.setAlpha(on ? 1 : 0.6);
        });
    }

    drawButtons() {
        this.buttons = [];
        const w = 176, h = 46, gap = 12;
        const total = RARITIES.length * w + (RARITIES.length - 1) * gap;
        let x = (1280 - total) / 2;

        RARITIES.forEach((key) => {
            const cfg = SUMMON_FX[key];
            const c = this.add.container(x + w / 2, 638).setDepth(30);
            const g = this.add.graphics();
            g.fillStyle(0x101d2f, 1);
            g.fillRoundedRect(-w / 2, -h / 2, w, h, 10);
            g.lineStyle(2, cfg.color, 1);
            g.strokeRoundedRect(-w / 2, -h / 2, w, h, 10);
            const t = this.add.text(0, 0, cfg.label, {
                fontFamily: 'Georgia, serif', fontSize: '14px', color: TXT,
            }).setOrigin(0.5);
            c.add([g, t]);
            c.setSize(w, h).setInteractive({ useHandCursor: true });
            c.on('pointerdown', () => this.runSummon(key));
            c.on('pointerover', () => {
                if (this.busy) return;
                c.setScale(1.04);
                this.playSfx('ui_hover', { volume: 0.35 }, false);
            });
            c.on('pointerout', () => c.setScale(1));
            this.buttons.push(c);
            x += w + gap;
        });
    }

    setUIEnabled(on) {
        this.buttons.forEach(b => {
            if (on) b.setInteractive({ useHandCursor: true }); else b.disableInteractive();
            b.setAlpha(on ? 1 : 0.3);
        });
        Object.values(this.scrollCards).forEach(card => {
            if (on) card.container.setInteractive({ useHandCursor: true });
            else card.container.disableInteractive();
        });
    }

    // ═══════════════════════════════════════════════════════
    //  the colour ramp - always starts at common
    // ═══════════════════════════════════════════════════════

    colorRamp(rarity) {
        const idx = RARITIES.indexOf(rarity);
        return RARITIES.slice(0, idx + 1).map(r => SUMMON_FX[r].fx);
    }

    rampColorAt(ramp, t) {
        if (ramp.length === 1) return ramp[0];
        const tt = Phaser.Math.Clamp(t / 0.7, 0, 1);
        const seg = tt * (ramp.length - 1);
        const i = Math.min(Math.floor(seg), ramp.length - 2);
        const fpart = seg - i;
        const a = Phaser.Display.Color.IntegerToColor(ramp[i]);
        const b = Phaser.Display.Color.IntegerToColor(ramp[i + 1]);
        const c = Phaser.Display.Color.Interpolate.ColorWithColor(a, b, 100, Math.round(fpart * 100));
        return Phaser.Display.Color.GetColor(c.r, c.g, c.b);
    }

    // ═══════════════════════════════════════════════════════
    //  AKT 1 — svitek
    // ═══════════════════════════════════════════════════════

    playScroll() {
        const cfg = SCROLLS[this.scrollType];

        const s = this.add.image(this.cx, this.ritualY, cfg.key);
        const target = 340 / s.width;
        s.setScale(target * 0.55).setAlpha(0);
        this.fxFront.add(s);

        this.tweens.add({ targets: s, alpha: 1, scale: target, duration: 380, ease: 'Back.easeOut' });
        this.scrollFloat = this.tweens.add({
            targets: s, y: this.ritualY - 10,
            duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
        });

        const inner = this.add.image(this.cx, this.ritualY, 'fx_glow')
            .setTint(cfg.tint).setBlendMode(this.ADD).setScale(0.15).setAlpha(0);
        this.fxFront.add(inner);

        this.at(0.44, () => {
            this.tweens.add({ targets: inner, scale: 1.1, alpha: 0.95, duration: 620, ease: 'Quad.easeIn' });
            this.tweens.add({ targets: s, scaleX: '*=1.14', scaleY: '*=1.14', duration: 620, ease: 'Quad.easeIn' });
        });

        // the scroll dissolves and its light falls into the platform
        this.at(SCROLL_BURN_MS / 1000, () => {
            if (this.scrollFloat) { this.scrollFloat.stop(); this.scrollFloat = null; }
            this.tweens.add({
                targets: [s, inner], alpha: 0, scale: '*=0.5', duration: 380, ease: 'Quad.easeIn',
                onComplete: () => { s.destroy(); inner.destroy(); },
            });
            const drop = this.add.image(this.cx, this.ritualY, 'fx_soft')
                .setTint(cfg.tint).setBlendMode(this.ADD).setScale(0.6).setAlpha(0.9);
            this.fxBack.add(drop);
            this.tweens.add({
                targets: drop, y: this.heroFeetY, scaleX: 1.5, scaleY: 0.5, alpha: 0,
                duration: 480, ease: 'Quad.easeIn', onComplete: () => drop.destroy(),
            });
        });
    }

    // ═══════════════════════════════════════════════════════
    //  ACT 2 - the holy aura (the whole charge)
    // ═══════════════════════════════════════════════════════
    //
    // The values in auraState are tweened; updateAura() builds the alpha / scale
    // out of them every frame. That keeps long ramps and short flashes from
    // mixing into each other (pulse on a blessing, spike on a bolt).

    /** An object lying on the platform's deck: the container squashes only AFTER the image rotates. */
    deckLayer(key, diameter, depth, y = this.heroFeetY, squash = this.deckSquash) {
        const cont = this.add.container(this.cx, y).setDepth(depth);
        cont.setScale(1, squash);
        const img = this.add.image(0, 0, key).setBlendMode(this.ADD);
        img.setScale(diameter / img.width);
        cont.add(img);
        return { cont, img, base: img.scaleX };
    }

    /**
     * A tween in absolute summon time (startT -> endT). When the timeline starts
     * halfway (a skip), the value is set to what it would have been and runs the rest.
     */
    tweenSpan(target, prop, from, to, startT, endT, ease = 'Linear') {
        const span = Math.max(endT - startT, 1e-3);
        const u = Phaser.Math.Clamp((this.t0 - startT) / span, 0, 1);
        const e = ease === 'Quad.easeIn' ? u * u : u;
        target[prop] = from + (to - from) * e;
        if (u >= 1) return null;
        const tw = this.tweens.add({
            targets: target, [prop]: to,
            delay: Math.max(0, startT - this.t0) * 1000,
            duration: span * (1 - u) * 1000,
            ease: u > 0 ? 'Linear' : ease,
        });
        this.chargeTweens.push(tw);
        return tw;
    }

    startAura(rarity, cfg, B) {
        const ramp = this.colorRamp(rarity);
        const epic = EPIC_TIER.has(rarity);
        const ADD = this.ADD;
        const deckRx = this.platformW * SIGN_RX_FRAC;

        Object.assign(this.auraState, { spike: 0, pulse: 0 });

        // paprsky shora, za platformou
        const rays = this.add.image(this.cx, -30, 'holy_rays').setOrigin(0.5, 0).setBlendMode(ADD).setAlpha(0);
        rays.setScale(780 / rays.width);
        this.fxBack.add(rays);

        // the pillar of light landing on the deck - fixed width, it only grows brighter
        const colH = this.heroFeetY + 30;
        const column = this.add.image(this.cx, this.heroFeetY + 12, 'holy_column')
            .setOrigin(0.5, 1).setBlendMode(ADD).setAlpha(0).setDepth(7);
        column.setScale(150 / column.width, colH / column.height);

        // the halo and the arcs lie exactly on the coloured deck, at full size from the
        // first second - only the colour and the brightness change (no scaling)
        const halo = this.deckLayer('holy_halo', deckRx / HALO_RING_FRAC, 7, this.signCenterY, SIGN_SQUASH);
        const arcs = this.deckLayer('deck_arcs', deckRx / ARCS_RING_FRAC, 7, this.signCenterY, SIGN_SQUASH);
        halo.img.setAlpha(0);
        arcs.img.setAlpha(0);

        // the wind around the platform - legendary+ gets more streaks, and faster
        const wisps = [];
        const count = epic ? 5 : 3;
        for (let i = 0; i < count; i++) {
            const img = this.add.image(this.cx, this.heroFeetY, 'wind_wisp').setBlendMode(ADD).setAlpha(0);
            wisps.push({
                img,
                base: (130 + Math.random() * 50) / img.width,
                phase: (Math.PI * 2 / count) * i + Math.random() * 0.4,
                band: 1.15 + Math.random() * 0.25,
                lift: 10 + Math.random() * 45,
            });
        }

        this.aura = { rays, column, halo, arcs, wisps };
        this.auraObjs.push(rays, column, halo.cont, arcs.cont, ...wisps.map(w => w.img));

        const st = this.auraState;
        if (this.idleGlow) this.tweens.killTweensOf(this.idleGlow);
        this.chargeTweens = [];
        // a quick fade-in at the start (only when the timeline starts from zero)
        this.tweenSpan(st, 'fadeIn', 0, 1, 0, 0.35);
        // brightness rises linearly, rotation and wind speed up towards the end
        this.tweenSpan(st, 'rays',   0.06, 0.30, 0, B);
        this.tweenSpan(st, 'column', 0.10, 0.50, 0, B);
        this.tweenSpan(st, 'halo',   0.55, 0.90, 0, B);
        this.tweenSpan(st, 'arcs',   0.15, epic ? 0.55 : 0.40, 0, B, 'Quad.easeIn');
        this.tweenSpan(st, 'haloSpin', 0.15, epic ? 1.6 : 1.0, 0, B, 'Quad.easeIn');
        this.tweenSpan(st, 'wispAlpha', 0, epic ? 0.34 : 0.20, 0, B);
        this.tweenSpan(st, 'wispSpeed', 0.4, epic ? 2.0 : 1.1, 0, B, 'Quad.easeIn');
        this.tweenSpan(this.dim, 'fillAlpha', 0, 0.60, 0, B, 'Quad.easeIn');
        if (this.idleGlow) this.tweenSpan(this.idleGlow, 'alpha', 0.18, 0.55, 0, B, 'Quad.easeIn');
        if (this.sign) this.tweenSpan(this.sign, 'alpha', 0.85, 1.0, 0, B, 'Quad.easeIn');
        if (this.signPulse) this.signPulse.pause();

        // the rarity's colour ramp (always starts at common) - the platform's sign too
        const rampObj = {};
        this.rampTween = this.tweenSpan(rampObj, 't', 0, 1, 0, B);
        if (this.rampTween) this.rampTween.on('update', () => this.tintAura(this.rampColorAt(ramp, rampObj.t)));
        this.tintAura(this.rampColorAt(ramp, rampObj.t));
    }

    tintAura(col) {
        this.auraCol = col;
        const a = this.aura;
        if (this.sign) this.sign.setTint(col);
        if (!a) return;
        a.rays.setTint(lighten(col, 0.60));
        a.column.setTint(lighten(col, 0.40));
        a.halo.img.setTint(lighten(col, 0.15));
        a.arcs.img.setTint(col);
        a.wisps.forEach(w => w.img.setTint(lighten(col, 0.55)));
    }

    /** A short brightening of the aura - on every blessing phrase and bolt. */
    pulseHoly(strength) {
        this.auraState.pulse = Math.max(this.auraState.pulse, strength);
    }

    updateAura(dt) {
        const a = this.aura;
        if (!a) return;
        const st = this.auraState;
        st.pulse *= Math.exp(-dt * 4);
        st.spike *= Math.exp(-dt * 6);

        const f = st.fadeIn;
        a.rays.setAlpha(Math.min(1, f * st.rays * (1 + st.pulse * 0.8)));
        a.column.setAlpha(Math.min(1, f * st.column * (1 + st.pulse * 0.6)));

        a.halo.img.rotation += st.haloSpin * dt;
        a.halo.img.setAlpha(Math.min(1, f * st.halo * (0.85 + st.pulse * 0.3)));

        // the arcs across the deck flicker: a new alpha + a small rotation every ~60 ms
        this.arcFlickerAcc += dt;
        if (this.arcFlickerAcc >= 0.06) {
            this.arcFlickerAcc = 0;
            const lvl = Math.min(1, f * st.arcs + st.spike);
            a.arcs.img.setAlpha(lvl * (0.35 + Math.random() * 0.65));
            a.arcs.img.rotation = Math.random() * Math.PI * 2;
        }

        // the wind circles an ellipse around the deck; smaller at the back, and behind the platform
        const baseY = this.heroFeetY - 20;
        a.wisps.forEach(w => {
            w.phase += st.wispSpeed * dt;
            const s = Math.sin(w.phase);
            const near = (s + 1) / 2;
            const rx = this.orbitRX * w.band, ry = this.orbitRY * w.band;
            w.img.x = this.cx + Math.cos(w.phase) * rx;
            w.img.y = baseY + s * ry - w.lift;
            w.img.setScale(w.base * (0.6 + near * 0.55));
            w.img.setRotation(Math.atan2(Math.cos(w.phase) * ry, -Math.sin(w.phase) * rx));
            w.img.setAlpha(f * st.wispAlpha * (0.3 + near * 0.7));
            w.img.setDepth(s < 0 ? 5 : 8);
        });
    }

    clearAura() {
        if (this.chargeTweens) { this.chargeTweens.forEach(t => t.stop()); this.chargeTweens = null; }
        if (this.rampTween) { this.rampTween.stop(); this.rampTween = null; }
        this.auraObjs.forEach(o => o.destroy());
        this.auraObjs = [];
        this.aura = null;
    }

    // ═══════════════════════════════════════════════════════
    //  blesky
    // ═══════════════════════════════════════════════════════

    /**
     * Small bolts on the thunder in amb_thunder_soft - every rarity. Each strike has
     * a sound of its own: the same as the strong bolt, but damped and quieter (bolt_soft).
     */
    scheduleSmallStrikes(B) {
        THUNDER_CLAPS_S.forEach(t => {
            if (t < B - 0.2) this.smallStrikeAt(t);
        });
    }

    /** A small bolt at time t: sound 40 ms early (the blast has an attack), then the visuals. */
    smallStrikeAt(t) {
        this.at(t - 0.04, () => this.playSfx('bolt_soft', {
            volume: SMALL_BOLT_VOL, detune: Phaser.Math.Between(-150, 50),
        }));
        this.at(t, () => this.strikeSmall());
    }

    /** A bolt as a few frames: bright -> another variant, damped -> bright -> fades out. */
    flickerBolt(bolt, variants, peak, fadeMs) {
        const alt = variants.filter(k => k !== bolt.texture.key);
        bolt.setAlpha(peak);
        this.timers.push(this.time.delayedCall(45, () => {
            if (!bolt.active) return;
            bolt.setTexture(Phaser.Utils.Array.GetRandom(alt)).setAlpha(peak * 0.55);
        }));
        this.timers.push(this.time.delayedCall(90, () => {
            if (!bolt.active) return;
            bolt.setAlpha(peak * 0.9);
            this.tweens.add({ targets: bolt, alpha: 0, duration: fadeMs, ease: 'Quad.easeIn',
                              onComplete: () => bolt.destroy() });
        }));
    }

    strikeSmall() {
        const col = lighten(this.auraCol, 0.35);
        const x  = this.cx + Phaser.Math.FloatBetween(-1, 1) * this.orbitRX * 0.85;
        const yb = this.heroFeetY + Phaser.Math.FloatBetween(-0.4, 0.4) * this.orbitRY;

        const bolt = this.add.image(x, yb, Phaser.Utils.Array.GetRandom(SMALL_BOLTS))
            .setOrigin(0.5, 1).setBlendMode(this.ADD).setTint(col).setDepth(7);
        bolt.setScale((yb + 20) / bolt.height).setFlipX(Math.random() < 0.5);
        this.auraObjs.push(bolt);
        this.flickerBolt(bolt, SMALL_BOLTS, 0.85, 180);

        const hit = this.add.image(x, yb, 'fx_soft').setTint(col).setBlendMode(this.ADD)
            .setScale(0.6, 0.25).setAlpha(0.6).setDepth(7);
        this.auraObjs.push(hit);
        this.tweens.add({ targets: hit, alpha: 0, scaleX: 0.9, duration: 300, onComplete: () => hit.destroy() });

        this.auraState.spike = Math.min(1, this.auraState.spike + 0.35);
        this.pulseHoly(0.3);
    }

    /** A strong bolt into the middle of the platform - legendary+. */
    strikeBig(i) {
        const col = lighten(this.auraCol, 0.20);
        const yb = this.heroFeetY + 8;

        const bolt = this.add.image(this.cx + Phaser.Math.FloatBetween(-14, 14), yb, BIG_BOLTS[i % BIG_BOLTS.length])
            .setOrigin(0.5, 1).setBlendMode(this.ADD).setTint(col).setDepth(8);
        bolt.setScale((yb + 40) / bolt.height).setFlipX(Math.random() < 0.5);
        this.auraObjs.push(bolt);
        this.flickerBolt(bolt, BIG_BOLTS, 1.0, 260);

        // a full-screen flash in the rarity's colour (not white - white belongs to the burst)
        const flash = this.add.rectangle(0, 0, 1280, 720, col, 0.22)
            .setOrigin(0).setBlendMode(this.ADD).setDepth(11);
        this.auraObjs.push(flash);
        this.tweens.add({ targets: flash, fillAlpha: 0, duration: 220, onComplete: () => flash.destroy() });
        this.cameras.main.shake(160, 0.004);

        // a shock ripple across the deck from the point of impact
        const ring = this.deckLayer('shockwave', this.orbitRX * 0.4, 7);
        ring.img.setTint(col).setAlpha(0.8);
        this.auraObjs.push(ring.cont);
        this.tweens.add({
            targets: ring.img, scale: ring.base * 3.2, alpha: 0, duration: 520, ease: 'Cubic.easeOut',
            onComplete: () => ring.cont.destroy(),
        });

        this.auraState.spike = 1;
        this.pulseHoly(0.8);
    }

    // ═══════════════════════════════════════════════════════
    //  ACT 3 - the burst
    // ═══════════════════════════════════════════════════════

    playBurst(cfg) {
        const ADD = this.ADD;
        const burstY = this.heroFeetY - 70;

        // sound: the bed pulls down, the boom hits
        this.stopBed();
        this.playSfx('impact_boom', { volume: IMPACT_BOOM_VOL });

        // the aura fades out quickly and is cleared
        if (this.chargeTweens) { this.chargeTweens.forEach(t => t.stop()); this.chargeTweens = null; }
        if (this.rampTween) { this.rampTween.stop(); this.rampTween = null; }
        this.tweens.add({ targets: this.auraState, rays: 0, column: 0, halo: 0, arcs: 0, wispAlpha: 0,
                          duration: 380, ease: 'Quad.easeOut' });
        this.at(this.burstAtS + 0.45, () => this.clearAura());   // at() takes summon time

        this.tweens.add({ targets: this.dim, fillAlpha: 0.28, duration: 260, ease: 'Quad.easeOut' });
        this.cameras.main.flash(200, 255, 255, 255);
        if (cfg.shake) this.cameras.main.shake(260, cfg.shake);
        if (this.sign) this.sign.setTint(cfg.fx);

        // the holy star-shaped burst
        const core = this.add.image(this.cx, burstY, 'fx_glow')
            .setTint(0xffffff).setBlendMode(ADD).setScale(0.3).setAlpha(1);
        const star = this.add.image(this.cx, burstY, 'holy_burst')
            .setTint(lighten(cfg.fx, 0.30)).setBlendMode(ADD).setScale(0.12).setAlpha(1);
        this.fxFront.add([core, star]);
        this.tweens.add({ targets: core, scale: 2.2, alpha: 0, duration: 520, ease: 'Cubic.easeOut',
                          onComplete: () => core.destroy() });
        this.tweens.add({ targets: star, scale: 0.75 + cfg.shocks * 0.1, alpha: 0, angle: 18,
                          duration: 820, ease: 'Cubic.easeOut', onComplete: () => star.destroy() });

        // shock waves across the deck - how many depends on the rarity
        for (let i = 0; i < cfg.shocks; i++) {
            const ring = this.deckLayer('shockwave', this.orbitRX * 0.4, 7);
            ring.img.setTint(lighten(cfg.fx, 0.25)).setAlpha(0.9);
            this.fxObjs.push(ring.cont);
            this.tweens.add({
                targets: ring.img, scale: ring.base * 5.5, alpha: 0,
                duration: 1000, delay: i * 150, ease: 'Cubic.easeOut',
                onComplete: () => ring.cont.destroy(),
            });
        }

        // the afterglow on the deck
        const after = this.add.image(this.cx, this.heroFeetY, 'fx_soft')
            .setTint(cfg.fx).setBlendMode(ADD).setScale(1.6, 0.55).setAlpha(0.8);
        this.fxBack.add(after);
        this.tweens.add({ targets: after, alpha: 0.2, scaleX: 2.1, duration: 1400, ease: 'Quad.easeOut' });
        this.afterGlow = after;
    }

    // ═══════════════════════════════════════════════════════
    //  ACT 4 - the hero appears
    // ═══════════════════════════════════════════════════════

    revealHero(cfg) {
        const ADD = this.ADD;

        // the final sound - plays on a skip too (revealHero is called from both paths)
        this.playSfx('impact_electric', { volume: IMPACT_ELECTRIC_VOL });

        // a pillar of light shoots out of the deck and the hero materialises in it
        const pillar = this.add.image(this.cx, this.heroFeetY + 14, 'hero_pillar')
            .setOrigin(0.5, 1).setTint(lighten(cfg.fx, 0.35)).setBlendMode(ADD).setDepth(8);
        const sx = 230 / pillar.width, sy = (this.heroFeetY + 14) / pillar.height;
        pillar.setScale(sx, sy * 0.05).setAlpha(1);
        this.fxObjs.push(pillar);
        this.tweens.add({ targets: pillar, scaleY: sy, duration: 200, ease: 'Cubic.easeOut' });
        this.tweens.add({ targets: pillar, alpha: 0, scaleX: sx * 0.4, delay: 300, duration: 800,
                          ease: 'Quad.easeIn', onComplete: () => pillar.destroy() });

        const hero = this.add.image(this.signCenterX, this.signCenterY, 'hero').setOrigin(0.5, 1);
        if (hero.width === FRONT_W && hero.height === FRONT_H) {
            hero.setOrigin(0.5, FRONT_FEET);
            hero.setScale(FRONT_HEIGHT_PX / (hero.height * (FRONT_FEET - FRONT_HEAD)));
        } else {
            hero.setScale(HERO_HEIGHT_PX / hero.height);
        }
        this.heroLayer.add(hero);
        this.hero = hero;

        hero.setTintFill(0xffffff);
        hero.setAlpha(0);
        hero.y += 26;
        hero.setScale(hero.scale * 0.94);
        this.tweens.add({
            targets: hero, alpha: 1, y: '-=26',
            scaleX: hero.scaleX / 0.94, scaleY: hero.scaleY / 0.94,
            duration: 580, ease: 'Back.easeOut',
        });
        // the white fill disappears only once the pillar starts to fade
        this.timers.push(this.time.delayedCall(450, () => {
            if (this.hero && this.hero.active) this.hero.clearTint();
        }));

        const aura = this.add.image(this.cx, this.heroFeetY - 130, 'fx_soft')
            .setTint(cfg.fx).setBlendMode(ADD).setScale(0.9).setAlpha(0);
        this.fxBack.add(aura);
        this.tweens.add({ targets: aura, alpha: 0.35, duration: 600 });
        this.tweens.add({ targets: aura, scale: 1.05, duration: 2000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.heroAura = aura;
    }

    // ═══════════════════════════════════════════════════════
    //  AKT 5 — karta se statistikami
    // ═══════════════════════════════════════════════════════

    showCard(rarity) {
        // PLACEBO - the card's UI sound, to be replaced (plays on a skip too)
        this.playSfx('ui_card_blip', { volume: 0.5 });
        // The card is the game's own (SummonResultScene), not this scene's.
        // buildCard() and drawStar() stay in the file and are never called.
        // The 420 ms is the tween that used to carry the card in, kept so the
        // handover lands where it always did.
        this.events.emit('ritual-complete', rarity);
        this.time.delayedCall(420, () => this.finish());
    }

    buildCard(rarity, cfg) {
        const w = 320, h = 250;
        const c = this.add.container(this.cx + 330, 330);
        const hex = '#' + cfg.color.toString(16).padStart(6, '0');

        const g = this.add.graphics();
        g.fillStyle(0x0a1830, 0.95);
        g.fillRoundedRect(-w / 2, -h / 2, w, h, 12);
        g.lineStyle(2, cfg.color, 1);
        g.strokeRoundedRect(-w / 2, -h / 2, w, h, 12);
        c.add(g);

        const el = ELEMENTS[1];

        const dot = this.add.graphics();
        dot.fillStyle(el.color, 1);
        dot.fillCircle(-w / 2 + 36, -h / 2 + 44, 14);
        dot.fillStyle(0x081420, 1);
        dot.fillCircle(-w / 2 + 36, -h / 2 + 44, 6);
        c.add(dot);

        c.add(this.add.text(-w / 2 + 60, -h / 2 + 30, 'Lv.1  AQUA', {
            fontFamily: 'Georgia, serif', fontSize: '23px', color: hex,
        }));
        c.add(this.add.text(-w / 2 + 26, -h / 2 + 74, cfg.label, {
            fontFamily: 'Georgia, serif', fontSize: '12px', color: hex,
        }));

        const stars = RARITIES.indexOf(rarity) + 1;
        const sg = this.add.graphics();
        for (let i = 0; i < 5; i++) {
            sg.fillStyle(i < stars ? GOLD : 0x223046, 1);
            this.drawStar(sg, -w / 2 + 36 + i * 28, -h / 2 + 114, 9, 4);
        }
        c.add(sg);

        [['HP', 671], ['ATK', 66], ['DEF', 35], ['SPD', 113]].forEach((kv, i) => {
            const col = i % 2, row = Math.floor(i / 2);
            const x = -w / 2 + 26 + col * 148;
            const y = -h / 2 + 148 + row * 30;
            c.add(this.add.text(x, y, kv[0], {
                fontFamily: 'Georgia, serif', fontSize: '14px', color: TXT2,
            }));
            c.add(this.add.text(x + 116, y, String(kv[1]), {
                fontFamily: 'Georgia, serif', fontSize: '16px', color: TXT,
            }).setOrigin(1, 0));
        });

        c.add(this.add.text(0, h / 2 - 26, 'ELEMENT  ' + el.name, {
            fontFamily: 'Georgia, serif', fontSize: '12px',
            color: '#' + el.color.toString(16).padStart(6, '0'),
        }).setOrigin(0.5));

        return c;
    }

    drawStar(g, cx, cy, outer, inner) {
        const pts = [];
        for (let i = 0; i < 10; i++) {
            const r = i % 2 === 0 ? outer : inner;
            const a = Phaser.Math.DegToRad(-90 + i * 36);
            pts.push(new Phaser.Geom.Point(cx + r * Math.cos(a), cy + r * Math.sin(a)));
        }
        g.fillPoints(pts, true);
    }

    // ═══════════════════════════════════════════════════════
    //  control
    // ═══════════════════════════════════════════════════════

    runSummon(rarity) {
        if (this.busy) return;
        this.busy = true;
        this.skipUsed = false;
        this.currentRarity = rarity;
        this.setUIEnabled(false);
        this.resetStage();
        this.skipZone.setInteractive();

        this.startTimeline(rarity, 0);
    }

    /**
     * Builds the whole summon (sound and visuals) from time `fromS`. Normally from 0;
     * a skip rebuilds it from just before the last big bolt.
     */
    startTimeline(rarity, fromS) {
        const cfg = SUMMON_FX[rarity];
        const B = CHARGE_START_S + cfg.charge / 1000;   // the burst's time from the click
        this.burstAtS = B;
        this.t0 = fromS;
        this.gen++;
        this.timelineStartMs = this.time.now;

        // a skip jumps to just before the last big bolt; with no big bolts, just before the burst
        const bolts = this.strongBoltTimes(rarity, B);
        this.skipTargetS = bolts.length ? bolts[bolts.length - 1].t - SKIP_BEFORE_BOLT_S : B - SKIP_BEFORE_BURST_S;

        if (fromS === 0) this.playScroll();
        this.startAura(rarity, cfg, B);
        this.startSummonAudio(rarity, B);
        this.scheduleSmallStrikes(B);
        // skip on rarities with no big bolts: keep the jump from landing straight in the burst
        if (fromS > 0 && !bolts.length) {
            SKIP_MINI_BOLTS_S.forEach(dt => this.smallStrikeAt(fromS + dt));
        }

        this.at(B, () => this.playBurst(cfg));
        this.at(B + REVEAL_DELAY_MS / 1000, () => this.revealHero(cfg));
        this.at(B + (REVEAL_DELAY_MS + CARD_DELAY_MS) / 1000, () => this.showCard(rarity));
    }

    clearFx() {
        this.fxObjs.forEach(o => o.destroy());
        this.fxObjs = [];
        this.fxFront.removeAll(true);
        this.fxBack.removeAll(true);
        this.afterGlow = this.heroAura = null;
    }

    resetStage() {
        // cut the tail of the previous summon off gently
        this.stopSummonAudio(150);
        this.timers.forEach(t => t.remove());
        this.timers = [];

        if (this.sign) {
            this.tweens.killTweensOf(this.sign);
            this.sign.setTint(this.signIdleColor).setAlpha(0.85);
            this.signPulse = this.tweens.add({
                targets: this.sign, alpha: 0.95,
                duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
            });
            this.signPulse.pause();
        }
        this.clearAura();
        this.clearFx();
        this.cardLayer.removeAll(true);
        this.heroLayer.removeAll(true);
        this.hero = null;
    }

    /**
     * A click during the animation does NOT jump to the end - it winds the summon to just
     * before the last big bolt (sound included), so the player always sees the climax.
     * Only once; if the timeline is already past that point, the click does nothing.
     */
    skipToResult() {
        if (!this.busy || this.skipUsed) return;
        if (this.nowS() >= this.skipTargetS - 0.05) return;
        this.skipUsed = true;

        this.stopSummonAudio(60);
        this.timers.forEach(t => t.remove());
        this.timers = [];
        if (this.scrollFloat) { this.scrollFloat.stop(); this.scrollFloat = null; }
        this.clearAura();
        this.clearFx();
        // without this the screen stays white when the skip lands in a flash
        this.cameras.main.resetFX();

        this.startTimeline(this.currentRarity, this.skipTargetS);
    }

    finish() {
        this.busy = false;
        if (this.signPulse) this.signPulse.resume();
        if (this.idleGlow) {
            this.tweens.killTweensOf(this.idleGlow);
            this.idleGlow.setAlpha(0.22);
            this.tweens.add({ targets: this.idleGlow, alpha: 0.30, duration: 2200,
                              yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        }
        this.skipZone.disableInteractive();
        this.setUIEnabled(true);
        this.pickScroll(this.scrollType);
    }

    update(time, delta) {
        this.updateAura(delta / 1000);
    }
}
