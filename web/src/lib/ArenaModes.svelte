<script lang="ts">
  /**
   * What pressing the Arena on the world map opens: the colosseum itself.
   *
   * Since 2026-10-29 (the developer: the Arena on Nelychbo's level - the same
   * feeling, not a copy) the camera flies onto the Arena island as onto
   * Nelychbo, and the painted colosseum close up is the screen. Every mode is
   * a GATE on its own landmark (arena/arenaGates.ts), five in an even ring
   * round the colosseum: Ranked the royal gate, Casual the banner tower on the
   * right, the Leaderboard the tower on the left, the Arena Shop the purple
   * shrine and the Champion's Trial the star crystal in front. Each says what it is and how it stands (Elo, cost, time left,
   * points) without a press; hovered it lifts and a card says what it pays; a
   * gate that cannot be used is locked, greyed, with its reason (lockHint).
   *
   *  - RANKED and CASUAL open their panel on the right - the camera glides
   *    left to make room - with what the old cards had: the live queue (the
   *    search, how long, how wide the Elo window has opened), FIND MATCH and
   *    CANCEL; the casual difficulties with what each pays.
   *  - The TRIAL opens the Event window, the SHOP the Shop's ARENA SHOP tab,
   *    the LEADERBOARD the Ranking window.
   *
   * On a phone (no PC layout) the island is only the backdrop: five big gates
   * in a grid (three over two, the second row centred), and a gate's panel over them - the gates on the map would be a
   * few millimetres across. The way back is Adventure's own back arrow: it
   * closes an open panel first (`panel` is bindable), then goes to the map.
   *
   * On the PC layout 1 / 2 press Ranked's button and open Casual, as the old
   * cards' buttons did - nothing a click could not - and Esc closes an open panel before it closes the screen. No key cap.
   */
  import { onDestroy, onMount } from "svelte";
  import type { AccountView, CasualDifficultyView, RankedQueueView, TrialView } from "./api";
  import { pcLayout } from "./pcLayout";
  import { typingInto } from "./hotkeys";
  import { lockHint } from "./ui/lockHint";
  import { mapFile } from "./world/mapAssets";
  import { ARENA_ISLE, ARENA_PLAQUE, GATES, NO_TEAM, gateState, rankedQueued, type Gate, type GateId } from "./arena/arenaGates";
  import PcCorners from "./ui/PcCorners.svelte";

  let {
    account,
    difficulties = [],
    queue = null,
    energyCost = 6,
    busy = false,
    error = "",
    pvpOpen = true,
    loadTrial = null,
    onCasual,
    onQueue,
    onLeaveQueue,
    onTrial = null,
    onShop = null,
    onLeaderboard = null,
    onClose,
    onHome = null,
    panel = $bindable(null),
  }: {
    account: AccountView;
    difficulties?: CasualDifficultyView[];
    queue?: RankedQueueView | null;
    energyCost?: number;
    busy?: boolean;
    error?: string;
    /** The Arena's own gate (arenaGate.ts): the Trial's lock reads it. */
    pvpOpen?: boolean;
    /** The event's view (GET /api/trial) for the Trial's gate; null shows the gate without its countdown. */
    loadTrial?: (() => Promise<TrialView>) | null;
    onCasual: (difficulty: string) => void;
    onQueue: () => void;
    onLeaveQueue: () => void;
    /** The Champion's Trial: the Event window. */
    onTrial?: (() => void) | null;
    /** The Shop's ARENA SHOP tab. */
    onShop?: (() => void) | null;
    /** The Ranking window. */
    onLeaderboard?: (() => void) | null;
    /** Back to where the Arena was opened from (the world map). */
    onClose: () => void;
    /** The house: straight to the village. Adventure draws the house; kept for callers. */
    onHome?: (() => void) | null;
    /** The open gate's panel, or null: Adventure's back arrow closes it first. */
    panel?: GateId | null;
  } = $props();
  void onHome;

  const noTeam = $derived((account.activeTeam?.length ?? 0) === 0);
  const queued = $derived(rankedQueued(queue));
  const waited = $derived(Math.floor((queue?.waitedMs ?? 0) / 1000));
  const notice = $derived(noTeam ? NO_TEAM : error);

  // the event's view, and the server's clock carried forward for its countdown
  let trial = $state<TrialView | null>(null);
  let trialFailed = $state(false);
  let skew = 0;
  let now = $state(Date.now());
  let gone = false;
  onMount(() => {
    if (loadTrial) {
      loadTrial().then((v) => {
        if (gone) return;
        skew = v.serverNow - Date.now();
        now = v.serverNow;
        trial = v;
      }, () => { if (!gone) trialFailed = true; });
    } else trialFailed = true;
    const t = setInterval(() => (now = Date.now() + skew), 30_000);
    return () => clearInterval(t);
  });
  onDestroy(() => (gone = true));

  const facts = $derived({ account, queue, energyCost, trial, trialFailed, now, pvpOpen });
  const states = $derived(Object.fromEntries(GATES.map((g) => [g.id, gateState(g.id, facts)])) as Record<GateId, ReturnType<typeof gateState>>);

  function press(g: Gate) {
    if (states[g.id].lock) return; // lockHint stops the click itself; a key goes nowhere either
    if (g.opens === "panel") { panel = panel === g.id ? null : g.id; return; }
    if (g.id === "trial") onTrial?.();
    else if (g.id === "shop") onShop?.();
    else if (g.id === "board") onLeaderboard?.();
  }

  /** The PC layout's keys: Ranked's button, Casual. Not under a dialog over the screen (the ranked pick, a confirm). */
  function onKey(e: KeyboardEvent) {
    if (!$pcLayout || e.repeat || e.ctrlKey || e.altKey || e.metaKey || typingInto(e.target)) return;
    if (document.querySelector(".ui-blocker, [data-modal]")) return;
    if (e.key === "Escape") {
      // a panel closes first; the screen's own Esc (hotkeys.ts) reads defaultPrevented
      if (panel) { panel = null; e.preventDefault(); }
      return;
    }
    if (e.key === "1") {
      if (queued) { if (!busy) onLeaveQueue(); }
      else if (!busy && !noTeam) { panel = "ranked"; onQueue(); }
    } else if (e.key === "2") { if (!busy && !noTeam) panel = "casual"; }
  }
  // capture: ahead of App's own window listener, so a panel's Esc is never also the screen's
  onMount(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const map4096 = mapFile(4096, "jpg");
  const gate = (id: GateId) => GATES.find((g) => g.id === id)!;
</script>

{#snippet medal(g: Gate)}
  <span class="med"><img class:onblack={g.onBlack} src={g.icon} alt="" /></span>
{/snippet}

{#snippet statusLine(id: GateId, short = false)}
  {@const s = states[id]}
  <!-- short: a phone tile keeps the line's first part ("ends in 13d 23h") -->
  <span class="st">{#if s.live}<span class="live"></span>{/if}{short ? s.status.split(" · ")[0] : s.status}</span>
{/snippet}

<div
  class="ah" class:pc={$pcLayout} class:phone={!$pcLayout} class:open={!!panel}
  role="dialog" aria-label="Arena"
  style:--fx={ARENA_ISLE.focusX} style:--fy={ARENA_ISLE.focusY} style:--iw={ARENA_ISLE.w} style:--ih={ARENA_ISLE.h}
>
  <div class="ahmap" style:background-image="url({map4096})">
    <!-- the map's own plaque, named as the world map names it -->
    <span class="ahplq" style:left="{ARENA_PLAQUE.cx * 100}%" style:top="{ARENA_PLAQUE.cy * 100}%" style:--fs={ARENA_PLAQUE.fontFrac}>ARENA</span>
    {#if $pcLayout}
      {#each GATES as g (g.id)}
        {@const s = states[g.id]}
        <button
          class="gate" class:big={g.big} class:sel={panel === g.id} class:lock={!!s.lock} class:right={g.x > ARENA_ISLE.focusX}
          style:left="{g.x * 100}%" style:top="{g.y * 100}%"
          aria-label={s.lock ? `${g.name} - locked. ${s.lock}` : `${g.name}. ${s.status}`}
          use:lockHint={s.lock}
          onclick={() => press(g)}
        >
          {@render medal(g)}
          {#if s.lock}<img class="lk" src="/ui/icons/padlock.png" alt="" />{/if}
          <span class="ban">{g.name}</span>
          <!-- No line under the name (the developer, 2026-10-31): what it says now lives in the hover card. -->
          {#if !s.lock}
            <span class="card" role="tooltip"><b>{g.name}</b>{g.blurb}<em class="cst">{s.status}</em></span>
          {/if}
        </button>
      {/each}
    {/if}
  </div>
  <div class="ahshade"></div>

  {#if !$pcLayout}
    <h2 class="ahtitle">ARENA</h2>
    {#if !panel}
      <div class="ahgrid">
        {#each GATES as g (g.id)}
          {@const s = states[g.id]}
          <button
            class="tile" class:lock={!!s.lock}
            aria-label={s.lock ? `${g.name} - locked. ${s.lock}` : `${g.name}. ${s.status}`}
            use:lockHint={s.lock}
            onclick={() => press(g)}
          >
            {@render medal(g)}
            <span class="tx"><b>{g.id === "trial" ? "TRIAL" : g.id === "board" ? "LEADERS" : g.id === "shop" ? "SHOP" : g.name}</b>{@render statusLine(g.id, g.id === "trial")}</span>
            {#if s.lock}<img class="lk" src="/ui/icons/padlock.png" alt="" />{/if}
          </button>
        {/each}
      </div>
    {/if}
  {/if}

  {#if panel === "ranked" || panel === "casual"}
    {@const g = gate(panel)}
    <aside class="panel" class:pc-win-frame={$pcLayout} aria-label={g.name}>
      {#if $pcLayout}<PcCorners />{/if}
      <div class="pscroll">
      <div class="phd">{@render medal(g)}<h3>{g.name}</h3></div>
      <p class="pblurb">{g.blurb}</p>
      {#if panel === "ranked"}
        <div class="pstats">
          <div><small>YOUR ELO</small><b>{account.pvpRating}</b></div>
          <div><small>WON - LOST</small><b>{account.pvpWins ?? 0} - {account.pvpLosses ?? 0}</b></div>
        </div>
        {#if queued}
          <div class="pqueue"><span class="live"></span>Searching... {waited}s<span class="prange">Elo window ±{Math.round(queue?.range ?? 0)}</span></div>
          <button class="cta ghost" onclick={onLeaveQueue} disabled={busy}>CANCEL</button>
        {:else}
          <button class="cta" onclick={onQueue} disabled={busy} use:lockHint={noTeam ? NO_TEAM : null}>FIND MATCH</button>
        {/if}
      {:else}
        <div class="pstats">
          <div><small>COST</small><b><img class="pic" src="/hud/energy.png" alt="energy" />{energyCost}</b></div>
          <div><small>YOUR ENERGY</small><b>{account.energy}</b></div>
        </div>
        {#each difficulties as d (d.id)}
          <button class="drow" aria-label={d.label} onclick={() => onCasual(d.id)} disabled={busy} use:lockHint={states.casual.lock}>
            <span class="dl">{d.label}</span>
            <span class="dr"><img class="pic" src="/hud/gold.png" alt="gold" />{d.reward.gold} · +{d.reward.playerXp} XP</span>
          </button>
        {/each}
      {/if}
      {#if notice}<p class="pnote">{notice}</p>{/if}
      </div>
    </aside>
  {/if}
</div>

<style>
  /* Over the world map, under Adventure's own HUD (z 4: the energy, the house, the back arrow, VILLAGE). */
  .ah {
    position: absolute; inset: 0; z-index: 3; overflow: hidden; container-type: size; background: #04070c;
    --top: 0px; --pw: 0px; --gap: 0px;
    animation: ahin 0.28s ease-out both;
  }
  /* arriving from the camera's flight onto the island: the close-up fades in over it */
  @keyframes ahin { from { opacity: 0; } }
  .ah.pc { --top: 76px; }
  .ah.pc.open { --pw: min(520px, 40cqw); --gap: 36px; }

  /* The map, as tall as fills the height under the bar with the island's band
     (91 % of it), no taller than lets the island fit the width left of an open
     panel; its focus point in the middle of that space. Gates are fractions
     of the map, so they stay on their landmarks at every size, and glide with
     it when a panel opens. */
  .ahmap {
    --free: calc(100cqw - var(--pw) - var(--gap));
    --mh: min(calc((100cqh - var(--top)) * 0.91 / var(--ih)), calc(var(--free) * 0.94 / (var(--iw) * 4096 / 2284)));
    position: absolute; height: var(--mh); aspect-ratio: 4096 / 2284;
    left: calc(var(--free) / 2 - var(--fx) * var(--mh) * 4096 / 2284);
    top: calc(var(--top) + (100cqh - var(--top)) / 2 - var(--fy) * var(--mh));
    background-size: 100% 100%; filter: brightness(0.86) saturate(0.95);
    transition: left 0.45s cubic-bezier(0.3, 0.7, 0.2, 1), height 0.45s cubic-bezier(0.3, 0.7, 0.2, 1), top 0.45s cubic-bezier(0.3, 0.7, 0.2, 1);
  }
  .ahshade { position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(ellipse 50% 58% at 50% 56%, transparent 55%, rgba(0, 0, 0, 0.6)), linear-gradient(180deg, rgba(0, 0, 0, 0.45), transparent 18%); }
  .ah.open .ahshade { background: radial-gradient(ellipse 40% 58% at calc((100% - var(--pw) - var(--gap)) / 2) 56%, transparent 55%, rgba(0, 0, 0, 0.62)), linear-gradient(180deg, rgba(0, 0, 0, 0.45), transparent 18%); }
  .ahplq { position: absolute; translate: -50% -50%; pointer-events: none; white-space: nowrap; line-height: 1; z-index: 1;
    font: 900 calc(var(--fs) * var(--mh)) Cinzel, Georgia, serif; color: #14100a; text-shadow: 0 0 0.18em #fbeecb; }

  /* ---- a gate: a gilded medallion on the colosseum, its name on a royal-blue ribbon, its state under it */
  .gate {
    --med: clamp(52px, calc(var(--mh) * 0.04), 104px);
    --fz: clamp(13px, calc(var(--mh) * 0.0079), 20px);
    position: absolute; z-index: 2; translate: -50% calc(var(--med) / -2);
    display: flex; flex-direction: column; align-items: center;
    padding: 0; border: 0; background: none; cursor: var(--cursor-pointer); color: inherit;
  }
  .gate.big { --med: clamp(64px, calc(var(--mh) * 0.052), 132px); }
  .med {
    position: relative; width: var(--med); height: var(--med); border-radius: 50%; display: grid; place-items: center; box-sizing: border-box;
    background: radial-gradient(circle at 50% 40%, #1d2f7a, #070c24 70%); border: 3px solid #e3bd6e;
    box-shadow: 0 0 0 3px #0b1438, 0 0 0 5px #8a6a2c, 0 8px 18px rgba(0, 0, 0, 0.85);
    transition: transform 0.15s, border-color 0.15s, box-shadow 0.15s;
  }
  .med img { width: 86%; height: 86%; object-fit: contain; filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.7)); }
  /* an icon painted on black: its black is the medallion's own dark */
  .med img.onblack { mix-blend-mode: screen; width: 70%; height: 90%; filter: none; }
  .ban {
    margin-top: calc(var(--fz) * -0.5); position: relative; padding: calc(var(--fz) * 0.35) calc(var(--fz) * 1.3) calc(var(--fz) * 0.4);
    font: 800 var(--fz) Cinzel, serif; letter-spacing: 0.06em; color: var(--gold-hi); white-space: nowrap;
    background: linear-gradient(180deg, #23378a, #101c54); border-top: 2px solid #e3bd6e; border-bottom: 2px solid #e3bd6e;
    clip-path: polygon(0 0, 100% 0, 94% 50%, 100% 100%, 0 100%, 6% 50%); text-shadow: 0 2px 2px #000;
  }
  .st {
    margin-top: 4px; padding: 2px 10px; border-radius: 999px; background: rgba(3, 6, 16, 0.82); border: 1px solid rgba(227, 189, 110, 0.45);
    font: 700 max(12px, calc(var(--fz) * 0.74)) Manrope, sans-serif; color: #f3ead6; white-space: nowrap; display: flex; gap: 6px; align-items: center;
  }
  .live { width: 8px; height: 8px; border-radius: 50%; background: #6ac87a; box-shadow: 0 0 6px #6ac87a; animation: ahpulse 1s infinite; flex: none; }
  @keyframes ahpulse { 50% { opacity: 0.3; } }
  .gate:hover .med, .gate:focus-visible .med { transform: scale(1.1); border-color: #fff2c4;
    box-shadow: 0 0 0 3px #0b1438, 0 0 0 6px #f5d696, 0 0 34px rgba(255, 214, 120, 0.95), 0 0 90px rgba(255, 214, 120, 0.35); }
  .gate:hover .ban, .gate:focus-visible .ban { filter: brightness(1.25); }
  .gate.sel .med { border-color: #fff; box-shadow: 0 0 0 3px #0b1438, 0 0 0 6px #7fd6ff, 0 0 36px rgba(127, 214, 255, 0.9); }
  .gate.lock { cursor: var(--cursor); }
  .gate.lock .med { border-color: #5b626d; box-shadow: 0 0 0 3px #15181c, 0 0 0 5px #3a4049, 0 8px 18px rgba(0, 0, 0, 0.85); transform: none; }
  .gate.lock .med img { filter: grayscale(1) brightness(0.45); }
  .gate.lock .ban { background: linear-gradient(180deg, #353a44, #1d2028); color: #9aa1ac; border-color: #6b717c; filter: none; }
  .gate .lk { position: absolute; top: calc(var(--med) * 0.55); left: calc(50% + var(--med) * 0.18); width: calc(var(--med) * 0.46); height: calc(var(--med) * 0.46); pointer-events: none; }
  /* the hover card: beside the medallion, toward the island's middle */
  .card {
    position: absolute; left: calc(50% + var(--med) * 0.62); top: 0; width: clamp(220px, calc(var(--mh) * 0.13), 320px);
    padding: 12px 16px 14px; border-radius: 8px; text-align: left; pointer-events: none; opacity: 0; translate: 0 6px;
    background: linear-gradient(180deg, rgba(14, 24, 52, 0.97), rgba(6, 12, 30, 0.97)); border: 1px solid #b8873a; box-shadow: 0 12px 30px rgba(0, 0, 0, 0.7);
    font: 500 clamp(12px, calc(var(--fz) * 0.76), 15px)/1.45 Manrope, sans-serif; color: #d8d2c4; white-space: normal;
    transition: opacity 0.14s, translate 0.14s; z-index: 3;
  }
  .gate.right .card { left: auto; right: calc(50% + var(--med) * 0.62); }
  .card b { display: block; margin-bottom: 4px; font: 800 clamp(13px, var(--fz), 17px) Cinzel, serif; letter-spacing: 0.08em; color: var(--gold-hi); }
  .cst { display: block; margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(199, 154, 78, 0.4); font-style: normal; font-weight: 700; color: #f3ead6; }
  .gate:hover .card, .gate:focus-visible .card { opacity: 1; translate: 0 0; }
  .gate:hover { z-index: 5; }

  /* ---- the panel of an open gate (PC: right of the island) */
  .panel {
    position: absolute; z-index: 4; right: 18px; top: calc(var(--top) + 96px); max-height: calc(100% - var(--top) - 96px - 18px); width: var(--pw); box-sizing: border-box; padding: 26px 30px;
    border-radius: 10px; background: linear-gradient(180deg, rgba(12, 22, 50, 0.97), rgba(5, 10, 26, 0.97)); border: 2px solid #b8873a;
    box-shadow: 0 0 0 4px rgba(4, 8, 20, 0.9), 0 20px 60px rgba(0, 0, 0, 0.8); overflow-y: auto;
    animation: panelin 0.3s cubic-bezier(0.3, 0.7, 0.2, 1) both;
    --med: 72px;
  }
  @keyframes panelin { from { opacity: 0; translate: 40px 0; } }
  .phd { display: flex; align-items: center; gap: 16px; }
  .phd h3 { margin: 0; font: 800 32px Cinzel, serif; letter-spacing: 0.06em; color: var(--gold-hi); }
  .pblurb { font: 500 16px/1.5 Manrope, sans-serif; color: #b9c2d2; margin: 14px 0 20px; }
  .pstats { display: flex; gap: 14px; }
  .pstats div { flex: 1; padding: 10px 14px; border-radius: 8px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(227, 189, 110, 0.3); }
  .pstats small { display: block; font: 700 12px Manrope, sans-serif; letter-spacing: 0.12em; color: #8f9db4; }
  .pstats b { display: flex; align-items: center; gap: 6px; font: 800 26px Cinzel, serif; color: #fff; }
  .pic { width: 1em; height: 1em; object-fit: contain; }
  .pqueue { margin-top: 18px; display: flex; align-items: center; gap: 10px; font: 700 18px Manrope, sans-serif; color: #f3ead6; }
  .prange { margin-left: auto; font-size: 14px; color: #9fb0c8; }
  .cta {
    width: 100%; margin-top: 22px; height: 64px; border-radius: 8px; border: 2px solid #f5d696; cursor: var(--cursor-pointer);
    background: linear-gradient(180deg, #2a3f8f, #142463); font: 800 22px Cinzel, serif; letter-spacing: 0.1em; color: #ffe9b0;
  }
  .cta:hover:not(:disabled):not(.is-locked) { filter: brightness(1.15); box-shadow: 0 0 20px rgba(245, 214, 150, 0.35); }
  .cta.ghost { background: transparent; border-color: #a78343; color: #e9e3d4; }
  .drow {
    width: 100%; margin-top: 14px; height: 70px; border-radius: 8px; border: 2px solid #a78343; cursor: var(--cursor-pointer);
    background: linear-gradient(180deg, #13244e, #0a1430); display: flex; align-items: center; justify-content: space-between; padding: 0 20px;
    color: #f3ead6;
  }
  .drow .dl { font: 800 20px Cinzel, serif; }
  .drow .dr { font: 700 15px Manrope, sans-serif; color: #c9cfda; display: flex; align-items: center; gap: 6px; }
  .drow:hover:not(:disabled):not(.is-locked) { border-color: var(--gold-hi); box-shadow: 0 0 18px rgba(255, 214, 120, 0.45); filter: brightness(1.15); }
  .cta:disabled, .drow:disabled, .cta:global(.is-locked), .drow:global(.is-locked) { filter: grayscale(0.8) brightness(0.6); cursor: var(--cursor); }
  .pnote { margin: 18px 0 0; font: 700 15px Manrope, sans-serif; color: #e8a33b; }
  /* a short PC window (1280x680): the same panel, tighter, so Casual's three rows fit */
  @media (max-height: 820px) {
    .ah.pc .panel { --med: 56px; }
    .ah.pc .pscroll { padding: 18px 24px; }
    .ah.pc .phd h3 { font-size: 26px; }
    .ah.pc .pblurb { font-size: 14px; margin: 10px 0 12px; }
    .ah.pc .pstats div { padding: 6px 12px; }
    .ah.pc .pstats b { font-size: 21px; }
    .ah.pc .drow { height: 54px; margin-top: 10px; }
    .ah.pc .drow .dl { font-size: 18px; }
    .ah.pc .cta { height: 54px; margin-top: 16px; font-size: 19px; }
  }

  /* ---- the PC kit (ui/pcKit.css): the panel and the hover card in its lines and
     words, its buttons obsidian. The medallions and ribbons stay: they are the
     colosseum's own, on the map. */
  .pscroll { display: contents; }
  /* `.panel`'s own background and dark ring outrank the kit's frame: name it, or the ring is all there is. */
  .ah.pc .panel { padding: 0; border: 0; border-radius: 0; overflow: visible; display: flex; flex-direction: column; background: var(--ob-win); box-shadow: var(--ob-frame); }
  .ah.pc .pscroll { display: block; min-height: 0; overflow-y: auto; padding: 28px 30px; }
  .ah.pc .phd h3 { font-weight: 700; font-size: 28px; color: var(--ob-title); }
  .ah.pc .pblurb { color: var(--ob-muted); }
  .ah.pc .pstats div { border-radius: 0; border: 0; background: var(--ob-slot); box-shadow: inset 0 0 0 1px var(--ob-line2); }
  .ah.pc .pstats small { font-size: 13px; color: var(--ob-muted); }
  .ah.pc .pstats b { font-weight: 700; color: var(--ob-title); }
  .ah.pc .pqueue { color: var(--ob-ink); }
  .ah.pc .prange { color: var(--ob-muted); }
  .ah.pc .cta, .ah.pc .drow { border-radius: 0; border: 1px solid var(--obsidian-line); background: var(--obsidian-fill); }
  .ah.pc .cta { font-weight: 700; font-size: 20px; color: var(--obsidian-ink); }
  .ah.pc .cta.ghost { background: rgba(0, 0, 0, 0.25); border-color: var(--ob-line2); }
  .ah.pc .cta:hover:not(:disabled):not(.is-locked), .ah.pc .drow:hover:not(:disabled):not(.is-locked) { filter: brightness(1.2); box-shadow: none; border-color: var(--ob-title); }
  .ah.pc .drow .dl { font-weight: 700; color: var(--obsidian-ink); }
  .ah.pc .drow .dr { color: var(--ob-ink); }
  .ah.pc .pnote { color: #e8a33b; }
  .ah.pc .card {
    border-radius: 0; background: var(--ob-tip); border-color: var(--ob-line2);
    font-size: clamp(13px, calc(var(--fz) * 0.76), 15px); color: var(--ob-ink);
  }
  .ah.pc .card b { font-weight: 700; font-size: clamp(14px, var(--fz), 17px); color: var(--ob-head); }
  .ah.pc .cst { border-top-color: var(--ob-line); color: var(--ob-title); }

  /* ---- the phone (and any window without the PC layout): the island as a
     backdrop, five big gates over it, a gate's panel over them. Sized in the
     layer's own height, so the phone's 1920x1080 stage reads at its scale. */
  .ah.phone .ahmap { filter: blur(3px) brightness(0.5) saturate(0.9); }
  .ahtitle { position: absolute; z-index: 2; left: 0; right: 0; top: 7cqh; margin: 0; text-align: center; pointer-events: none;
    font: 800 8cqh Cinzel, serif; letter-spacing: 0.08em; color: var(--gold-hi); text-shadow: 0 4px 12px #000; }
  .ahgrid { position: absolute; z-index: 2; left: 6cqw; right: 6cqw; top: 21cqh; bottom: 5cqh;
    display: grid; grid-template-columns: repeat(6, 1fr); grid-template-rows: 1fr 1fr; gap: 2.6cqh; }
  /* five tiles: three on top, the last two centred under them (each tile spans two of six columns) */
  .ahgrid > .tile { grid-column: span 2; }
  .ahgrid > .tile:nth-child(4) { grid-column: 2 / span 2; }
  .tile {
    --med: 13cqh; position: relative; display: flex; align-items: center; gap: 2.4cqh; padding: 0 3cqh; min-width: 0;
    border-radius: 1.3cqh; border: 0.3cqh solid #e3bd6e; background: linear-gradient(180deg, rgba(25, 40, 100, 0.94), rgba(8, 14, 40, 0.95));
    box-shadow: 0 1cqh 3cqh rgba(0, 0, 0, 0.7); cursor: var(--cursor-pointer); color: inherit; text-align: left;
  }
  .tile .med { flex: none; }
  .tile .tx { display: flex; flex-direction: column; gap: 1cqh; min-width: 0; }
  .tile b { font: 800 4cqh Cinzel, serif; color: var(--gold-hi); letter-spacing: 0.04em; white-space: nowrap; }
  .tile .st { margin: 0; align-self: flex-start; font-size: 2.6cqh; padding: 0.4cqh 1.4cqh; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .tile .live { width: 1.2cqh; height: 1.2cqh; }
  .tile.lock { border-color: #6b717c; background: linear-gradient(180deg, rgba(50, 54, 64, 0.94), rgba(20, 22, 28, 0.95)); cursor: var(--cursor); }
  .tile.lock .med img { filter: grayscale(1) brightness(0.45); }
  .tile.lock b { color: #a8aeb8; }
  .tile .lk { position: absolute; left: calc(3cqh + 13cqh * 0.62); top: 50%; width: 6cqh; height: 6cqh; }
  .tile:active:not(.lock) { filter: brightness(1.2); }
  .ah.phone .panel {
    --med: 11cqh; left: 6cqw; right: 6cqw; top: 21cqh; bottom: 5cqh; max-height: none; width: auto; padding: 3.4cqh 4.6cqh; border-width: 0.25cqh; border-radius: 1.3cqh;
  }
  .ah.phone .phd { gap: 2cqh; }
  .ah.phone .phd h3 { font-size: 6cqh; }
  .ah.phone .pblurb { font-size: 2.8cqh; margin: 1.6cqh 0 2cqh; }
  .ah.phone .pstats { gap: 2cqh; }
  .ah.phone .pstats div { padding: 1.2cqh 2cqh; border-radius: 1cqh; }
  .ah.phone .pstats small { font-size: 2cqh; }
  .ah.phone .pstats b { font-size: 4.4cqh; }
  .ah.phone .pqueue { margin-top: 2cqh; font-size: 3.4cqh; gap: 1.4cqh; }
  .ah.phone .pqueue .live { width: 1.4cqh; height: 1.4cqh; }
  .ah.phone .prange { font-size: 2.6cqh; }
  .ah.phone .cta { height: 11cqh; margin-top: 2.6cqh; font-size: 4.2cqh; border-width: 0.3cqh; border-radius: 1cqh; }
  .ah.phone .drow { height: 10cqh; margin-top: 1.8cqh; padding: 0 3cqh; border-width: 0.3cqh; border-radius: 1cqh; }
  .ah.phone .drow .dl { font-size: 4cqh; }
  .ah.phone .drow .dr { font-size: 3cqh; gap: 1cqh; }
  .ah.phone .pnote { font-size: 2.8cqh; margin-top: 2cqh; }
  @media (prefers-reduced-motion: reduce) {
    .ah, .panel { animation: none; }
    .ahmap { transition: none; }
  }
</style>
