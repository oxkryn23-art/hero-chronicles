<script lang="ts">
  /**
   * The RANKING window, in DOM. Replaces RankingScene.js + its wrapper.
   *
   * Real backend throughout — GET /api/leaderboard/{guilds,players}
   * (src/game/leaderboard.ts), the same data the old DOM Leaderboard.svelte
   * used. Nothing here is a placeholder.
   *
   * A player row opens that player's profile, a guild row that guild's own
   * window (since 2026-10-11); both come back here with their back arrow.
   * Each row carries a picture: the player's portrait or the guild's emblem
   * (socialArt.ts - an uploaded photo wins, the rest are stand-ins).
   *
   * On the PC layout (2026-10-31, on the PC kit) the two boards stand side by
   * side and fill the window (rankingLayout.ts PC_RANKING); the phone keeps
   * the tabs and the old frame.
   */
  import { onMount } from "svelte";
  import type { GuildRankRow, PlayerRankRow } from "../api";
  import {
    GOLD, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, FRAME_FILL_INSET, FRAME_FILL_RADIUS, fsFromCap,
  } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import TabRow from "../ui/TabRow.svelte";
  import Label from "../ui/Label.svelte";
  import SocialPic from "./SocialPic.svelte";
  import { guildEmblem, playerAvatar } from "./socialArt";
  import {
    WINDOW, TABS, SECTION_TITLE, TABLE_HEADER, DIVIDER_Y, ROWS, ROW_BAND, COLS, ROW_PIC,
    TOP_N, rankColor, rowY, selfRowY, selfDividerY, selfPlacement, PC_RANKING, pcRowY,
  } from "./rankingLayout";
  import Box from "../ui/Box.svelte";

  let {
    players,
    guilds,
    /** Who is looking, so the board can point at their own row. */
    selfId = null,
    onNavigate = () => {},
    onOpenPlayer,
    onOpenGuild,
  }: {
    players: PlayerRankRow[];
    guilds: GuildRankRow[];
    selfId?: string | null;
    onNavigate?: (target: "village") => void;
    /** Tap a player row -> open their profile (where reporting lives). */
    onOpenPlayer?: (accountId: string) => void;
    /** Tap a guild row -> open that guild's window. */
    onOpenGuild?: (guildId: string) => void;
  } = $props();

  const ACTIVE_GOLD = 0xf5d696;
  /** The wash that marks the player's own row, wherever it is. */
  const SELF_BAND = "rgba(214, 176, 108, 0.12)";
  const HOME_SIZE = 52;
  /** SocialPic's frame: the kit's gold slot, its fill inset to the printed line. */
  const PIC = { tint: GOLD, inset: FRAME_FILL_INSET, radius: FRAME_FILL_RADIUS };
  /** A portrait in a kit window: square, inside the frame's one line. */
  const KIT_PIC = { tint: GOLD, inset: 3, radius: 0 };
  const picY = (ry: number) => ry + (ROWS.rowH - ROW_PIC.size) / 2;

  let activeTab = $state<"players" | "guilds">("players");
  let resolution = $state(1);

  const isGuilds = $derived(activeTab === "guilds");
  const rows = $derived(isGuilds ? guilds : players);
  const shown = $derived(rows.slice(0, TOP_N));
  /**
   * Only the PLAYERS board points at you. The guild equivalent would be "your
   * guild's position", which needs the guild you belong to — this window is
   * never handed it, and guessing from a name would be wrong.
   */
  const me = $derived(isGuilds ? { inTop: false, row: null, rank: null } : selfPlacement(players, selfId));

  const P = PC_RANKING;
  const pcMe = $derived(selfPlacement(players, selfId));
  const panel = $derived($pcLayout ? PC_FULL_WINDOW : modalRect(WINDOW.width, WINDOW.height));

  async function paint(res: number) {
    // In a kit window the frames are CSS lines: only the phone's are baked.
    if ($pcLayout) return;
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_button", GOLD],
      ["frame_button", ACTIVE_GOLD],
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: WINDOW.width, h: WINDOW.height },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_slot"), tint: GOLD, w: ROW_PIC.size, h: ROW_PIC.size },
        { src: F("frame_button"), tint: GOLD, w: TABS.w, h: TABS.h },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: TABS.w, h: TABS.h },
      ],
      res,
    );
    bumpPaint();
  }

  $effect(() => {
    const res = resolution;
    void paint(res);
  });

  onMount(() => {
    // A top-ten board by design, not a truncated list: everyone below it is
    // represented by the player's own row underneath. Said out loud anyway, so
    // a short-looking ladder is never mistaken for the whole one.
    if (rows.length > shown.length) {
      console.info(`[Ranking] showing the top ${shown.length} of ${rows.length}; the player's own position is on its own row.`);
    }
  });
