<script lang="ts">
  // The onboarding tutorial on screen. One component for the three kinds of
  // step the server config holds (TutorialStep, src/game/types.ts):
  //
  //  - "dialogue": the conversation at the bottom (Dialogue.svelte).
  //  - "info":     a card with a title, descriptive text and Continue.
  //  - "point":    a pointer at ONE control and a dim over everything else.
  //                Only the control can be pressed; the dim swallows the rest.
  //                The caption is a conversation bar, in the narrator's voice.
  //
  // Dialogue and info steps show where their `at` says: the village (the
  // default) or a battle. Away from the village, a village step points at the
  // open screen's way out ("screen-close"), so a conversation never opens on
  // top of a half-finished x10 result; inside a battle it waits, unseen, for
  // the fight to end. A battle step outside a battle waits the same way.
  //
  // Nothing here can be skipped: the conversation has no Skip, Escape does
  // nothing while a step is up, and a pointer step ends only on the server's
  // fact (`requires`) or on a press of its LAST target.
  //
  // What it points at is decided every frame (targets.ts): the deepest of the
  // step's targets that is actually on top. When none is, nothing is dimmed
  // and nothing is blocked — a pointer the player cannot see must never also
  // be a lock they cannot get out of.
  import { onMount, untrack } from "svelte";
  import Dialogue from "../Dialogue.svelte";
  import Sprite from "../Sprite.svelte";
  import { blockCanvas } from "./blockCanvas";
  import { onTargetActed, pickTarget, pressOn, type TargetRect } from "./targets";
  import { stageBox, stageWords } from "../landscapeStage";
  import { pcLayout } from "../pcLayout";
  import { HOVER_MS, LOOK_MS } from "./look";
  import type { TutorialStep, TutorialTarget } from "../../../../src/game/types";

  let {
    step,
    inVillage,
    inBattle = false,
    playerName = "",
    onAdvance,
    onBattleLost = () => {},
    elementAt,
  }: {
    step: TutorialStep;
    /** The village with no screen open: where dialogue and info steps show. */
    inVillage: boolean;
    /** A battle is on screen: where `at: "battle"` steps show. */
    inBattle?: boolean;
    /** Substituted for `{name}` in any line or caption. */
    playerName?: string;
    /** The player finished a step the client may finish: a dialogue or info
     *  step, or a pointer step without `requires` whose last target was pressed.
     *  May return the ask: it settles once the answer has reached `step`. */
    onAdvance: () => unknown;
    /** In the village on one of the battle's steps (`battle`): the server
     *  decides where the tutorial goes. May return the ask, like onAdvance. */
    onBattleLost?: () => unknown;
    /** Test seam for `document.elementFromPoint`. */
    elementAt?: (x: number, y: number) => Element | null;
  } = $props();

  /** Where a dialogue/info step sends a player who is not in the village. */
  const BACK: TutorialTarget[] = [{ id: "screen-close", text: "Head back to the village to continue." }];
  /** Who says it: the narrator's bar like every other step, never a card of
   *  its own (the developer's call, 2026-10-03). A dialogue step has no
   *  `speaker` of its own - its lines carry theirs - so the knight says it. */
  const BACK_SPEAKER = { name: "Knight", portrait: "/ui/portraits/knight.webp?v=2" };

  /** Where a dialogue/info step is shown, and whether we are there now. */
  const at = $derived(step.at ?? "village");
  const inPlace = $derived(at === "anywhere" ? true : at === "battle" ? inBattle : inVillage);
  const showDialogue = $derived(step.kind === "dialogue" && inPlace);
  const showInfo = $derived(step.kind === "info" && inPlace);
  /** A village step during a fight, or a battle step outside one: say nothing
   *  until the player is where the step belongs. */
  const waiting = $derived(step.kind !== "point" && !inPlace && (inBattle || at === "battle"));

  const pathTargets = $derived<TutorialTarget[]>(
    step.kind === "point" ? (step.targets ?? [])
      : showDialogue || showInfo || waiting || at === "battle" ? []
      : BACK,
  );

  let found = $state<{ id: string; rect: TargetRect; reportsAct: boolean } | null>(null);
  let layer = $state<HTMLDivElement | null>(null);
  let vw = $state(typeof window === "undefined" ? 0 : window.innerWidth);
  let vh = $state(typeof window === "undefined" ? 0 : window.innerHeight);
  // Where the box the coach draws in starts, in client coordinates: 0 on a
  // desktop (the viewport), the stage's corner on a phone - this layer's
  // containing block there (landscapeStage.ts). Targets are measured in
  // client coordinates and drawn in the box's.
  let ox = $state(0);
  let oy = $state(0);
  /** Where a bar at the top starts, in the coach's box: under the PC battle
   *  HUD's turn order when that is on screen (it runs across the top middle,
   *  where the bar sat over it), else null - the bar's own top. */
  let topClear = $state<number | null>(null);

  function probe() {
    const ids = pathTargets.map((t) => t.id);
    if (ids.length === 0) {
      if (found) found = null;
      return;
    }
    // The blockers are part of the page too: without this, the dim left over
    // from the LAST target would be what elementFromPoint finds over the next.
    layer?.classList.add("probing");
    const next = pickTarget(ids, elementAt);
    layer?.classList.remove("probing");
    const view = stageBox();
    vw = view.width;
    vh = view.height;
    ox = view.left;
    oy = view.top;
    const order = document.querySelector(".pcb .tl")?.getBoundingClientRect();
    const clear = order && order.height > 0 ? Math.ceil(order.bottom - oy + 10) : null;
    if (clear !== topClear) topClear = clear;
    if (!sameTarget(found, next)) found = next;
  }

  function sameTarget(a: typeof found, b: typeof found): boolean {
    if (!a || !b) return a === b;
    const r = a.rect, s = b.rect;
    return (
      a.id === b.id &&
      Math.abs(r.left - s.left) < 0.5 && Math.abs(r.top - s.top) < 0.5 &&
      Math.abs(r.width - s.width) < 0.5 && Math.abs(r.height - s.height) < 0.5
    );
  }

  // Re-probe when the step changes, not just on the next frame.
  $effect(() => {
    void pathTargets;
    probe();
  });

  onMount(() => {
    // Every frame, because targets move without telling anyone: the village
    // camera pans, the world map's reveal zooms, a window slides in.
    const raf = window.requestAnimationFrame?.bind(window) ?? ((cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16));
    const cancel = window.cancelAnimationFrame?.bind(window) ?? window.clearTimeout.bind(window);
    let id = 0;
    const tick = () => {
      probe();
      id = raf(tick);
    };
    id = raf(tick);
    return () => cancel(id);
  });

  /** Escape closes screens and skips conversations; during a step it does neither. */
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && ((found && !left) || showDialogue || showInfo)) e.stopPropagation();
  }

  // A press of the step's LAST target asks to advance. For a step with no
  // `requires` that press IS the completion — "tap this enemy", "tap this
  // skill": things the server never sees on their own. For a step WITH one it
  // is only an ask, which the server refuses until its fact holds; the action
  // behind the press is usually still in flight, and the account-change effect
  // in App.svelte is what catches it. A press counts when it both starts and
  // ends on the target itself (`inTarget`). Read in the capture phase, before the target's own
  // handler, and never stopped: the press still does what it always does.
  //
  // Unless someone else took it. A press whose pointerdown was cancelled
  // (`preventDefault`) never reached the target: the victory screen's count
  // takes the first press to end itself and presses nothing with it. Counted
  // anyway, it completed "Select Continue" while the player stayed on the
  // victory screen, and the next step pointed at a village they could not
  // reach. The pointerdown is kept and asked at the RELEASE, because whoever
  // cancels it may be listening after the coach.
  const lastTargetId = $derived(step.kind === "point" ? (step.targets?.at(-1)?.id ?? null) : null);
  let pressStarted: PointerEvent | null = null;
  /**
   * Was the press on the target itself? The target's own rect — never the
   * margin the hole adds around it — with the control itself at the point
   * (`pressOn`, targets.ts). A press in that margin reached whatever was
   * beside the control, did nothing, and still completed the step: 5 px
   * beside "Heroes" moved the server on while the player stayed in the
   * village (2026-10-04). Measured against the target, not the hole: a marked
   * step (`mark`) has no hole at all, and used to be uncompletable because
   * every press read as outside it.
   *
   * Any of the target's registrations counts: a marked step's arrows say
   * "pick any enemy", and `found` is only the first enemy. Counting that one
   * alone left a press on any other enemy unnoticed, so the step stood
   * through the whole fight and its caption kept flipping between the line
   * and the step's body as the turns played out.
   */
  function inTarget(e: PointerEvent): boolean {
    return !!found && pressOn(found.id, e.clientX, e.clientY, elementAt);
  }
  function onPressStart(e: PointerEvent) {
    pressStarted = !left && !!found && found.id === lastTargetId && inTarget(e) ? e : null;
  }
  function onPressEnd(e: PointerEvent) {
    if (pressStarted && !pressStarted.defaultPrevented && found?.id === lastTargetId && !found.reportsAct && inTarget(e)) finish();
    pressStarted = null;
  }

  /**
   * A pointer step without `requires` is OVER the moment its last target is
   * pressed: the server takes the client's word for it. Until the next step
   * arrives, the coach says nothing about the one that ended. The answer can
   * take seconds to reach `step` - the press opens a screen, and mounting it
   * holds the page's thread while the reply waits (found live on 2026-10-04:
   * the advance POST answered in 10 ms, the Shop took ~3.5 s to mount, and
   * the follow-up account fetch landed ~2.4 s after that, under SwiftShader).
   * Meanwhile the open screen made `open-shop`'s OUTER target the deepest one
   * visible, so the pointer sent the player back out of the Shop with "Head
   * back to the village first." The hold lifts when the ask settles, so a
   * failed ask shows the step again instead of leaving the player with
   * nothing. A step WITH `requires` is only asking, and keeps its pointer.
   */
  let leaving = $state<string | null>(null);
  const left = $derived(leaving === step.id);
  function finish() {
    const asked = onAdvance();
    if (step.kind !== "point" || step.requires) return;
    hold(asked);
  }
  /** Say nothing about this step until `asked` settles (see `finish`). */
  function hold(asked: unknown) {
    const id = step.id;
    leaving = id;
    void Promise.resolve(asked).catch(() => {}).finally(() => { if (leaving === id) leaving = null; });
  }

  /**
   * A player in the VILLAGE on a step about a screen that is not open: a
   * reload puts them there, and so does leaving a fight. Walked on 2026-10-04:
   * every "leave this screen" step showed its caption with no ring, `summon-ok`
   * and the battle's steps showed nothing at all, and none of them could end.
   *
   *  - `endsInVillage`: the step only existed to get the player out of a
   *    screen, so it is done.
   *  - `battle`: the fight or its rewards are gone. Whether it was won is the
   *    server's to say (GameService.tutorialBattleLost): on past the rewards,
   *    or back to fight it again.
   *
   * ONE ask per arrival in the village: a failed one shows the step again and
   * is not repeated in a loop; leaving and coming back asks again.
   */
  let villageAsked: string | null = null;
  $effect(() => {
    const id = step.id;
    const lost = step.endsInVillage || step.battle;
    if (!lost || !inVillage) { villageAsked = null; return; }
    if (villageAsked === id) return;
    villageAsked = id;
    untrack(() => (step.endsInVillage ? finish() : hold(onBattleLost())));
  });
  /**
   * A step that asks the player to LOOK (`look`: the stats panel, the reward
   * slots) ends on any sign they did, as well as on the press above: a mouse
   * resting on the target for HOVER_MS, or LOOK_MS of the target simply being
   * on screen. A finger has no hover; its tap anywhere on the target is the
   * press above. The clock runs only while the step's own target is the one
   * pointed at, and starts again if it leaves the screen.
   */
  const looking = $derived(step.kind === "point" && !!step.look && !left && !!found && found.id === lastTargetId);
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  const stopHover = () => { if (hoverTimer) clearTimeout(hoverTimer); hoverTimer = null; };
  function lookedAt() { if (looking) finish(); }
  $effect(() => {
    if (!looking) { stopHover(); return; }
    const t = setTimeout(() => untrack(lookedAt), LOOK_MS);
    return () => { clearTimeout(t); stopHover(); };
  });
  function onPointerMove(e: PointerEvent) {
    if (!looking || e.pointerType === "touch") { stopHover(); return; }
    if (!inTarget(e)) { stopHover(); return; }
    hoverTimer ??= setTimeout(() => { hoverTimer = null; lookedAt(); }, HOVER_MS);
  }

  // A target that `reportsAct` ends the step when IT says it acted, never on
  // the press above. The world map's plaque is hit-tested by Phaser against
  // the frame it last drew, and the unlock reveal can leave its camera moving
  // after the plaque turns pressable: a press inside the ring then counted
  // here, Phaser found nothing under it, and the region menu never opened —
  // so the next step pointed into a menu that was not there.
  onMount(() => onTargetActed((id) => {
    if (id === lastTargetId && !left) finish();
  }));

  const PAD = 8;
  /**
   * A MARKED step draws its hint on the thing itself (Battle.svelte's arrows
   * over every enemy, its highlight on the bars), so the coach shows only the
   * caption: no hole, and therefore no dim and no blockers. It still resolves
   * `found`, which is what notices the press that completes the step.
   */
  const marked = $derived(!!step.mark);
  /** A `quiet` step waits in silence until the thing it names is on screen. */
  const hushed = $derived(!!step.quiet && !found);
  /** The target, in the coach's own box (see `ox`). */
  const tr = $derived(
    found ? { left: found.rect.left - ox, top: found.rect.top - oy, width: found.rect.width, height: found.rect.height } : null,
  );
  // Whole pixels, so the four blockers below meet exactly: rounded one by one,
  // a fractional hole left them a pixel apart or a pixel overlapping, and the
  // dim showed a hairline across the whole screen at the hole's edge.
  const hole = $derived(
    tr && !marked
      ? {
          left: Math.max(0, Math.floor(tr.left - PAD)),
          top: Math.max(0, Math.floor(tr.top - PAD)),
          right: Math.min(vw, Math.ceil(tr.left + tr.width + PAD)),
          bottom: Math.min(vh, Math.ceil(tr.top + tr.height + PAD)),
        }
      : null,
  );
  /** What the blockers leave open: the target itself, NOT the hole. The hole
   *  is drawn PAD wider for the ring and the dim; open, that margin let a
   *  press through to whatever lies beside the control. Rounded outwards, so
   *  no edge pixel of the control is ever covered. */
  const gap = $derived(
    tr && !marked
      ? {
          left: Math.max(0, Math.floor(tr.left)),
          top: Math.max(0, Math.floor(tr.top)),
          right: Math.min(vw, Math.ceil(tr.left + tr.width)),
          bottom: Math.min(vh, Math.ceil(tr.top + tr.height)),
        }
      : null,
  );
  /** The four click-blocking rectangles around the gap. They are clear: the
   *  DIM is one shape (`.dim`), because four translucent rectangles that meet
   *  edge to edge still draw a seam where they meet on a scaled display. */
  const blockers = $derived(
    gap
      ? [
          { left: 0, top: 0, width: vw, height: gap.top },
          { left: 0, top: gap.bottom, width: vw, height: Math.max(0, vh - gap.bottom) },
          { left: 0, top: gap.top, width: gap.left, height: gap.bottom - gap.top },
          { left: gap.right, top: gap.top, width: Math.max(0, vw - gap.right), height: gap.bottom - gap.top },
        ]
      : [],
  );
  /** The arrow sits above the target and points down, unless there is no room. */
  const ARROW = 46;
  const arrowBelow = $derived(hole ? hole.top < ARROW + 16 : false);
  const arrowX = $derived(hole ? (hole.left + hole.right) / 2 - ARROW / 2 : 0);
  const arrowY = $derived(hole ? (arrowBelow ? hole.bottom + 6 : hole.top - ARROW - 6) : 0);
  /** The conversation bar moves to the top when the target is in the lower half -
   *  and in the PC battle (`topClear`) it stands under the turn order whenever
   *  the target is not where it would stand: at the bottom it covered the
   *  heroes' plates (1280x680, 2026-10-19). */
  // twice that on a phone's stage, whose words are drawn twice as large (landscapeStage.css)
  const BAR_W = 720, BAR_H = 120;
  const barAtTop = $derived(
    topClear !== null
      ? !(hole && hole.top < topClear + BAR_H * stageWords() && hole.right > (vw - BAR_W * stageWords()) / 2 && hole.left < (vw + BAR_W * stageWords()) / 2)
      : hole ? (hole.top + hole.bottom) / 2 > vh * 0.55 : false,
  );
  /** Pointing the way back (a dialogue/info step away from the village). */
  const goingBack = $derived(pathTargets === BACK);
  const speaker = $derived(goingBack ? BACK_SPEAKER.name : (step.speaker ?? null));
  const portrait = $derived(goingBack ? BACK_SPEAKER.portrait : (step.portrait ?? null));
  /** A target's line: its PC wording on the PC layout, where it has one. */
  const targetLine = (t: TutorialTarget | undefined) => (t ? ($pcLayout && t.pcText ? t.pcText : t.text) : undefined);
  const caption = $derived(
    withName((found && targetLine(pathTargets.find((t) => t.id === found!.id))) ?? (goingBack ? BACK[0]!.text : step.body)),
  );
  /** The tutorial greets the player by name; the config writes `{name}`. */
  const withName = (t: string) => t.replaceAll("{name}", playerName);
  const lines = $derived((step.lines ?? []).map((l) => ({ ...l, text: withName($pcLayout && l.pcText ? l.pcText : l.text) })));
  const px = (n: number) => `${Math.round(n)}px`;
