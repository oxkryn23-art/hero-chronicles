<script lang="ts">
  import { untrack } from "svelte";
  import type { AccountView, ChatMessage } from "./api";
  import ReportDialog from "./ReportDialog.svelte";
  import { playerXpPercent } from "./playerXp";
  import VillageScene from "./VillageScene.svelte";
  import { tutTarget } from "./tutorial/targets";
  import DmTab from "./chat/DmTab.svelte";
  import { stageActive } from "./landscapeStage";
  import { play } from "./audio";
  import { energyRegenHint } from "./energyInfo";
  import { DEFAULT_CONFIG } from "../../../src/game/config";
  import { pcLayout } from "./pcLayout";
  import MapLayer from "./MapLayer.svelte";
  import { MAP_BACKDROP_FILE } from "./world/mapAssets";
  import { VILLAGE_BG } from "./villageArt";
  import { mapInVillage } from "./world/sharedMap";
  import { PC_HUD } from "./pcLayout";
  import { fightChat, portBackdrop, portChatLift } from "./combat/battlePort";
  import AlertBadge from "./ui/AlertBadge.svelte";
  import { ALERT_LABEL, eventSeenHere, menuAlerts, type AlertTab } from "./alerts";

  let {
    account,
    onNav,
    onPrefetch,
    onNotifications,
    chat = [],
    chatBusy = false,
    chatError = null,
    chatChannel = "village",
    onSelectChatChannel,
    onSendChat,
    dm = null,
    onDmStep,
    chatFocus = 0,
    onChatOpenChange,
    activeTab = null,
    inert = false,
    covered = false,
    mapStage = false,
    mapLive = false,
    regionLive = false,
    adventureOpen = false,
    fight = false,
    chatOver = false,
    chatOverPick = false,
    onVillageReady,
    onVillageProgress,
  }: {
    account: AccountView;
    /** `opts.shopTab` lets a "+" open the Shop on Premium. */
    onNav: (tab: string, opts?: { shopTab?: "daily" | "premium" }) => void;
    /** Start a tab's fetch as the pointer reaches its button — the wait on a
     *  slow link IS the round trip, so beginning it sooner is the only way to
     *  shorten it. Hovering costs one request and commits to nothing. */
    onPrefetch?: (tab: string) => void;
    onNotifications?: () => void;
    chat?: ChatMessage[];
    chatBusy?: boolean;
    chatError?: string | null;
    chatChannel?: "village" | "guild" | "dm";
    onSelectChatChannel?: (ch: "village" | "guild" | "dm") => void;
    onSendChat?: (text: string) => void;
    /** The private-message tab (chat/DmTab.svelte): the friend it names, the
     *  unread count, how many conversations its arrows step through. Null
     *  while there is no conversation, and then there is no tab. */
    dm?: { name: string; unread: number; count: number } | null;
    onDmStep?: (dir: -1 | 1) => void;
    /** Bumped by App to open the panel (Friends' MESSAGE). */
    chatFocus?: number;
    /** The panel opened or was minimised - a conversation is read only while open. */
    onChatOpenChange?: (open: boolean) => void;
    /** Currently-open screen, so its bottom-rail button reads as active. */
    activeTab?: string | null;
    /** True while a window/modal is open → freeze the Phaser village (no click-through). */
    inert?: boolean;
    /** The open screen hides the village entirely, so its scene can sleep. */
    covered?: boolean;
    /** The world map stands in the village's place (world/sharedMap.ts). */
    mapStage?: boolean;
    /** ...and it is the screen itself: the chat stays live over it. */
    mapLive?: boolean;
    /** ...or a region's screen stands in the map's rectangle: so it does beside that. */
    regionLive?: boolean;
    /** Adventure is open, on any of its views. */
    adventureOpen?: boolean;
    /** A fight stands in the map's rectangle (combat/battlePort.ts): the chat stays live over it. */
    fight?: boolean;
    /** Something drawn after this element fills the map's rectangle: the chat stands over it. */
    chatOver?: boolean;
    /** ...and that is the Arena's pick or the event's preview, a dialog of a higher layer (arena/RankedPick.svelte `.rp-layer`). */
    chatOverPick?: boolean;
    /** The island is really drawn (or there is no WebGL and never will be) —
     *  passed straight through from VillageScene so App can hold its loading
     *  screen until then. */
    onVillageReady?: () => void;
    /** How far the island's own loader is, 0..1 - for the same loading screen. */
    onVillageProgress?: (p: number) => void;
  } = $props();

  // Chat is open by default on a desktop (a classic village chat window).
  // On a phone or tablet (the landscape stage) the chat starts as its button,
  // so it does not cover the island; the player opens it (the developer, 2026-10-11).
  let chatOpen = $state(!stageActive());
  let villageUp = $state(false);
  const hudInert = $derived(inert && !mapLive && !regionLive && !fight);
  /** Adventure's other view (the Arena) has no chat beside it, as it never had. */
  const chatHidden = $derived(mapStage && adventureOpen && !mapLive && !regionLive && !fight);
  // Unread badge on the collapsed CHAT button: how many messages arrived while
  // it was minimised. Derived from a REAL mark (the log length at the moment of
  // minimising), not an invented number - there is no server-side read state.
  let seenAt = $state(0);
  // Unread private messages count on the collapsed button too - the server
  // keeps those, so they are a real number as well.
  const unread = $derived(chatOpen ? 0 : Math.max(0, chat.length - seenAt) + (dm?.unread ?? 0));
  function minimizeChat() { seenAt = chat.length; chatOpen = false; }
  function openChat() { chatOpen = true; seenAt = chat.length; }
  // A fight folds it as the player's own press does, and leaves it as it was (combat/battlePort.ts).
  const acrossFight = fightChat({ open: () => chatOpen, fold: minimizeChat, unfold: openChat });
  // ...and beside a region's screen, whose first pins stand where it would (world/isleFrame.ts), or a team select
  $effect(() => { const f = fight || regionLive; untrack(() => acrossFight(f)); });
  // A CHANGE of chatFocus opens the panel; the value it mounts with does not
  // (back from a battle, a phone's panel starts closed as it always has).
  // Untracked past the one value each reads: openChat reads chat.length and
  // App's callback reads App's own state, and tracking either would reopen
  // the panel on every message / report on every channel switch.
  let focusSeen = untrack(() => chatFocus);
  $effect(() => {
    const f = chatFocus;
    if (f !== focusSeen) { focusSeen = f; untrack(openChat); }
  });
  $effect(() => { const open = chatOpen; untrack(() => onChatOpenChange?.(open)); });
  let draft = $state("");
  let chatlog = $state<HTMLDivElement | null>(null);
  /** The chat message whose author is being reported, if any. */
  // The energy bolt says when energy comes back, and nothing else: the HUD
  // has no "+" and no info windows on its balances (the developer, 2026-10-12).
  const energyHint = energyRegenHint(DEFAULT_CONFIG.energy.regenMs);
  let reportMsg = $state<{ id: string; accountId: string; name: string; text: string } | null>(null);
  function submitChat(e: Event) {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    onSendChat?.(t);
    draft = "";
  }
  function scrollChatToBottom() {
    if (chatlog) chatlog.scrollTop = chatlog.scrollHeight;
  }
  // Auto-scroll to the newest message when the list grows (while open).
  $effect(() => {
    chat.length; // track
    if (chatOpen) queueMicrotask(scrollChatToBottom);
  });

  const energyPct = $derived(
    Math.max(0, Math.min(100, Math.round((account.energy / Math.max(1, account.energyCap)) * 100))),
  );
  // Progress into the current level: playerXp is the lifetime total (playerXp.ts).
  const xpPct = $derived(playerXpPercent(account.playerXp, account.playerLevel, account.playerXpPerLevel, account.playerMaxLevel));

  // Left + right vertical rails; the hubs on the bottom rail. Summon is a building.
  // Tower/Arena/Replays live INSIDE Adventure; Heroes/Gear inside Character.
  const leftBar = [
    { tab: "quests", img: "/hud/quests.png", label: "Quest" },
    { tab: "ranking", img: "/hud/ranking.png", label: "Ranking" },
  ];
  const rightBar = [
    { tab: "guild", img: "/hud/guild.png", label: "Guild" },
    { tab: "friends", img: "/hud/friends.png", label: "Friends" },
    { tab: "event", img: "/hud/event.png", label: "Event" },
  ];
  const bottomBar = [
    { tab: "dungeons", img: "/hud/adventure.png", label: "Adventure" },
    // Label is HEROES (this opens HeroesScene); the target tab id "character"
    // and the illustration are unchanged — only the wording.
    { tab: "character", img: "/hud/character.png", label: "Heroes" },
    { tab: "shop", img: "/hud/shop.png", label: "Shop" },
  ];

  // The side icons' alert badge: something waits behind the icon, by the
  // server's counts (src/game/badges.ts, alerts.ts). Never a number.
  const alerts = $derived(menuAlerts(account, $eventSeenHere));
  const alertOn = (tab: string) => alerts[tab as AlertTab] === true;