</script>

<!-- One PC board: its title over its frame, its headers, its top ten, and under the players' the player's own row. -->
{#snippet pcBoard(x: number, guildsBoard: boolean)}
  {@const list = (guildsBoard ? guilds : players).slice(0, TOP_N)}
  {@const open = guildsBoard ? onOpenGuild : onOpenPlayer}
  {@const C = P.cols}
  {@const frameH = guildsBoard ? P.rightH : P.leftH}
  <Box {x} y={P.y} w={P.w} h={P.h}>
    <div class="rank-pctitle" style:left="0" style:top="0" style:height="{P.titleH}px">{guildsBoard ? "GUILDS" : "PLAYERS"}</div>
    <Box x={0} y={P.boardY} w={P.w} h={frameH} frame="frame_rect" backdrop />
    <div class="rank-pchead" style:left="{P.pad + C.rank}px" style:top="{P.headY}px">#</div>
    <div class="rank-pchead" style:left="{P.pad + C.name}px" style:top="{P.headY}px">{guildsBoard ? "GUILD" : "PLAYER"}</div>
    <div class="rank-pchead" style:right="{P.w - P.pad - C.lvRight}px" style:top="{P.headY}px">LV</div>
    <div class="rank-pchead" style:right="{P.w - P.pad - C.eloRight}px" style:top="{P.headY}px">ELO</div>
    {#if list.length === 0}
      <PcEmpty
        x={0} y={P.rowsY} w={P.w} h={frameH + P.boardY - P.rowsY}
        text={guildsBoard ? "No guild on the ladder yet." : "No player on the ladder yet."}
      />
    {/if}
    {#each list as row, i (row.id ?? `${row.name}-${i}`)}
      {@const ry = pcRowY(i)}
      {@const rank = row.rank ?? i + 1}
      {@const mine = !guildsBoard && pcMe.inTop && pcMe.row?.id === row.id}
      {#if mine}
        <div class="rank-band rank-mine" style:left="{P.pad}px" style:top="{ry}px" style:width="{P.rowW}px" style:height="{P.rowH}px" style:background={SELF_BAND}></div>
      {:else}
        <div class="rank-pcrule" style:left="{P.pad}px" style:top="{ry}px" style:width="{P.rowW}px"></div>
      {/if}
      {#if row.id && open}
        <div
          class="rank-rowhit" role="button" tabindex="0"
          aria-label={guildsBoard ? `${row.name} guild` : `${row.name} profile`}
          style:left="{P.pad}px" style:top="{ry}px" style:width="{P.rowW}px" style:height="{P.rowH}px"
          onclick={() => open(row.id)}
          onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(row.id); } }}
        ></div>
      {/if}
      {@render pcRowBody(ry, rank, row, guildsBoard, mine)}
    {/each}
    <!-- The player's own position, pinned under the board. Dropped when they
         are already in the ten: the row up there is lit instead (selfPlacement). -->
    {#if !guildsBoard && !pcMe.inTop}
      <div class="rank-band rank-mine" style:left="0" style:top="{P.selfY}px" style:width="{P.w}px" style:height="{P.rowH}px" style:background={SELF_BAND}></div>
      {#if pcMe.row && pcMe.rank}
        {@render pcRowBody(P.selfY, pcMe.rank, pcMe.row, false, true)}
      {:else}
        <!-- Not on the ladder at all (game/leaderboard.ts keeps some accounts off it). -->
        <Label x={P.pad + C.rank} y={P.selfY + P.rowH / 2} text="You are not ranked yet — win a ranked match to join the ladder." size={16} color="var(--ob-muted)" baseline="middle" />
      {/if}
    {/if}
  </Box>
{/snippet}

<!-- A PC row's content: rank, picture, name, level, Elo. It takes no press; the hit area under it does. -->
{#snippet pcRowBody(ry: number, rank: number, row: PlayerRankRow | GuildRankRow, guildsBoard: boolean, mine: boolean)}
  {@const C = P.cols}
  {@const mid = ry + P.rowH / 2}
  <Label x={P.pad + C.rank} y={mid} text={rank} size={18} weight="700" color={mine ? "var(--ob-head)" : rankColor(rank, "var(--ob-head)", "var(--ob-muted)")} baseline="middle" />
  {#if guildsBoard}
    <img class="rank-crest" src={guildEmblem(row.id)} alt="" draggable="false"
      style:left="{P.pad + C.pic}px" style:top="{ry + (P.rowH - P.pic) / 2}px" style:width="{P.pic}px" style:height="{P.pic}px" />
  {:else}
    <SocialPic {...KIT_PIC} x={P.pad + C.pic} y={ry + (P.rowH - P.pic) / 2} size={P.pic} src={playerAvatar(row as PlayerRankRow)} />
  {/if}
  <div class="rank-namerow rank-pcname" style:left="{P.pad + C.name}px" style:top="{mid}px" style:width="{C.lvRight - C.name - 56}px">
    <span class="rank-name" style:color={mine ? "var(--ob-head)" : "var(--ob-ink)"}>{row.name}</span>
    {#if guildsBoard}<span class="rank-tag" style:color="var(--ob-head)">[{(row as GuildRankRow).tag}]</span>{/if}
    {#if mine}<span class="rank-tag" style:color="var(--ob-muted)">you</span>{/if}
  </div>
  <Label x={P.pad + C.lvRight} y={mid} text={row.level} size={17} weight="700" color="var(--ob-ink)" align="right" baseline="middle" />
  <Label x={P.pad + C.eloRight} y={mid} text={row.elo} size={18} weight="700" color="var(--ob-head)" align="right" baseline="middle" />
{/snippet}

<!-- the social batch's own scrim, a blue-black rather than the Shop's warm one -->
<Stage {panel} scrim="rgba(3, 6, 14, 0.4)" onOutside={() => onNavigate("village")} onresolution={(r) => (resolution = r)} area={$pcLayout ? PC_WINDOW_INSETS : null}>
  {#if $pcLayout}
    <PcWindow title="Ranking" rect={PC_FULL_WINDOW} closeTut="screen-close" onClose={() => onNavigate("village")}>
      {@render pcBoard(P.leftX, false)}
      {@render pcBoard(P.rightX, true)}
    </PcWindow>
  {:else}
  <Modal width={WINDOW.width} height={WINDOW.height} title="RANKING" onClose={() => onNavigate("village")}>
    <TabRow
      x={TABS.x} y={TABS.y} tabW={TABS.w} tabH={TABS.h}
      tabs={[
        { key: "players", label: "PLAYERS" },
        { key: "guilds", label: "GUILDS" },
      ]}
      activeKey={activeTab}
      onSelect={(k) => (activeTab = k as "players" | "guilds")}
    />

    <Label
      x={SECTION_TITLE.rightX} y={SECTION_TITLE.y} align="right" baseline="middle"
      text={isGuilds ? "GUILD RANKING" : "PLAYER RANKING"}
      size={fsFromCap(SECTION_TITLE.cap)} family="cinzel" weight="700" color={GOLD_HEX}
    />

    <!-- table header -->
    <Label x={COLS.rankX} y={TABLE_HEADER.y} text="#" size={TABLE_HEADER.size} weight="600" color={TEXT_SECONDARY} spacing={1} />
    <Label x={COLS.nameX} y={TABLE_HEADER.y} text={isGuilds ? "GUILD" : "PLAYER"} size={TABLE_HEADER.size} weight="600" color={TEXT_SECONDARY} spacing={1} />
    <Label x={COLS.lvRightX} y={TABLE_HEADER.y} text="LV" size={TABLE_HEADER.size} weight="600" color={TEXT_SECONDARY} spacing={1} align="right" />
    <Label x={COLS.eloRightX} y={TABLE_HEADER.y} text="ELO" size={TABLE_HEADER.size} weight="600" color={TEXT_SECONDARY} spacing={1} align="right" />
    <div
      class="rank-divider"
      style:left="{COLS.rankX}px"
      style:top="{DIVIDER_Y - 0.5}px"
      style:width="{WINDOW.width - COLS.rankX * 2}px"
    ></div>

    {#each shown as row, i (row.id ?? `${row.name}-${i}`)}
      {@const ry = rowY(i)}
      {@const rank = row.rank ?? i + 1}
      {@const mine = me.inTop && me.row?.id === row.id}
      {@const open = isGuilds ? onOpenGuild : onOpenPlayer}
      {#if i % 2 === 1 || mine}
        <div
          class="rank-band"
          class:rank-mine={mine}
          style:left="{COLS.gutter}px" style:top="{ry}px"
          style:width="{WINDOW.width - COLS.gutter * 2}px" style:height="{ROWS.rowH}px"
          style:background={mine ? SELF_BAND : ROW_BAND}
        ></div>
      {/if}

      <!-- A PLAYER row opens that player's profile — this is the way to
           somebody else's profile, and therefore to the report button. A GUILD
           row opens that guild's own window, its roster and info. -->
      {#if row.id && open}
        <div
          class="rank-rowhit"
          role="button"
          tabindex="0"
          aria-label={isGuilds ? `${row.name} guild` : `${row.name} profile`}
          style:left="{COLS.gutter}px" style:top="{ry}px"
          style:width="{WINDOW.width - COLS.gutter * 2}px" style:height="{ROWS.rowH}px"
          onclick={() => open(row.id)}
          onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(row.id); } }}
        ></div>
      {/if}

      <Label
        x={COLS.rankX} y={ry + ROWS.rowH / 2} text={rank} size={16} weight="700"
        color={rankColor(rank, GOLD_HEX, TEXT_SECONDARY)} baseline="middle"
      />
      <SocialPic {...PIC}
        x={COLS.picX} y={picY(ry)} size={ROW_PIC.size}
        src={isGuilds ? guildEmblem(row.id) : playerAvatar(row as PlayerRankRow)}
        kind={isGuilds ? "emblem" : "portrait"}
      />
      <!-- name and tag as one row, so the tag follows the name without the
           window having to measure the text first -->
      <div class="rank-namerow" style:left="{COLS.nameX}px" style:top="{ry + ROWS.rowH / 2}px">
        <span class="rank-name" style:color={TEXT_PRIMARY}>{row.name}</span>
        {#if isGuilds}<span class="rank-tag" style:color={TEXT_SECONDARY}>[{row.tag}]</span>{/if}
      </div>
      <Label x={COLS.lvRightX} y={ry + ROWS.rowH / 2} text={row.level} size={16} weight="700" color={TEXT_PRIMARY} align="right" baseline="middle" />
      <Label x={COLS.eloRightX} y={ry + ROWS.rowH / 2} text={row.elo} size={16} weight="700" color={GOLD_HEX} align="right" baseline="middle" />
    {/each}

    <!-- The player's own position, under the board. Dropped when they are
         already in the ten — the row up there is highlighted instead, and this
         separator's "you, below the top ten" would otherwise be a lie. -->
    {#if !isGuilds && !me.inTop}
      {@const sy = selfRowY()}
      <div
        class="rank-divider"
        style:left="{COLS.rankX}px" style:top="{selfDividerY()}px"
        style:width="{WINDOW.width - COLS.rankX * 2}px"
      ></div>
      <div
        class="rank-band rank-mine"
        style:left="{COLS.gutter}px" style:top="{sy}px"
        style:width="{WINDOW.width - COLS.gutter * 2}px" style:height="{ROWS.rowH}px"
        style:background={SELF_BAND}
      ></div>
      {#if me.row && me.rank}
        <Label x={COLS.rankX} y={sy + ROWS.rowH / 2} text={me.rank} size={16} weight="700" color={GOLD_HEX} baseline="middle" />
        <SocialPic {...PIC} x={COLS.picX} y={picY(sy)} size={ROW_PIC.size} src={playerAvatar(me.row)} />
        <div class="rank-namerow" style:left="{COLS.nameX}px" style:top="{sy + ROWS.rowH / 2}px">
          <span class="rank-name" style:color={GOLD_HEX}>{me.row.name}</span>
          <span class="rank-tag" style:color={TEXT_SECONDARY}>you</span>
        </div>
        <Label x={COLS.lvRightX} y={sy + ROWS.rowH / 2} text={me.row.level} size={16} weight="700" color={TEXT_PRIMARY} align="right" baseline="middle" />
        <Label x={COLS.eloRightX} y={sy + ROWS.rowH / 2} text={me.row.elo} size={16} weight="700" color={GOLD_HEX} align="right" baseline="middle" />
      {:else}
        <!-- Not on the ladder at all (game/leaderboard.ts keeps some accounts
             off it). Saying so beats printing a position nobody holds. -->
        <Label
          x={COLS.nameX} y={sy + ROWS.rowH / 2}
          text="You are not ranked yet — win a ranked match to join the ladder."
          size={15} color={TEXT_SECONDARY} baseline="middle"
        />
      {/if}
    {/if}
  </Modal>
  {/if}
</Stage>

<style>
  .rank-divider { position: absolute; height: 1px; background: #1a2a44; pointer-events: none; }
  .rank-band { position: absolute; pointer-events: none; }
  /* The player's own row reads as theirs without shouting: a gold wash, and
     the name in gold beside it. */
  .rank-mine { border-top: 1px solid rgba(214, 176, 108, 0.35); border-bottom: 1px solid rgba(214, 176, 108, 0.35); }
  /* pointer-events back ON: a Box passes clicks through unless it is itself a
     control, so a raw interactive element inside one has to opt in. */
  .rank-rowhit { position: absolute; cursor: var(--cursor-pointer); pointer-events: auto; }
  .rank-rowhit:focus-visible { outline: 2px solid #ffe9a8; outline-offset: -2px; }
  .rank-namerow {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 8px;
    transform: translateY(-50%);
    font-family: Manrope, sans-serif;
    white-space: pre;
    pointer-events: none;
    will-change: opacity; /* grayscale antialiasing, as on the canvas */
  }
  .rank-name { font-weight: 700; font-size: 16px; }
  .rank-tag { font-weight: 600; font-size: 14px; }
  .rank-rowhit:hover { background: var(--ob-hover); }
  .rank-pctitle { position: absolute; display: flex; align-items: center; white-space: nowrap; font: 700 20px Cinzel, Georgia, serif; letter-spacing: 1px; color: var(--ob-head); pointer-events: none; will-change: opacity; }
  .rank-pchead { position: absolute; font: 600 16px/20px Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; pointer-events: none; }
  .rank-pcrule { position: absolute; height: 1px; background: var(--ob-line); pointer-events: none; }
  .rank-pcname { overflow: hidden; }
  .rank-pcname .rank-name { overflow: hidden; text-overflow: ellipsis; font-size: 18px; }
  .rank-pcname .rank-tag { flex: none; font-size: 16px; }
  .rank-crest { position: absolute; object-fit: contain; pointer-events: none; }
</style>
