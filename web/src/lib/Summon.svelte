<script lang="ts">
  import AlertBadge from "./ui/AlertBadge.svelte";
  // Summon Platform (the summon platform design + the result-reveal card).
  // Basic scroll = gold theme (classic scroll / free roll rates), Premium scroll = green
  // theme (better rates, its own scroll pool). ×10 fires a batch pull; results are shown
  // one-by-one via the SAME reveal card (OK advances to the next) — a richer stepping/
  // carousel UI is a follow-up per the developer.
  import { lockHint } from "./ui/lockHint";
  import { uiPicture } from "./sheetFormat";
  import { summonLock, summonX10Lock } from "./summon/summonLocks";
  import { play as playAudio, summonCue, duckMusic } from "./audio";
  import { onDestroy, onMount } from "svelte";
  import ResourceChips from "./ResourceChips.svelte";
  import SummonRitualHost from "./summon/SummonRitualHost.svelte";
  import SummonResultScene from "./SummonResultScene.svelte";
  import PcSummonResult from "./summon/PcSummonResult.svelte";
  import NineSliceFrame from "./NineSliceFrame.svelte";
  import { tutTarget } from "./tutorial/targets";
  import { itemInfoTrigger } from "./itemInfo";
  import { isBaked, bakedPlatformUrl } from "./bakedArt";
  import { frontOf, characterOf } from "./heroArt";
  import type { AccountView, SummonResultView, Rarity } from "./api";
  import { gridAvatarSpec } from "./summon/gridAvatars";
  import { heroAvatarUrl } from "./ui/heroAvatar";
  import { tilePortraitUrl } from "./bakedArt";
  import { PC_WINDOW_INSETS } from "./pcLayout";
  import { pcWindowBox } from "./ui/pcKit";
  import PcCorners from "./ui/PcCorners.svelte";
  import { stageBox } from "./landscapeStage";
  import { pityView, pityBarTop } from "./summon/pityBar";
  import { DEFAULT_CONFIG } from "../../../src/game/config";

  let {
    account,
    lastPull,
    lastBatch,
    busy = false,
    onSummon,
    onSummonX10,
    onClose,
    pc = false,
    recent = [],
  }: {
    account: AccountView;
    lastPull: SummonResultView | null;
    lastBatch: { batchId: string; pulls: SummonResultView[] } | null;
    busy?: boolean;
    onSummon: (free: boolean, premium: boolean) => void;
    onSummonX10: (premium: boolean) => void;
    onClose?: () => void;
    /**
     * The PC layout (pcLayout.ts): the screen is a window beside the PC HUD,
     * the live village blurred behind it, and the ritual plays inside the
     * window. The scrolls, the buttons, the ritual and its sounds are the same.
     */
    pc?: boolean;
    /** This session's pulls, newest first (App keeps them; the server keeps no list). */
    recent?: SummonResultView[];
  } = $props();

  /**
   * "Last summons" as the player has SEEN them: a pull lands from the server
   * while its ritual is still playing, and the list must not tell who came
   * before the platform does. It takes the new list once the ritual is over.
   */
  // svelte-ignore state_referenced_locally
  let recentSeen = $state<SummonResultView[]>(recent);
  /** The window's box on the PC layout, as a CSS inset (PC_WINDOW_INSETS). */
  const PC_INSET = `${PC_WINDOW_INSETS.top}px ${PC_WINDOW_INSETS.right}px ${PC_WINDOW_INSETS.bottom}px ${PC_WINDOW_INSETS.left}px`;
  /** The window itself: the box every full PC window stands in, and its scale for the chrome. */
  let pcBox = $state(pcWindowBox(stageBox().width, stageBox().height));
  const pcStyle = $derived.by(() => {
    const b = stageBox();
    return `inset: ${pcBox.top}px ${b.width - pcBox.left - pcBox.w}px ${b.height - pcBox.top - pcBox.h}px ${pcBox.left}px; --u: ${pcBox.scale};`;
  });
  const RECENT_SHOWN = 10;
  const recentShown = $derived(recentSeen.slice(0, RECENT_SHOWN).map((p) => {
    const element = account.heroes.find((h) => h.instanceId === p.instanceId)?.element ?? null;
    const spec = gridAvatarSpec({ heroId: p.heroId, element });
    return { ...p, url: (spec && heroAvatarUrl(spec)) || tilePortraitUrl(p.heroId) };
  }));

  let sel = $state<"basic" | "premium">("basic");
  let revealed = $state(false);

  // Card frame sources, canvas-9-sliced by NineSliceFrame.svelte instead of
  // CSS border-image — see that component's own header comment for why
  // (border-image rendered a visible corner seam + a "broken/interrupted"
  // edge look on this exact asset family, confirmed across several rounds
  // in the developer's own real browser despite every source PNG pixel-
  // probing clean).
  const basicFrameSrc = $derived(
    sel === "basic"
      ? "/ui/equipment_v3/frames/frame_slot_active.png?v=5"
      : "/ui/equipment_v3/frames/frame_slot.png?v=5",
  );
  const premiumFrameSrc = $derived(
    sel === "premium"
      ? "/ui/equipment_v3/frames/frame_slot_green_active.png?v=5"
      : "/ui/equipment_v3/frames/frame_slot_green.png?v=5",
  );
  // Summon/×10 buttons — same NineSliceFrame treatment as the cards above.
  // These were the one place in this screen still on CSS border-image (a
  // deliberate exception noted in an earlier pass, since they'd never been
  // reported broken) — the developer has now explicitly flagged the same
  // incomplete-border look on these too, so they get the same fix.
  // A REAL, separate defect was found here too (not just the rendering
  // mechanism): the exact "gray shadow ring" corner artifact documented in
  // NineSliceFrame's own earlier fix history was found and fixed on
  // frame_slot*.png (the cards/home button) but was NEVER applied to the
  // frame_button*.png family these buttons use — confirmed by reading the
  // pixel data straight out of the LIVE running canvas (not just the source
  // file): ~480 opaque, non-fill, non-highlight pixels sat in each of the 4
  // corners of all 4 frame_button variants, muddying the transition from the
  // highlight line into the flat fill. Fixed the same way (flatten every
  // opaque, non-fill, non-highlight pixel in the 26px corner box to the flat
  // fill colour) directly on the 4 source PNGs, cache-bust bumped (?v=2).
  const primaryBtnFrameSrc = $derived(
    sel === "premium"
      ? "/ui/equipment_v3/frames/frame_button_green_active.png?v=3"
      : "/ui/equipment_v3/frames/frame_button_active.png?v=3",
  );
  /** The PC buttons name their price in words, with no picture of the scroll (the developer, 2026-10-31). */
  const scrollWord = $derived(sel === "premium" ? "Premium" : "Basic");
  /** The odds of the scroll in hand, rarest first: the server's own table. */
  const rateRows = $derived.by(() => {
    const t = sel === "premium" ? DEFAULT_CONFIG.summon.premiumRates : DEFAULT_CONFIG.summon.rates;
    return (["mythical", "legendary", "epic", "rare", "common"] as const).map((r) => ({ r, pct: t[r] }));
  });
  /** The free roll's wait, the server's own, in hours. */
  const FREE_ROLL_HOURS = Math.round(DEFAULT_CONFIG.summon.freeRollCooldownMs / 3_600_000);
  const secondaryBtnFrameSrc = $derived(
    sel === "premium"
      ? "/ui/equipment_v3/frames/frame_button_green.png?v=3"
      : "/ui/equipment_v3/frames/frame_button.png?v=3",
  );

  // ---------------------------------------------------------------- ritual
  //  The summon animation is a Phaser scene (SummonScene.svelte) — and it is
  //  now mounted PERMANENTLY, for as long as this whole screen is open, not
  //  just while a pull is in flight. The developer's own ask: the platform
  //  (gently levitating) should be the screen's own standing centrepiece —
  //  visible before the player has even picked a scroll — so tapping Summon
  //  starts the scroll-opening on an ALREADY-BOOTED scene instead of paying
  //  for a fresh mount first. `pullRequest` (bump `.seq`) is the message that
  //  arms a real pull on that already-standing platform; `resetSeq` (bump it)
  //  is the message that clears the hero and settles back to idle once the
  //  reveal is dismissed. `animActive` keeps its old, narrower meaning — is
  //  the ritual's own effects sequence currently playing — used to disable
  //  the Summon buttons underneath and to gate the platform's own rarity/
  //  hero-art props below.
  let pullRequest = $state<{ seq: number; scrollType: "basic" | "premium" } | null>(null);
  let resetSeq = $state(0);
  let animActive = $state(false);
  let animRarity = $state<Rarity | null>(null);
  let animHeroArt = $state<string | null>(null);
  /** A result that landed while the ritual was still playing. */
  let pendingSingle = $state<SummonResultView | null>(null);
  let pendingBatch = $state<SummonResultView[] | null>(null);
  /**
   * Which pull the art being painted is for. A plain number, NOT compared
   * through `pendingBatch`/`pendingSingle`: those are $state, so what is read
   * back is Svelte's proxy, never the array that went in - `pendingBatch !==
   * pulls` was always true and the ×10 ritual never started (2026-10-02,
   * caught as `state_proxy_equality_mismatch`). Every new pull and every
   * ritual end moves it on, so a late paint for an old pull does nothing.
   */
  let ritualTicket = 0;
  /** ×10 landing: all ten at once, not ten windows. */
  let grid = $state<SummonResultView[] | null>(null);

  // Seeded from whatever is ALREADY on the props at mount, NOT null. `lastPull`
  // / `lastBatch` live in App.svelte and survive this screen closing, so a null
  // seed made the first $effect run treat a long-finished pull as brand new and
  // pop the reveal card every single time the platform was opened.
  let lastSeen = $state<string | null>(lastPull?.summonId ?? null);
  let lastSeenBatch = $state<string | null>(lastBatch?.batchId ?? null);

  const RARITY_ORDER: Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];

  /** The batch's best pull — it sets the ritual's intensity AND is highlighted. */
  /**
   * The picture the ritual stands on the platform.
   *
   * A hero with baked pictures (bakedArt.ts) - every base with a head avatar
   * and every variant - stands there as its BAKED platform file: its full body
   * in its own colours with the glow Heroes draws round it, painted once by
   * tools/bake_variants. Never its base's plain front: a missing file is an
   * error in the console and no picture. Anyone else keeps their own front, or
   * the old full-body PNG.
   */
  const platformArtOf = (heroId: string): string | null =>
    isBaked(heroId) ? bakedPlatformUrl(heroId) : frontOf(heroId) ?? characterOf(heroId);
  /** Load the pull's picture ahead of the ritual; resolves once it is in (or failed, logged). */
  const warmPlatformArt = (heroId: string) => new Promise<void>((done) => {
    const url = platformArtOf(heroId);
    if (!url) { done(); return; }
    const img = new Image();
    img.onload = () => done();
    img.onerror = () => { console.error(`Summon: ${url} did not load`); done(); };
    img.src = url;
  });

  // ── MUSIC UNDER THE PLATFORM ────────────────────────────────────────────
  //
  // The village track keeps playing on this screen (App.svelte drives music by
  // `phase`, and opening a window does not change it), so the ritual's own
  // sounds compete with it. It is DUCKED rather than stopped: stopping and
  // restarting a 115 s loop would restart it from the top every visit.
  //
  // Every number is here, not spread through the markup.
  const MUSIC_ON_SCREEN = 0.7;    // standing on the platform
  const MUSIC_IN_RITUAL = 0.0;    // the ritual owns the room
  const MUSIC_OFF_SCREEN = 1.0;   // back to whatever the player set
  const FADE_SCREEN_MS = 400;
  const FADE_RITUAL_MS = 250;

  // ONE effect, not two. It runs at mount with `animActive` false, which IS
  // the "entered the screen" case, so a separate mount effect would only be a
  // second thing setting the same number.
  //
  // `animActive` is true from the click until the ritual reports finished -
  // including when the player skips, and including a x10, which plays a single
  // ritual at the best pull's rarity. So this covers all three transitions.
  $effect(() => {
    duckMusic(animActive ? MUSIC_IN_RITUAL : MUSIC_ON_SCREEN,
              animActive ? FADE_RITUAL_MS : FADE_SCREEN_MS);
  });

  // The restore has to be here TOO, not only in the effect above: leaving
  // mid-ritual destroys the component while the music is at zero, and nothing
  // is then left to hear `ritual-complete`.
  onDestroy(() => duckMusic(MUSIC_OFF_SCREEN, FADE_SCREEN_MS));

  function bestOf(pulls: SummonResultView[]): SummonResultView | null {
    let best: SummonResultView | null = null;
    for (const p of pulls) {
      if (!best || RARITY_ORDER.indexOf(p.rarity) > RARITY_ORDER.indexOf(best.rarity)) best = p;
    }
    return best;
  }

  // The rarity sound fires where the result is SHOWN, not where the request
  // returned: with the ritual animation on, those are seconds apart, and the
  // sound belongs to the reveal. `animRarity` below is the same value the
  // ritual's own intensity is driven by, so they cannot disagree.
  function showSingle() { grid = null; revealed = true; playAudio(summonCue(lastPull!.rarity)); }
  function showGrid(pulls: SummonResultView[]) {
    revealed = false;
    grid = pulls;
    // One sound for the batch, keyed on its best pull: ten in a row would be
    // noise, and the best is what the player is looking for anyway.
    const best = bestOf(pulls);
    if (best) playAudio(summonCue(best.rarity));
  }

  // a NEW single pull lands
  $effect(() => {
    if (lastPull && lastPull.summonId !== lastSeen) {
      lastSeen = lastPull.summonId;
      if (animActive) {
        const pull = lastPull;
        pendingSingle = pull;
        const ticket = ++ritualTicket;
        // The ritual starts on the rarity and takes the picture it is given at
        // that moment, so both wait for the variant's colours (a few ms).
        void warmPlatformArt(pull.heroId).then(() => {
          if (ticket !== ritualTicket) return; // skipped meanwhile
          animRarity = pull.rarity;
          animHeroArt = platformArtOf(pull.heroId);
        });
      } else { void warmPlatformArt(lastPull.heroId); showSingle(); }
    }
  });
  // a NEW ×10 batch lands
  $effect(() => {
    if (lastBatch && lastBatch.batchId !== lastSeenBatch) {
      lastSeenBatch = lastBatch.batchId;
      const pulls = [...lastBatch.pulls];
      if (animActive) {
        pendingBatch = pulls;
        const best = bestOf(pulls);
        const ticket = ++ritualTicket;
        void (best ? warmPlatformArt(best.heroId) : Promise.resolve()).then(() => {
          if (ticket !== ritualTicket) return; // skipped meanwhile
          animRarity = best?.rarity ?? "common";
          animHeroArt = best ? platformArtOf(best.heroId) : null;
        });
      } else { const best = bestOf(pulls); if (best) void warmPlatformArt(best.heroId); showGrid(pulls); }
    }
  });

  /**
   * THE PULL IS PAID FOR BEFORE THE RITUAL PLAYS, so the animation is never
   * allowed to be the thing that decides whether the player sees it.
   *
   * `onAnimDone` fires from the scene's own `ritual-complete`. A scene that
   * boots late, dies, or never reports (all three have happened here) left
   * `animActive` true for good: no result window, every summon button
   * disabled, ten scrolls gone. The timer below hands over anyway. It is a
   * net, not a schedule — the ritual is ~10s and beats it every time — and
   * `onAnimDone` is safe to run twice, the second call finding nothing pending.
   */
  const RITUAL_SAFETY_MS = 25_000;
  let ritualSafety: ReturnType<typeof setTimeout> | null = null;
  function armRitualSafety() {
    if (ritualSafety) clearTimeout(ritualSafety);
    ritualSafety = setTimeout(() => {
      if (!animActive) return;
      console.error("[summon] the ritual never reported finishing — showing the result anyway.");
      onAnimDone();
    }, RITUAL_SAFETY_MS);
  }
  onDestroy(() => { if (ritualSafety) clearTimeout(ritualSafety); });

  /** The ritual finished (or was skipped) — hand over to the result window. */
  function onAnimDone() {
    if (ritualSafety) { clearTimeout(ritualSafety); ritualSafety = null; }
    animActive = false;
    animRarity = null;
    animHeroArt = null;
    ritualTicket++;
    if (pendingBatch) { showGrid(pendingBatch); pendingBatch = null; }
    else if (pendingSingle) { showSingle(); pendingSingle = null; }
    // nothing pending yet = the player skipped before the server answered; the
    // $effects above will show the result the moment it arrives (animActive is
    // false again, so they take the direct branch).
  }

  // the pull currently on screen (single pulls only — a ×10 shows the grid)
  const activePull = $derived(lastPull);
  /** The player is done looking at this pull — clear the hero and settle
   *  the (still-standing) platform back to its idle, levitating state. */
  function dismiss() { revealed = false; resetSeq++; }
  function dismissGrid() { grid = null; resetSeq++; }

  // the freshly-summoned hero (for the stat card) — looked up in the roster by instance id
  const summoned = $derived(activePull ? account.heroes.find((h) => h.instanceId === activePull.instanceId) : undefined);

  /**
   * The SAME stat block the Nelychbo unit popup shows, in the same shape: two
   * columns, Level + Type sharing the top row, then Accuracy/Resistance under
   * them. "Type" is the CLASS, never the element — the medallion beside the
   * name already carries that. "Type" label mirrors the class name directly
   * (unlike the ATK-stat relabeling used on the Equipment screen).
   */
  const CLASS_LABEL: Record<string, string> = {
    mage: "Mage", hunter: "Hunter", warrior: "Warrior", cleric: "Cleric",
  };

  // The single-pull reveal is now a real Phaser scene (SummonResultScene) —
  // see its own header comment for why (the CSS border-image version, built
  // from the exact same frame_rect.png/frame_slot.png assets, rendered the
  // gold line far fainter than Phaser's own NineSlice does with the identical
  // file — a real cross-technique rendering difference, confirmed live side
  // by side). This just shapes real account/pull data into what that scene
  // needs; the summoned hero's own art is shown by the PERMANENTLY-MOUNTED
  // SummonScene platform behind it (see the ritual comment above) — no
  // separate DOM hero art here anymore.
  const heroForScene = $derived(
    activePull
      ? {
          name: activePull.name,
          rarity: activePull.rarity,
          element: summoned?.element ?? null,
          classLabel: summoned?.class ? CLASS_LABEL[summoned.class] ?? summoned.class : "—",
          level: summoned?.level ?? 1,
          stats: summoned?.stats ?? null,
          maxSpells: summoned?.maxSpells ?? 3,
          skillCount: summoned?.skills?.length ?? 1,
          skillIds: (summoned?.skills ?? []).map((s: { id?: string }) => s.id ?? ""),
        }
      : null,
  );
  const gridPullsForScene = $derived.by(() => {
    if (!grid) return [];
    const best = bestOf(grid);
    return grid.map((p) => ({
      summonId: p.summonId,
      heroId: p.heroId,
      name: p.name,
      rarity: p.rarity,
      // The pull names its hero instance, and the roster knows that hero's
      // element — enough for the result grid's element aura.
      element: account.heroes.find((h) => h.instanceId === p.instanceId)?.element ?? null,
      isBest: best != null && p.summonId === best.summonId,
    }));
  });

  // What SummonScene's own persistent platform should show, decoupled from
  // `animActive`: while the ritual is still playing (or hasn't been told the
  // result yet) it's whatever the ritual itself knows so far (`animRarity`/
  // `animHeroArt` — may still be null); once the pull has actually landed and
  // is on screen (`revealed`/`grid`), it's the REAL result, regardless of
  // whether the ritual naturally finished or was skipped — this is what lets
  // the platform's own hero-art loading (and the skip-then-late-arrival fix
  // in SummonScene.js's own loadHeroArt()) work correctly for every timing.
  const platformRarity = $derived<Rarity | null>(
    revealed && activePull ? activePull.rarity
    : grid && grid.length ? (bestOf(grid)?.rarity ?? null)
    : animRarity,
  );
  const platformHeroArt = $derived(
    revealed && activePull ? platformArtOf(activePull.heroId)
    : grid && grid.length ? platformArtOf(bestOf(grid)!.heroId)
    : animHeroArt,
  );

  const pity = $derived(pityView(account.pity, account.pityThreshold));
  /**
   * The pity bar's top: above the platform, measured each time the ritual's
   * host reports where the platform is (on every resize of the window), and
   * under the header until it has. Heights are read then, not bound - a size
   * binding needs a ResizeObserver, which jsdom has not.
   */
  let headEl: HTMLElement;
  let pityEl: HTMLElement;
  let pityTop = $state(0);
  let platformTop: number | null = null;
  function placePity() {
    pityTop = pityBarTop(platformTop, headEl?.offsetHeight ?? 0, pityEl?.offsetHeight ?? 0);
  }
  onMount(placePity);
  // What a pull really costs on the server (summon.ts): the free roll when it
  // is ready, else one scroll of the selected type; the x10 ten of them. Until
  // 2026-10-28 these showed 8,000 / 80,000 Gold and a premium price, the
  // design's prices, which no pull ever charged.
  const basicScrollSrc = "/summon/scroll-basic.png?v=2";
  const premiumScrollSrc = uiPicture("/summon/scroll-premium.png");
  const pullScrollSrc = $derived(sel === "basic" ? basicScrollSrc : premiumScrollSrc);
  const fmt = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const canBasic = $derived(!busy && !animActive && (account.freeRollReady || account.scrolls >= 1));
  const canPremium = $derived(!busy && !animActive && account.premiumScrolls >= 1);
  const canBasicX10 = $derived(!busy && !animActive && account.scrolls >= 10);
  const canPremiumX10 = $derived(!busy && !animActive && account.premiumScrolls >= 10);
  const canSummon = $derived(sel === "basic" ? canBasic : canPremium);
  // Too few scrolls is a LOCK (greyed, its reason on hover); a pull already
  // under way only disables the buttons for its moment.
  const summonLocked = $derived(summonLock(sel, account));
  const x10Locked = $derived(summonX10Lock(sel, account));
  const canX10 = $derived(sel === "basic" ? canBasicX10 : canPremiumX10);

  /** Arms a pull on the already-standing platform. The ritual always plays;
   *  the player skips it by clicking anywhere in the scene (SummonScene's own
   *  skip zone). A Settings switch that turned it off entirely was removed —
   *  one way to skip, and it is on the screen where the ritual is. */
  function startRitual() {
    revealed = false; grid = null;
    pendingSingle = null; pendingBatch = null;
    ritualTicket++;
    animRarity = null; animHeroArt = null;
    animActive = true;
    pullRequest = { seq: (pullRequest?.seq ?? 0) + 1, scrollType: sel };
    armRitualSafety();
  }
  function pull() {
    if (animActive || !canSummon) return;
    startRitual();
    if (sel === "basic") onSummon(account.freeRollReady, false);
    else onSummon(false, true);
  }
  $effect(() => {
    const list = recent;
    if (!animActive) recentSeen = list;
  });

  function pullX10() {
    if (animActive || !canX10) return;
    startRitual();
    onSummonX10(sel === "premium");
  }
