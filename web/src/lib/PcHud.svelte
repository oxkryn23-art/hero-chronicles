<script lang="ts">
  /**
   * The village HUD of the PC layout (pcLayout.ts; the village in style A): a top bar
   * with the profile and the balances, a side menu instead of the rails and
   * the bottom buttons, a quest tracker, and ADVENTURE as a tapestry down the
   * right of the window (AdventureTapestry.svelte). Its shortcuts (hotkeys.ts) work but draw no label:
   * outside a fight no key is shown (the developer, 2026-10-29). The chat docks beside the menu
   * (World.svelte). Off the PC layout World draws its own HUD, as it always has.
   *
   * Every control here is one the old HUD had - the same onNav, the same
   * tutorial targets (`nav-<tab>`, the tapestry's `nav-dungeons`), the same
   * badges - except the tracker, which shows the Quests window's own quests and
   * claims with its own call.
   *
   * It stays in reach while a window drawn "as a window" is open (the Shop:
   * ui/Stage.svelte `area` keeps clear of it), so the menu switches screens
   * directly. The village's own pieces - tracker and tapestry - are live
   * only in the village; under a screen they stay as dimmed scenery.
   *
   * The bar's and the menu's boxes are fixed (PC_HUD): the map's rectangle stands
   * on them. Their inside is free: a picture from one place (`--pc-hud-bg`,
   * ui/pcKit.css) deep under a faint northern light, one 3 px L of a line inside both panels
   * in the ADVENTURE tapestry's navy, the balances' and the avatar's frames in the same line,
   * the name on the left of a menu row and the icon on its right (proposal 4B of panels-9,
   * darkened: F, then J of the developer's picks of 2026-11-02).
   */
  import type { AccountView, QuestView } from "./api";
  import { tutTarget } from "./tutorial/targets";
  import { playerXpPercent } from "./playerXp";
  import { energyRegenHint } from "./energyInfo";
  import { DEFAULT_CONFIG } from "../../../src/game/config";
  import QuestTracker from "./QuestTracker.svelte";
  import { pcHudMenu } from "./pcLayout";
  import AdventureTapestry from "./AdventureTapestry.svelte";
  import AlertBadge from "./ui/AlertBadge.svelte";
  import { ALERT_LABEL, eventSeenHere, menuAlerts, type AlertTab } from "./alerts";

  let {
    account,
    activeTab = null,
    onNav,
    onClose,
    onPrefetch,
    quests = null,
    onClaimQuest,
    over = false,
    onVillage,
    mapView = false,
    regionView = false,
    mapBehind = false,
    battle = false,
  }: {
    account: AccountView;
    /** The open screen, or null in the village. */
    activeTab?: string | null;
    onNav: (tab: string) => void;
    /** Back to the village (the open screen closes). */
    onClose: () => void;
    onPrefetch?: (tab: string) => void;
    /** Today's quests, or null until they have arrived. */
    quests?: QuestView[] | null;
    onClaimQuest?: (id: string) => void;
    /** Over a screen that covers the page itself (Adventure, every view of
     *  it; the Summon window): the HUD is drawn above that screen. */
    over?: boolean;
    /** Its VILLAGE press, from anywhere; a screen's own way out is `onClose`. */
    onVillage?: () => void;
    /** The world map is the main area (world/sharedMap.ts): the whole HUD, as in the village. */
    mapView?: boolean;
    /** A region's screen stands in the map's rectangle (world/isleFrame.ts regionBox): the side menu stays around it, the village's own pieces do not. */
    regionView?: boolean;
    /** A window opened from that map stands over it: no way out of a village that is not there. */
    mapBehind?: boolean;
    /** A fight stands in the map's cut-out (combat/battlePort.ts): the menu stays and asks through
     *  `onNav`/`onVillage` before it leaves; the top bar only informs; the village's own pieces are gone. */
    battle?: boolean;
  } = $props();

  const inVillage = $derived(activeTab === null);
  /** The side menu: not over Adventure, which keeps the top bar alone and has its own way home (2026-10-19). */
  const menu = $derived(pcHudMenu(activeTab) || mapView || regionView || battle);
  /** A screen is open over the village, and the village shows behind it (not Adventure's map, which covers it). */
  const scenery = $derived(!battle && activeTab !== null && activeTab !== "dungeons");
  const xpPct = $derived(playerXpPercent(account.playerXp, account.playerLevel, account.playerXpPerLevel, account.playerMaxLevel));
  const energyHint = energyRegenHint(DEFAULT_CONFIG.energy.regenMs);
  const fmt = (n: number) => n.toLocaleString("en-US");

  // No Adventure row: its way in is the tapestry, on the right (the developer, 2026-10-31).
  const main = [
    { tab: "character", img: "/hud/character.png", label: "Heroes" },
    // Beside the altar in the village, which still opens the same window (the developer, 2026-10-31).
    { tab: "summon", img: "/hud/summon.png", label: "Summon" },
    { tab: "shop", img: "/hud/shop.png", label: "Shop" },
  ];
  const social = [
    { tab: "quests", img: "/hud/quests.png", label: "Quests" },
    { tab: "guild", img: "/hud/guild.png", label: "Guild" },
    { tab: "friends", img: "/hud/friends.png", label: "Friends" },
    { tab: "ranking", img: "/hud/ranking.png", label: "Ranking" },
    { tab: "event", img: "/hud/event.png", label: "Event" },
  ];
  /** Something to do behind an entry: the one alert badge, never a count (alerts.ts). */
  const alerts = $derived(menuAlerts(account, $eventSeenHere));
  const alertOn = (tab: string) => alerts[tab as AlertTab] === true;