</script>

<svelte:window onkeydowncapture={onKey} onpointerdowncapture={onPressStart} onpointerupcapture={onPressEnd} onpointermovecapture={onPointerMove} />

{#if waiting || hushed || left}
  <!-- a village step while a fight is on, or a `quiet` step whose target has
       not appeared yet (the summon animation is still playing, the last enemy
       is still standing): nothing until it does. Or a pointer step the player
       has just finished, while the next one is on its way (`finish`). -->
{:else if showDialogue}
  <Dialogue {lines} onDone={onAdvance} skippable={false} typeSound />
{:else if showInfo}
  <div class="infowrap" use:blockCanvas role="presentation">
    <div class="info" role="dialog" aria-label={step.title}>
      <h3>{step.title}</h3>
      <p>{withName(step.body)}</p>
      <button class="cont" onclick={onAdvance}>Continue</button>
    </div>
  </div>
{:else}
  <div class="coach" bind:this={layer} data-target={found?.id ?? ""}>
    {#each blockers as b, i (i)}
      <div
        class="blk"
        use:blockCanvas
        role="presentation"
        style:left={px(b.left)} style:top={px(b.top)} style:width={px(b.width)} style:height={px(b.height)}
        onclick={(e) => { e.preventDefault(); e.stopPropagation(); }}
      ></div>
    {/each}
    {#if hole}
      <div
        class="dim"
        style:left={px(hole.left)} style:top={px(hole.top)}
        style:width={px(hole.right - hole.left)} style:height={px(hole.bottom - hole.top)}
      ></div>
      <div
        class="ring"
        style:left={px(hole.left)} style:top={px(hole.top)}
        style:width={px(hole.right - hole.left)} style:height={px(hole.bottom - hole.top)}
      ></div>
      <svg
        class="arrow" class:below={arrowBelow} viewBox="0 0 46 46" width={ARROW} height={ARROW}
        style:left={px(arrowX)} style:top={px(arrowY)} aria-hidden="true"
      >
        <path d="M17 2 H29 V22 H40 L23 43 L6 22 H17 Z" />
      </svg>
    {/if}

    <div class="bar" class:top={barAtTop} style:top={barAtTop && topClear !== null ? px(topClear) : undefined}>
      {#if portrait}
        <img class="portrait pimg" src={portrait} alt={speaker ?? ""} />
      {:else if step.sprite && !goingBack}
        <div class="portrait"><Sprite name={step.sprite} size={70} /></div>
      {/if}
      <div class="text">
        {#if speaker}<div class="who"><span class="speaker">{speaker}</span></div>{/if}
        <p>{caption}</p>
      </div>
    </div>
  </div>
{/if}

<style>
  /* Above every screen (Window 90, Summon 92, the ritual 92) AND the item
     panel (ItemInfoHost 960, over TextFieldOverlay's 950): at 150 the panel
     lay over the coach, so "Select Equip" drew its ring and arrow under the
     panel, the panel stayed bright in the dim and its SELL took a press
     (2026-10-19). Below the error toast (1200), which must stay readable and
     dismissable while a step is waiting. The coach's own conversation is its
     child, so it stands above the dim as before. */
  .coach { position: fixed; inset: 0; z-index: 965; pointer-events: none; }
  .blk {
    position: fixed;
    pointer-events: auto;
  }
  /* The dim: the hole itself, casting one shadow over everything around it. */
  .dim {
    position: fixed;
    pointer-events: none;
    border-radius: 12px;
    box-shadow: 0 0 0 200vmax rgba(0, 0, 0, 0.55);
  }
  .coach:global(.probing) .blk { pointer-events: none; }
  .ring {
    position: fixed;
    border: 2px solid var(--gold);
    border-radius: 12px;
    animation: ringpulse 1.1s ease-in-out infinite;
  }
  @keyframes ringpulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(244, 197, 66, 0.6); }
    50% { box-shadow: 0 0 0 9px rgba(244, 197, 66, 0); }
  }
  .arrow {
    position: fixed;
    fill: var(--gold);
    stroke: #1a1320;
    stroke-width: 2;
    filter: drop-shadow(0 3px 4px rgba(0, 0, 0, 0.6));
    animation: bob 0.9s ease-in-out infinite;
  }
  .arrow.below { transform: rotate(180deg); animation-name: bobup; }
  @keyframes bob { 50% { translate: 0 -8px; } }
  @keyframes bobup { 50% { translate: 0 8px; } }
  @media (prefers-reduced-motion: reduce) { .ring, .arrow { animation: none; } }

  /* The conversation bar: Dialogue.svelte's look, without its full-screen
     catch — the player's next tap belongs to the control, not to the bar. */
  .bar {
    position: fixed;
    left: 50%;
    bottom: max(18px, env(safe-area-inset-bottom));
    transform: translateX(-50%);
    width: min(720px, 94vw);
    display: flex; align-items: flex-end; gap: 12px;
    padding: 12px 16px;
    /* the PC battle HUD's panel, as Dialogue.svelte's box */
    background: linear-gradient(180deg, rgba(10, 22, 44, 0.92), rgba(2, 10, 22, 0.95));
    border: 1px solid #b8873a;
    border-radius: 6px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5);
  }
  .bar.top { bottom: auto; top: max(18px, env(safe-area-inset-top)); }
  .portrait { flex: 0 0 auto; margin-bottom: -6px; }
  .pimg {
    width: 72px; height: 72px; margin-bottom: 0; align-self: center;
    border-radius: 6px; border: 2px solid #b8873a; object-fit: cover;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
  }
  .text { flex: 1 1 auto; min-height: 52px; }
  .who { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
  .speaker { color: #f5d696; font: 700 15px/1.2 Cinzel, serif; letter-spacing: 0.06em; }
  .text p { color: #f0ebe0; font-size: 16px; line-height: 1.45; margin: 0; text-shadow: 0 1px 2px #000; }

  .infowrap {
    position: fixed; inset: 0; z-index: 965;
    display: grid; place-items: center;
    background: rgba(0, 0, 0, 0.55);
  }
  .info {
    width: min(440px, 90vw);
    padding: 18px 20px;
    background: linear-gradient(180deg, rgba(10, 22, 44, 0.96), rgba(2, 10, 22, 0.97));
    border: 1px solid #b8873a;
    border-radius: 6px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.55);
  }
  .info h3 { margin: 10px 0 6px; font: 700 18px Cinzel, serif; letter-spacing: 0.04em; color: #f5d696; }
  .info p { margin: 0 0 16px; color: #e8e4dc; line-height: 1.5; }
  .cont {
    display: block; margin-left: auto;
    padding: 8px 20px; border-radius: 999px; font-weight: 800;
    color: #1a1320; background: linear-gradient(135deg, var(--gold), #ffe49a); border: none;
  }
  /* The PC kit's lines, corners and black button; the sizes stay, the developer's words stand where they stood. */
  :global(html.pc) .bar, :global(html.pc) .info { border-radius: 0; background: var(--ob-win); border-color: var(--ob-line2); }
  :global(html.pc) .pimg { border-radius: 0; border-width: 1px; border-color: var(--ob-line2); }
  :global(html.pc) .speaker, :global(html.pc) .info h3 { color: var(--ob-head); }
  :global(html.pc) .cont { border-radius: 0; color: var(--obsidian-ink); background: var(--obsidian-fill); border: 1px solid var(--obsidian-line); font: 700 16px Cinzel, serif; }
  :global(html.pc) .ring, :global(html.pc) .dim { border-radius: 0; }
  @media (max-width: 560px) {
    .portrait { display: none; }
    .text p { font-size: 15px; }
  }
</style>