</script>

{#if pc}
  <!-- The live village (World stays uncovered on the PC layout), blurred
       behind the window; the PC HUD is drawn above this layer. -->
  <div class="pcblur" aria-hidden="true"></div>
{/if}
<svelte:window onresize={() => { pcBox = pcWindowBox(stageBox().width, stageBox().height); }} />
<div class="swrap" class:pc class:pc-win-frame={pc} style="--c:{sel === 'basic' ? (pc ? '#eec778' : '#ffd982') : '#46e3a0'}; {pc ? pcStyle : ''}">
  {#if pc}
    <PcCorners />
  {:else}
    <img class="bg" src="/bg/village.jpg?v=6" alt="" aria-hidden="true" />
    <div class="scrim"></div>
  {/if}

  <header class="shead" bind:this={headEl}>
    <div class="title">Summon Platform</div>
    <div class="spacer"></div>
    <!-- The SAME currency readout every other window uses (Window.svelte's own
         .res chips): same frame, same /hud icons, same size and alignment —
         not a Summon-only variant. The PC HUD's top bar carries them there. -->
    {#if !pc}<ResourceChips {account} energy={false} />{/if}
    <button class="homebtn" title="Close" aria-label="Close" use:tutTarget={"screen-close"}
            onclick={() => onClose?.()}>
      {#if pc}
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2 2 14 14M14 2 2 14" stroke="currentColor" stroke-width="1.6" fill="none" /></svg>
      {:else}
        <NineSliceFrame src="/ui/equipment_v3/frames/frame_slot.png?v=5" slice={26} fillColor="#101D2F" />
        <img class="homebtnicon" src="/ui/equipment_v3/icons_ui/icon_home.png?v=2" alt="" />
      {/if}
    </button>
  </header>

  <!-- Above the platform (summon/pityBar.ts): the ritual's canvas is drawn
       over this window, so anywhere the platform stands the bar is hidden. -->
  <div class="pity" class:near={pity.near} bind:this={pityEl} style:top="{pityTop}px"
       role="group" aria-label="Pity">
    <span class="ptxt">{pity.text}</span>
    <div class="prow">
      <!-- no fill at 0: an empty fill would still draw its glow as a dot -->
      <div class="pbar">{#if pity.pct > 0}<div class="pfill" style:width="{pity.pct}%"></div>{/if}</div>
      <span class="pnum">{account.pity}<i>/</i>{account.pityThreshold}</span>
    </div>
  </div>

  <!-- "Owned: N" is plain text, no icon/emoji, per the developer's explicit
       ask — a separate line from `.cost` (the price) and `.freehint` (the
       free-roll callout, basic only), never merged into either. The scroll
       icon itself was also enlarged (92px -> 110px) so it fills more of the
       card — less bare dark frame-interior floating around a small icon. -->
  <button class="card basic" class:on={sel === "basic"} use:tutTarget={"summon-basic"}
          onclick={() => (sel = "basic")}>
    {#if !pc}<NineSliceFrame src={basicFrameSrc} slice={26} fillColor="#101D2F" />{/if}
    <div class="cardcontent">
      {#if sel === "basic" && !pc}<span class="badge">SELECTED</span>{/if}
      <img class="scroll" src={basicScrollSrc} alt="Basic Scroll"
           use:itemInfoTrigger={{ id: "scrolls", owner: "summon", amount: account.scrolls }} />
      <div class="ctext">
        <div class="cname">Basic Scroll</div>
        <!-- On the PC layout the buttons say the price; the gold line says which is selected. -->
        {#if !pc}<div class="cost"><img src={basicScrollSrc} alt="" /> 1 scroll <span class="per">/ pull</span></div>{/if}
        <div class="owned">{#if pc}Owned <b>{fmt(account.scrolls)}</b>{:else}Owned: {fmt(account.scrolls)}{/if}</div>
        {#if account.freeRollReady}<div class="freehint"><AlertBadge size={pc ? 15 : 12} label="A free summon is ready" style="vertical-align: -2px; margin-right: 5px;" />Free roll ready</div>{/if}
      </div>
    </div>
  </button>

  <button class="card premium" class:on={sel === "premium"}
          onclick={() => (sel = "premium")}>
    {#if !pc}<NineSliceFrame src={premiumFrameSrc} slice={26} fillColor="#101D2F" />{/if}
    <div class="cardcontent">
      {#if sel === "premium" && !pc}<span class="badge g">SELECTED</span>{/if}
      <img class="scroll" decoding="async" src={premiumScrollSrc} alt="Premium Scroll"
           use:itemInfoTrigger={{ id: "premiumScrolls", owner: "summon", amount: account.premiumScrolls }} />
      <div class="ctext">
        <div class="cname">Premium Scroll</div>
        {#if !pc}<div class="cost"><img decoding="async" src={premiumScrollSrc} alt="" /> 1 scroll <span class="per">/ pull</span></div>{/if}
        <div class="owned">{#if pc}Owned <b>{fmt(account.premiumScrolls)}</b>{:else}Owned: {fmt(account.premiumScrolls)}{/if}</div>
        {#if pc}<div class="freehint">Better rates, own pool</div>{/if}
      </div>
    </div>
  </button>

  <!-- SUMMON / SUMMON ×10 — the kit's own standard button (frame_button 9-
       slice, dark #101D2F fill baked into the asset itself, only the LINE
       carries colour) side by side, Summon on the left / ×10 on the right,
       per the developer's own explicit ask — replacing the old solid gold/
       green gradient pills, which were the one place in this game still
       using a filled pill instead of this frame. The basic/premium colour
       split is kept exactly (it just moved from the fill to the line): the
       PRIMARY action (Summon) uses the brighter "_active" line tint, ×10
       stays at the base tint — never a second outline/glow, only ever a
       recolour of the one line the frame already has. -->
  <div class="actions" class:premiumon={sel === "premium"}>
    <button class="pbtn primary" disabled={busy || animActive}
            use:lockHint={summonLocked}
            onclick={pull}>
      {#if !pc}<NineSliceFrame src={primaryBtnFrameSrc} slice={26} fillColor="#101D2F" />{/if}
      <span class="pbtncontent">
        {#if busy || animActive}
          <span class="plabel">SUMMONING…</span>
        {:else if pc}
          <span class="ptwo">
            <span class="plabel">SUMMON</span>
            <span class="psub">{sel === "basic" && account.freeRollReady ? "Free roll" : `1 ${scrollWord} Scroll`}</span>
          </span>
        {:else}
          <span class="plabel-group">
            <span class="plabel">SUMMON</span>
            {#if sel === "basic" && account.freeRollReady}
              <span class="pamt pfree">FREE</span>
            {:else}
              <img class="pcoin" decoding="async" src={pullScrollSrc} alt="" />
              <span class="pamt">1</span>
            {/if}
          </span>
        {/if}
      </span>
    </button>
    <!-- The tutorial's x10 is the BASIC one (the ten starter scrolls); with
         Premium selected it points at the Basic card first. -->
    <button class="pbtn secondary" disabled={busy || animActive}
            use:lockHint={x10Locked}
            use:tutTarget={{ id: "summon-x10", ready: sel === "basic" }}
            onclick={pullX10}>
      {#if !pc}<NineSliceFrame src={secondaryBtnFrameSrc} slice={26} fillColor="#101D2F" />{/if}
      <span class="pbtncontent">
        {#if pc}
          <span class="ptwo">
            <span class="plabel">SUMMON ×10</span>
            <span class="psub">10 {scrollWord} Scrolls</span>
          </span>
        {:else}
          <span class="plabel-group">
            <span class="plabel">SUMMON ×10</span>
            <img class="pcoin" decoding="async" src={pullScrollSrc} alt="" />
            <span class="pamt">10</span>
          </span>
        {/if}
      </span>
    </button>
  </div>

  {#if pc}
    <aside class="rates" aria-label="Rates">
      <div class="rtitle">Rates &middot; {scrollWord} Scroll</div>
      <div class="rrows">
        {#each rateRows as x (x.r)}
          <div class="rrow"><span class="rname {x.r}">{x.r}</span><span class="rbar"><i class={x.r} style:width="{Math.max(x.pct, 1.5)}%"></i></span><b>{x.pct}%</b></div>
        {/each}
      </div>
      <p class="rnote">One free roll every {FREE_ROLL_HOURS} hours. Pull {account.pityThreshold} since the last legendary is a legendary.</p>
    </aside>
    <aside class="recent" aria-label="Last summons">
      <div class="rtitle">Last summons</div>
      {#if recentShown.length}
        <div class="rlist">
          {#each recentShown as p (p.summonId)}
            <div class="lrow" title="{p.name} - {p.rarity}">
              <div class="rtile {p.rarity}">
                {#if p.url}<img src={p.url} alt="" />{:else}<b>{p.name.charAt(0)}</b>{/if}
              </div>
              <span class="lname">{p.name}</span>
              <span class="lrar {p.rarity}">{p.rarity}</span>
            </div>
          {/each}
        </div>
      {:else}
        <div class="rnone">Nothing summoned yet this session.</div>
      {/if}
    </aside>
  {/if}
</div>

<!-- The summon ritual (the developer's own prototype, ported) — mounted for as
     long as THIS SCREEN is open, not just during/after a pull (see the
     script's own comment on `pullRequest`/`resetSeq`): the platform stands
     there, gently levitating, from the moment the picker appears, so tapping
     Summon starts the scroll-opening on an already-booted scene instead of
     paying for a fresh mount first. `rarity`/`heroArtUrl` are decoupled from
     the ritual's own animActive timing (platformRarity/platformHeroArt)
     precisely so this still works whether the pull lands mid-animation or
     the player skips straight past it. No WebGL = no platform at all — the
     reveal window (SummonResultScene) has its own, separate no-WebGL
     fallback, so the flow still completes either way. -->
<SummonRitualHost
  {pullRequest}
  {resetSeq}
  rarity={platformRarity}
  heroArtUrl={platformHeroArt}
  playing={animActive}
  onDone={onAnimDone}
  inset={pc ? PC_INSET : null}
  onPlatformTop={(px) => { platformTop = px; placePity(); }}
/>

{#if revealed && activePull && heroForScene}
  <!-- Dim overlay: its own full-VIEWPORT element, never inside the scaled
       window — so it covers the whole screen at any aspect. -->
  <div class="revdim" role="presentation"></div>
  <div class="reveal" role="dialog" aria-label="Summon result">
    <!-- On the PC the kit's window (summon/PcSummonResult.svelte). Elsewhere a
         real Phaser scene - see SummonResultScene.js's own header comment. The
         summoned hero's OWN art is shown by the still-mounted platform
         above/behind this. -->
    {#if pc}
      <PcSummonResult mode="single" hero={heroForScene} onClose={dismiss} />
    {:else}
      <SummonResultScene mode="single" hero={heroForScene} onClose={dismiss} />
    {/if}
  </div>
{:else if grid}
  <!-- ×10 landing: ONE ritual, then all ten at once — cards stagger in and
       the best pull of the batch is highlighted (both handled inside the
       Phaser scene now). -->
  <div class="revdim" role="presentation"></div>
  <div class="reveal gridwrap" role="dialog" aria-label="Summon results">
    {#if pc}
      <PcSummonResult mode="grid" pulls={gridPullsForScene} onClose={dismissGrid} />
    {:else}
      <SummonResultScene mode="grid" pulls={gridPullsForScene} onClose={dismissGrid} />
    {/if}
  </div>
{/if}

<style>
  .swrap { position: fixed; inset: 0; z-index: 92; overflow: hidden; user-select: none; }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: brightness(0.32) saturate(0.85) blur(2px); }
  .scrim { position: absolute; inset: 0; background: radial-gradient(70% 55% at 50% 42%, rgba(120,150,255,0.12), rgba(4,3,6,0.78)); }

  .shead { position: absolute; left: 0; right: 0; top: 0; height: 58px; display: flex; align-items: center; gap: 10px; padding: 0 18px; background: linear-gradient(180deg, rgba(10,9,12,0.8), transparent); z-index: 5; }
  .title { font: 800 21px Cinzel, serif; color: #f6e6c2; letter-spacing: 0.5px; }
  .spacer { flex: 1; }
  /* Home button — the same construction as every other window: a frame_slot
     52x52 with icon_home centred at 32x32, click on the frame itself. The
     frame is drawn by NineSliceFrame (canvas 9-slice), not CSS border-image
     — see that component's own header comment for why. */
  .homebtn {
    position: relative; width: 52px; height: 52px; flex: 0 0 auto; padding: 0; cursor: var(--cursor-pointer);
    display: flex; align-items: center; justify-content: center;
    /* border-radius + overflow:hidden — a defensive clip on THIS element's
       own paint (its background, and any future child), matching
       FRAME_LINE_RADIUS (10px, equipment/shared.js's measured frame corner
       radius — 1:1 with CSS px at dpr 1). Verified via a live A/B (a
       magenta canary on the parent, before/after this rule) that this does
       NOT hide whatever sits BEHIND this element in the small, genuinely
       transparent wedge right at each corner — `overflow:hidden` only
       clips what THIS box itself paints, and its own background is already
       `none` there either way, so there's nothing for the clip to hide.
       That wedge is real and expected: the frame PNG's own corner tile is
       only ~94% opaque 2px in, full by ~6-7px (ring-scanned live around the
       whole perimeter — confirmed CORNER-ONLY, straight edges reach full
       opacity within 1-2px) — in normal play it reveals the ritual scene
       behind, not a bug. This rule stays as a cheap safety net (if a
       background is ever reintroduced on this element by mistake, it can't
       spill past this radius) — it is NOT what makes the corner correct. */
    border-radius: 10px; overflow: hidden;
    box-shadow: none; border: none; background: none;
  }
  .homebtnicon { position: relative; z-index: 1; width: 32px; height: 32px; object-fit: contain; }
  .homebtn:hover { filter: brightness(1.15); }

  /* The pity bar: the PC scroll cards' dark panel and thin gold line, the
     headings' Cinzel, a gold fill with a soft glow that pulses from
     PITY_NEAR pulls left. `top` comes from pityBarTop (above the platform). */
  .pity { position: absolute; left: 50%; transform: translateX(-50%); z-index: 5;
    width: 380px; box-sizing: border-box; padding: 8px 18px 10px;
    display: flex; flex-direction: column; align-items: center; gap: 6px; border-radius: 10px;
    border: 1px solid rgba(184, 135, 58, 0.6); background: linear-gradient(180deg, rgba(15, 33, 64, 0.9), rgba(4, 12, 28, 0.94)); }
  /* On the PC layout the bar stands between the scroll cards (left) and Last
     summons (right), with 12 px to spare: no box of its own, the words and the
     count on one line over a thin bar. */
  .pc .pity { width: 580px; max-width: calc(100% - 2 * (var(--side-in) + var(--side-w) + 12px)); padding: 0; gap: 8px; align-items: stretch;
    border: 0; border-radius: 0; background: none; }
  .pc .ptxt { font-size: 15px; letter-spacing: 0.06em; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; padding-right: 64px; }
  .pc .pnum { position: absolute; right: 0; top: 0; min-width: 0; font-size: 14px; line-height: 19px; }
  .pc .pbar { height: 6px; }
  .prow { align-self: stretch; display: flex; align-items: center; gap: 12px; }
  .ptxt { font: 700 14px Cinzel, serif; color: var(--gold-hi); letter-spacing: 0.04em; white-space: nowrap; }
  .pnum { flex: none; min-width: 4.2em; text-align: right; font: 800 13px Manrope, sans-serif; color: #f6e6c2;
    white-space: nowrap; font-variant-numeric: tabular-nums; }
  .pnum i { font-style: normal; color: #9a8456; margin: 0 2px; }
  .pbar { position: relative; flex: 1; height: 8px; border-radius: 99px; background: rgba(0, 0, 0, 0.6); box-shadow: inset 0 0 0 1px rgba(184, 135, 58, 0.35); }
  @media (max-width: 1365px) {
    .pc .ptxt { font-size: 13px; letter-spacing: 0.02em; }
    .pc .pnum { font-size: 13px; }
  }
  .pfill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: inherit; transition: width 0.4s ease;
    background: linear-gradient(90deg, #b9832c, #ffd98a 85%, #fff1c8); box-shadow: 0 0 8px rgba(255, 200, 100, 0.5); }
  .near .pfill { animation: pity-pulse 1.6s ease-in-out infinite; }
  @keyframes pity-pulse {
    0%, 100% { box-shadow: 0 0 6px rgba(255, 200, 100, 0.45); filter: brightness(1); }
    50% { box-shadow: 0 0 14px rgba(255, 214, 120, 0.95); filter: brightness(1.15); }
  }
  /* Reduced motion (the OS's, as everywhere here): no pulse, the glow stays up. */
  @media (prefers-reduced-motion: reduce) { .near .pfill { animation: none; box-shadow: 0 0 12px rgba(255, 214, 120, 0.85); } }

  /* Scroll cards use the kit's own frame_slot 9-slice art, but the frame
     itself is now drawn by NineSliceFrame (a real canvas 9-slice) instead of
     CSS border-image — see NineSliceFrame.svelte's own header comment for
     why: CSS border-image on this exact asset rendered a visible corner
     seam AND (per the developer's own real-browser screenshots, across
     several rounds) a "broken/interrupted" look along the stretched edges,
     neither of which ever showed up in a source-pixel probe (every file was
     independently confirmed clean) — pointing at the browser's own
     border-image renderer, not the asset. The colour distinction is kept
     exactly as before: the SELECTED state swaps to a variant of the SAME
     asset whose baked LINE is recoloured lighter (basicFrameSrc/
     premiumFrameSrc in the script, computed off `sel`).
       basic   -> frame_slot.png            / frame_slot_active.png       (gold)
       premium -> frame_slot_green.png      / frame_slot_green_active.png (green)
     `.card` itself is now just a positioning + padding wrapper (padding
     replaces the old `border:26px solid transparent` — same 26px inset,
     since box-sizing:border-box makes both reserve the identical content
     area) with NineSliceFrame as its first child (paints the whole box,
     frame band + centre fill, from the source image directly) and
     `.cardcontent` holding the actual flex-column content on top of it.
     The unselected/selected dim used to be `opacity` on `.card` ITSELF —
     that's wrong: CSS opacity applies to the WHOLE element including its
     children, so it dimmed the NineSliceFrame's own opaque #101D2F fill
     right along with the icon/text, letting the vivid summon-platform art
     behind the card visibly bleed straight through the frame band on the
     unselected card (confirmed live: `getComputedStyle(card).opacity` was
     genuinely "0.72", and a real screenshot showed the platform's colour
     showing through the border). The frame must always render at full
     opacity — only the CONTENT should dim to signal "not selected", so the
     opacity now lives on `.cardcontent` alone, a sibling of the (always
     opaque) NineSliceFrame, never on `.card`.
     `.card` itself no longer carries its own flat `background` at all —
     that background used to sit at the card's FULL, un-inset rectangular
     size, UNDER the frame, which is a second, separate real bug from the
     opacity one above: the frame's own printed line sits a few px IN from
     the asset's literal edge (its rounded corners are meant to read as
     see-through there), but a full-box CSS background has no such margin,
     so it showed through in exactly that strip — squaring off the rounded
     corners and reading as "the navy fill bleeds out past the border"
     (measured directly off the source PNG and confirmed live). The fill is
     now drawn BY NineSliceFrame itself, inset — see its own `fillColor`/
     `fillInset` prop and header comment. */
  .card { position: absolute; bottom: 150px; width: 200px; z-index: 4;
    cursor: var(--cursor-pointer); box-shadow: none;
    /* Same structural clip as .homebtn — see its own comment. */
    border-radius: 10px; overflow: hidden;
    padding: 26px; border: none; background: none; }
  .card.basic { left: 30px; }
  .card.premium { right: 30px; }
  .cardcontent { position: relative; z-index: 1; opacity: 0.72; transition: opacity 0.15s;
    display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; }
  .card.on .cardcontent { opacity: 1; }
  /* 92px -> 110px: fills more of the card, leaving less bare dark frame-
     interior floating around a small icon. */
  .card .scroll { width: 110px; height: 110px; object-fit: contain; filter: drop-shadow(0 4px 8px rgba(0,0,0,0.55)); }
  .cname { font: 800 16px Cinzel, serif; color: #f6e6c2; }
  .cost { display: flex; align-items: center; gap: 5px; font: 700 13px Manrope, sans-serif; color: #ffd76e; }
  .premium .cost { color: #7af0bf; }
  .cost img { width: 16px; height: 16px; object-fit: contain; }
  .per { font-size: 10px; color: #9a8456; font-weight: 600; }
  /* Plain text, no icon — deliberately its own line, separate from `.cost`
     (the price) and `.freehint` (the free-roll callout). */
  .owned { font: 700 11px Manrope, sans-serif; color: #b7a473; }
  .premium .owned { color: #7fd9ab; }
  .freehint { font: 700 10px Manrope, sans-serif; color: #8fe0a0; }
  .badge { position: absolute; top: 9px; right: 11px; padding: 1px 8px; border-radius: 6px; font: 700 9px Manrope, sans-serif; color: #ffe08a; background: rgba(232,196,118,0.18); border: 1px solid rgba(232,196,118,0.6); }
  .badge.g { color: #7af0bf; background: rgba(120,220,160,0.18); border-color: rgba(120,220,160,0.6); }

  /* SUMMON / SUMMON ×10 — the kit's own frame_button, canvas-9-sliced by
     NineSliceFrame.svelte (same as the scroll cards above, same reason:
     CSS border-image on this asset family repeatedly rendered an
     incomplete/"gappy" border in the developer's own real browser despite
     every source PNG pixel-probing clean in this sandbox — the canvas
     renderer sidesteps border-image's own algorithm entirely). The basic/
     premium colour split is on the LINE: the frame SOURCE swaps to a
     variant with the SAME line recoloured (frame_button_green(.png/
     _active.png), generated the same way as frame_slot_green(.png/
     _active.png) — only the line pixels differ, the fill stays byte-
     identical #101D2F) via the `primaryBtnFrameSrc`/`secondaryBtnFrameSrc`
     derived values in the script (replacing the old, fragile
     `.swrap[style*="46e3a0"]` CSS attribute-selector hack). Summon (the
     primary action) uses the brighter "_active" line; ×10 stays base tint
     — never a second outline/glow, only ever a recolour of the frame's own
     line. `.pbtncontent` is the same "paint above the frame canvas" wrapper
     the cards use (position:relative + z-index:1 — without it, a
     position:absolute z-index:0 sibling paints ABOVE plain in-flow content
     regardless of DOM order, per CSS stacking rules).
     ONE font/size for BOTH buttons (label 15px / amount 14px) — measured
     live against the longest real content ("SUMMON ×10" + icon + "80,000")
     to comfortably fit inside the 190px frame with margin either side
     (group width ~174px of 190px); the OLD per-button sizes (19/18px
     primary, 15/15px secondary) were not just inconsistent, the primary
     one genuinely overflowed the frame by ~9px (measured live via
     getBoundingClientRect — confirmed the "doesn't fit" complaint).
     That ~174px was the group WRAPPED: inside 190px less the 26px padding
     each side (138px) "SUMMON ×10" broke onto two lines and "80,000" ran
     into the frame's right edge (the developer, 2026-10-18). On one line
     the group is 204px (measured in Chrome, Cinzel loaded, basic x10), so
     both buttons are 244px with 18px at the sides - 208px inside - and the
     labels never wrap (`nowrap`). summonButtons.test.ts holds the sum. */
  .actions { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%);
    display: flex; flex-direction: row; gap: 14px; z-index: 5; }
  /* Same reasoning as `.card` above — NineSliceFrame draws its inset
     #101D2F fill directly, this element must have no CSS background of its
     own. `background: none` is REQUIRED here, not just absent-by-default:
     these are all real <button> elements, and app.css's global `button {}`
     tag rule sets `background: var(--panel-2)` (an opaque, SHARP-cornered
     fill covering the button's own full border-box) — a prior version of
     this comment wrongly assumed there was "no flat CSS background of its
     own" and never overrode it, which stayed invisible only as long as the
     canvas's own fill was ALSO a sharp, un-rounded rectangle reaching all
     the way to the same edges. Once the canvas fill was correctly rounded
     (see FRAME_FILL_RADIUS's own history), the canvas went transparent in
     a real band right at each corner (confirmed live via getImageData: the
     canvas reads alpha=0 from d=0 to ~d=4, canvas-local, before the frame's
     own line/fill start appearing) — exposing this SHARP, un-rounded panel-2
     background poking out past the rounded line in every corner, exactly
     the blue sharp-cornered area outside the frame the developer spotted. Every
     one of `.homebtn`/`.card`/`.pbtn` needs this same explicit override.

     `background: none` alone still leaves a real, if soft/anti-aliased, gap
     right at each corner — the frame PNG's own corner tile is only ~94%
     opaque 2px in, full by ~6-7px (ring-scanned live, confirmed corner-only,
     straight edges reach full opacity within 1-2px) — so whatever sits
     BEHIND this element shows through faintly there (the ritual scene in
     normal play; verified via a magenta canary on the parent). The
     `border-radius`/`overflow:hidden` pair below is a defensive clip on
     THIS element's OWN paint only — see `.homebtn`'s own comment for why it
     does NOT (and structurally can't) hide what's behind it in that wedge;
     the wedge itself is the asset's own art, not a CSS bug. */
  .pbtn { position: relative; width: 244px; height: 64px; cursor: var(--cursor-pointer); padding: 26px 18px;
    border-radius: 10px; overflow: hidden; box-shadow: none; border: none; background: none;
    transition: filter 0.15s; }
  .pbtncontent { position: relative; z-index: 1; display: flex; align-items: center;
    justify-content: center; width: 100%; height: 100%; }
  /* Insufficient currency / mid-ritual — dim the whole button (line + text
     together); no separate message is needed, the muted look says enough. */
  .pbtn:disabled { cursor: var(--cursor); filter: grayscale(0.85) brightness(0.82); }
  .plabel-group { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
  .plabel { font: 800 15px Cinzel, serif; letter-spacing: 1px; color: #f3e6c8; white-space: nowrap; }
  .pcoin { width: 22px; height: 22px; object-fit: contain; margin-left: 12px; }
  .pamt { font: 700 14px Manrope, sans-serif; color: #ffd76e; }
  .pfree { margin-left: 12px; }
  .swrap[style*="46e3a0"] .pamt { color: #7af0bf; }

  /* The ritual (SummonScene) draws its own darkening, so this screen no longer
     needs a veil of its own. It's permanently mounted now too (see the ritual
     comment in the script) — the summoned hero's art is shown THERE, standing
     on the platform, not by a separate DOM element here. */

  /* ---- summon result window ------------------------------------------
     frame_rect 560x620 centred, the kit's own panel gradient behind it, and a
     dim overlay that is its OWN full-viewport element (never inside the
     window), so it covers the screen at any aspect. Lighter than a typical
     modal veil (0.4, not the usual ~0.55-0.6) — the platform + the summoned
     hero now stand right behind/beside this window for as long as it's open
     (see the ritual comment in the script), and SummonScene itself fades its own
     ritual darkening back to 0 once the show ends, so this is the ONLY
     remaining dim once the reveal is up; it should focus attention on the
     card without hiding the hero standing next to it. */
  /* ---- the PC layout: a window beside the PC HUD ----------------------
     The box is PC_WINDOW_INSETS, the same as every PC window; the ritual
     (SummonRitualHost `inset`) plays in the same box. `.pcblur` blurs the
     live village under the whole screen and sits below the PC HUD (z 35,
     App passes `over`), so the menu and the balances stay sharp and usable. */
  .pcblur { position: fixed; inset: 0; z-index: 30; backdrop-filter: blur(7px) brightness(0.62) saturate(0.95); background: rgba(2, 8, 20, 0.12); }
  /* --side-in/--side-w: the two side columns' inset and width, which the pity
     bar and the buttons between them keep clear of. --body-top/--card-h: where
     the columns start and how tall a scroll card is; both columns run to the
     window's bottom and only their lists scroll. The box stays the ritual's
     (PC_WINDOW_INSETS, SummonRitualHost `inset`). */
  .swrap.pc { --side-in: 22px; --side-w: clamp(250px, 24%, 400px); --body-top: calc(98px * var(--u)); --body-bottom: 20px; --card-h: clamp(84px, 11.2vh, 112px); --col-gap: 14px;
    --ln: var(--ob-line); --ln2: var(--ob-line2); overflow: visible; }
  .pc .shead { left: calc(6px * var(--u)); right: calc(6px * var(--u)); top: calc(6px * var(--u)); height: calc(72px * var(--u)); padding: 0 calc((var(--pc-close-gap) - 6px) * var(--u)) 0 calc(58px * var(--u));
    background: linear-gradient(180deg, rgba(214, 176, 108, 0.13), rgba(214, 176, 108, 0)); box-shadow: inset 0 -1px 0 var(--ln2); }
  .pc .title { font: 700 calc(28px * var(--u)) Cinzel, Georgia, serif; color: var(--ob-title); letter-spacing: 0.06em; text-transform: uppercase; }
  .pc .homebtn { width: calc(42px * var(--u)); height: calc(42px * var(--u)); border-radius: 0; color: #f8e3b4; background: rgba(0, 0, 0, 0.25); border: 1px solid var(--ln2); }
  .pc .homebtn:hover { filter: none; background: rgba(214, 176, 108, 0.14); }
  /* Off the PC layout `.ctext` is no box at all: the card stays one column. */
  .ctext { display: contents; }
  /* The PC cards: a row, the scroll on the left and the words beside it, in
     the window's thin line instead of the frame_slot art. */
  .pc .card { bottom: auto; width: var(--side-w); height: var(--card-h); padding: 0 12px; box-sizing: border-box; border-radius: 0;
    border: 1px solid var(--ln); background: rgba(3, 8, 18, 0.62); }
  .pc .card.basic { left: var(--side-in); top: var(--body-top); }
  .pc .card.premium { left: var(--side-in); right: auto; top: calc(var(--body-top) + var(--card-h) + var(--col-gap)); }
  .pc .card.on { border: 2px solid var(--gold-hi); }
  .pc .card.premium.on { border-color: #7af0bf; }
  /* The line says which is selected, so the other card is not dimmed as well. */
  .pc .cardcontent { flex-direction: row; align-items: center; gap: 12px; height: 100%; opacity: 1; }
  .pc .card .scroll { width: calc(var(--card-h) - 12px); height: calc(var(--card-h) - 12px); flex: none; object-fit: contain; filter: none; }
  .pc .ctext { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; text-align: left; }
  .pc .cname { font: 700 18px Cinzel, Georgia, serif; color: #f8e3b4; white-space: nowrap; }
  .pc .owned { font: 600 14px Manrope, sans-serif; color: #a2adbd; }
  .pc .owned b { font-weight: 700; color: #f4efe3; font-variant-numeric: tabular-nums; }
  .pc .freehint { font: 600 14px Manrope, sans-serif; color: #6fc28b; }
  .pc .actions { bottom: var(--body-bottom); width: calc(100% - 2 * (var(--side-in) + var(--side-w) + 12px)); justify-content: center; }
  /* No frame art and no yellow fill on the PC layout: the obsidian and one line,
     green while the Premium scroll is in hand. */
  .pc .pbtn { flex: 0 1 270px; width: auto; min-width: 0; height: 68px; padding: 0; border-radius: 0;
    background: var(--obsidian-fill); border: 1px solid var(--obsidian-line); }
  .pc .premiumon .pbtn { border-color: #46e3a0; }
  .pc .pbtn:not(:disabled):hover { filter: brightness(1.2); }
  .ptwo { display: flex; flex-direction: column; align-items: center; gap: 3px; white-space: nowrap; }
  .pc .plabel { font-size: 17px; color: var(--c); }
  .psub { font: 700 13px Manrope, sans-serif; color: var(--c); opacity: 0.86; }
  .rates, .recent { position: absolute; z-index: 5; width: var(--side-w); bottom: var(--body-bottom); box-sizing: border-box;
    display: flex; flex-direction: column; min-height: 0; border: 1px solid var(--ln); background: rgba(3, 8, 18, 0.62); }
  .rates { left: var(--side-in); top: calc(var(--body-top) + 2 * (var(--card-h) + var(--col-gap))); }
  .recent { right: var(--side-in); top: var(--body-top); }
  .rtitle { flex: none; padding: 9px 12px; text-align: center; border-bottom: 1px solid var(--ln); white-space: nowrap;
    font: 700 15px Cinzel, Georgia, serif; color: #e4c07e; letter-spacing: 0.08em; text-transform: uppercase; }
  .rrows { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; }
  .rrow { display: flex; align-items: center; gap: 10px; height: 24px; font: 700 14px Manrope, sans-serif; color: #f4efe3; }
  .rrow b { width: 46px; text-align: right; font-variant-numeric: tabular-nums; }
  .rname { width: 88px; flex: none; font: 800 13px Manrope, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; }
  .rbar { flex: 1; min-width: 0; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .rbar i { display: block; height: 100%; background: currentColor; }
  .rname.mythical, .rbar i.mythical, .lrar.mythical { color: #ff5a7a; } .rname.legendary, .rbar i.legendary, .lrar.legendary { color: #f0b43c; }
  .rname.epic, .rbar i.epic, .lrar.epic { color: #b06cf0; } .rname.rare, .rbar i.rare, .lrar.rare { color: #4f9cf0; } .rname.common, .rbar i.common, .lrar.common { color: #a9b4c4; }
  .rnote { flex: none; margin: 0 14px; padding: 12px 0; border-top: 1px solid var(--ln); font: 500 14px/1.45 Manrope, sans-serif; color: #d3d7de; }
  /* A short window keeps the odds and lets the sentence go: the left column does not scroll. */
  @media (max-height: 760px) { .rnote { display: none; } }
  .rlist { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--ln2) transparent; }
  .lrow { display: flex; align-items: center; gap: 10px; height: clamp(52px, 5.9vh, 64px); box-sizing: border-box; padding: 0 10px; border-bottom: 1px solid rgba(214, 176, 108, 0.14); }
  .lrow:last-child { border-bottom: 0; }
  .rtile { flex: none; height: calc(100% - 10px); aspect-ratio: 1; box-sizing: border-box; overflow: hidden; border: 2px solid #a9b4c4; background: var(--ob-deep); display: grid; place-items: center; }
  .rtile img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rtile b { font: 700 18px Cinzel, serif; color: #fff; }
  .rtile.rare { border-color: #4f9cf0; } .rtile.epic { border-color: #b06cf0; }
  .rtile.legendary { border-color: #f0b43c; } .rtile.mythical { border-color: #ff5a7a; }
  .lname { flex: 1; min-width: 0; font: 700 15px Manrope, sans-serif; color: #eef1f6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lrar { flex: none; font: 800 13px Manrope, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; }
  .rnone { padding: 14px; font: 600 14px Manrope, sans-serif; color: #8c9cb6; }
  @media (max-width: 1599px) { .pc .cname { font-size: 16px; } }
  @media (max-width: 1365px) {
    .pc .cname { font-size: 15px; }
    .pc .owned, .pc .freehint { font-size: 13px; }
    .pc .card { padding: 0 8px; }
    .pc .cardcontent { gap: 6px; }
  }

  .revdim { position: fixed; inset: 0; z-index: 94; background: rgba(3, 6, 14, 0.4); }
  .reveal { position: fixed; inset: 0; z-index: 95; }
</style>