</script>

<div class="world" class:chatover={chatOver} class:chatoverpick={chatOverPick}>
  <!-- The summon platform is a shape inside the Phaser CANVAS, not a DOM
       control, so `installPointerCues` never saw it: pressing the one thing the
       village invites a new player to press made no sound at all. `summon.open`
       has sat in the cue table since the audio system was written without a
       single caller — it is where the developer's own summon sound goes, and
       until that recording exists it borrows the UI click (a placeholder).

       animated village background (Phaser: bg + water + clouds + summon building).
       sacrificeUnlocked reads the ACCOUNT's level (playerLevel), never a hero's —
       it mirrors the server's own gate (service.ts requireSacrificeUnlocked). -->
  <VillageScene
    onSummon={() => { play("summon.open"); onNav("summon"); }}
    onSacrifice={() => onNav("sacrifice")}
    sacrificeUnlocked={account.playerLevel >= (account.sacrificeUnlockLevel ?? Infinity)}
    onUpgrade={() => onNav("upgrade")}
    upgradeUnlocked={account.playerLevel >= (account.upgradeUnlockLevel ?? Infinity)}
    {inert}
    {covered}
    onReady={() => { villageUp = true; onVillageReady?.(); }}
    onProgress={onVillageProgress}
  />
  {#if mapInVillage($pcLayout)}
    <MapLayer {account} {villageUp} shown={mapStage} live={adventureOpen && !fight} asleep={fight} />
    <!-- Behind the HUD's top bar and side menu, in the village and on the map alike:
         the picture's own colours, blurred and darkened, so the panels stand on a
         continuation of it and no island or building shows through them. Gone with
         the panels over Adventure's other views. -->
    <div class="underhud" class:hide={chatHidden} style:--hud-t="{PC_HUD.top}px" style:--hud-l="{PC_HUD.left}px" aria-hidden="true">
      <div class="behind">
        <div class="art" style:background-image="url({VILLAGE_BG})"></div>
        <div class="art map" class:on={mapStage} style:background-image="url({MAP_BACKDROP_FILE})"></div>
        <!-- a fight: its own picture goes on under the panels, as the map's does -->
        <div class="art fightart" class:on={fight && !!$portBackdrop} style:background-image={$portBackdrop ? `url(${$portBackdrop})` : null}></div>
      </div>
      <div class="edge"></div>
    </div>
  {/if}

  <!-- HUD overlay.
       Stays on screen while a window is open (developer, 2026-09-16), as part
       of the village backdrop: under the window's dim, not clickable
       (`inert` + `pointer-events: none`), and never above the window —
       `.world` is its own stacking context (`isolation: isolate`) and every
       window layer is rendered after it. It is left out only under a screen
       that hides the village completely (`covered`: Adventure, Summon).
       Pieces that reach a big window's frame (the Adventure icon at the Shop's
       border) simply show under it: the developer accepts icons cut by the
       frame as background. Earlier the HUD was hidden under every window for
       exactly that look. -->
  <!-- On the PC layout its own HUD (PcHud.svelte, mounted by App) stands
       in for all of this. -->
  {#if !covered && !$pcLayout}
  <div class="hud" class:underwindow={inert} {inert}>
    <!-- top-left: profile on a parchment plate (tap to open profile/settings; no HUD gear) -->
    <div class="tl">
      <button class="profile" title="Profile" aria-label="Profile" onclick={() => onNav("profile")}>
        <img class="parchment" src="/hud/profile-parchment.png" alt="" aria-hidden="true" />
        <div class="pbody">
          <div class="pavatar">
            <!-- The player's uploaded photo, else the placeholder. The server
                 names every upload anew, so a changed photo is a new URL and
                 shows as soon as the account refreshes after the upload. -->
            <img class="ppic" src={account.avatarUrl ?? "/hud/profile.png"} alt="" />
            <span class="lvbadge">LV {account.playerLevel}</span>
          </div>
          <div class="who">
            <div class="name">{account.name}{#if account.guild}<span class="gtag"> [{account.guild.tag}]</span>{/if}</div>
            <div class="exprow">
              <span class="explbl">EXP</span>
              <div class="expbar"><div class="expfill" style="width:{xpPct}%"></div></div>
              <span class="exppct">{xpPct}%</span>
            </div>
          </div>
        </div>
      </button>
    </div>

    <!-- top-right: frameless energy + Gold (Onyx & Gold) -->
    <div class="res">
      <div class="energy">
        <span class="eboltwrap">
          <img class="ebolt" src="/hud/energy.png" alt="Energy" />
          <span class="etip" role="tooltip">{energyHint}</span>
        </span>
        <div class="etrack"><div class="efill" style="width:{energyPct}%"></div></div>
        <span class="eval">{account.energy}/{account.energyCap}</span>
      </div>
      <div class="money">
        <span class="m"><img class="mi" src="/hud/gold.png" alt="" /> {account.gold}</span>
      </div>
    </div>

    <!-- left vertical rail -->
    <div class="rail left">
      {#each leftBar as b (b.tab)}
        <button class="navmini" use:tutTarget={`nav-${b.tab}`} title={b.label} onclick={() => onNav(b.tab)} onpointerenter={() => onPrefetch?.(b.tab)}>
          <img class="ic" src={b.img} alt="" /><span class="lbl">{b.label}</span>
          {#if alertOn(b.tab)}<span class="ndot"><AlertBadge size="100%" label={ALERT_LABEL[b.tab as AlertTab]} /></span>{/if}
        </button>
      {/each}
    </div>

    <!-- right vertical rail -->
    <div class="rail right">
      {#each rightBar as b (b.tab)}
        <button class="navmini" use:tutTarget={`nav-${b.tab}`} title={b.label} onclick={() => onNav(b.tab)} onpointerenter={() => onPrefetch?.(b.tab)}>
          <img class="ic" src={b.img} alt="" /><span class="lbl">{b.label}</span>
          {#if alertOn(b.tab)}<span class="ndot"><AlertBadge size="100%" label={ALERT_LABEL[b.tab as AlertTab]} /></span>{/if}
          {#if b.tab === "event" && account.event}<span class="nlive" aria-label="{account.event.name} is running">LIVE</span>{/if}
        </button>
      {/each}
    </div>

    <!-- bottom wide rail -->
    <div class="bottom">
      {#each bottomBar as b (b.tab)}
        <button
          class="navbig"
          use:tutTarget={`nav-${b.tab}`}
          class:active={b.tab === activeTab}
          onclick={() => onNav(b.tab)}
          onpointerenter={() => onPrefetch?.(b.tab)}
        >
          <img class="ic" src={b.img} alt="" />
          <span class="lbl">{b.label}</span>
        </button>
      {/each}
    </div>
  </div>
  {/if}

  <!-- chat in the bottom-LEFT corner: Village (global) / Guild tabs + a Chrome-style minimize.
       Under an open window it stays, as the rest of the village does: scenery under the veil
       below, `inert` (no clicks, no focus, no hover). The developer, 2026-10-19: a screen opened
       from the village keeps the village alive behind it - chat, quests and Adventure included -
       instead of switching to an empty page. (Until then it was hidden under every window.) -->
  {#if !chatHidden}
  <div class="chatlayer" class:scenery={hudInert} inert={hudInert}>
    {#if chatOpen}
      <div class="chatbox" class:pc={$pcLayout} class:infight={fight}>
        <div class="chathead">
          <div class="chattabs">
            <button class:on={chatChannel === "village"} onclick={() => onSelectChatChannel?.("village")}>Village</button>
            <button
              class:on={chatChannel === "guild"} disabled={!account.guild}
              title={account.guild ? "Guild chat" : "Join a guild first"}
              onclick={() => account.guild && onSelectChatChannel?.("guild")}
            >Guild</button>
            {#if dm}
              <DmTab
                name={dm.name} unread={dm.unread} count={dm.count} on={chatChannel === "dm"}
                onSelect={() => onSelectChatChannel?.("dm")} onStep={(d) => onDmStep?.(d)}
              />
            {/if}
          </div>
          <button class="chatmin" title="Minimize" aria-label="Minimize chat" onclick={minimizeChat}>&#8212;</button>
        </div>
        <div class="chatlog" bind:this={chatlog}>
          {#if chat.length === 0}
            <div class="hint">{chatChannel === "dm" ? `No messages with ${dm?.name ?? "this friend"} yet - say hello.` : chatChannel === "guild" ? "No guild messages yet." : "No messages yet - say hi to the village!"}</div>
          {/if}
          {#each chat as m (m.id)}
            <div class="cmsg">
              {#if m.accountId === account.id}
                <span class="cname me">{m.name}:</span>
              {:else}
                <!-- The NAME is the report button. A per-message icon would
                     cost horizontal room the chat panel does not have: on a
                     phone it is min(240px, 42%) wide, so anything sitting
                     beside the text pushes the text out. Tapping a name to act
                     on that player is also the affordance the roster and guild
                     rows already use. -->
                <button
                  class="cname report"
                  title="Report {m.name}"
                  onclick={() => (reportMsg = m)}
                >{m.name}:</button>
              {/if}
              <span class="ctext">{m.text}</span>
            </div>
          {/each}
        </div>
        {#if chatError}<div class="cerr">{chatError}</div>{/if}
        <form class="cform" onsubmit={submitChat}>
          <input bind:value={draft} maxlength="200" placeholder={chatChannel === "dm" ? `Message ${dm?.name ?? "your friend"}...` : chatChannel === "guild" ? "Message the guild..." : "Message the village..."} disabled={chatBusy} />
          <button disabled={chatBusy || !draft.trim()}>Send</button>
        </form>
      </div>
    {:else}
      <button class="chatreopen" class:pc={$pcLayout} style:bottom={fight && $portChatLift ? `${14 + $portChatLift}px` : null} onclick={openChat} aria-label="Open chat">
        <img class="bubble" src="/hud/chat.png" alt="" />
        <span class="clabel">Chat</span>
        {#if unread > 0}<span class="cbadge"><AlertBadge size="100%" label="Unread messages" /></span>{/if}
      </button>
    {/if}
  </div>
  {/if}

  <!-- The veil: a screen is open over the village, which stays in view as its
       dimmed background - the island, its HUD and the chat alike. Not under a
       screen that hides the village completely (`covered`) - unless the map
       stands there instead, and a window opened from it is that screen. -->
  {#if inert && !fight && !chatOverPick && (!covered || (mapStage && !adventureOpen))}<div class="veil" aria-hidden="true"></div>{/if}
</div>

{#if reportMsg}
  <ReportDialog
    messageId={reportMsg.id}
    targetName={reportMsg.name}
    preset="chat-abuse"
    context={reportMsg.text}
    onClose={() => (reportMsg = null)}
  />
{/if}

<style>
  .world {
    /* Its own stacking context: nothing inside (the HUD's z-indexed pieces
       included) can ever paint above a window layer, which App renders after
       this element. The HUD stays under a window's dim. */
    isolation: isolate;
    /* Fill the viewport so the HUD/chat anchored to the edges always stays in frame
       (windowed OR F11 fullscreen) — no aspect-ratio overflow pushing the bottom rail off. */
    position: relative;
    width: 100%;
    height: 100dvh;
    overflow: hidden;
    user-select: none;
    /* fluid HUD scale unit: 1px at 1920×1080, shrinking with the window to a
       0.6px floor (phones) — the approved fullscreen ratio holds everywhere.
       min(vw, vh) terms: on LANDSCAPE phones (the only mobile orientation the
       game supports) the HEIGHT is the constraint, so the HUD scales to it.
       On .world (not .hud) so the chat, which lives outside .hud, inherits too. */
    --u: clamp(0.6px, min(0.0521vw, 0.0926vh), 1px);
  }

  /* HUD container lets pointer/wheel pass THROUGH to the Phaser village (zoom/pan);
     only the actual panels capture events. */
  .hud { position: absolute; inset: 0; pointer-events: none; }
  .hud > * { position: absolute; pointer-events: auto; }
  /* Under an open window the HUD is scenery: no clicks (the `inert`
     attribute also drops it out of focus and hit-testing). */
  .hud.underwindow > * { pointer-events: none; }
  /* The chat's own wrapper adds no box: the panel keeps its place in .world. */
  .chatlayer { display: contents; }
  /* The strips under the PC HUD (PcHud.svelte's top bar and side menu): an L of
     the picture, its colours blurred and darkened, and a soft edge round the
     free area it frames. */
  .underhud { position: absolute; inset: 0; z-index: 1; pointer-events: none; transition: opacity 0.2s; }
  .underhud.hide { opacity: 0; }
  .behind { position: absolute; inset: 0; overflow: hidden;
    clip-path: polygon(0 0, 100% 0, 100% var(--hud-t), var(--hud-l) var(--hud-t), var(--hud-l) 100%, 0 100%); }
  .art { position: absolute; inset: -60px; background: center / cover no-repeat; filter: blur(22px) brightness(0.5) saturate(0.9); }
  /* never quite 0: at 0 it is not rastered until the press, and that first raster
     under the camera's move cost frames */
  .art.map { opacity: 0.001; transition: opacity 0.52s cubic-bezier(0.65, 0, 0.35, 1); }
  .art.fightart { opacity: 0; transition: opacity 0.3s ease-out; }
  .art.fightart.on { opacity: 1; }
  /* The fight or the map's cover is drawn after this element, over the map's rectangle:
     this element stops being a stacking context, and the chat alone stands over them. */
  .world.chatover { isolation: auto; }
  .world.chatover :is(.chatbox, .chatreopen) { z-index: 70; }
  .world.chatoverpick :is(.chatbox, .chatreopen) { z-index: 96; }
  .art.map.on { opacity: 1; }
  .edge { position: absolute; left: var(--hud-l); top: var(--hud-t); right: 0; bottom: 0; box-shadow: inset 0 0 70px 6px rgba(1, 8, 18, 0.6); }
  .chatlayer.scenery :global(*) { pointer-events: none; }
  /* Over the whole village - island, HUD, chat - and under every window
     (App renders those after .world, whose stacking context this stays in). */
  .veil {
    position: absolute; inset: 0; z-index: 50; pointer-events: none;
    background: rgba(3, 6, 14, var(--village-veil, 0.38));
    animation: veilin 0.22s ease-out both;
  }
  @keyframes veilin { from { opacity: 0; } to { opacity: 1; } }

  /* ── Onyx & Gold theme (HUD variant 3) ── */
  /* gold coins */
  .hud { --gold-a: rgba(232, 196, 118, 0.5); --gold-fill: linear-gradient(180deg, #ffd982, #cf8a2a); }
  :global(html.pc) .hud { --gold-fill: var(--obsidian-fill); }

  /* top-left: profile on a parchment plate (settings gear in the corner) */
  .tl { top: 12px; left: 12px; }
  .profile {
    position: relative; width: 320px; height: 142px; padding: 0; cursor: var(--cursor-pointer);
    background: none; border: none; backdrop-filter: none; transition: transform 0.12s;
  }
  .profile:hover { transform: translateY(-1px); }
  .parchment { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; filter: drop-shadow(0 8px 16px rgba(0,0,0,0.5)); pointer-events: none; }
  .pbody { position: absolute; inset: 0; display: flex; align-items: center; gap: 12px; padding: 0 46px 6px 44px; }
  .pavatar { position: relative; width: 60px; height: 60px; flex-shrink: 0; }
  /* Same shape as the profile window's own avatar (ProfileScene.js): the ring
     is the frame, the photo sits inside it by the kit's FRAME_FILL_INSET (4px)
     and is rounded to FRAME_FILL_RADIUS (6px), so the two places stop being two
     independent treatments (developer, 2026-09-16). The ring is drawn as a
     border, not a box-shadow, so the 4px inset is real: a shadow ring sits
     OUTSIDE the box and the photo would still reach the frame's own edge. */
  /* box-sizing keeps the OUTER box at 60px (the plate's own slot), so the ring
     grows inward like the frame it stands for, instead of pushing the name
     column over by 8px. */
  .ppic {
    box-sizing: border-box; width: 60px; height: 60px; border-radius: 6px; object-fit: cover;
    border: 4px solid rgba(120,82,38,0.85); box-shadow: inset 0 0 6px rgba(0,0,0,0.4);
  }
  .lvbadge {
    position: absolute; bottom: -7px; left: 50%; transform: translateX(-50%); white-space: nowrap;
    padding: 1px 8px; border-radius: 999px; font: 800 9px Cinzel, serif; color: #3a2400;
    background: radial-gradient(circle at 50% 30%, #ffe9b0, #cf9b34); border: 1.5px solid #5a3a18; box-shadow: 0 2px 4px rgba(0,0,0,0.4);
  }
  .who { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0; text-align: left; }
  .who .name { font: 700 18px Cinzel, serif; color: #3e2a12; text-shadow: 0 1px 0 rgba(255,240,205,0.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .who .gtag { font-size: 12px; color: #7a5226; }
  .exprow { display: flex; align-items: center; gap: 7px; }
  .explbl { font: 700 9px Cinzel, serif; color: #7a5226; letter-spacing: 0.5px; }
  .expbar { position: relative; flex: 1; height: 9px; border-radius: 999px; background: rgba(74,48,22,0.45); box-shadow: inset 0 1px 2px rgba(40,24,8,0.5); overflow: hidden; }
  .expfill { position: absolute; inset: 0; border-radius: 999px; background: linear-gradient(90deg, #ffcf6a, #d4922e); transition: width 0.3s; }
  .exppct { font: 700 9px Manrope, sans-serif; color: #7a5226; }

  /* top-right: frameless energy + currencies */
  .res { top: 18px; right: 18px; display: flex; flex-direction: column; align-items: flex-end; gap: 12px; }
  .energy { display: flex; align-items: center; gap: 9px; }
  .ebolt { width: 30px; height: 30px; object-fit: contain; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.8)) drop-shadow(0 0 5px rgba(255,200,80,0.4)); }
  .etrack { width: 140px; height: 12px; border-radius: 999px; background: rgba(0,0,0,0.6); box-shadow: inset 0 1px 2px rgba(0,0,0,0.6); overflow: hidden; }
  .efill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #ffe9b0, #f0a93a); }
  .eval { font: 700 13px Cinzel, serif; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,0.9); font-variant-numeric: tabular-nums; }
  /* the bolt's one line, beside it on the left while the pointer is on the
     bolt - below it would cover the balances */
  .eboltwrap { position: relative; display: inline-flex; z-index: 2; }
  .etip {
    position: absolute; top: 50%; right: calc(100% + 8px); transform: translateY(-50%);
    white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity 0.12s;
    font: 700 11.5px Manrope, sans-serif; color: #f2dda6; padding: 3px 8px; border-radius: 6px;
    background: rgba(6, 13, 24, 0.92); border: 1px solid rgba(214, 176, 108, 0.45);
  }
  .eboltwrap:hover .etip { opacity: 1; }
  .money { display: flex; align-items: center; gap: 18px; }
  .money .m { display: inline-flex; align-items: center; gap: 6px; font: 800 15px Cinzel, serif; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,0.9); }
  .mi { width: 26px; height: 26px; object-fit: contain; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.85)); }

  /* vertical side rails — borderless icon ART + Cinzel label (sized+spread to
     fill a fullscreen viewport; everything in --u so the ratio holds on any screen) */
  .rail { display: flex; flex-direction: column; gap: calc(44 * var(--u)); align-items: center; }
  .rail.left { left: calc(30 * var(--u)); top: 190px; }
  .rail.right { right: calc(30 * var(--u)); top: 165px; }
  .navmini {
    position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px;
    width: calc(104 * var(--u)); padding: 2px;
    background: none; border: none; backdrop-filter: none; cursor: var(--cursor-pointer); transition: transform 0.12s;
  }
  /* LIFT ONLY, NO SCALE, since 2026-09-23. The rail icons grew 4% under the
     pointer and the developer never asked for it. The 2px lift stays - that is
     the hover feedback on THIS rail, and the scale was extra. The two rails
     deliberately differ now: `.navbig` at the bottom does not react at all. */
  .navmini:hover:not(:disabled) { transform: translateY(-2px); }
  .navmini .ic { width: calc(74 * var(--u)); height: calc(74 * var(--u)); object-fit: contain; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.85)); }
  .navmini .lbl { font: 700 max(10px, calc(13 * var(--u))) Cinzel, serif; color: #f3e2bf; text-shadow: 0 1px 4px rgba(0,0,0,0.95); }

  /* bottom nav (right corner) — the game's own frame_slot 9-slice, label
     INSIDE the frame at its bottom edge (variant E). The old grey rounded
     panel is gone and there is NO nameplate: the frame IS the fill
     (frame_slot.png bakes its own dark navy interior + gold line), and the
     label sits directly on that fill with no plate or backing behind it.

     `bottom` / `padding-bottom` split: nothing overhangs any more, but
     `overflow-x: auto` still computes overflow-y to `auto`, and the buttons
     must stay at EXACTLY the position they have always had (24u + 2px from
     the viewport bottom) — so the two keep summing to that.

     `gap` alone sets the space between the buttons (they carry no margin).
     The developer's number is 10px between the frames' SOLID edges, at every
     window size: frame_slot.png is transparent in its outer 2px, which the
     9-slice scales by --u (2u per side), so the gap is 10px minus those 4u. */
  .bottom {
    right: calc(26 * var(--u)); bottom: calc(2 * var(--u) + 2px); display: flex; align-items: flex-end; gap: calc(10px - 4 * var(--u));
    max-width: calc(100% - 52px); overflow-x: auto; padding-bottom: calc(22 * var(--u));
    scrollbar-width: thin; scrollbar-color: var(--gold-a) transparent;
  }
  .navbig {
    position: relative; flex: 0 0 auto;
    display: flex; align-items: center; justify-content: center;
    width: calc(138 * var(--u)); height: calc(128 * var(--u));
    /* 9-slice: slice 26 (the kit's own INSET) + `fill` so the asset's own
       interior paints the button's fill. Sized only via border-width — never
       a transform: scale(). At --u = 1 the border is the source's native
       26px, i.e. pixel-exact. */
    background: none; box-shadow: none; backdrop-filter: none; border-radius: 0;
    border: calc(26 * var(--u)) solid transparent;
    border-image: url("/ui/equipment_v3/frames/frame_slot.png?v=5") 26 fill stretch;
    padding: 0; cursor: var(--cursor-pointer);
  }
  /* NO HOVER TRANSFORM AT ALL, since 2026-09-23 - these three do not react to
     the pointer. The 2px lift they used to carry is gone by the developer's
     decision, and so is `transition: transform 0.12s`: nothing changes the
     transform any more, and a transition kept for a property no rule touches
     is a rule that reads as live and is not. The side rail keeps its lift. */
  /* Active = the SAME frame with its own line recoloured (#F5D696 baked into
     the _active asset). Never a second outline, glow or shadow. */
  .navbig.active { border-image-source: url("/ui/equipment_v3/frames/frame_slot_active.png?v=5"); }
  /* The PC layout (pcLayout.ts) gives them a hover after all - the same
     recoloured line as .active, still no transform - and the shortcut's key
     cap on the frame's corner. */
  :global(html.pc) .navbig:hover { border-image-source: url("/ui/equipment_v3/frames/frame_slot_active.png?v=5"); }
  /* illustration: centred, in the UPPER part of the frame (the label owns the
     bottom band), clear of the frame's own border on all sides */
  .navbig .ic {
    width: calc(72 * var(--u)); height: calc(72 * var(--u)); object-fit: contain;
    margin-bottom: calc(16 * var(--u));
    filter: drop-shadow(0 2px 4px rgba(0,0,0,0.6));
  }
  /* label: inside the frame, centred, sitting just above its bottom edge.
     `bottom` resolves against the PADDING box, which the 26u border insets —
     a small NEGATIVE value pulls it down into that border band, where the
     frame's own fill still paints, without reaching the line itself. */
  .navbig .lbl {
    /* Centred on the button by its own middle, at its own text width. The
       padding box an absolutely-positioned child is placed in is 26u narrower
       on each side than the button (the 9-slice border): at --u 0.75 that is
       58px, and "Adventure" is 70px, so a label spanning `left/right: 0`
       overflowed and `text-align: center` pushed it 6px right of centre.
       The borders are equal, so the padding box's middle IS the button's.

       NOT negative insets of the border width (`left/right: calc(-26u)`):
       that was the previous fix, and it made a horizontal scrollbar under
       the bottom bar. Chrome rounds a border's width down to whole pixels
       (26 x 0.6 = 15.6 -> 15px) but not an inset, so every label stuck out
       0.6px past its button on both sides; the last one's overflow made
       `.bottom` (overflow-x: auto) 1px too wide at any --u below 1. */
    position: absolute; left: 50%; bottom: calc(-14 * var(--u));
    transform: translateX(-50%);
    white-space: nowrap;
    font: 700 max(9px, calc(13 * var(--u))) Cinzel, serif; letter-spacing: 1.2px;
    text-transform: uppercase; color: #ffffff;
  }

  /* Bottom-LEFT chat, per the developer's own chat.png design: a navy panel with
     a thin gold border, outlined VILLAGE/GUILD pills, a boxed message log with
     name-coloured lines, an outlined input + SEND, and a collapsed CHAT button
     that carries an unread badge. */
  .chatbox {
    position: absolute; left: 18px; bottom: 18px; z-index: 6;
    width: min(calc(430 * var(--u)), 60%);
    display: flex; flex-direction: column; gap: calc(12 * var(--u));
    padding: calc(14 * var(--u));
    background: var(--ob-win);
    border: 1px solid rgba(214, 176, 108, 0.55); border-radius: 12px;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
  }
  .chathead { display: flex; align-items: center; gap: calc(10 * var(--u)); }
  /* Wraps rather than squeezing: with the message tab a third pill may not
     fit beside the other two on a phone's narrow panel. */
  .chattabs { display: flex; flex-wrap: wrap; gap: calc(10 * var(--u)); flex: 1; min-width: 0; }
  /* outlined pills - the ACTIVE one just brightens its own line + text, it is
     never a filled gold block (the design keeps both tabs outlined) */
  .chattabs button {
    font: 700 max(10px, calc(12 * var(--u))) Cinzel, serif; letter-spacing: 0.12em;
    text-transform: uppercase; padding: calc(7 * var(--u)) calc(16 * var(--u));
    border-radius: 7px; background: transparent; cursor: var(--cursor-pointer);
    border: 1px solid rgba(214, 176, 108, 0.4); color: #8b7a58;
  }
  .chattabs button.on { border-color: rgba(232, 196, 118, 0.95); color: #f2dda6; }
  .chattabs button:disabled { opacity: 0.35; cursor: not-allowed; }
  .chatmin {
    width: calc(30 * var(--u)); height: calc(30 * var(--u)); flex: 0 0 auto;
    display: grid; place-items: center; padding: 0; line-height: 1; border-radius: 7px;
    background: transparent; border: 1px solid rgba(214, 176, 108, 0.55);
    color: #d6b06c; font-size: max(12px, calc(15 * var(--u))); cursor: var(--cursor-pointer);
  }
  .chatmin:hover { color: #f6e6c2; border-color: rgba(232, 196, 118, 0.9); }

  /* Looks exactly like the .cname span it replaces on someone else's message —
     a button here must not read as a button, or every line grows chrome. */
  .cname.report {
    background: none; border: none; padding: 0; font: inherit; color: inherit;
    cursor: var(--cursor-pointer);
  }
  .cname.report:hover { text-decoration: underline; }
  .chatlog {
    height: calc(220 * var(--u)); overflow-y: auto;
    padding: calc(12 * var(--u)) calc(14 * var(--u));
    border: 1px solid rgba(214, 176, 108, 0.32); border-radius: 9px;
    background: rgba(9, 20, 35, 0.6);
    font: 400 max(12px, calc(14 * var(--u))) Manrope, sans-serif;
    display: flex; flex-direction: column; gap: calc(12 * var(--u));
    scrollbar-width: thin; scrollbar-color: rgba(214, 176, 108, 0.6) transparent;
  }
  .chatlog::-webkit-scrollbar { width: 7px; }
  .chatlog::-webkit-scrollbar-thumb { background: rgba(214, 176, 108, 0.6); border-radius: 4px; }
  .cmsg { line-height: 1.35; word-break: break-word; }
  /* others amber, your own name white - exactly the design's own split */
  .cname { color: #d9a441; font-weight: 700; margin-right: 6px; }
  .cname.me { color: #e8eef7; }
  .ctext { color: #e6e2d6; }
  .hint { font-size: max(11px, calc(13 * var(--u))); color: #6f7f95; }
  .cerr { font-size: 11px; color: #f0776a; }

  .cform { display: flex; gap: calc(10 * var(--u)); }
  .cform input {
    flex: 1; min-width: 0; background: rgba(9, 20, 35, 0.6);
    border: 1px solid rgba(214, 176, 108, 0.32); border-radius: 9px;
    color: #e6e2d6; padding: calc(11 * var(--u)) calc(14 * var(--u));
    font: 400 max(12px, calc(14 * var(--u))) Manrope, sans-serif;
  }
  .cform input::placeholder { color: #6f7f95; }
  .cform button {
    padding: 0 calc(20 * var(--u)); border-radius: 9px; cursor: var(--cursor-pointer);
    font: 700 max(11px, calc(13 * var(--u))) Cinzel, serif; letter-spacing: 0.12em;
    text-transform: uppercase; color: #f2dda6; background: transparent;
    border: 1px solid rgba(214, 176, 108, 0.55);
  }
  .cform button:hover:not(:disabled) { border-color: rgba(232, 196, 118, 0.95); }
  .cform button:disabled { opacity: 0.4; }

  /* collapsed: an outlined CHAT button with a speech bubble + unread badge */
  .chatreopen {
    position: absolute; left: 18px; bottom: 18px; z-index: 6;
    display: inline-flex; align-items: center; gap: calc(10 * var(--u));
    padding: calc(10 * var(--u)) calc(18 * var(--u)); border-radius: 9px; cursor: var(--cursor-pointer);
    background: var(--ob-win);
    border: 1px solid rgba(214, 176, 108, 0.55);
  }
  .chatreopen:hover { border-color: rgba(232, 196, 118, 0.95); }
  /* The PC layout (pcLayout.ts) docks the chat beside its side menu, at a
     fixed size: the same panel, with the log taking what the panel leaves. */
  .chatbox.pc { left: 236px; bottom: 14px; width: calc(560 * var(--u)); height: calc(300 * var(--u)); box-sizing: border-box; }
  .chatbox.pc .chatlog { flex: 1; height: auto; min-height: 0; }
  /* opened over a fight: where and as large as in the village, its text still 12 px at the smallest window */
  .chatbox.pc.infight :is(.cmsg, .cname, .ctext, .hint, .cform input, .cform button, .chattabs button) { font-size: max(12px, calc(14 * var(--u))); }
  .chatreopen.pc { left: 236px; bottom: 14px; }
  /* The chat on the PC kit: its lines, square, the word over a line for a tab, a black SEND. */
  .chatbox.pc { border-radius: 0; background: var(--ob-win); border-color: var(--ob-line2); }
  .chatbox.pc .chattabs button { border: 0; border-radius: 0; box-shadow: inset 0 -1px 0 var(--ob-line); color: #b9a782; font-size: max(13px, calc(14 * var(--u))); }
  .chatbox.pc .chattabs button.on { color: #ffe2a0; box-shadow: inset 0 -2px 0 #ffe2a0; background: linear-gradient(0deg, rgba(232, 196, 118, 0.2), transparent); }
  .chatbox.pc .chatmin { border-radius: 0; border-color: var(--ob-line2); background: rgba(0, 0, 0, 0.25); color: var(--ob-title); }
  .chatbox.pc .chatlog, .chatbox.pc .cform input { border-radius: 0; border-color: var(--ob-line); background: var(--ob-slot); font-size: max(13px, calc(14 * var(--u))); }
  .chatbox.pc .chatlog { scrollbar-color: var(--ob-line2) rgba(0, 0, 0, 0.25); }
  .chatbox.pc .cname { color: var(--ob-head); }
  .chatbox.pc .ctext { color: var(--ob-ink); }
  .chatbox.pc .hint, .chatbox.pc .cerr { font-size: 13px; }
  .chatbox.pc .hint { color: var(--ob-muted); }
  .chatbox.pc .cform button { border-radius: 0; border-color: var(--obsidian-line); background: var(--obsidian-fill); color: var(--obsidian-ink); font-size: max(13px, calc(14 * var(--u))); }
  .chatreopen.pc { border-radius: 0; background: var(--obsidian-fill); border-color: var(--obsidian-line); }
  /* the painted speech bubble (/hud/chat.png, the icon pack of 2026-10-28):
     its art fills ~77 % of the square, so the box is a little bigger than
     the drawn bubble's 20 */
  .chatreopen .bubble { width: calc(26 * var(--u)); height: calc(26 * var(--u)); object-fit: contain; flex: 0 0 auto; }
  .clabel {
    font: 700 max(11px, calc(13 * var(--u))) Cinzel, serif;
    letter-spacing: 0.14em; text-transform: uppercase; color: #f2dda6;
  }
  /* the launch event runs (account.event, src/game/trial.ts): on the icon's
     foot, never on its word below (it stood on "Event" until 2026-11-09) nor
     on the alert badge at the icon's top right */
  .nlive { position: absolute; left: 50%; top: calc(2px + 74 * var(--u)); transform: translate(-50%, -100%); padding: 0 5px; border-radius: 7px; background: #d4343a; color: #fff; font: 800 9px/14px Manrope, sans-serif; letter-spacing: 1px; pointer-events: none; }
  /* A side icon's alert badge (ui/AlertBadge.svelte), on the icon's top
     right corner: something waits behind it. Never under 12 px on screen
     (AlertBadge's own floor). */
  .ndot {
    position: absolute; top: 0; right: calc(13 * var(--u));
    width: max(12px, calc(18 * var(--u))); height: max(12px, calc(18 * var(--u)));
    line-height: 0; pointer-events: none;
  }
  /* the chat's folded button: messages came while it was folded */
  .cbadge {
    position: absolute; top: calc(-6 * var(--u)); right: calc(-6 * var(--u));
    width: max(12px, calc(16 * var(--u))); height: max(12px, calc(16 * var(--u)));
    line-height: 0; pointer-events: none;
  }

  /* narrow (portrait) OR short screens — sizes scale via --u (floored at
     0.6×), this block only REPOSITIONS so nothing collides. Short is 600px
     since 2026-10-13 (was 520): --u stops shrinking below ~650px of height,
     and from 580px down the left rail's Ranking ran into the open chat
     (measured on desktop windows; nothing overlapped at 600). */
  @media (max-width: 560px), (max-height: 600px) {
    .rail { gap: 14px; } .rail.left { left: 8px; top: 130px; } .rail.right { right: 8px; top: 120px; }
    .profile { width: 260px; height: 116px; } .who .name { font-size: 15px; }
    /* A 4px ring on a 48px box is proportionally heavier than on 60px, so it
       thins with the box and the radius follows it — same shape, smaller. */
    .ppic, .pavatar { width: 48px; height: 48px; }
    .ppic { border-width: 3px; border-radius: 5px; }
    .etrack { width: 100px; }
    .chatlog { height: 96px; }
  }
  /* The open chat sits ABOVE the bottom rail on a NARROW screen, where the two
     share the bottom edge and would collide in the corner. On a short WIDE
     window the bottom rail is on the right and the chat alone in its corner:
     lifted there it only climbed into the left rail (Ranking, 1920x520). */
  @media (max-width: 560px) {
    .chatbox { width: min(240px, 42%); bottom: 96px; }
    .chatreopen { bottom: 12px; }
  }
</style>
