<script lang="ts">
  /**
   * The battle HUD of the PC layout (pcLayout.ts; the developer's battle mockup
   * v2, approved 2026-10-16): the turn order as a row of diamonds at the top,
   * a compact panel in the bottom-right corner (the acting hero, skills 1-3
   * with their cooldowns, AUTO / SPEED), the combat log folded at the right
   * edge (L) and a line of the keys bottom left. What a cast would take is
   * drawn on the targets' own HP bars (Battle's hpShadow), never in a box here.
   *
   * Every press calls what Battle's own HUD calls (hudSkillClick, tapAuto,
   * onSpeed, pickTarget); every number is the server's - the turn order and
   * the damage are the engine's predictions (src/engine/preview.ts), the log
   * is the battle's own, cut at the turn the screen has played. An area spell,
   * a group buff and a self buff cast on their key or button; a one-target
   * skill is picked first, then its target: a press on it, or Tab and Space;
   * with nothing picked a press on an enemy (or Space on it) is the basic
   * attack (the developer, 2026-10-18). A skill's card - its reach, cooldown
   * and what it does (skillDescription.ts) - shows while the pointer is on
   * its button. Battle mounts
   * it on the PC layout, the tutorial's fight included (since 2026-10-19):
   * the tutorial's steps point at its SPEED (`battle-speedrow`) and its first
   * skill (`battle-skill0`), the ids the Phaser HUD registers on the phone.
   *
   * Below 1920x1080 it shrinks with the field, to no less than 0.8 of its size
   * (the mockup at 1366x768), anchored in its own corners.
   *
   * The Arena's fight is the same HUD (`pvp`): a strip under the turn order
   * names both players and carries ranked's turn clock (the server's number,
   * counted down between polls - in place of the clock the phone draws over
   * the turn order); on the opponent's turn the panel shows their acting hero
   * as theirs, with nothing to press; while a minigame runs, the panel, the
   * log and the keys step aside for it. No AUTO - a PvP fight has
   * none - and Esc opens the window that offers FORFEIT.
   *
   * The Arena's minigames (src/game/minigame.ts): the coming one is a gold
   * diamond in the turn order with the hourglass (ui/MinigameMark.svelte),
   * before the first turn of its round, with its reward beside it - or, while
   * that round is further off than the order reaches, a chip naming how many
   * rounds away it is. The blessings each
   * side holds are text lines under its name, never badges on a hero.
   *
   * In the box of battlePort.ts (`port`) it wears the PC windows' look
   * (ui/pcKit.css), and the pieces the whole screen draws on the canvas at its
   * corners stand here, in the top row of the field: the cog on the left, the
   * location and the clock on the right, the same way in from their edges. The
   * whole screen, the flag's other position, stays as it was.
   */
  import { onDestroy } from "svelte";
  import Kbd from "../ui/Kbd.svelte";
  import MinigameMark from "../ui/MinigameMark.svelte";
  import { skillIconUrl } from "../skillIcons";
  import SpellIconArt from "../SpellIconArt.svelte";
  import { UI_ICON } from "../ui/uiIcons";
  import { clockText } from "../arena/turnClock";
  import { tutTarget } from "../tutorial/targets";
  import PcCorners from "../ui/PcCorners.svelte";
  import { fieldZone, type FieldZone } from "./fieldZone";
  import { battleView, portChatLift, portHudScale, turnRowFit, wholeHudScale, PORT_CHAT_BUTTON_R } from "./battlePort";
  import { fightClockText, spreadPlates, placeSkills, placeCard, skillBoxes, plateFit, PLATE_H, type Box, type PcFigure, type TimelineUnit, type PcSkill, type LogLine, type PcVersus, type PcAlly, type PcMinigameMark } from "./pcBattle";

  let {
    order,
    actor = null,
    skills,
    targetName = null,
    autoUnlocked,
    autoActive,
    speed,
    log,
    logOpen = $bindable(false),
    onSkill,
    onSkillHover = () => {},
    onAuto,
    onSpeed,
    lift = false,
    pvp = false,
    versus = null,
    foeTurn = false,
    checking = false,
    allies = [],
    actorBox = null,
    actorId = null,
    figures = [],
    minigame = null,
    blessings = null,
    keys = true,
    elapsedSec = 0,
    mapLabel = null,
    onGear = () => {},
    lockTip = null,
    field = null,
  }: {
    /** The coming turns, the one acting now first. */
    order: TimelineUnit[];
    actor?: { name: string; portrait: string | null; element: string | null } | null;
    skills: PcSkill[];
    /** The target Tab has picked, if any. */
    targetName?: string | null;
    autoUnlocked: boolean;
    autoActive: boolean;
    speed: number;
    log: LogLine[];
    logOpen?: boolean;
    onSkill: (i: number) => void;
    /** The pointer on skill i (null: off it) - an area spell's shadow shows on every bar it would hit. */
    onSkillHover?: (i: number | null) => void;
    onAuto: () => void;
    onSpeed: (n: number) => void;
    /** The dev buttons stand in the bottom-left corner (the key line now sits top left, clear of them). */
    lift?: boolean;
    /** An Arena fight: no AUTO, and Esc names the forfeit. */
    pvp?: boolean;
    /** Who fights whom, and ranked's turn clock. */
    versus?: PcVersus | null;
    /** The acting unit is the opponent's: shown as theirs, nothing to press. */
    foeTurn?: boolean;
    /** A minigame owns the screen: the panel, log and keys step aside. */
    checking?: boolean;
    /** Every ally, with the x of its bars on the field: a plate under each one's feet. */
    allies?: PcAlly[];
    /** The acting hero's bars on the field (.battle px), null when nothing is ours to press: the skills stand by them. */
    actorBox?: { left: number; top: number } | null;
    /** The acting unit. */
    actorId?: string | null;
    /** Every living figure's boxes on the field (.battle px): the skills keep clear of them, the plates of the allies' feet. */
    figures?: PcFigure[];
    /** The coming minigame: where it sits in `order` (null: further off), its reward, how many rounds away. */
    minigame?: PcMinigameMark | null;
    /** Each side's blessing lines (pcBattle.ts blessingLines). */
    blessings?: { you: string[]; foe: string[] } | null;
    /** The line of keys bottom left (false: the tutorial's fight, played by pointer only). */
    keys?: boolean;
    /** The fight's clock (in the box this HUD draws it, the canvas on the whole screen). */
    elapsedSec?: number;
    /** The location's coordinate ("1-3"), null for a fight with no map. */
    mapLabel?: string | null;
    /** The cog: the canvas HUD's own pause window. */
    onGear?: () => void;
    /** A short word about AUTO ("Autoplay not unlocked"), beside it in the box. */
    lockTip?: string | null;
    /** In the box: where the figures' field lies in it (Battle.svelte's zone); null: the field fills the box. */
    field?: FieldZone | null;
  } = $props();
  const tall = $derived(!!blessings && (blessings.you.length > 0 || blessings.foe.length > 0));

  // the HUD's own scale: with the field below 1920x1080, never under 0.8
  let k = $state(1);
  let fieldW = $state(1920);
  let fieldH = $state(1080);
  let port = $state(false);
  /** The whole screen's scale: a place in the box is its place there, as a share of the box (--rx, --ry, Battle.svelte). */
  let wholeK = $state(1);
  function measure() {
    const v = battleView();
    port = v.port;
    fieldW = v.w;
    fieldH = v.h;
    k = v.port ? portHudScale(window.innerWidth, window.innerHeight, v.w, v.h) : wholeHudScale(v.w, v.h);
    wholeK = wholeHudScale(window.innerWidth, window.innerHeight);
  }
  measure();
  // in the box: as many turns as stand clear of the cog, the location and the clock
  const row = $derived(port ? turnRowFit({
    w: fieldW, k, pvp, turns: order.length,
    extra: minigame ? (minigame.at === null ? 190 : 100) : 0,
  }) : null);
  const turns = $derived(row ? order.slice(0, row.turns) : order);
  const TIP_W = 320;
  /**
   * The skill under the pointer (null: none). Its card shows while the pointer
   * is on its button - before any press (the developer, 2026-10-18); a picked
   * skill keeps its card while it waits for its target. A cast, a new turn or
   * a changed panel clears it (a button taken away under the pointer never
   * says it was left); a move of the pointer on a button sets it again.
   */
  let hoverI = $state<number | null>(null);
  const panelKey = $derived(`${actorId}|${skills.map((s) => `${s.id ?? ""}:${s.state}:${s.busy ? 1 : 0}`).join(",")}|${autoActive}|${foeTurn}`);
  $effect(() => { void panelKey; hoverI = null; });
  const hovered = $derived(hoverI === null ? null : (skills[hoverI]?.label ? skills[hoverI]! : null));
  const shown = $derived(hovered ?? skills.find((s) => s.selected && s.label) ?? null);
  /** A skill is picked and waits for its target: the other skills let a press through to the figure under them. */
  const aiming = $derived(skills.some((s) => s.selected));
  const fmt = (n: number) => n.toLocaleString("en-US");
  // the plates (300 px at k = 1), side by side where allies stand close - slim
  // where the full ones would stand over the lowest ally's feet (pcBattle.ts plateFit)
  const PLATE_W = 300;
  const lowestAlly = $derived(figures.filter((f) => f.side === "ally").flatMap((f) => f.boxes).reduce<number | null>((m, b) => (m == null || b.b > m ? b.b : m), null));
  const plate = $derived(plateFit(lowestAlly, fieldH, k));
  // under each ally's feet; only the chat's folded button, in the corner, is not stood on
  const plateX = $derived(spreadPlates(allies.map((a) => a.x), PLATE_W * plate.scale, 8, fieldW, 0));
  // the first card under the chat's folded button: the button stands over the cards (World.svelte)
  $effect(() => {
    if (!port) return;
    const first = Math.min(...plateX.filter((x): x is number => x != null));
    portChatLift.set(allies.length && first - (PLATE_W * plate.scale) / 2 < PORT_CHAT_BUTTON_R ? (PLATE_H + 10) * plate.scale : 0);
    return () => portChatLift.set(0);
  });

  // the HUD's own pieces the skills keep clear of (its own and the Phaser HUD's
  // buttons, not the dev row a player never has: the developer sees the player's layout),
  // read off the page once they are laid out; .battle px, as the figures
  let root = $state<HTMLDivElement | null>(null);
  let hudBoxes = $state<Box[]>([]);
  function measureHud() {
    if (!root) return;
    const o = root.getBoundingClientRect();
    const els = [...root.querySelectorAll(".tl, .vs, .log, .keys, .ctrl, .plate, .panel, .gear, .where"), ...document.querySelectorAll('.battle button.hotzone:not([aria-label="instakill"], [aria-label="sethp1"], [aria-label="forcecrit"], [aria-label="instalose"])')];
    hudBoxes = els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }));
  }
  $effect(() => {
    void plateX; void plate; void fieldW; void fieldH; void logOpen; void order.length; void checking; void tall; void versus; void actorBox; void foeTurn;
    const raf = requestAnimationFrame(measureHud);
    return () => cancelAnimationFrame(raf);
  });
  // the skills by the acting hero, where they cover no figure, no HUD and stay in the window (pcBattle.ts placeSkills)
  const place = $derived.by(() => {
    if (!actorBox) return null;
    const own = figures.find((f) => f.id === actorId)?.boxes ?? [];
    const actor = own.length
      ? { l: Math.min(...own.map((b) => b.l)), t: Math.min(...own.map((b) => b.t)), r: Math.max(...own.map((b) => b.r)), b: Math.max(...own.map((b) => b.b)) }
      : { l: actorBox.left, t: actorBox.top, r: actorBox.left, b: actorBox.top };
    // the chat's folded button, in its place or over the cards
    const chat = port ? [{ l: 0, t: fieldH - 14 - 48 - $portChatLift, r: PORT_CHAT_BUTTON_R, b: fieldH - $portChatLift }] : [];
    const obstacles = [...figures.flatMap((f) => f.boxes), ...hudBoxes, ...chat];
    if (!port) return placeSkills({ n: skills.length, actor, obstacles, view: { w: fieldW, h: fieldH }, k });
    // in the box, the place the whole screen would find, as a share of the box. A figure goes back onto the whole
    // screen's field, at that field's size for its height; the HUD stands at the same shares of the screen.
    const W = window.innerWidth, H = window.innerHeight, sx = W / fieldW, sy = H / fieldH, z = fieldZone(W, H);
    // the figures' field in the box: the box itself (fillZone), or a published scene's field past its sides (heightZone)
    const fk = field ? z.scale / field.scale : (z.scale * 1080) / fieldH;
    // a point of the box as a share of the figures' field
    const shareX = (x: number) => (field ? ((x - field.left) / field.scale) / (field.width ?? 1920) : x / fieldW);
    const shareY = (y: number) => (field ? ((y - field.top) / field.scale) / 1080 : y / fieldH);
    const onScreen = (b: Box): Box => ({ l: b.l * sx, t: b.t * sy, r: b.r * sx, b: b.b * sy });
    const figure = (b: Box): Box => {
      const cx = z.left + shareX((b.l + b.r) / 2) * 1920 * z.scale, cy = z.top + shareY((b.t + b.b) / 2) * 1080 * z.scale;
      const hw = ((b.r - b.l) / 2) * fk, hh = ((b.b - b.t) / 2) * fk;
      return { l: cx - hw, t: cy - hh, r: cx + hw, b: cy + hh };
    };
    const found = placeSkills({ n: skills.length, actor: figure(actor), obstacles: [...figures.flatMap((f) => f.boxes).map(figure), ...hudBoxes.map(onScreen), ...chat.map(onScreen)], view: { w: W, h: H }, k: wholeK });
    const back = { ...found, centres: found.centres.map((p) => ({ x: p.x / sx, y: p.y / sy })) };
    // brought back it may not clear what stands in the box to the px: then the box's own search
    const hits = skillBoxes(back, k).some((s) => obstacles.some((ob) => s.l < ob.r && s.r > ob.l && s.t < ob.b && s.b > ob.t));
    return hits ? placeSkills({ n: skills.length, actor, obstacles, view: { w: fieldW, h: fieldH }, k }) : back;
  });
  // the picked skill's card by the skills, covering no figure (pcBattle.ts placeCard);
  // its height is read off the card once drawn (it grows with a target's line)
  let tipEl = $state<HTMLDivElement | null>(null);
  let tipH = $state(120);
  $effect(() => {
    void shown; void targetName;
    const raf = requestAnimationFrame(() => { if (tipEl && tipEl.offsetHeight > 0) tipH = tipEl.offsetHeight; });
    return () => cancelAnimationFrame(raf);
  });
  const tipAt = $derived.by(() => {
    if (!place) return { left: 0, top: 0 };
    const obstacles = [...figures.flatMap((f) => f.boxes), ...hudBoxes, ...(coachBox ? [coachBox] : [])];
    return placeCard({ skills: skillBoxes(place, k), size: { w: TIP_W * k, h: tipH * k }, obstacles, view: { w: fieldW, h: fieldH }, gap: 12 * k });
  });

  // ranked's clock: the server's ms left as of its arrival, counted down here
  let now = $state(performance.now());
  const tick = setInterval(() => (now = performance.now()), 250);
  onDestroy(() => clearInterval(tick));
  const clock = $derived(versus?.clock ?? null);
  // The tutorial's conversation bar (TutorialCoach's .coach .bar), in .battle px like the HUD's
  // boxes: the skill's card keeps clear of it - at 1366x768 it was drawn over the knight's words
  // (tutorial step 23). Read on the clock's tick; written only when it moved.
  let coachBox = $state<Box | null>(null);
  $effect(() => {
    void now;
    const bar = document.querySelector(".coach .bar");
    const r = bar?.getBoundingClientRect();
    const o = root?.getBoundingClientRect();
    const next = r && o && r.width > 0 ? { l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top } : null;
    const same = next && coachBox ? next.l === coachBox.l && next.t === coachBox.t && next.r === coachBox.r && next.b === coachBox.b : next === coachBox;
    if (!same) coachBox = next;
  });
  const clockLeft = $derived(clock ? Math.max(0, clock.endsInMs - (now - clock.at)) : 0);
  const initial = (name: string) => name.charAt(0).toUpperCase();
  // the newest line in view: on opening, and as lines come
  let list = $state<HTMLUListElement | null>(null);
  $effect(() => { void log.length; void logOpen; if (list) list.scrollTop = list.scrollHeight; });
  // the box of battlePort.ts takes its new size after the window's event
  $effect(() => {
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  });
</script>

