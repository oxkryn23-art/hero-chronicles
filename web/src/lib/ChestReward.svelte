<script lang="ts">
  // Victory → Chest → reward scene (replaces the old flat victory panel).
  //
  // DEFEAT (`defeat`, a lost fight outside the tutorial; the developer, 2026-10-31:
  // as VICTORY, its chest not lit): the same two phases, frame, chest animation and
  // count, in crimson, with the chest dark and no light or sound from it. The panel
  // shows the share of gold and XP the server paid for the loss; a loss drops no
  // loot, so its item slots stand empty. A lost Arena match (`matchRows`) is this
  // scene too, with what the match paid in the clock's place and nothing to count.
  //
  // PHASE 1 (splash): gold "VICTORY" at top + the location name below, and a
  // closed treasure chest centred (the developer's `ChestScene` Phaser scene —
  // click it OR wait `autoOpenMs` and it plays the closed→mid→open animation).
  // PHASE 2 (reveal): when the chest finishes opening, the full reward panel
  // fades in inside the ornate `reward-frame.png` border — 4 hero panels with
  // fat XP bars on the LEFT, the opened chest + gold in the CENTRE, 4 item drop
  // slots on the RIGHT, a `reward-clock.png` best-time / highscore panel TOP-
  // RIGHT, and Play Again (bottom-left) / Continue (bottom-right).
  //
  // Layout is by sensible symmetric proportions (the developer's reference mock-up
  // is orientation-only). Highscore is a LOCAL placeholder for now — the real
  // GLOBAL per-dungeon record is a deferred server endpoint (backend last).
  import { play as playAudio, stopCue, cueDuration, audioDebugOn, type CueId } from "./audio";
  import { CUE_CLIP, REWARD_COUNT_FALLBACK_S } from "./audio/levels";
  import { AFTER_CHEST_SOUND_MS, CHEST_READY_MS, CREAK_DELAY_MS, OPENED_MS } from "./chestTiming";
  import SmokeBg from "./SmokeBg.svelte";
  import { onMount, onDestroy } from "svelte";
  import type { Element } from "./api";
  import HeroArt from "./HeroArt.svelte";
  import { chestAvatarSpec } from "./chestHeroes";
  import { heroAvatarUrl, warmHeroAvatars } from "./ui/heroAvatar";
  import { ELEMENT_GLOW } from "./elementGlow";
  import { MATERIAL_ICON_PLACEHOLDER } from "./itemIcons";
  import ChestScene from "./ChestScene.svelte";
  import { tutTarget } from "./tutorial/targets";
  import { paintRarityGlow, rarityOutline, itemSilhouette, keepClearGrow, type GlowKind } from "./rarityGlow";
  import { showItemInfo, hideItemInfo, type ItemInfoRequest } from "./itemInfo";
  import type { GearInstance } from "./api";
  import { lockHint } from "./ui/lockHint";
  import { pcLayout } from "./pcLayout";
  import { paintInTurn } from "./ui/paintTurns";
  import { uiPicture } from "./sheetFormat";

  /** `xp` is the hero XP THIS hero received (the server's settlement), absent
   *  when the settlement does not say - never the player's XP (`xp` below).
   *  `atCap`: it was already at the level cap and took nothing - shown "MAX". */
  type Hero = { id: string; name: string; element: Element | null; leveledUp?: boolean; xp?: number; atCap?: boolean };
  /** `glow` is a gear drop's rarity, or `neutral` for a scroll or a material.
   *  `src` is null for a drop with no icon yet (a material). `gear` is the
   *  dropped piece itself, for the item panel; a scroll or material has none,
   *  and names its `item` id instead (itemDescriptions.ts), with its `amount`,
   *  so the same panel can say what it is. */
  type Drop = { src: string | null; label: string; glow: GlowKind; gear?: GearInstance; item?: string; amount?: number };

  // A drop's slot glow — the same painter the Phaser item slots use
  // (rarityGlow.ts), here cut to avatar-frame.png's transparent interior.
  // Painted once at the kit's 128 px slot size; CSS scales it with the slot.
  const SLOT_PX = 128;
  let slotFrame: Promise<HTMLImageElement> | null = null;
  function loadSlotFrame(): Promise<HTMLImageElement> {
    slotFrame ??= new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = "/chest/avatar-frame.png";
    });
    return slotFrame;
  }
  // Its shards keep off the drop's icon, as in the item panel (the
  // developer, 2026-10-12): the icon fills the whole slot (`.iart`, inset 0),
  // so its silhouette over the whole box is the keep-clear mask.
  function loadIcon(src: string | null): Promise<HTMLImageElement | null> {
    if (!src) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  function rarityGlow(node: HTMLCanvasElement, drop: { glow: GlowKind; src: string | null }) {
    node.width = SLOT_PX;
    node.height = SLOT_PX;
    Promise.all([loadSlotFrame(), loadIcon(drop.src)])
      // a frame of its own for each slot's paint (ui/paintTurns.ts): the drops' images arrive together
      .then(([frame, icon]) => paintInTurn(() => {
        const box = { x: 0, y: 0, w: SLOT_PX, h: SLOT_PX };
        const clear = icon && icon.naturalWidth ? itemSilhouette(icon, SLOT_PX, SLOT_PX, box, keepClearGrow(SLOT_PX)) : null;
        // inset 0: the frame is stretched whole over the slot, not 9-sliced
        node.getContext("2d")?.drawImage(paintRarityGlow(drop.glow, SLOT_PX, SLOT_PX, frame, 0, clear), 0, 0);
      }))
      .catch(() => { /* no frame, no glow — the slot still shows its item */ });
  }

  let {
    heroes = [],
    gold = 0,
    xp = 0,
    drops = [],
    playerLevelUps = [],
    timeMs = null,
    bestMs = null,
    locationName = "",
    onContinue,
    onPlayAgain = null,
    playAgainLock = null,
    requireTap = false,
    defeat = false,
    title = "VICTORY",
    matchRows = null,
    matchNote = null,
  }: {
    heroes?: Hero[];
    gold?: number;
    xp?: number;
    drops?: Drop[];
    playerLevelUps?: Array<{ level: number }>;
    timeMs?: number | null;
    bestMs?: number | null;
    locationName?: string;
    onContinue: () => void;
    onPlayAgain?: (() => void) | null;
    /** Why PLAY AGAIN cannot start now - not enough energy (lockHint.ts). */
    playAgainLock?: string | null;
    /** The tutorial's chest step tells the player to open it, so for that one
     *  fight the chest must NOT open itself: no auto-open, no safety timer.
     *  The no-WebGL fallback button below still exists, so there is still a
     *  way through if the scene cannot animate. */
    requireTap?: boolean;
    /** A lost fight: a dark chest with no light, crimson title and frame. */
    defeat?: boolean;
    /** The title both phases show: VICTORY, or DEFEAT / DRAW for a loss. */
    title?: string;
    /** A lost Arena match: its result's rows (arena/matchPanel.ts), shown instead of a run's times. */
    matchRows?: Array<{ label: string; value: string; icon?: "gold" | "energy" }> | null;
    /** Why that match paid nothing, when it did not. */
    matchNote?: string | null;
  } = $props();

  let phase = $state<"splash" | "reward">("splash");

  // The run's heroes as their head avatars (chestHeroes.ts), painted while the
  // chest is still closed; a hero whose avatar is not ready, or who has none,
  // shows its portrait.
  let avatarsPainted = $state(0);
  $effect(() => {
    const specs = heroes.slice(0, 4).map(chestAvatarSpec).filter((s) => s !== null);
    void warmHeroAvatars(specs).then(() => { avatarsPainted++; });
  });
  const avatarOfHero = (h: Hero): string => {
    void avatarsPainted;
    const spec = chestAvatarSpec(h);
    return spec ? heroAvatarUrl(spec) : "";
  };
  // When WebGL is missing, the Phaser chest can't animate/fire onOpened — so
  // WE drive the reveal (tap the chest, or an auto-timer) instead.
  let fallback = $state(false);
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  // ── the reward sequence (the developer, 2026-10-02) ──
  //
  //  1. the chest opens: its sound, at the moment it starts to open;
  //  2. once the panel is in: the gold counts from 0 to its total for EXACTLY
  //     as long as its sound plays - the length is the decoded file's, not a
  //     number written here - and the two start together and end together;
  //  3. then the XP the same way, its numbers and the heroes' bars. Never at
  //     the same time as the gold;
  //  4. then, if anyone levelled up, the LEVEL UP! labels and one level-up
  //     sound, however many there are.
  //
  //  A click anywhere during 2-4 ends it: every one of these sounds stops,
  //  the final numbers show, and nothing sounds after. That click does
  //  NOTHING else - not the button under it, not the click sound.
  type Step = "idle" | "gold" | "xp" | "levelup" | "done";
  let step: Step = "idle";
  let goldShown = $state(0);
  let xpShown = $state(0);
  /** 0..1, how far the heroes' XP bars are filled towards their targets. */
  let xpFill = $state(0);
  let levelShown = $state(false);
  let stepTimer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;
  /** The panel's own fade-in (.panel's `fadein`): the count waits for it. */
  const PANEL_IN_MS = 450;
  const SEQUENCE_CUES: CueId[] = ["reward.chest", "reward.chest.glow", "reward.gold", "reward.xp", "reward.levelup"];
  const anyLevelUp = () => playerLevelUps.length > 0 || heroes.some((h) => h.leveledUp);
  const trace = (msg: string) => { if (audioDebugOn()) console.info(`[reward] ${msg} t=${performance.now().toFixed(1)}`); };

  /** Set once this component is gone: a dead reward scene starts nothing. */
  let dead = false;
  let chestSounded = false;
  let glowSounded = false;
  let creakTimer: ReturnType<typeof setTimeout> | null = null;
  /** When the last chest sound ends (performance clock, ms): the gold waits for it. */
  let chestSoundEnd = 0;
  const clipMs = (cue: CueId) => (CUE_CLIP[cue]?.duration ?? 0) * 1000;

  /**
   * The chest starts to open (the tap, or the auto-open): its thump and creak,
   * laid on the lid by chestTiming.ts. Once.
   */
  function chestOpening() {
    if (dead || chestSounded) return;
    chestSounded = true;
    trace("chest opening");
    // a defeat keeps its own sound alone (Battle.svelte playOutcome)
    if (!defeat) {
      chestSoundEnd = Math.max(chestSoundEnd, performance.now() + CREAK_DELAY_MS + clipMs("reward.chest"));
      creakTimer = setTimeout(() => { if (!dead) playAudio("reward.chest"); }, CREAK_DELAY_MS);
    }
    // The animation reveals the panel itself (onOpened); this is only in
    // case it never says so - counted from the opening, not from the mount,
    // so a slow boot can never reveal a chest that is still opening.
    if (fallbackTimer) clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(reveal, OPENED_MS + 1500);
  }

  /** The lid is open: the glow, once - shortened and quieter (levels.ts). */
  function chestLidOpen() {
    if (dead || defeat || glowSounded) return;
    glowSounded = true;
    trace("chest lid open");
    chestSoundEnd = Math.max(chestSoundEnd, performance.now() + clipMs("reward.chest.glow"));
    playAudio("reward.chest.glow");
  }

  function reveal() {
    if (dead || phase === "reward") return;
    phase = "reward";
    trace(defeat ? "defeat panel" : "chest opened");
    // The tap, the Phaser onOpened, or the no-WebGL auto-timer: a chest that
    // opened without its animation still sounds, here. A defeat's chest has no sounds.
    if (!defeat) {
      chestOpening();
      chestLidOpen();
    }
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    // a match's result is its rows: nothing to count
    if (matchRows) { step = "done"; return; }
    // The gold starts once the panel is in AND the chest has gone quiet - it
    // never plays over the glow (the developer, 2026-10-03).
    const wait = Math.max(PANEL_IN_MS, chestSoundEnd + AFTER_CHEST_SOUND_MS - performance.now());
    stepTimer = setTimeout(countGold, wait);
  }

  /** Count with a cue: `show` gets 0..1 for exactly the sound's length. */
  function countWith(cue: CueId, show: (f: number) => void, next: () => void) {
    const playing = playAudio(cue);
    const ms = (playing?.duration ?? cueDuration(cue) ?? REWARD_COUNT_FALLBACK_S) * 1000;
    const t0 = performance.now();
    trace(`${cue} count start, ${ms.toFixed(1)} ms`);
    const tick = () => {
      const f = Math.min(1, (performance.now() - t0) / ms);
      show(f);
      if (f < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // The END is a timer, not the frame loop: a frame loop stalls in a
    // background tab and the step must still end with its sound.
    stepTimer = setTimeout(() => {
      cancelAnimationFrame(frame);
      show(1);
      trace(`${cue} count end`);
      next();
    }, ms);
  }

  function countGold() {
    step = "gold";
    countWith("reward.gold", (f) => (goldShown = Math.round(gold * f)), countXp);
  }

  function countXp() {
    step = "xp";
    countWith("reward.xp", (f) => { xpShown = Math.round(xp * f); xpFill = f; }, showLevelUps);
  }

  function showLevelUps() {
    if (!anyLevelUp()) { step = "done"; return; }
    step = "levelup";
    levelShown = true;
    const playing = playAudio("reward.levelup");
    const ms = (playing?.duration ?? cueDuration("reward.levelup") ?? 0) * 1000;
    trace(`reward.levelup shown, ${ms.toFixed(1)} ms`);
    stepTimer = setTimeout(() => { step = "done"; }, ms);
  }

  /** End the sequence now. False when there is nothing running to end. */
  function skipSequence(): boolean {
    if (step !== "gold" && step !== "xp" && step !== "levelup") return false;
    if (stepTimer) { clearTimeout(stepTimer); stepTimer = null; }
    cancelAnimationFrame(frame);
    for (const cue of SEQUENCE_CUES) stopCue(cue);
    goldShown = gold;
    xpShown = xp;
    xpFill = 1;
    levelShown = anyLevelUp();
    step = "done";
    trace("skipped");
    return true;
  }

  // The skip listens on the WINDOW in the capture phase, so it runs before
  // anything else sees the press: the click sound's own listener (document,
  // capture) and the buttons' handlers never get it. The click that follows
  // the press is eaten too - that is what keeps a skip from also pressing
  // Play Again or Continue.
  let eatClick = false;
  let eatTimer: ReturnType<typeof setTimeout> | null = null;
  function onSkipDown(e: PointerEvent) {
    // A new press means the last one's click has come or never will: a skip
    // dragged off before its release must not eat THIS press's click - the
    // tutorial counts this press, so eating its click strands the player on
    // this screen exactly like counting the skip did.
    eatClick = false;
    if (!skipSequence()) return;
    e.stopPropagation();
    e.preventDefault();
    eatClick = true;
    if (eatTimer) clearTimeout(eatTimer);
    // A press that never becomes a click (dragged off) must not eat the next one.
    eatTimer = setTimeout(() => { eatClick = false; }, 1000);
  }
  function onSkipClick(e: MouseEvent) {
    if (!eatClick) return;
    eatClick = false;
    e.stopPropagation();
    e.preventDefault();
  }
  onMount(() => {
    window.addEventListener("pointerdown", onSkipDown, true);
    window.addEventListener("click", onSkipClick, true);
    return () => {
      window.removeEventListener("pointerdown", onSkipDown, true);
      window.removeEventListener("click", onSkipClick, true);
    };
  });

  function onNoWebgl() {
    fallback = true;
    // no animation to watch → let a tap open it (the auto-timer below still fires)
  }

  // The scene drawn and pressable (ChestScene's onReady), or not by
  // CHEST_READY_MS / its boot threw (onFailed): then the no-WebGL path - this
  // component's own button, which is the tutorial's `chest-open` target - so
  // the tutorial's chest, which never opens itself, always has something to
  // press (a slow connection used to leave nothing).
  let sceneReady = false;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  function chestReady() {
    sceneReady = true;
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
  }
  function chestFailed() {
    if (!sceneReady) fallback = true;
  }
  onMount(() => {
    readyTimer = setTimeout(() => { readyTimer = null; if (!sceneReady) fallback = true; }, CHEST_READY_MS);
  });

  // Safety net: always reveal eventually, even if the Phaser scene never fires
  // onOpened (no WebGL, a throttled/backgrounded tab, a slow load). Covers the
  // WebGL path too — onOpened just reveals earlier when the animation finishes.
  onMount(() => {
    trace("reward scene mounted");
    if (requireTap) return; // the tutorial waits for the player's own tap
    fallbackTimer = setTimeout(reveal, 5000 + 2500);
  });
  onDestroy(() => {
    dead = true;
    if (creakTimer) clearTimeout(creakTimer);
    if (fallbackTimer) clearTimeout(fallbackTimer);
    if (readyTimer) clearTimeout(readyTimer);
    if (stepTimer) clearTimeout(stepTimer);
    if (eatTimer) clearTimeout(eatTimer);
    cancelAnimationFrame(frame);
    hideItemInfo(undefined, ITEM_INFO_OWNER);
  });

  // ── the shared item panel (itemInfo.ts) on a drop's slot ──
  // Hovering a slot previews the piece; clicking pins it until a click
  // anywhere else (or Escape). No actions: the piece is already in the bag.
  // A scroll or a material opens the same panel with its description.
  const ITEM_INFO_OWNER = "reward";
  let pinnedSlot: number | null = null;
  // The host closes a pinned panel on the pointerdown BEFORE the slot's own
  // click arrives (its listener is a window capture), so a click on the
  // pinned slot itself would close and instantly reopen it. The slot's own
  // pointerdown runs within that same dispatch: if the panel it just saw
  // closed was this slot's, the click that follows toggles it shut instead.
  let dismissed: { slot: number; at: number } | null = null;
  let swallowClick = false;
  function slotDown(i: number) {
    swallowClick = dismissed?.slot === i && performance.now() - dismissed.at < 50;
    dismissed = null;
  }
  function infoRequest(drop: Drop, el: HTMLElement): ItemInfoRequest | null {
    if (!drop.gear) {
      if (!drop.item) return null;
      return {
        owner: ITEM_INFO_OWNER,
        item: { id: drop.item, iconUrl: drop.src, amount: drop.amount ?? null },
        anchor: { element: el },
      };
    }
    const g = drop.gear;
    return {
      owner: ITEM_INFO_OWNER,
      gear: { slot: g.slot, rarity: g.rarity, class: g.class, requiredLevel: g.requiredLevel, itemId: g.itemId, baseDamage: g.baseDamage, substats: g.substats },
      anchor: { element: el },
    };
  }
  function slotEnter(i: number, e: PointerEvent) {
    const drop = displayDrops[i];
    if (!drop || pinnedSlot === i) return;
    const req = infoRequest(drop, e.currentTarget as HTMLElement);
    if (req) showItemInfo("preview", req);
  }
  function slotLeave() {
    hideItemInfo("preview", ITEM_INFO_OWNER);
  }
  function slotClick(i: number, e: MouseEvent) {
    const drop = displayDrops[i];
    if (!drop) return;
    if (swallowClick) { swallowClick = false; return; }
    const req = infoRequest(drop, e.currentTarget as HTMLElement);
    if (!req) return;
    hideItemInfo("preview", ITEM_INFO_OWNER);
    pinnedSlot = i;
    showItemInfo("pinned", {
      ...req,
      dismissOnOutsideClick: true,
      onDismiss: () => {
        if (pinnedSlot !== null) dismissed = { slot: pinnedSlot, at: performance.now() };
        pinnedSlot = null;
      },
    });
  }

  /** The PC layout's keys on a match's result, as arena/MatchResult.svelte has them: both leave. */
  function onKey(e: KeyboardEvent) {
    if (!matchRows || !$pcLayout || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); onContinue(); }
  }

  const fmt = (n: number) => n.toLocaleString("en-US");
  const fmtT = (ms: number | null) => {
    if (ms === null) return "—";
    const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), x = Math.floor(ms % 1000);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(x).padStart(3, "0")}`;
  };
  // Decorative XP-bar target (no real per-hero level/xp yet — backend deferred).
  // Deterministic per-hero so it doesn't jump on re-render; a level-up fills it.
  const barTarget = (h: Hero, i: number) =>
    h.leveledUp ? 100 : Math.min(90, 22 + ((xp + i * 13) % 66));

  // The real drops only. A slot past the end of this list is EMPTY, and an
  // empty slot is a normal outcome — it gets a neutral fill (.ifill), not the
  // frame over a see-through hole it used to get. (The slots used to be
  // padded with borrowed weapon art; that art is gone, and padding them with
  // a pretend item was the wrong answer anyway.)
  //
  // A slot is an empty frame or an item WITH an icon, never its glow over
  // nothing (the developer, 2026-10-03: the materials looked exactly like
  // that). A drop that arrives without art gets the stand-in icon.
  const displayDrops = $derived(drops.slice(0, 4).map((d) => (d.src ? d : { ...d, src: MATERIAL_ICON_PLACEHOLDER })));
</script>

<svelte:window onkeydown={onKey} />

<div class="chestreward" class:defeat>
  <!-- The team select's living smoke (BattlePrep's SmokeBg), as the reward
       panel's interior: pure fog, no frame art, at half the default buffer.
       Mounted with the scene and shown with the panel - so its WebGL boot
       lands in the idle seconds before the chest opens, not on the gold count
       (measured: booted at the reveal it stalled the page for up to ~1.2 s
       right as the count began). It covers the panel's whole box, cut to the
       frame's OUTER edge by a mask made from the frame itself
       (cisteborder-inside.png, tools/frame_inside_mask.py): so it fills the
       corners and shows through the frame's own clear spots there, and never
       spills outside it. Under the content and the frame. -->
  <div class="smokebed" class:shown={phase === "reward"}><SmokeBg showArt={false} width={1024} height={572} /></div>
  {#if phase === "splash"}
    <div class="splash">
      <h1 class="victory" class:defeat>{title}</h1>
      {#if locationName}<div class="loc">{locationName}</div>{/if}
      <!-- the tutorial rings the chest sprite (ChestScene registers it); the
           box itself is the target only when the fallback button is all
           there is -->
      <div class="chestwrap" use:tutTarget={fallback ? "chest-open" : null}>
        <ChestScene autoOpenMs={requireTap ? 0 : 5000} onOpening={chestOpening} onLidOpen={chestLidOpen} onOpened={reveal} {onNoWebgl} onReady={chestReady} onFailed={chestFailed} dim={defeat} />
        {#if fallback}
          <!-- WebGL absent, or the scene not drawn by CHEST_READY_MS: the
               Phaser chest can't animate, so a plain button over it opens the
               reward directly - with its words, since the picture under it
               may not have arrived either. -->
          <button class="opennow" aria-label="Open chest" onclick={reveal}><span class="openlabel">OPEN THE CHEST</span></button>
        {/if}
      </div>
      <!-- "or wait" is a promise the tutorial does not keep: with `requireTap`
           the chest never opens itself, so the hint says only what is true. -->
      <div class="hint">{requireTap ? "Select the chest" : "Select the chest — or wait"}</div>
    </div>
  {:else}
    <!-- This overlay renders inside Battle.svelte's own .stage, on top of the
         still-live battle scene (fighters at their finished HP, the real
         dungeon backdrop) — there is no separate copy of the background here
         any more (see .backdrop's own comment for why). The panel is shrunk
         so a margin of the real scene shows all the way around the frame —
         `.backdrop` inside it is ALSO inset a touch smaller than the panel so
         it tucks under the frame's own ornament instead of poking out past
         it. Last child is `.pframe`, drawn on top of everything. -->
    <div class="panel">
      <div class="backdrop"></div>
      <div class="inner">
        <div class="ptitle" class:defeat>{title}</div>
        {#if locationName}<div class="ploc">{locationName}</div>{/if}

        <!-- LEFT: hero panels with fat XP bars -->
        <div class="heroes">
          {#each heroes.slice(0, 4) as h, i (h.id + i)}
            <div class="hpanel">
              <div class="hart">
                {#if avatarOfHero(h)}
                  <img class="art" src={avatarOfHero(h)} alt={h.name} />
                {:else if chestAvatarSpec(h)}
                  <!-- still being painted: the element's aura on an empty
                       square - a hero with an avatar has no portrait -->
                  <div class="art pending" style:--glow={h.element ? ELEMENT_GLOW[h.element as never] ?? "transparent" : "transparent"}></div>
                {:else}
                  <HeroArt heroId={h.id} name={h.name} element={h.element} kind="portrait" size={58} />
                {/if}
                <img class="hframe" src="/chest/avatar-frame.png" alt="" />
              </div>
              <div class="hinfo">
                <div class="hname">{h.name}{#if h.leveledUp && levelShown}<span class="lvup">LEVEL UP!</span>{/if}</div>
                {#if !matchRows}<div class="xpbar"><span style="width:{barTarget(h, i) * xpFill}%"></span></div>{/if}
                {#if h.atCap}<div class="xpgain max">MAX</div>
                {:else if h.xp !== undefined}<div class="xpgain">+{fmt(Math.round(h.xp * xpFill))} XP</div>{/if}
              </div>
            </div>
          {/each}
        </div>

        <!-- CENTER: opened chest + gold, centred + aligned with the frame's own top gem -->
        <div class="center">
          <img class="chestimg" class:dim={defeat} decoding="async" src={uiPicture("/chest/chestkaOpen.png")} alt="Reward chest" />
          <!-- glow sits ON TOP of the chest (screen-blended) at the opening,
               so it reads as light spilling out of the interior rather than a
               halo behind the whole silhouette -->
          {#if !defeat}<div class="chestglow"></div>{/if}
          <!-- gold + XP, ONE horizontal row: [gold icon][gold #] gap [XP icon][XP #].
               The row is given the SAME width as `.chestimg` (66%) so centring it
               (inherited from `.center`'s own flex `align-items:center`) makes its
               own left edge land exactly on the chest's left edge, with no manual
               position math needed — content inside is then left-aligned. -->
          {#if !matchRows}
          <div class="rewardrow">
            <img class="goldicon" src="/chest/gold.png" alt="" />
            <span class="goldnum">{fmt(goldShown)}</span>
            <img class="xpicon" src="/chest/xp.png?v=3" alt="" />
            <!-- the PLAYER's XP, labelled as such: each hero's own XP is on
                 its own panel, and the two used to read as one number -->
            <span class="xpnum">{fmt(xpShown)}</span>
            <span class="xplabel">Player XP</span>
          </div>
          {/if}
        </div>

        <!-- TOP-RIGHT: clock / best-time panel — moved up, text enlarged -->
        <div class="clock">
          <img class="cframe" decoding="async" src={uiPicture("/chest/reward-clock.png")} alt="" />
          <div class="clockinner">
            {#if matchRows}
              {#each matchRows as row (row.label)}
                <div class="crow"><span class="clabel">{row.label}</span><span class="cval">{#if row.icon}<img src="/hud/{row.icon}.png" alt={row.icon} />{/if}{row.value}</span></div>
              {/each}
            {:else}
            <div class="crow"><span class="clabel">This Run</span><span class="cval">{fmtT(timeMs)}</span></div>
            <div class="crow"><span class="clabel">Your Best</span><span class="cval hi">{fmtT(bestMs)}</span></div>
            <div class="crow"><span class="clabel">Highscore</span><span class="cval">—</span></div>
            {/if}
          </div>
        </div>

        <!-- RIGHT (below clock): 4 item drop slots, framed (always, even empty).
             The tutorial points at the whole column ("here is what you won"),
             not at one slot: which slots are full depends on the drop roll. -->
        <div class="items" use:tutTarget={"reward-drops"}>
          {#each Array(4) as _, i (i)}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div class="islot" class:full={!!displayDrops[i]} class:gear={!!displayDrops[i]?.gear} class:info={!!displayDrops[i]?.gear || !!displayDrops[i]?.item}
                 onpointerenter={(e) => slotEnter(i, e)} onpointerleave={slotLeave} onpointerdown={() => slotDown(i)} onclick={(e) => slotClick(i, e)}>
              <!-- The fill is for an EMPTY slot: it used to show the battle
                   through the middle of the frame. Every drop has an icon
                   (displayDrops), so a filled slot never shows its glow alone. -->
              {#if !displayDrops[i]?.src}<div class="ifill"></div>{/if}
              {#if displayDrops[i]}<canvas class="iglow" use:rarityGlow={displayDrops[i]}></canvas>{/if}
              {#if displayDrops[i]?.src}<img class="iart" src={displayDrops[i].src} alt="" style:filter={displayDrops[i].gear ? rarityOutline(displayDrops[i].gear.rarity) : null} />{/if}
              <img class="iframe" src="/chest/avatar-frame.png" alt="" />
              {#if displayDrops[i]}<span>{displayDrops[i].label}</span>{/if}
            </div>
          {/each}
        </div>
        {#if matchNote}<p class="matchnote">{matchNote}</p>{/if}

        <!-- BOTTOM buttons — a centred pair, framed with the developer's pill art -->
        <div class="btnrow">
          {#if onPlayAgain}
            <button class="pbtn play" use:lockHint={playAgainLock} onclick={onPlayAgain}>
              <img src="/chest/btn-pill.png" alt="" />
              <span>Play Again</span>
            </button>
          {/if}
          <!-- The pointer's inset is MEASURED off btn-pill.png's own alpha
               (2172x724, art at x 212..1946, y 132..584): the pill is drawn
               with transparent margins, and object-fit:fill scales them with
               the box, so the ring sat well outside the visible pill. -->
          <button
            class="pbtn cont" onclick={onContinue}
            use:tutTarget={{ id: "chest-continue", inset: { left: 0.098, right: 0.104, top: 0.182, bottom: 0.192 } }}
          >
            <img src="/chest/btn-pill.png" alt="" />
            <span>Continue</span>
          </button>
        </div>
      </div>
      <!-- the border is the TOPMOST layer (drawn last = on top of every
           avatar/text/button below it) — the developer's explicit ask, using
           his own clean border render (no baked interior) at the exact same
           box the old reward-frame2.png occupied. Its own transparent middle
           lets the black `.backdrop` + all the content show through; only
           its opaque line-art paints over anything near the very edge. -->
      <img class="pframe" src="/chest/cisteborder.png?v=4" alt="" />
    </div>
  {/if}
</div>

<style>
  /* No background of its own any more — this sits directly over Battle.svelte's
     own .stage (the finished battle scene stays visible behind it, both in
     the splash phase and the reward panel below). See .backdrop's comment
     for why the reward panel still needs SOME darkening of its own. */
  .chestreward {
    position: absolute; inset: 0; z-index: 40;
    display: flex; align-items: center; justify-content: center;
  }

  /* ── PHASE 1: splash ── */
  .splash {
    position: absolute; inset: 0;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
  }
  .victory {
    margin: 0; font-family: Cinzel, serif; font-weight: 900; letter-spacing: 0.12em;
    font-size: clamp(38px, 9vw, 120px); line-height: 1;
    background: linear-gradient(180deg, #fff3c4 0%, #ffd363 42%, #d99320 100%);
    -webkit-background-clip: text; background-clip: text; color: transparent;
    text-shadow: 0 4px 22px rgba(255,196,80,0.35);
    animation: pop 0.5s cubic-bezier(0.2, 1.3, 0.4, 1);
  }
  /* DEFEAT: the same letters and pop, in the game's crimson - pale rose at
     the top of the letters down to a deep blood red, with a dark red bloom -
     the dark counterpart of the victory's gold, not a flat alarm red. */
  .victory.defeat {
    background: linear-gradient(180deg, #f2b6a8 0%, #c22a33 36%, #8c0f1b 70%, #4c050d 100%);
    -webkit-background-clip: text; background-clip: text;
    text-shadow: 0 4px 22px rgba(150,12,26,0.5);
  }
  .loc {
    margin-top: 0.4em; font-family: Cinzel, serif; font-weight: 700; letter-spacing: 0.06em;
    font-size: clamp(15px, 2.6vw, 30px); color: #dfe6f2; text-shadow: 0 2px 8px #000;
    animation: pop 0.5s 0.08s backwards cubic-bezier(0.2, 1.3, 0.4, 1);
  }
  /* a soft radial mask feathers the box's own edges into the surrounding
     scene, so the canvas's rectangular bounds never read as a hard-edged
     box sitting on top of the background */
  .chestwrap {
    position: relative; width: min(70vw, 52vh); aspect-ratio: 16/9; margin-top: 1vh;
    -webkit-mask-image: radial-gradient(ellipse 62% 62% at 50% 50%, #000 55%, transparent 100%);
    mask-image: radial-gradient(ellipse 62% 62% at 50% 50%, #000 55%, transparent 100%);
  }
  .opennow { position: absolute; inset: 0; background: transparent; border: none; cursor: var(--cursor-pointer); }
  /* the fallback button's words, under the chest picture: the button itself stays the whole box */
  .openlabel {
    position: absolute; left: 50%; bottom: 4%; transform: translateX(-50%); white-space: nowrap;
    padding: 0.5em 1.2em; border: 2px solid #e8c476; border-radius: 4px; background: rgba(28, 22, 12, 0.92);
    font-family: "Cinzel", Georgia, serif; font-weight: 700; font-size: clamp(14px, 1.4vw, 20px); letter-spacing: 0.06em; color: #e8c476;
  }
  .hint {
    margin-top: 1vh; font-family: Manrope, sans-serif; font-size: clamp(12px, 1.7vw, 16px);
    color: #9fb0c8; letter-spacing: 0.04em; animation: breathe 2s ease-in-out infinite;
  }
  @keyframes pop { from { opacity: 0; transform: translateY(14px) scale(0.9); } to { opacity: 1; transform: none; } }
  @keyframes breathe { 0%, 100% { opacity: 0.5; } 50% { opacity: 1; } }

  /* ── PHASE 2: reward panel ── */
  /* The panel itself, shrunk to 94% (centred) so a margin of the real scene
     behind it shows all the way around the frame — this is what "shrinks
     uiFrame" means in CSS terms: `.pframe` is inset:0 WITHIN this already-
     smaller box, so it shrinks right along with it, no separate frame-sizing
     logic needed. */
  .panel {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: 94%; height: 94%;
    animation: fadein 0.45s ease both;
    /* NEUTRALIZE the global `.panel` theme (app.css:67) — same collision as
       DropInfo's: that shared class otherwise paints a dark rounded-rect +
       GOLD border + gold inset box-shadow behind this full-bleed art panel
       (the developer spotted that gold CSS background again). */
    background: none; border: none; border-radius: 0; box-shadow: none; padding: 0;
  }
  @keyframes fadein { from { opacity: 0; transform: translate(-50%, -50%) scale(0.98); } to { opacity: 1; transform: translate(-50%, -50%) scale(1); } }
  /* "depth -100": a SOLID black interior — sized a touch smaller than the
     panel (96%, centred) so it tucks under the frame's own ornament instead
     of poking out past it. d117f0e briefly made this translucent so the
     finished scene showed through the panel as well; the developer corrected
     that — the scene is meant to show through AROUND the panel (which it
     does: .chestreward, the full-stage wrapper, has no background of its
     own), never through the result content itself. */
  /* see-through: the smoke bed below the panel is its interior now */
  .backdrop { position: absolute; inset: 2%; background: transparent; }
  /* .panel's own box (94% of the stage, centred), masked to the frame's
     outer edge - the mask is stretched exactly as .pframe stretches the frame
     (object-fit: fill), so the two line up at any size. It comes in with the
     panel's own `fadein`, scale included, so it never stands outside the
     frame while the panel grows. Opaque fog over a black base. */
  .smokebed {
    position: absolute; left: 50%; top: 50%; width: 94%; height: 94%;
    transform: translate(-50%, -50%); background: #030304; overflow: hidden;
    opacity: 0; pointer-events: none;
    -webkit-mask-image: url("/chest/cisteborder-inside.png");
    mask-image: url("/chest/cisteborder-inside.png");
    -webkit-mask-size: 100% 100%; mask-size: 100% 100%;
    -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
  }
  .smokebed.shown { animation: fadein 0.45s ease both; }
  /* "depth 1000": the ornate border, drawn last = on top of everything,
     stretched to the (already-shrunk) panel's own box. */
  .pframe { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
  /* content ("depth" between -100 and 1000) sits inside the frame's interior */
  .inner {
    position: absolute; inset: 4.5% 3.2%;
    container-type: size;
  }

  .ptitle {
    position: absolute; left: 0; top: 6.5cqh; width: 100%; text-align: center;
    font-family: Cinzel, serif; font-weight: 900; letter-spacing: 0.14em;
    font-size: 6cqh; line-height: 1;
    background: linear-gradient(180deg, #fff3c4, #ffd363 55%, #d99320);
    -webkit-background-clip: text; background-clip: text; color: transparent;
    text-shadow: 0 2px 14px rgba(255,196,80,0.3);
  }
  .ptitle.defeat {
    background: linear-gradient(180deg, #f2b6a8, #c22a33 45%, #8c0f1b 80%, #4c050d);
    -webkit-background-clip: text; background-clip: text;
    text-shadow: 0 2px 14px rgba(150,12,26,0.45);
  }
  .ploc {
    position: absolute; left: 0; top: 13.3cqh; width: 100%; text-align: center;
    font-family: Cinzel, serif; font-weight: 700; letter-spacing: 0.05em;
    font-size: 2.9cqh; color: #cfd8e6; text-shadow: 0 2px 6px #000;
  }

  /* LEFT — hero panels. No card background (the developer's ask — it read as
     a "blue CSS square" showing through the ornate frame's transparent
     centre); rows sit closer together (smaller gap). */
  .heroes {
    position: absolute; left: 1.5cqw; top: 19cqh; width: 30cqw; height: 62cqh;
    display: flex; flex-direction: column; justify-content: space-between; gap: 0.6cqh;
  }
  .hpanel {
    flex: 1; display: flex; align-items: center; gap: 1.2cqw; min-height: 0;
  }
  /* portrait sits BEHIND the ornate avatar-frame (frame overlays on top —
     `.hframe` is later in the DOM). Superseded `slot-frame-final.png` (a dark
     opaque bezel + a small transparent hole, needing careful inset math) —
     the developer's new `avatar-frame.png` has NO dark bezel at all, just a
     thin carving (~6.4% pixel-probed) around a fully transparent interior,
     so the portrait now covers the WHOLE box (inset 0, cover) and the
     carving's own opaque path naturally masks the portrait's outer edge —
     no inset/overscan math needed, matching the developer's exact spec
     (`scale = Math.max(size/portrait.width, size/portrait.height)` with
     `size = frame.displayWidth` — the whole frame, not an inner fraction). */
  .hart {
    position: relative; flex: 0 0 auto; width: 7cqw; aspect-ratio: 1;
    display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .hart :global(.art) { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .hframe { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .hart .pending {
    background: radial-gradient(circle closest-side, var(--glow) 0%, var(--glow) 55%, transparent 100%);
    opacity: 0.55;
  }
  .hinfo { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 0.6cqh; }
  .hname {
    font-family: Cinzel, serif; font-weight: 700; font-size: 2.7cqh; color: #eef2f8;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    display: flex; align-items: baseline; gap: 0.6cqw;
  }
  .lvup {
    font-family: Manrope, sans-serif; font-weight: 800; font-size: 1.8cqh; letter-spacing: 0.04em;
    color: #ffe08a; text-shadow: 0 0 10px rgba(255,200,80,0.7);
    animation: breathe 1.3s ease-in-out infinite;
  }
  .xpbar {
    height: 2.4cqh; border-radius: 999px; overflow: hidden;
    background: rgba(0,0,0,0.55); border: 1px solid rgba(200,170,110,0.35);
  }
  /* gold, not cyan/blue (the developer's ask) */
  .xpbar span {
    display: block; height: 100%; width: 0;
    background: linear-gradient(90deg, #d99320, #ffe08a);
    box-shadow: 0 0 8px rgba(255,214,120,0.55) inset;
    /* no transition: the width is set every frame of the XP count, and a
       transition would leave the bar trailing the count past its sound */
  }
  .xpgain { font-family: Manrope, sans-serif; font-size: 1.8cqh; color: #ffdf9e; letter-spacing: 0.03em; }
  .xpgain.max { font-weight: 800; letter-spacing: 0.08em; }

  /* CENTER — chest + gold, truly centred (`.inner`'s L/R insets are
     symmetric, so 50% here lines up with the frame's own top-centre gem) */
  .center {
    position: absolute; left: 50%; top: 19cqh; width: 30cqw; height: 58cqh;
    transform: translateX(-50%);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.3cqh;
  }
  /* Glow sits ON TOP of the chest (screen-blended, drawn after .chestimg in
     the DOM), small and anchored at the opening/interior — not a halo behind
     the whole silhouette. mix-blend-mode:screen only brightens, so it reads
     as the chest's own baked-in light intensifying rather than a new shape. */
  .chestglow {
    position: absolute; top: 34%; left: 50%; transform: translate(-50%, -50%);
    width: 34%; aspect-ratio: 1;
    background: radial-gradient(circle, rgba(255,225,150,0.85), rgba(255,190,90,0.3) 50%, transparent 75%);
    mix-blend-mode: screen;
    animation: breathe 2.4s ease-in-out infinite; pointer-events: none;
  }
  /* a lost fight's: dark, with no glow over it. The frame, the smoke and the bars below go crimson with it. */
  .chestimg.dim { filter: grayscale(0.92) brightness(0.42) drop-shadow(0 10px 20px rgba(0,0,0,0.6)); }
  .chestreward.defeat .pframe { filter: grayscale(0.5) sepia(0.7) hue-rotate(-38deg) saturate(1.9) brightness(0.68); }
  .chestreward.defeat .iframe, .chestreward.defeat .hframe, .chestreward.defeat .cframe { filter: grayscale(0.6) brightness(0.62); }
  .chestreward.defeat .smokebed::after { content: ""; position: absolute; inset: 0; background: rgba(74, 8, 16, 0.3); }
  .chestreward.defeat .xpbar { border-color: rgba(170, 60, 60, 0.4); }
  .chestreward.defeat .xpbar span { background: linear-gradient(90deg, #5c0f18, #b8323a); box-shadow: none; }
  .chestreward.defeat .xpgain { color: #e0a8a0; }
  .chestreward.defeat .pbtn img { filter: grayscale(0.5) sepia(0.6) hue-rotate(-38deg) saturate(1.6) brightness(0.72); }
  .chestreward.defeat .pbtn:not(.is-locked):hover img { filter: grayscale(0.5) sepia(0.6) hue-rotate(-38deg) saturate(1.6) brightness(0.95); }
  .chestimg { position: relative; width: 66%; max-height: 62%; object-fit: contain; filter: drop-shadow(0 10px 20px rgba(0,0,0,0.6)); }
  /* ONE row now (was two stacked rows) — see the markup comment for how the
     left-alignment-to-the-chest trick works. Icons: same SQUARE display box
     (height AND width, not just height — `object-fit:contain` keeps each
     icon's own aspect ratio inside that square, so unequal source aspect
     ratios can't make one visually bigger than the other). Numbers: same
     font-family/weight/size for both — colour is the only thing allowed to
     differ (gold stays golden, XP stays blue), per the developer's spec. */
  .rewardrow {
    position: relative; width: 66%;
    display: flex; align-items: center; justify-content: flex-start;
    margin-left: 2.4cqw;
  }
  .goldicon, .xpicon {
    height: 6cqh; width: 6cqh; object-fit: contain; flex-shrink: 0; margin-right: 0.6cqw;
  }
  .goldnum, .xpnum {
    font-family: Cinzel, serif; font-weight: 800; font-size: 3.6cqh;
    text-shadow: 0 2px 8px #000; white-space: nowrap;
  }
  .goldnum { color: #ffd867; margin-right: 1.8cqw; }
  .xpnum { color: #9fd0ff; }
  .xplabel {
    margin-left: 0.6cqw; font-family: Manrope, sans-serif; font-weight: 800; font-size: 1.9cqh;
    letter-spacing: 0.06em; text-transform: uppercase; color: #9fd0ff; text-shadow: 0 2px 8px #000; white-space: nowrap;
  }

  /* TOP-RIGHT — clock / best-time panel: pushed up into the corner (the
     freed space now that the title moved further down the centre) */
  .clock {
    position: absolute; right: 0.5cqw; top: 1cqh; width: 30cqw; aspect-ratio: 16/9;
  }
  .cframe { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
  .clockinner {
    position: absolute; inset: 16% 12%;
    display: flex; flex-direction: column; justify-content: center; gap: 5%;
  }
  .crow { display: flex; align-items: baseline; justify-content: space-between; gap: 6%; }
  .clabel { font-family: Cinzel, serif; font-weight: 700; font-size: 2.9cqh; color: #b9c6da; letter-spacing: 0.04em; }
  .cval { font-family: Manrope, sans-serif; font-weight: 800; font-size: 3.2cqh; color: #eef2f8; white-space: nowrap; }
  .cval img { width: 1em; height: 1em; object-fit: contain; vertical-align: -0.12em; margin-right: 0.25em; }
  .cval.hi { color: #7affc8; text-shadow: 0 0 10px rgba(120,255,200,0.4); }

  /* RIGHT (below clock) — 4 item drop slots (2×2), genuinely SQUARE, shrunk
     and pulled up right under the clock (was floating much lower). Each slot
     always carries the ornate frame (even empty — the standing convention).
     15cqw wide with a 1cqw column gap makes each slot 7cqw — the SAME size
     as a hero portrait's `.hart`, so every frame in the panel matches. */
  .items {
    position: absolute; right: 7.5cqw; top: 38cqh; width: 15cqw;
    display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: auto;
    justify-items: center; align-items: start; gap: 1.2cqh 1cqw;
  }
  .islot { position: relative; width: 100%; aspect-ratio: 1; overflow: hidden; }
  .islot.info { cursor: var(--cursor-pointer); }
  /* same bezel-free avatar-frame.png + full-cover treatment as `.hart`
     above (see its comment) — no dark bezel, so the icon covers the whole
     box (inset 0, cover) with no overscan/inset math needed. */
  /* NO ICON IN THIS SLOT — nothing dropped, or a drop with no art yet.
     Either way the slot used to be the frame over nothing at all, so the live
     battle scene behind the panel showed through the middle of it and it read
     as broken rather than as empty. This is the same shape an icon fills
     (inset 0, clipped by .islot's own overflow), in a muted colour and with no
     glow of its own — the glow belongs to the drop and is drawn over this, so
     a material still looks like something you were given. Deliberately flat
     and dark enough to sit under the frame art without competing with a real
     icon two slots over. */
  .ifill { position: absolute; inset: 0; background: #0d0d10; }
  .iglow { position: absolute; inset: 0; width: 100%; height: 100%; }
  .iart { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .iframe { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .islot span {
    position: absolute; left: 0; top: 102%; width: 100%;
    font-family: Manrope, sans-serif; font-size: 1.5cqh; color: #dbe3f0; text-align: center;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    text-shadow: 0 1px 3px #000;
  }

  /* under the slots, in the clock's own column */
  .matchnote {
    position: absolute; right: 1.5cqw; top: 66cqh; width: 28cqw; margin: 0; text-align: center;
    font: 700 2.2cqh/1.35 Manrope, sans-serif; color: #e8a33b; text-shadow: 0 1px 3px #000;
  }

  /* BOTTOM buttons — a centred pair (per the developer: closer together,
     roughly centred, toward the bottom), each on the developer's pill art */
  .btnrow {
    position: absolute; left: 50%; bottom: 1cqh; transform: translateX(-50%);
    display: flex; gap: 1.5cqw;
  }
  .pbtn {
    position: relative; height: 9.5cqh; min-width: 23cqw; padding: 0 1.8cqw;
    display: flex; align-items: center; justify-content: center;
    background: transparent; border: none; cursor: var(--cursor-pointer);
  }
  .pbtn img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
  .pbtn span {
    position: relative;
    font-family: Cinzel, serif; font-weight: 800; font-size: 3.2cqh; letter-spacing: 0.08em;
    color: #fff6da; text-shadow: 0 1px 3px #000;
  }
  .pbtn:not(.is-locked):hover img { filter: brightness(1.25); }
</style>