</script>

<div class="pchud" class:over>
  <!-- top bar -->
  <header class="pctop">
    <button class="pcprofile" title="Profile" aria-label="Profile" disabled={battle} onclick={() => onNav("profile")}>
      <span class="ava"><img src={account.avatarUrl ?? "/hud/profile.png"} alt="" /><span class="lv">{account.playerLevel}</span></span>
      <span class="who">
        <span class="name">{account.name}{#if account.guild}<span class="tag"> [{account.guild.tag}]</span>{/if}</span>
        <span class="xp" title="{xpPct}% to the next level"><i style="width:{xpPct}%"></i></span>
      </span>
    </button>
    <div class="chips">
      <div class="chip energy" title="Energy - {energyHint}">
        <img src="/hud/energy.png" alt="" />
        <!-- The count alone, no bar under it (the developer, 2026-10-17). -->
        <span class="cv"><span class="cl">Energy</span><b>{account.energy} / {account.energyCap}</b></span>
        <span class="tip" role="tooltip">{energyHint}</span>
      </div>
      <div class="chip" title="Gold"><img src="/hud/gold.png" alt="" /><span class="cv"><span class="cl">Gold</span><b>{fmt(account.gold)}</b></span></div>
    </div>
  </header>

  <!-- side menu -->
  {#if menu}
  <nav class="pcnav" aria-label="Menu">
    <div class="navlist">
    <!-- Over the map it is the map's way out too, and the tutorial's: the corner
         VILLAGE button (Adventure.svelte) stands over its other views only. -->
    <button class="item" class:active={inVillage && !battle} onclick={onVillage ?? onClose} aria-current={inVillage && !battle ? "page" : undefined} use:tutTarget={{ id: "screen-close", ready: (mapView || regionView) && !battle }}>
      <span>Village</span><img src="/ui/equipment_v3/icons_ui/icon_home.png" alt="" />
    </button>
    <!-- The button of the screen already open is never the tutorial's target
         (`ready`): on the phone that screen covers its button, here the menu
         stays beside the windows (the Heroes window in the tutorial). Pointed
         at while the menu still stood over Adventure (b2f835c9), a press
         opened Adventure again over itself, its map rebooted, and the pointer
         went straight back to the button - the walk stopped there on
         2026-10-19 (pick-region, while Nelychbo's plaque was revealing). -->
    {#each main as b (b.tab)}
      <button class="item" class:active={activeTab === b.tab && !battle} use:tutTarget={{ id: `nav-${b.tab}`, ready: activeTab !== b.tab && !battle }}
        onclick={() => onNav(b.tab)} onpointerenter={() => onPrefetch?.(b.tab)}>
        <span>{b.label}</span>
        {#if alertOn(b.tab)}<AlertBadge class="dot" size={18} label={ALERT_LABEL[b.tab as AlertTab]} />{/if}
        <img src={b.img} alt="" />
      </button>
    {/each}
    {#each social as b (b.tab)}
      <button class="item" class:active={activeTab === b.tab && !battle} use:tutTarget={{ id: `nav-${b.tab}`, ready: activeTab !== b.tab && !battle }}
        onclick={() => onNav(b.tab)} onpointerenter={() => onPrefetch?.(b.tab)}>
        <span>{b.label}</span>
        {#if b.tab === "event" && account.event}<span class="live" aria-label="{account.event.name} is running">LIVE</span>{/if}
        {#if alertOn(b.tab)}<AlertBadge class="dot" size={18} label={ALERT_LABEL[b.tab as AlertTab]} />{/if}
        <img src={b.img} alt="" />
      </button>
    {/each}
    </div>
  </nav>
  {/if}

  {#if (inVillage || mapView) && !battle}{@render villagePieces()}{/if}
</div>

<!-- The village's own pieces - the quest tracker and the ADVENTURE tapestry.
     In the village they are live; under a screen opened from it they stay
     where they were as scenery (the developer, 2026-10-19: the village stays
     alive behind every screen, dimmed, no clicks, no hover): outside .pchud,
     with no z-index of their own, so every window App draws later covers
     them, and `inert`. Not under Adventure, whose map covers the village. -->
{#if scenery}
  <div class="pcscenery" inert aria-hidden="true">{@render villagePieces()}</div>
{/if}

{#snippet villagePieces()}
    <!-- quest tracker -->
    {#if quests}
      <div class="trackat" class:slim={mapView || mapBehind}><QuestTracker {quests} wrap={mapView || mapBehind} onOpen={() => onNav("quests")} onClaim={(id) => onClaimQuest?.(id)} /></div>
    {/if}

    <!-- the right of the window: the way out of the village, a tapestry of
         the known world in the free sky beside the island (the developer,
         2026-10-29; it replaced the bottom-right dock and BATTLE AGAIN). -->
    {#if !mapBehind}
      <!-- over the map it hangs out of the way, on the camera's own curve (world/villageFly.js) -->
      <div class="pcadv" class:away={mapView} inert={mapView}><AdventureTapestry unlocked={account.unlockedRegions ?? []} onOpen={() => onNav("dungeons")} onPrefetch={() => onPrefetch?.("dungeons")} target={{ id: "nav-dungeons", ready: inVillage }} /></div>
    {/if}
{/snippet}

<style>
  .pchud { position: fixed; inset: 0; pointer-events: none; z-index: 5; font-family: Manrope, sans-serif; color: var(--hud-ink);
    --aurora-a: var(--hud-aurora-a); --aurora-b: var(--hud-aurora-b);
    /* the edges: the ADVENTURE tapestry's navy (its cloth's middle), nearly as dark as the panels, 3 px */
    --edge: var(--hud-edge); --edge-rgb: var(--hud-edge-rgb); --edge-w: 3px; }
  /* above Adventure's own layer (.advwrap, z-index 30), under the battle (60) */
  .pchud.over { z-index: 35; }
  .pchud button { cursor: var(--cursor-pointer); }
  .pchud :is(header, nav, section) { pointer-events: auto; }

  /* top bar: its box is pcLayout.ts PC_HUD, and pcMapRect stands on it (PcHud.geometry.test.ts): only its inside is designed */
  .pctop {
    position: absolute; left: 0; right: 0; top: 0; height: 76px; display: flex; align-items: center; gap: 18px; padding: 0 28px 0 24px; box-sizing: border-box;
  }
  .pcprofile { display: flex; align-items: center; gap: 12px; padding: 2px 14px 2px 2px; border: 0; border-radius: 0; background: none; }
  .pcprofile:hover:not(:disabled) { background: var(--ob-hover); }
  /* the bar only informs in a fight, undimmed */
  .pchud .pcprofile:disabled { cursor: inherit; color: inherit; opacity: 1; }
  .pcprofile .ava { position: relative; width: 52px; height: 52px; border-radius: 50%; border: var(--edge-w) solid var(--edge); box-sizing: border-box; }
  .pcprofile .ava img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
  .pcprofile .lv { position: absolute; left: 28px; top: 32px; min-width: 22px; text-align: center; font: 800 11px Manrope, sans-serif; color: var(--hud-lv);
    background: var(--hud-lv-bg); border: 1px solid var(--edge); border-radius: 8px; padding: 1px 5px; }
  .pcprofile .who { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
  .pcprofile .name { font: 600 17px Cinzel, serif; color: var(--hud-name); white-space: nowrap; text-shadow: 0 1px 2px #000; }
  .pcprofile .tag { font: 600 12px Manrope, sans-serif; color: var(--ob-muted); }
  .pcprofile .xp { width: 92px; height: 6px; border-radius: 3px; background: rgba(2, 7, 16, 0.8); overflow: hidden; border: 1px solid var(--edge); }
  .pcprofile .xp i { display: block; height: 100%; background: linear-gradient(90deg, var(--hud-xp-a), var(--aurora-b)); }
  .chips { margin-left: auto; display: flex; gap: 10px; align-items: center; }
  /* a rounded box: the line and the fill are pseudo-elements, so nothing cuts the tooltip off */
  .chip { position: relative; isolation: isolate; display: flex; align-items: center; gap: 10px; height: 50px; min-width: 124px; box-sizing: border-box; padding: 0 18px 0 12px; }
  .chip::before, .chip::after { content: ""; position: absolute; z-index: -1; }
  .chip::before { inset: 0; border-radius: 12px; background: var(--edge); transition: filter 0.12s; }
  .chip::after { inset: var(--edge-w); border-radius: calc(12px - var(--edge-w)); background: var(--hud-chip); }
  .chip:hover::before { filter: brightness(1.35); }
  .chip img { width: 32px; height: 32px; object-fit: contain; filter: drop-shadow(0 1px 2px #000); }
  .chip .cv { display: flex; flex-direction: column; gap: 1px; }
  .chip .cl { font: 700 11px/1.2 Manrope, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; color: var(--hud-label); }
  .chip b { font: 700 16px/1.2 Manrope, sans-serif; color: var(--hud-value); white-space: nowrap; }
  .chip .tip { position: absolute; top: calc(100% + 8px); left: 50%; transform: translateX(-50%); padding: 6px 10px; border-radius: 0; white-space: nowrap;
    font-size: 13px; background: var(--ob-win); border: 1px solid var(--ob-line2); opacity: 0; pointer-events: none; transition: opacity 0.15s; }
  .chip.energy:hover .tip { opacity: 1; }

  /* side menu: its box is PC_HUD too. The name on the left, the icon on the right, a line between the rows */
  .pcnav {
    position: absolute; left: 0; top: 76px; bottom: 0; width: 220px; box-sizing: border-box;
  }
  /* One picture under both, fixed to the window, deep under a dark veil and a faint band of northern
     light across its top; a shade along the panels' edges, drawn inside them */
  .pctop, .pcnav {
    background:
      var(--hud-lights),
      var(--hud-veil),
      var(--pc-hud-bg) var(--pc-hud-bg-pos) / cover, var(--hud-base);
    background-attachment: fixed;
    box-shadow: inset 0 0 28px 6px var(--hud-shade);
  }
  /* The frame: one L inside both panels, the same line at the window's edges and at the seam. The bar's
     bottom line starts where the menu's right line stands and the menu has no top line, so the two read
     as one shape and no line crosses the seam. */
  .pctop::after, .pcnav::after { content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 2; }
  .pctop::after {
    background:
      linear-gradient(var(--edge), var(--edge)) left top / 100% var(--edge-w) no-repeat,
      linear-gradient(var(--edge), var(--edge)) left top / var(--edge-w) 100% no-repeat,
      linear-gradient(var(--edge), var(--edge)) right top / var(--edge-w) 100% no-repeat,
      linear-gradient(var(--edge), var(--edge)) right bottom / calc(100% - 220px + var(--edge-w)) var(--edge-w) no-repeat;
  }
  .pcnav::after {
    background:
      linear-gradient(var(--edge), var(--edge)) left top / var(--edge-w) 100% no-repeat,
      linear-gradient(var(--edge), var(--edge)) right top / var(--edge-w) 100% no-repeat,
      linear-gradient(var(--edge), var(--edge)) left bottom / 100% var(--edge-w) no-repeat;
  }
  .navlist { position: absolute; inset: 12px; overflow-y: auto; display: flex; flex-direction: column; scrollbar-width: thin; scrollbar-color: var(--ob-line2) transparent; }
  .item {
    position: relative; display: flex; align-items: center; gap: 8px; flex: 1 1 0; min-height: 52px; max-height: 96px; padding: 0 10px 0 16px; border: 0; border-radius: 0; background: none;
    font: 600 17px Cinzel, serif; letter-spacing: 0.04em; color: var(--hud-item); text-align: left; text-shadow: 0 1px 2px #000;
    transition: background 0.18s, color 0.18s;
  }
  .item::after { content: ""; position: absolute; left: 14px; right: 14px; bottom: 0; height: var(--edge-w); background: linear-gradient(90deg, transparent, rgba(var(--edge-rgb), 0.9), transparent); }
  .item:last-child::after { display: none; }
  .item img { flex: none; width: 44px; height: 44px; margin-left: auto; object-fit: contain; filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.7)) drop-shadow(0 0 7px rgba(255, 226, 160, 0.22)); transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1); }
  .item:hover { background: var(--hud-hover); color: var(--hud-item-on); }
  .item:hover img { transform: scale(1.1); }
  .item.active { color: var(--hud-item-on); background: var(--hud-active); text-shadow: 0 0 10px var(--hud-active-glow); }
  .item.active::before { content: ""; position: absolute; left: 0; top: 6px; bottom: 6px; width: 2px; background: linear-gradient(180deg, var(--aurora-a), var(--aurora-b)); box-shadow: 0 0 8px var(--aurora-a); }
  /* the alert badge (ui/AlertBadge.svelte) sits in the row's flow, between the word and the icon */
  /* the launch event runs (account.event, src/game/trial.ts) */
  .item .live { flex: none; padding: 1px 6px; border-radius: 0; background: #d4343a; color: #fff; font: 800 10px/15px Manrope, sans-serif; letter-spacing: 1px; text-shadow: none; }

  /* quest tracker (QuestTracker.svelte): its place beside the side menu */
  .trackat { position: absolute; left: 236px; top: 92px; width: 330px; pointer-events: auto; }

  /* over the map it keeps to the corner: a northern island's plaque is close */
  .trackat.slim { width: clamp(200px, 14.6vw, 320px); }

  /* the ADVENTURE tapestry (AdventureTapestry.svelte places itself against the window's right) */
  .pcadv { position: absolute; inset: 0; pointer-events: none; }
  .pcadv :global(.tapestry) { pointer-events: auto; }
  /* a layer of its own from the start: promoted at the press, it was rastered under the camera's move */
  .pcadv { transition: transform 520ms cubic-bezier(0.65, 0, 0.35, 1); will-change: transform; }
  .pcadv.away { transform: translateX(380px); }
  /* it slides out from under the pointer: its hover's filters fading on these large areas cost 100+ ms frames under the move */
  .pcadv.away, .pcadv.away :global(*) { pointer-events: none !important; }
  .pcadv.away :global(.tapestry *) { transition: none !important; }

  /* Under a screen: the same pieces as scenery, dimmed as the village under
     World's veil is, and never pressed or hovered. */
  .pcscenery { position: fixed; inset: 0; pointer-events: none; font-family: Manrope, sans-serif; color: #e9e3d4;
    filter: brightness(var(--village-dim, 0.62)) saturate(0.85); animation: scenein 0.22s ease-out both; }
  .pcscenery :global(*) { pointer-events: none; }
  @keyframes scenein { from { filter: none; } }
</style>