<svelte:window onresize={measure} />

<div class="pcb" class:checking class:port class:tiny={port && k < 1} style:--k={k} style:--whole-k={wholeK} style:--small="{12 / k}px" style:--u={port ? 0.5 : null} bind:this={root}>
  <!-- the top row's two ends, in the box: the same way in from the field's edges -->
  {#if port}
    <button class="gear" aria-label="gear" title="Settings" onclick={() => onGear()}><img src="/ui/equipment_v3/icons_ui/icon_settings.png?v=2" alt="" /></button>
    <div class="where">
      {#if mapLabel}<span class="loc">{mapLabel}</span>{/if}
      <span class="mclock">{fightClockText(elapsedSec)}</span>
    </div>
  {/if}

  <!-- the turn order -->
  {#if order.length}
    <div class="tl" class:pc-win-frame={port} aria-label="Turn order" style:left={row ? `${row.centre}px` : null}>
      {#if port}<PcCorners />{/if}
      <span class="lbl">TURN</span>
      {#each turns as u, i (`${i}:${u.id}`)}
        {#if minigame && minigame.at === i}
          <div class="dia mg" title={`Minigame - reward: ${minigame.reward}`} data-testid="mg-marker"><div class="in"><span class="ico"><MinigameMark size={32} /></span></div></div>
          <span class="mgtip">{minigame.reward.split(" ")[0]}<br />{minigame.reward.split(" ").slice(1).join(" ")}</span>
        {/if}
        <div class="dia" class:en={u.side === "enemy"} class:now={i === 0} title={i === 0 ? `${u.name} - acting now` : `${u.name} - in ${i} turn${i > 1 ? "s" : ""}`}>
          <div class="in">{#if u.portrait}<img src={u.portrait} alt="" />{:else}<b>{u.name.charAt(0)}</b>{/if}</div>
          <span class="n">{i === 0 ? "NOW" : i}</span>
        </div>
      {/each}
      {#if minigame && minigame.at === null}
        <span class="mgchip" data-testid="mg-chip" title={`Reward: ${minigame.reward}`}>MINIGAME IN {minigame.roundsAway} ROUND{minigame.roundsAway === 1 ? "" : "S"}</span>
      {/if}
    </div>
  {/if}

  <!-- PvP: who fights whom, and ranked's turn clock between them -->
  {#if versus}
    <div class="vs" class:pc-win-frame={port} class:low={!order.length} class:tall aria-label="Match">
      <div class="side you">
        <span class="av">{#if versus.you.avatar}<img src={versus.you.avatar} alt="" />{:else}<b>{initial(versus.you.name)}</b>{/if}</span>
        <span class="who2"><b class="nm">{versus.you.name}</b>{#each blessings?.you ?? [] as line (line)}<span class="bl" data-testid="bless-you">{line}</span>{/each}</span>
      </div>
      <div class="clock" class:mine={clock?.yourTurn} class:urgent={!!clock && clockLeft < 5000}>
        {clock ? clockText(clock.yourTurn, clockLeft, clock.opponentAway, clock.opponentLoading) : "VS"}
      </div>
      <div class="side foe">
        <span class="who2"><b class="nm">{versus.foe.name}</b>{#if versus.foe.rating != null}<span class="elo">Elo {versus.foe.rating}</span>{/if}{#each blessings?.foe ?? [] as line (line)}<span class="bl" data-testid="bless-foe">{line}</span>{/each}</span>
        <span class="av">{#if versus.foe.avatar}<img src={versus.foe.avatar} alt="" />{:else}<b>{initial(versus.foe.name)}</b>{/if}</span>
      </div>
    </div>
  {/if}

  <!-- the combat log, folded at the right edge -->
  <div class="log" class:open={logOpen}>
    <button class="logtab" onclick={() => (logOpen = !logOpen)} aria-expanded={logOpen}>
      <span>COMBAT LOG</span><Kbd k="L" />
    </button>
    {#if logOpen}
      <ul class:pc-win-frame={port} bind:this={list}>
        {#each log as l (l.key)}
          <li><span class="t">T{l.turn}</span>{#each l.parts as p, j (j)}<span class={p.c ?? ""}>{p.t}</span>{/each}</li>
        {:else}
          <li class="muted">Nothing has happened yet.</li>
        {/each}
      </ul>
    {/if}
  </div>

  <!-- the keys -->
  {#if keys}
  <div class="keys" class:pc-win-frame={port} class:lift aria-hidden="true">
    <span><Kbd k="1" /><Kbd k="2" /><Kbd k="3" />Skill</span>
    <span><Kbd k="Tab" />Next target</span>
    <span><Kbd k="Space" />Cast</span>
    {#if autoUnlocked && !pvp}<span><Kbd k="A" />Auto</span>{/if}
    <span><Kbd k="L" />Log</span>
    <span><Kbd k="Esc" />{pvp ? "Forfeit" : "Pause"}</span>
  </div>
  {/if}

  <!-- the skills by the acting hero (the developer's pick E1, 2026-10-17; placed
       clear of every figure, 2026-10-18): an arc under or beside it, the card
       of the skill under the pointer (else the picked one) beside them, clear
       of every figure too (placeCard). While a skill waits for its target the others
       let a press through to whatever is under them. Not while AUTO plays, and
       not on the opponent's turn - nothing is ours to press then. -->
  {#if actorBox && place && !foeTurn && !autoActive}
    <div class="arc">
      {#each skills as s, i (i)}
        {@const c = place.centres[i]}
        {#if c}
          <div class="slot" style:left="{c.x}px" style:top="{c.y}px" style:--ks={k * place.scale}>
            <button class="sk" class:sel={s.selected} class:cool={s.state === "cooldown"} class:locked={s.state === "locked"} class:busy={s.busy} class:through={aiming && !s.selected}
              use:tutTarget={i === 0 ? { id: "battle-skill0", ready: s.state === "ready" && !s.busy } : null}
              disabled={s.state === "locked"} title={s.label ? `${s.label}${s.state === "cooldown" ? ` - ready in ${s.turns} turn${s.turns === 1 ? "" : "s"}` : ""}` : "Locked"}
              aria-label={s.label ?? `Skill ${i + 1} locked`} onclick={() => onSkill(i)}
              onpointerenter={() => { hoverI = i; onSkillHover(i); }} onpointermove={() => { if (hoverI !== i) hoverI = i; }}
              onpointerleave={() => { if (hoverI === i) hoverI = null; onSkillHover(null); }}>
              {#if s.state !== "locked"}<span class="art"><SpellIconArt src={skillIconUrl(s.id)} dim={s.state === "cooldown" || s.busy} /></span>{:else}<img class="lock" src={UI_ICON.padlock} alt="" aria-hidden="true" />{/if}
              {#if s.state === "cooldown"}<span class="cd">{s.turns}</span>{/if}
              <span class="key"><Kbd k={`${i + 1}`} /></span>
            </button>
          </div>
        {/if}
      {/each}
    </div>
    {#if shown || targetName}
      <div class="tip" class:pc-win-frame={port} style:left="{tipAt.left}px" style:top="{tipAt.top}px" bind:this={tipEl}>
        {#if port}<PcCorners />{/if}
        {#if shown}
          <b class="tn">{shown.label}</b>
          {#if shown.reach || shown.cooldownText}<div class="meta">{[shown.reach, shown.cooldownText].filter(Boolean).join(" · ")}</div>{/if}
          {#if shown.description}<p class="desc">{shown.description}</p>{/if}
        {/if}
        {#if targetName}<div class="tt">Target <b class="tgt">{targetName}</b> <Kbd k="Tab" /> next <Kbd k="Space" /> cast</div>{/if}
      </div>
    {/if}
  {/if}

  <!-- the opponent's turn: who acts, and nothing to press -->
  {#if foeTurn && actor}
    <div class="panel foe" class:pc-win-frame={port}>
      <div class="pf">{#if actor.portrait}<img src={actor.portrait} alt="" />{:else}<b>{actor.name.charAt(0)}</b>{/if}</div>
      <div class="nm"><b>{actor.name}</b><span class="opp">Opponent's turn</span></div>
    </div>
  {/if}

  <!-- a plate under every ally's feet: who, HP, when it acts -->
  {#each allies as a, i (a.id)}
    {#if plateX[i] != null}
      <div class="plate" class:pc-win-frame={port} class:now={a.now} class:down={!a.alive} class:slim={plate.slim} style:left="{plateX[i]}px" style:--ps={plate.scale} style:--small={port ? `${12 / plate.scale}px` : null}>
        <span class="ppf">{#if a.portrait}<img src={a.portrait} alt="" />{:else}<b>{a.name.charAt(0)}</b>{/if}</span>
        <div class="pm">
          <b>{a.name}</b>
          <div class="php"><i style:width="{Math.max(0, Math.min(100, (100 * a.hp) / Math.max(1, a.maxHp)))}%"></i></div>
          <span class="phn">{fmt(Math.max(0, a.hp))} / {fmt(a.maxHp)}</span>
        </div>
        <span class="when">{#if !a.alive}DOWN{:else if a.now}<b>NOW</b>{:else if a.actsIn != null}IN<b>{a.actsIn}</b>{/if}</span>
      </div>
    {/if}
  {/each}

  <div class="ctrl">
    {#if !pvp}<button class:on={autoActive} class:lockd={!autoUnlocked} onclick={onAuto} title={autoUnlocked ? "Auto battle" : "Autoplay not unlocked"}>AUTO {#if autoUnlocked}<Kbd k="A" />{/if}</button>{/if}
    <button use:tutTarget={"battle-speedrow"} onclick={() => onSpeed(speed >= 3 ? 1 : speed + 1)} title="Battle speed">SPEED <b>x{speed}</b></button>
    {#if port && lockTip}<div class="locktip" role="status">{lockTip}</div>{/if}
  </div>
</div>

<style>
  .pcb { position: absolute; inset: 0; z-index: 400; pointer-events: none; font-family: Manrope, sans-serif; color: #e9e3d4; }
  .pcb button { pointer-events: auto; cursor: var(--cursor-pointer); font: inherit; }

  .tl {
    position: absolute; left: 50%; top: 10px; transform: translateX(-50%) scale(var(--k)); transform-origin: 50% 0;
    display: flex; align-items: center; gap: 8px; padding: 10px 28px; pointer-events: auto;
    background: linear-gradient(180deg, rgba(10, 22, 44, 0.92), rgba(2, 10, 22, 0.92));
    border: 1px solid #b8873a; border-radius: 6px;
  }
  .tl .lbl { font: 700 11px Manrope, sans-serif; letter-spacing: 0.16em; color: #8c9cb6; writing-mode: vertical-rl; transform: rotate(180deg); }
  .dia { position: relative; width: 48px; height: 48px; flex: none; }
  .dia .in { position: absolute; inset: 0; transform: rotate(45deg) scale(0.78); border: 2px solid #4f9cf0; border-radius: 6px; overflow: hidden; background: var(--ob-deep); }
  .dia.en .in { border-color: #e0564a; }
  .dia .in img, .dia .in b { position: absolute; inset: -20%; width: 140%; height: 140%; object-fit: cover; transform: rotate(-45deg); display: grid; place-items: center; font: 700 18px Cinzel, serif; color: #fff; }
  .dia.now { width: 64px; height: 64px; }
  .dia.now .in { border: 3px solid #ffe2a0; }
  /* the coming minigame: gold, with its reward beside it */
  .dia.mg .in { border-color: #f5d696; background: radial-gradient(#5a4310, #1c1508); box-shadow: 0 0 12px rgba(245, 214, 150, 0.8); }
  .dia.mg .ico { position: absolute; inset: 0; display: grid; place-items: center; transform: rotate(-45deg); }
  .mgtip { font: 700 10px Manrope, sans-serif; color: #f5d696; text-align: center; line-height: 1.15; margin: 0 2px 0 -2px; white-space: nowrap; }
  .mgchip { margin-left: 6px; padding: 4px 8px; border: 1px solid #b8873a; border-radius: 4px; font: 700 10px Manrope, sans-serif; letter-spacing: 0.08em; color: #f5d696; white-space: nowrap; }
  .dia .n { position: absolute; left: 0; right: 0; bottom: 4px; text-align: center; font: 800 10px Manrope, sans-serif; color: #fff; text-shadow: 0 1px 2px #000, 0 0 4px #000; }

  /* under the turn order (10px + its 86px box, at the HUD's scale) */
  .vs {
    position: absolute; left: 50%; top: calc(10px + 94px * var(--k)); transform: translateX(-50%) scale(var(--k)); transform-origin: 50% 0;
    width: 640px; height: 46px; box-sizing: border-box; padding: 0 8px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 14px;
    background: linear-gradient(180deg, rgba(10, 22, 44, 0.92), rgba(2, 10, 22, 0.92)); border: 1px solid #b8873a; border-radius: 6px;
  }
  .vs.low { top: 10px; }
  .vs.tall { height: 64px; }
  .vs .bl { font: 700 11px Manrope, sans-serif; letter-spacing: 0.03em; color: #a9d4ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .vs .foe .bl { color: #ffb3a8; }
  .vs .side { display: flex; align-items: center; gap: 9px; min-width: 0; }
  .vs .foe { justify-content: flex-end; text-align: right; }
  .vs .av { width: 32px; height: 32px; flex: none; border-radius: 50%; overflow: hidden; display: grid; place-items: center; background: var(--ob-deep); border: 2px solid #4f9cf0; }
  .vs .foe .av { border-color: #e0564a; }
  .vs .av img { width: 100%; height: 100%; object-fit: cover; }
  .vs .av b { font: 700 15px Cinzel, serif; color: #fff; }
  .vs .nm { display: block; font: 700 15px Cinzel, serif; color: #7fc0ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .vs .foe .nm { color: #ff8a7a; }
  .vs .who2 { display: flex; flex-direction: column; min-width: 0; line-height: 1.1; }
  .vs .elo { font-size: 11px; color: #8c9cb6; }
  .vs .clock { min-width: 190px; text-align: center; font: 700 15px Cinzel, serif; letter-spacing: 0.06em; color: #e9e3d4; white-space: nowrap; }
  .vs .clock.mine { color: #f5d696; }
  .vs .clock.urgent { color: #e8a33b; }

  /* a skill check owns the screen: what is pressed or read steps aside */
  .pcb.checking :is(.panel, .log, .keys, .arc, .tip, .plate, .ctrl) { display: none; }

  .log { position: absolute; right: 0; top: 140px; transform: scale(var(--k)); transform-origin: 100% 0; pointer-events: auto; display: flex; }
  .logtab {
    width: 46px; height: 260px; padding: 14px 0; border: 1px solid #b8873a; border-right: 0; border-radius: 8px 0 0 8px;
    background: rgba(1, 11, 22, 0.88); color: #d6b06c; display: flex; flex-direction: column; align-items: center; gap: 12px;
  }
  .logtab span { writing-mode: vertical-rl; font: 700 13px Cinzel, serif; letter-spacing: 0.16em; }
  .logtab:hover { color: #ffe2a0; border-color: #ffe2a0; }
  .log.open .logtab { border-radius: 8px 0 0 0; }
  .log ul { width: 380px; max-height: 460px; overflow-y: auto; margin: 0; padding: 10px 12px; list-style: none; display: flex; flex-direction: column; gap: 4px;
    background: rgba(1, 11, 22, 0.9); border: 1px solid #b8873a; border-right: 0; font-size: 13px; scrollbar-width: thin; }
  .log li { line-height: 1.35; padding: 3px 4px; border-radius: 4px; }
  .log li:hover { background: rgba(214, 176, 108, 0.08); }
  .log .t { color: #6f7f99; font-size: 11px; margin-right: 6px; }
  .log .ally { color: #7fc0ff; font-weight: 700; } .log .enemy { color: #ff8a7a; font-weight: 700; }
  .log .dmg { color: #ffd36a; font-weight: 800; } .log .heal { color: #7ef08f; font-weight: 800; } .log .crit { color: #ff9f4a; font-weight: 800; }
  .log .muted { color: #8c9cb6; }

  .keys {
    position: absolute; left: 18px; top: 110px; transform: scale(var(--k)); transform-origin: 0 0;
    display: flex; flex-direction: column; gap: 7px; padding: 10px 14px; border-radius: 8px;
    background: rgba(1, 11, 22, 0.78); border: 1px solid rgba(214, 176, 108, 0.35); font-size: 12px; color: #8c9cb6;
  }
  .keys span { display: inline-flex; gap: 5px; align-items: center; }

  /* the opponent's turn: a small card under the turn order */
  .panel.foe {
    position: absolute; left: 50%; top: 150px; transform: translateX(-50%) scale(var(--k)); transform-origin: 50% 0; pointer-events: none;
    display: flex; align-items: center; gap: 10px; padding: 8px 16px 8px 8px; border-radius: 10px;
    background: linear-gradient(180deg, rgba(40, 8, 10, 0.92), rgba(16, 4, 6, 0.95)); border: 1px solid #e0564a;
  }
  .panel.foe .pf { width: 44px; height: 44px; border-radius: 50%; overflow: hidden; border: 2px solid #e0564a; display: grid; place-items: center; background: var(--ob-deep); flex: none; }
  .panel.foe .pf img { width: 100%; height: 100%; object-fit: cover; }
  .panel.foe .nm { display: flex; flex-direction: column; }
  .panel.foe .nm > b { font: 700 15px Cinzel, serif; color: #ff8a7a; }
  .panel.foe .opp { font-size: 11px; color: #ff8a7a; }

  /* the skills by the acting hero: each button centred on its point, at the HUD's scale times the place's (pcBattle.ts placeSkills) */
  .arc { position: absolute; left: 0; top: 0; width: 0; height: 0; }
  .arc .slot { position: absolute; width: 0; height: 0; transform: scale(var(--ks)); transform-origin: 0 0; }
  .sk {
    position: relative; width: 56px; height: 56px; padding: 0; border-radius: 12%; overflow: visible;
    border: 3px solid #c9953f; background: #08090d; transition: transform 0.12s, border-color 0.12s;
  }
  /* the spell's tile (SpellIconArt): square, so no art is cut off, its line its own */
  .sk .art { position: absolute; inset: 0; }
  .sk:hover:not(:disabled) { border-color: #ffe2a0; transform: translateY(-2px); }
  .sk:active:not(:disabled) { transform: translateY(1px); }
  .sk.sel { border-color: #ffe2a0; transform: translateY(-4px); }
  .sk.locked { border-color: #3a4560; }
  /* the painted padlock (ui/uiIcons.ts, the icon pack of 2026-10-28), as tall
     as the drawn 21 px lock it replaced: the lock is 65 % of its picture */
  .sk .lock { position: absolute; left: 50%; top: 50%; width: 32px; height: 32px; margin: -16px 0 0 -16px; opacity: 0.8; }
  .sk .cd { position: absolute; inset: 0; display: grid; place-items: center; font: 800 24px Manrope, sans-serif; color: #fff; text-shadow: 0 2px 4px #000; }
  .sk .key { position: absolute; left: 50%; bottom: -10px; transform: translateX(-50%); display: flex; }
  .arc .sk { position: absolute; width: 96px; height: 96px; margin: -48px 0 0 -48px; border-width: 2px; box-shadow: 0 8px 20px rgba(0, 0, 0, 0.65); pointer-events: auto; }
  .arc .sk.sel { transform: scale(1.14); box-shadow: 0 0 0 4px rgba(255, 226, 160, 0.3), 0 0 30px rgba(255, 200, 100, 0.7); }
  .arc .sk .cd { font-size: 36px; }
  .arc .sk .key { bottom: -12px; }
  /* a skill picked, waiting for its target: the others let a press through to the figure under them (1-3 still switch) */
  .arc .sk.through { pointer-events: none; opacity: 0.6; }
  .tip {
    position: absolute; width: 320px; transform: scale(var(--k)); transform-origin: 0 0; padding: 11px 14px; border-radius: 10px;
    background: rgba(4, 10, 22, 0.94); border: 1px solid #b8873a; box-shadow: 0 12px 30px rgba(0, 0, 0, 0.6); font-size: 13px;
  }
  .tip .tn { font: 800 18px Cinzel, serif; color: #ffe2a0; }
  .tip .meta { margin-top: 3px; font: 700 11px Manrope, sans-serif; letter-spacing: 0.03em; color: #8c9cb6; }
  .tip .desc { margin: 7px 0 0; line-height: 1.4; color: #e9e3d4; }
  .tip .tt { margin-top: 8px; display: flex; align-items: center; gap: 5px; color: #8c9cb6; font-weight: 600; font-size: 12px; }
  .tip .tgt { color: #ff8a7a; }

  /* a plate under each ally's feet */
  .plate {
    position: absolute; bottom: 10px; width: 300px; height: 70px; transform: translateX(-50%) scale(var(--ps, var(--k))); transform-origin: 50% 100%;
    display: flex; align-items: center; gap: 10px; padding: 0 12px 0 8px; border-radius: 8px;
    background: linear-gradient(180deg, rgba(10, 24, 48, 0.92), rgba(2, 10, 22, 0.95)); border: 1px solid rgba(184, 135, 58, 0.6); box-shadow: 0 8px 20px rgba(0, 0, 0, 0.5);
  }
  .ppf { width: 54px; height: 54px; border-radius: 50%; overflow: hidden; border: 2px solid #4f9cf0; flex: none; display: grid; place-items: center; background: var(--ob-deep); }
  .ppf img { width: 100%; height: 100%; object-fit: cover; }
  .ppf b { font: 700 18px Cinzel, serif; color: #fff; }
  .pm { flex: 1; min-width: 0; }
  .pm > b { display: block; font: 700 15px Cinzel, serif; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .php { margin-top: 4px; height: 8px; border-radius: 4px; background: #142440; overflow: hidden; }
  .php i { display: block; height: 100%; background: linear-gradient(90deg, #3fae5a, #7ef08f); }
  .phn { display: block; margin-top: 3px; font: 700 11px Manrope, sans-serif; color: #cfd8e8; }
  .when { flex: none; width: 46px; text-align: center; font: 800 10px Manrope, sans-serif; letter-spacing: 0.08em; color: #8c9cb6; }
  .when b { display: block; font: 800 20px Manrope, sans-serif; color: #fff; letter-spacing: 0; }
  .plate.now { border: 2px solid #ffe2a0; box-shadow: 0 0 0 3px rgba(255, 226, 160, 0.15), 0 0 24px rgba(255, 200, 100, 0.35); }
  .plate.now .ppf { border-color: #ffe2a0; }
  .plate.now .when b { color: #ffe2a0; font-size: 15px; }
  .plate.down { filter: grayscale(1) brightness(0.6); }
  /* slim: where the full plate would stand over an ally's feet (pcBattle.ts plateFit) - name, bar and turn only */
  .plate.slim { height: 40px; gap: 8px; padding: 0 10px 0 6px; }
  .plate.slim .ppf { width: 30px; height: 30px; }
  .plate.slim .ppf b { font-size: 13px; }
  .plate.slim .pm > b { font-size: 13px; }
  .plate.slim .php { margin-top: 3px; height: 6px; }
  .plate.slim .phn { display: none; }
  .plate.slim .when { width: 40px; }
  .plate.slim .when b { display: inline; font-size: 14px; margin-left: 3px; }

  /* AUTO and SPEED under the stage and clock, top right */
  .ctrl { position: absolute; right: 16px; top: 100px; display: flex; gap: 8px; transform: scale(var(--k)); transform-origin: 100% 0; pointer-events: auto; }
  .ctrl button {
    height: 40px; padding: 0 12px; display: flex; align-items: center; gap: 8px;
    font: 700 13px Cinzel, serif !important; letter-spacing: 0.04em; color: #d6b06c; background: linear-gradient(180deg, #0f2140, #06122a);
    border: 1px solid #b8873a; border-radius: 4px;
  }
  .ctrl button:hover { color: #ffe2a0; border-color: #ffe2a0; }
  .ctrl button.on { color: #3e2606; background: linear-gradient(180deg, #ffd982, #cf8a2a); }
  .ctrl button.lockd { opacity: 0.55; }
  .ctrl button b { font-family: Manrope, sans-serif; }

  /* In the box of battlePort.ts the HUD is drawn smaller than the mockup's 0.8, its offsets with it, as on the whole
     screen; its small text stays 12 px on screen. */
  .pcb.port .tl { top: calc(12px * var(--k)); }
  .pcb.port .vs { top: calc((10px + 94px * var(--whole-k)) * var(--ry, 1)); }
  .pcb.port .vs.low { top: calc(12px * var(--k)); }
  .pcb.port .log { top: calc(140px * var(--ry, 1)); }
  .pcb.port .keys { left: calc(18px * var(--rx, 1)); top: calc(110px * var(--ry, 1)); }
  .pcb.port .panel.foe { top: calc(150px * var(--ry, 1)); }
  .pcb.port .ctrl { right: calc(16px * var(--rx, 1)); top: calc(100px * var(--ry, 1)); }
  .pcb.port .plate { bottom: calc(10px * var(--ry, 1)); }
  .pcb.tiny :is(.tl .lbl, .mgtip, .mgchip, .dia .n, .vs .bl, .vs .nm, .vs .elo, .vs .clock, .logtab span, .log ul, .log .t, .keys, .panel.foe .nm > b, .panel.foe .opp, .tip, .tip .tn, .tip .meta, .tip .tt, .pm > b, .plate.slim .pm > b, .phn, .when, .plate.slim .when b, .plate.now .when b, .ctrl button, .dia .in b, .ppf b, .vs .av b, .where > span, .locktip) { font-size: var(--small) !important; }
  .pcb.port :global(.kbd), .pcb.port :is(.tl .lbl, .mgtip, .mgchip, .dia .n, .vs .bl, .vs .elo, .log .t, .panel.foe .opp, .tip .meta, .phn, .when, .when b) { font-size: var(--small); }

  /* THE KIT IN THE BOX (ui/pcKit.css, the developer's brief of 2026-11-01): the windows' frame
     (`.pc-win-frame`, --u its scale), square corners, black buttons with a gold word, Cinzel titles.
     Colour says what it said: blue an ally, red a foe, the lit line who acts now. */
  .pcb.port :is(.tl, .vs, .log ul, .keys, .panel.foe, .plate) { border: 0; border-radius: 0; background: var(--ob-win); }
  .pcb.port :is(.gear, .ctrl button, .logtab) {
    border: 0; border-radius: 0; color: var(--obsidian-ink); background: var(--obsidian-fill);
    box-shadow: inset 0 0 0 1px var(--obsidian-line), 0 2px 6px rgba(0, 0, 0, 0.5);
  }
  .pcb.port :is(.gear, .ctrl button, .logtab):hover { color: var(--ob-title); background: linear-gradient(0deg, var(--ob-hover), var(--ob-hover)), var(--obsidian-fill); }
  .pcb.port :global(.kbd) { border: 1px solid var(--obsidian-line); border-bottom-width: 2px; border-radius: 0; color: var(--obsidian-ink); background: var(--obsidian-fill); }

  /* the top row: 72 design px, the cog and the plates on its middle line */
  .pcb.port .tl { box-sizing: border-box; height: 72px; padding: 0 24px; gap: 6px; }
  .pcb.port .tl .lbl { font: 700 13px Cinzel, Georgia, serif; color: var(--ob-head); letter-spacing: 0.14em; }
  .pcb.port .dia .in { border-radius: 0; background: var(--ob-deep); }
  .pcb.port .dia.now .in { border-color: #ffe2a0; box-shadow: 0 0 10px rgba(255, 226, 160, 0.45); }
  .gear {
    position: absolute; left: calc(18px * var(--k)); top: calc(20px * var(--k)); width: 56px; height: 56px; padding: 0;
    transform: scale(var(--k)); transform-origin: 0 0; display: grid; place-items: center;
  }
  .gear img { width: 32px; height: 32px; object-fit: contain; filter: sepia(0.6) saturate(1.1) brightness(0.95); }
  .where {
    position: absolute; right: calc(18px * var(--k)); top: calc(26px * var(--k)); display: flex; gap: 8px; height: 44px;
    transform: scale(var(--k)); transform-origin: 100% 0;
  }
  .where > span {
    display: grid; place-items: center; box-sizing: border-box; height: 44px; padding: 0 14px; min-width: 96px; white-space: nowrap;
    background: var(--ob-slot); box-shadow: inset 0 0 0 1px var(--ob-line2);
    font: 700 18px Cinzel, Georgia, serif; letter-spacing: 0.06em; color: var(--ob-head); font-variant-numeric: tabular-nums;
  }
  .where .mclock { min-width: 130px; color: var(--ob-title); }

  /* the strip under the turn order, and the opponent's turn */
  .pcb.port .vs .av, .pcb.port .panel.foe .pf { border-radius: 0; }
  .pcb.port .vs .clock { color: var(--ob-ink); }
  .pcb.port .vs .clock.mine { color: var(--ob-title); }

  /* AUTO and SPEED: on is the lit line, never a yellow fill */
  .pcb.port .ctrl { align-items: flex-start; flex-wrap: wrap; justify-content: flex-end; width: max-content; max-width: 300px; }
  .pcb.port .ctrl button { height: 44px; font: 700 14px Cinzel, Georgia, serif !important; }
  .pcb.port .ctrl button.on { color: #ffe2a0; background: linear-gradient(0deg, rgba(232, 196, 118, 0.26), transparent), var(--obsidian-fill); box-shadow: inset 0 0 0 2px #ffe2a0, 0 0 12px rgba(255, 226, 160, 0.3); }
  .locktip {
    flex-basis: 100%; padding: 6px 10px; text-align: right; font: 600 14px Manrope, sans-serif; color: var(--ob-ink);
    background: var(--ob-win); box-shadow: inset 0 0 0 1px var(--ob-line2);
  }

  /* the log and the keys */
  .pcb.port .logtab span { font: 700 14px Cinzel, Georgia, serif; }
  .pcb.port .log ul { font-size: 16px; }
  .pcb.port .log li:hover { background: var(--ob-hover); }
  .pcb.port .log li { border-radius: 0; }
  .pcb.port .keys { padding: 12px 14px; color: var(--ob-muted); font-size: 14px; }

  /* a skill's socket, as a tile in a window */
  .pcb.port .arc .sk {
    border: 0; border-radius: 0; background: var(--ob-deep);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.65);
  }
  /* the highlight is the same line, recoloured; a skill picked also lights the field around it */
  .pcb.port .arc .sk:hover:not(:disabled) { --spell-line: #ffe2a0; }
  .pcb.port .arc .sk.sel { --spell-line: #ffe2a0; box-shadow: 0 0 26px rgba(255, 226, 160, 0.6); }
  .pcb.port .arc .sk.locked { box-shadow: inset 0 0 0 1px var(--ob-line2), 0 8px 20px rgba(0, 0, 0, 0.65); }

  /* the card of a skill */
  /* The skill card over a live scene: SOLID, never the glass (fe981f33 made it 66-74 % see-through with a blur, and the
     figures and spells moving behind it showed through its words), and above every other part of the HUD - the
     plates and the controls come after it in the page (2026-11-10). */
  .pcb > .tip { z-index: 20; }
  .pcb.port .tip { border: 0; border-radius: 0; background: var(--ob-tip-solid); -webkit-backdrop-filter: none; backdrop-filter: none; }
  .pcb.port .tip { padding: 14px 18px; font-size: 16px; box-shadow: 0 0 0 1px #000, 0 0 0 calc(3px * var(--u)) var(--ob-frame-gold), 0 12px 30px rgba(0, 0, 0, 0.7), inset 0 0 0 1px var(--ob-line2); }
  .pcb.port .tip .tn { font: 700 19px Cinzel, Georgia, serif; color: var(--ob-title); }
  .pcb.port .tip .meta { font: 700 14px Manrope, sans-serif; color: var(--ob-muted); }
  .pcb.port .tip .desc { color: var(--ob-ink); }
  .pcb.port .tip .tt { font-size: 14px; color: var(--ob-muted); }

  /* the cards at the allies' feet */
  .pcb.port .plate { box-shadow: 0 0 0 1px #000, 0 0 0 2px var(--ob-frame-gold), 0 8px 20px rgba(0, 0, 0, 0.5), inset 0 0 0 1px var(--ob-line2); }
  .pcb.port .ppf { border-radius: 0; border: 1px solid var(--ob-line2); background: var(--ob-deep); }
  .pcb.port .pm > b { color: var(--ob-title); font-size: 16px; }
  .pcb.port .plate.slim .pm > b { font-size: 14px; }
  .pcb.port .php { border-radius: 0; background: var(--ob-deep); box-shadow: inset 0 0 0 1px var(--ob-line); }
  .pcb.port .phn { color: var(--ob-ink); }
  .pcb.port .when { color: var(--ob-muted); }
  .pcb.port .when b { color: var(--ob-ink); }
  .pcb.port .plate.now { border: 0; box-shadow: 0 0 0 1px #000, 0 0 0 2px #ffe2a0, 0 0 22px rgba(255, 226, 160, 0.3), inset 0 0 0 1px rgba(255, 226, 160, 0.55); }
  .pcb.port .plate.now .ppf { border-color: #ffe2a0; }
</style>
