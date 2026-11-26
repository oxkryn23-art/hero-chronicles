<script lang="ts">
  /**
   * One guild's window on the PC layout (the developer, 2026-10-18: the "Guild
   * Hall"; since 2026-10-31 his pick F of the UI proposals, on the PC kit): the
   * tabs in the title row - GUILD, DEFENSE TEAM, REQUESTS, INVITES, as the
   * viewer's rank allows, and BROWSE - and on GUILD three columns: the guild
   * (PcGuildSide.svelte), its members, and in the viewer's own guild its chat.
   * Off the PC layout GuildDetail.svelte is drawn instead, unchanged; App picks
   * between the two and hands both the same props.
   *
   * The members: a search over the names and a SORT (rank, level, Elo,
   * name; a column's header sorts by it too). Every row holds the member with
   * when they were last seen under the name, rank, level and Elo, and the actions
   * the viewer may take on that member stand IN the row, each in its own fixed slot
   * (pcGuildHall.ts rowSlots), never in a strip under it. What a row offers is
   * the server's own table (guildRoles.ts, through guildMemberActions.ts);
   * a kick and a hand-over ask first, a promotion or demotion does not.
   *
   * Everything in a row is the server's: rank, level, Elo, and since
   * 2026-11-12 online and last seen (GuildMemberView.presence,
   * src/game/presence.ts) - they were a hash of the member id before, and a
   * guild with no member list got a whole invented roster. Now it gets none.
   */
  import type { AccountView, GuildRole, GuildView, Presence } from "../api";
  import { GOLD, GOLD_ACTIVE, TEXT_UNIFIED } from "../equipment/shared.js";
  import { warmTints, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { PC_WINDOW_INSETS } from "../pcLayout";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import Stage from "../ui/Stage.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcTabs from "../ui/PcTabs.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TextField from "../ui/TextField.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import HeroesBar, { DIVIDER_INSET, DIVIDER_H, CHEVRON_SRC } from "../ui/HeroesBar.svelte";
  import { warmHeroAvatars, barAvatarSpecs } from "../ui/heroAvatar";
  import { buildGear, buildHeroes } from "../equipment/heroEntries";
  import { toggleDefense, DEFENSE_MAX } from "../equipment/heroesLayout";
  import Confirm from "../ui/Confirm.svelte";
  import SocialPic from "./SocialPic.svelte";
  import GuildChat from "./GuildChat.svelte";
  import type { Snippet } from "svelte";
  import PcGuildSide from "./PcGuildSide.svelte";
  import { playerAvatar } from "./socialArt";
  import { rowActions, RANK_LABEL } from "./guildMemberActions";
  import { mayAct, type GuildAction } from "../../../../src/game/guildRoles";
  import { ASK, CONFIRM_TITLE, CONFIRM_YES, CONFIRM_NO, type PendingConfirm } from "./socialConfirm";
  import { policyToggle, waitedLabel } from "./guildRequests";
  import { presenceDot, presenceLine } from "./presence";
  import { ROLE_COLOR } from "./guildDetailLayout";
  import { fullGuildLock } from "./guildBrowse";
  import type { LockParam } from "../ui/lockHint";
  import {
    GUILD_SIDE as SIDE, HALL, hallRowTop, hallRowsHeight, TABLE, ROW_W, rowTop, rowsHeight, rowsViewport,
    MEMBER_COLS, MEMBER_COLS_WIDE, PLAYER_COLS, colLeft, slotXs, slotBox, SLOT_W, rowSlots, browseSlotXs, BROWSE_SLOT_W,
    sortMembers, searchMembers, nextSort, SORT_LABEL, SORT_COLUMN, fmt, aboutHeight, sideButtonWidths, inviteWord,
    type Column, type MemberSort, type RowSlot,
  } from "./pcGuildHall";

  let {
    guild = null,
    isMine = false,
    myAccountId = null,
    onNavigate = () => {},
    onBack = () => {},
    onOpenPlayer,
    onKick,
    onSetRole,
    onTransfer,
    onDisband,
    onSetDescription,
    descriptionMaxLen = null,
    initialTab = "info",
    onSetPolicy,
    onAcceptRequest,
    onDeclineRequest,
    onInvite,
    onCancelInvite,
    account = null,
    onSetGuildDefenseTeam,
    onLeave,
  }: {
    guild?: GuildView | null;
    isMine?: boolean;
    myAccountId?: string | null;
    onNavigate?: (target: "village") => void;
    onBack?: () => void;
    onOpenPlayer?: (accountId: string) => void;
    onKick?: (memberId: string) => void;
    onSetRole?: (memberId: string, role: GuildRole) => void;
    onTransfer?: (memberId: string) => void;
    onDisband?: () => void;
    onSetDescription?: (text: string) => Promise<string | null>;
    descriptionMaxLen?: number | null;
    initialTab?: "info" | "members";
    onSetPolicy?: (policy: "open" | "request") => void;
    onAcceptRequest?: (accountId: string) => void;
    onDeclineRequest?: (accountId: string) => void;
    onInvite?: (name: string) => Promise<string | null>;
    onCancelInvite?: (accountId: string) => void;
    account?: AccountView | null;
    onSetGuildDefenseTeam?: (instanceIds: string[]) => Promise<unknown>;
    onLeave?: () => void;
  } = $props();

  const MUTED = "#a2adbd";
  const DANGER = "#e05555";
  /** The way out of a guild stands out in red (the developer, 2026-10-31). */
  const LEAVE_RED = 0xc8403a;
  const LEAVE_TEXT = "#f0776a";
  /** A portrait in a kit window: square, inside the frame's one line. */
  const PIC = { tint: GOLD, inset: 3, radius: 0 };
  const T = TABLE;

  type Tab = "hall" | "defense" | "requests" | "invites";
  // Both of the old tabs' ways in (`initialTab`) now open the one GUILD tab.
  let activeTab = $state<Tab>("hall");
  let pending = $state<PendingConfirm | null>(null);
  let resolution = $state(1);

  interface RosterRow {
    id: string; name: string; level: number; isLeader: boolean; avatarUrl: string | null;
    role: GuildRole; presence: Presence | null; elo: number | null;
  }
  /** The server's members, or none - never a made-up roster. */
  const roster = $derived.by((): RosterRow[] => {
    if (!guild) return [];
    const real = Array.isArray(guild.members) ? guild.members : [];
    return real.map((m) => {
      const role: GuildRole = m.role ?? (m.isLeader ? "leader" : "member");
      return {
        id: m.id, name: m.name, level: m.level, isLeader: m.isLeader, avatarUrl: m.avatarUrl ?? null,
        role, presence: m.presence ?? null, elo: typeof m.elo === "number" ? m.elo : null,
      };
    });
  });

  const myRole = $derived<GuildRole | null>(isMine ? (guild?.myRole ?? null) : null);
  const may = (action: GuildAction) => !!myRole && mayAct(myRole, action);
  const waiting = $derived(guild?.joinRequests ?? []);
  const invited = $derived(guild?.invites ?? []);
  const tabs = $derived([
    { key: "hall" as const, label: "GUILD", count: 0 },
    ...(isMine && account && onSetGuildDefenseTeam ? [{ key: "defense" as const, label: "DEFENSE TEAM", count: 0 }] : []),
    ...(may("reviewRequests") ? [{ key: "requests" as const, label: "REQUESTS", count: waiting.length }] : []),
    ...(may("invite") && onInvite ? [{ key: "invites" as const, label: "INVITES", count: invited.length }] : []),
  ]);
  $effect(() => {
    if (!tabs.some((t) => t.key === activeTab)) activeTab = "hall";
  });
  /** BROWSE is the way back to the GUILD window: a tab to look at, not one of this window's. */
  const BROWSE_TAB = "browse";
  const titleTabs = $derived([
    // Only REQUESTS is something to do; INVITES are the guild's own, sent out, waiting on others.
    ...tabs.map((t) => ({ key: t.key as string, label: t.label, badge: t.key === "requests" ? t.count : 0 })),
    ...(isMine ? [{ key: BROWSE_TAB, label: "BROWSE" }] : []),
  ]);
  function pickTab(key: string) {
    if (key === BROWSE_TAB) onBack();
    else activeTab = key as Tab;
  }

  // ---- GUILD MEMBERS: search, sort, the row's own buttons ----
  let query = $state("");
  let sort = $state<MemberSort>("rank");
  const listed = $derived(sortMembers(searchMembers(roster, query), sort));
  /** The chat is for the viewer's own guild: another guild's members take its room. */
  const main = $derived(isMine ? HALL.main : HALL.mainWide);
  const rowW = $derived(isMine ? HALL.rowW : HALL.rowWideW);
  const cols = $derived(isMine ? MEMBER_COLS : MEMBER_COLS_WIDE);
  const slots = $derived(slotXs(rowW));
  /** The headers that sort: each column a sort belongs to. */
  const COLUMN_SORT = Object.fromEntries((Object.keys(SORT_COLUMN) as MemberSort[]).map((k) => [SORT_COLUMN[k], k])) as Partial<Record<string, MemberSort>>;

  function press(slot: RowSlot, m: RosterRow) {
    const a = rowActions({ isMine, viewerId: myAccountId, viewerRole: myRole, memberId: m.id, memberRole: m.role });
    if (slot.key === "visit") onOpenPlayer?.(m.id);
    else if (slot.key === "kick") pending = { body: ASK.kick(m.name), yes: () => onKick?.(m.id) };
    else if (slot.key === "transfer") pending = { body: ASK.transferLeadership(m.name), yes: () => onTransfer?.(m.id) };
    else {
      const to = slot.key === "promote" ? a.promote : a.demote;
      if (to) onSetRole?.(m.id, to);
    }
  }

  /** A leader with others hands over first (the server refuses otherwise): the list is right here. */
  function askLeave() {
    const g = guild;
    if (!g) return;
    if (g.myRole === "leader" && g.memberCount > 1) pending = { body: ASK.leaderLeave(g.name), yes: () => {} };
    else pending = { body: ASK.leaveGuild(g.name, g.memberCount <= 1), yes: () => onLeave?.() };
  }
  function askDisband() {
    const name = guild?.name ?? "";
    pending = { body: ASK.disband(name), yes: () => onDisband?.() };
  }

  // ---- the description, in the guild's column ----
  let editing = $state(false);
  let draft = $state("");
  let descNote = $state<string | null>(null);
  let descBusy = $state(false);
  function startEdit() {
    draft = guild?.description ?? "";
    descNote = null;
    editing = true;
  }
  async function saveDescription() {
    if (descBusy || !onSetDescription) return;
    descBusy = true;
    try {
      const refused = await onSetDescription(draft);
      if (refused) descNote = refused.charAt(0).toUpperCase() + refused.slice(1);
      else editing = false;
    } finally {
      descBusy = false;
    }
  }
  $effect(() => {
    if (editing && !may("editDescription")) editing = false;
  });

  /** What stands on the guild column's floor, in its order. */
  const sideKeys = $derived([
    ...(may("invite") && onInvite ? ["invite"] : []),
    ...(isMine && onLeave ? ["leave"] : []),
    ...(may("disband") && onDisband ? ["disband"] : []),
  ]);
  const canEdit = $derived(may("editDescription") && !!onSetDescription);
  const EDIT_W = 72;
  const EDIT_H = 32;
  const HALF_W = (SIDE.w - SIDE.btnGap) / 2;
  const SIDE_FLOOR = SIDE.h - SIDE.btnH;

  // ---- INVITES ----
  let inviteName = $state("");
  let inviteNote = $state<{ text: string; ok: boolean } | null>(null);
  let inviteBusy = $state(false);
  function askInvite() {
    const name = inviteName.trim();
    if (!name || inviteBusy || !onInvite) return;
    pending = { body: ASK.invite(name), yes: () => void sendInvite(name) };
  }
  async function sendInvite(name: string) {
    if (inviteBusy || !onInvite) return;
    inviteBusy = true;
    try {
      const refused = await onInvite(name);
      inviteNote = refused
        ? { text: refused.charAt(0).toUpperCase() + refused.slice(1), ok: false }
        : { text: `${name} has been invited.`, ok: true };
      if (!refused) inviteName = "";
    } finally {
      inviteBusy = false;
    }
  }

  const toggle = $derived(policyToggle(guild?.joinPolicy ?? "open"));

  // ---- DEFENSE TEAM ----
  let defenseBusy = $state(false);
  let defensePage = $state(0);
  const heroes = $derived(account ? buildHeroes(account, buildGear(account)) : []);
  const guildTeam = $derived(account?.guildDefenseTeam ?? []);
  async function toggleGuildDefense(index: number) {
    const target = heroes[index];
    if (!target || defenseBusy || !onSetGuildDefenseTeam) return;
    const next = toggleDefense(guildTeam, target.instanceId);
    if (!next) return;
    defenseBusy = true;
    try {
      await onSetGuildDefenseTeam(next);
    } finally {
      defenseBusy = false;
    }
  }
  const PANEL = HALL.full;
  /**
   * The four slots, then a ten-tile HEROES bar, with three equal gaps: under
   * the tool row, between the slots and the HEROES heading, under the bar.
   * The tile sizes are ones the bake paints (128 and 120).
   */
  const DEF = (() => {
    const slot = 128, tile = 120, gap = 12, headH = 24, headToTiles = 16, count = 10, arrowW = 28, arrowGap = 14;
    const top = T.toolY + T.toolH;
    const space = Math.floor((PANEL.h - top - (slot + headH + headToTiles + tile)) / 3);
    const slotsY = top + space;
    const headingY = slotsY + slot + space + headH / 2;
    const tilesW = count * tile + (count - 1) * gap;
    const tileX = Math.round((PANEL.w - tilesW) / 2);
    const dividerX = T.pad + 140;
    return {
      slot, gap, slotsY, slotsX: Math.round((PANEL.w - (DEFENSE_MAX * slot + (DEFENSE_MAX - 1) * gap)) / 2),
      bar: {
        headingX: T.pad, headingY, headingCap: 16,
        dividerX, dividerY: headingY, dividerW: PANEL.w - T.pad - dividerX,
        tileX, tileY: headingY + headH / 2 + headToTiles, tileSize: tile, spacing: tile + gap, tileCount: count,
        chevronX: tileX + tilesW + arrowGap + arrowW / 2, chevronW: arrowW,
        chevronPrevX: tileX - arrowGap - arrowW / 2,
      },
    };
  })();

  const view = rowsViewport(PANEL.h);
  const bSlots = browseSlotXs();
  const toolRight = PANEL.w - T.pad;
  const SEARCH_W = 340;
  const hallList = $derived({ x: HALL.pad, y: HALL.listY + HALL.pad, w: rowW, h: HALL.h - HALL.listY - HALL.pad * 2 });

  // In a kit window the frames are CSS lines: only the HEROES bar's own art is left to bake.
  async function paint(res: number) {
    await warmTints([[CHEVRON_SRC, GOLD] as const, [frameSrc("divider"), GOLD] as const]);
    await warmFrames([{ src: frameSrc("divider"), tint: GOLD, w: DEF.bar.dividerW, h: DIVIDER_H, inset: DIVIDER_INSET }], res);
    bumpPaint();
  }
  $effect(() => {
    const res = resolution;
    void paint(res);
  });
  $effect(() => {
    if (activeTab !== "defense") return;
    const onTeam = heroes.filter((h) => guildTeam.includes(h.instanceId) && h.avatarUrl);
    void warmHeroAvatars([
      ...barAvatarSpecs(heroes, defensePage, DEF.bar.tileCount, DEF.bar.tileSize),
      ...barAvatarSpecs(onTeam, 0, DEFENSE_MAX, DEF.slot),
    ], bumpPaint);
  });
</script>

<!-- A button of the kit: one centred line. A live primary lights its line; a word in red is a warning. -->
{#snippet button(x: number, y: number, w: number, h: number, text: string, label: string, onclick: () => void, color: string = TEXT_UNIFIED, lock: LockParam = null, tint: number = GOLD)}
  <Box {x} {y} {w} {h} frame="frame_button" {tint} {label} {onclick} {lock}>
    <Label x={w / 2} y={h / 2} {text} size={16} weight="700" {color} align="center" baseline="middle" />
  </Box>
{/snippet}

<!-- A tab's title in the tool row, and its count beside it. -->
{#snippet toolTitle(text: string, count: string | null, left: number = T.pad)}
  <div class="pg-tooltitle" style:left="{left}px" style:top="{T.toolY}px" style:height="{T.toolH}px">
    <span class="pg-tt">{text}</span>
    {#if count}<span class="pg-tc">{count}</span>{/if}
  </div>
{/snippet}

<!-- The column headers: each on its column's own edge. -->
{#snippet heads(columns: Column[], y: number, active: string | null, sorts: Partial<Record<string, MemberSort>> | null, pad: number = T.pad)}
  {#each columns as c (c.key)}
    {@const s = sorts?.[c.key]}
    {#if c.head}
      {#if s}
        <button
          type="button" class="pg-head pg-head-btn" class:pg-head-on={active === c.key}
          style:left="{pad + colLeft(c)}px" style:top="{y}px" style:width="{c.w}px"
          style:text-align={c.align} aria-label="Sort by {SORT_LABEL[s].toLowerCase()}"
          onclick={() => (sort = s)}
        >{c.head}</button>
      {:else}
        <div class="pg-head" style:left="{pad + colLeft(c)}px" style:top="{y}px" style:width="{c.w}px" style:text-align={c.align}>{c.head}</div>
      {/if}
    {/if}
  {/each}
{/snippet}

<!-- One cell's text, held to its column: never past it. -->
{#snippet cell(c: Column, y: number, h: number, text: string, color: string = "var(--ob-ink)", weight: number = 600)}
  <div
    class="pg-cell" style:left="{colLeft(c)}px" style:top="{y}px" style:width="{c.w}px" style:height="{h}px"
    style:justify-content={c.align === "right" ? "flex-end" : "flex-start"} style:color style:font-weight={weight}
  >{text}</div>
{/snippet}

<!-- A player in a row of REQUESTS or INVITES: their portrait and their name. -->
{#snippet who(c: Column, y: number, p: { id: string; avatarUrl?: string | null }, name: string)}
  <SocialPic {...PIC} x={colLeft(c)} y={y + (T.rowH - T.avatar) / 2} size={T.avatar} src={playerAvatar(p)} />
  <div
    class="pg-cell pg-name" style:left="{colLeft(c) + T.avatar + 14}px" style:top="{y}px"
    style:width="{c.w - T.avatar - 14}px" style:height="{T.rowH}px" style:line-height="{T.rowH}px"
  >{name}</div>
{/snippet}

<!-- The description's editor, in ABOUT's place. -->
{#snippet editor()}
  {@const h = aboutHeight(true)}
  <TextField
    x={SIDE.pad} y={SIDE.panelHead + 12} w={SIDE.w - SIDE.pad * 2} h={h - SIDE.panelHead - 12 - 42} multiline fontSize={16}
    bind:value={draft} placeholder="What is your guild about?" maxlength={descriptionMaxLen ?? undefined}
    label="Guild description"
  />
  <div class="pg-note" class:pg-note-bad={descNote} style:left="{SIDE.pad}px" style:top="{h - 32}px" style:width="{SIDE.w - SIDE.pad * 2}px">
    {descNote ?? (descriptionMaxLen ? `${Array.from(draft).length} / ${descriptionMaxLen} characters` : "")}
  </div>
{/snippet}

<Stage panel={PC_FULL_WINDOW} scrim="rgba(3, 6, 14, 0.4)" onOutside={() => onBack()} onresolution={(r) => (resolution = r)} area={PC_WINDOW_INSETS}>
  <PcWindow title="Guild" rect={PC_FULL_WINDOW} closeTut="screen-close" onClose={() => onNavigate("village")} {onBack}>
    {#snippet tabs()}<PcTabs tabs={titleTabs} active={activeTab} onSelect={pickTab} />{/snippet}

    {#if activeTab === "hall"}
      <!-- The guild: who they are, in its own words, and what the viewer may do. -->
      {#if guild}
        <PcGuildSide {guild} role={myRole} buttons={editing || sideKeys.length > 0} editor={editing ? (editor as unknown as Snippet) : null}>
          {#snippet aboutTool()}
            {#if canEdit && !editing}
              {@render button(SIDE.w - 8 - EDIT_W, 7, EDIT_W, EDIT_H, "EDIT", "Edit the description", startEdit)}
            {/if}
          {/snippet}
          {#if editing}
            {@render button(0, SIDE_FLOOR, HALF_W, SIDE.btnH, "CANCEL", "Cancel the edit", () => { editing = false; descNote = null; }, MUTED)}
            {@render button(HALF_W + SIDE.btnGap, SIDE_FLOOR, HALF_W, SIDE.btnH, "SAVE", "Save the description", () => void saveDescription(), TEXT_UNIFIED, null, GOLD_ACTIVE)}
          {:else}
            {@const widths = sideButtonWidths(sideKeys)}
            {#each sideKeys as k, i (k)}
              {@const x = widths.slice(0, i).reduce((n, w) => n + w + SIDE.btnGap, 0)}
              {@const w = widths[i] ?? 0}
              {#if k === "invite"}
                {@render button(x, SIDE_FLOOR, w, SIDE.btnH, inviteWord(w), "Invite a player", () => (activeTab = "invites"))}
              {:else if k === "leave"}
                {@render button(x, SIDE_FLOOR, w, SIDE.btnH, "LEAVE", "Leave the guild", askLeave, LEAVE_TEXT, null, LEAVE_RED)}
              {:else}
                {@render button(x, SIDE_FLOOR, w, SIDE.btnH, "DISBAND", "Disband the guild", askDisband, DANGER)}
              {/if}
            {/each}
          {/if}
        </PcGuildSide>
      {/if}

      <!-- The members. -->
      <Box x={main.x} y={main.y} w={main.w} h={main.h}>
        <TextField
          x={0} y={0} w={main.w - HALL.sortW - 12} h={HALL.toolH} fontSize={16}
          bind:value={query} placeholder="Search a member" maxlength={24} label="Search a member"
        />
        {@render button(main.w - HALL.sortW, 0, HALL.sortW, HALL.toolH, `SORT: ${SORT_LABEL[sort]}`, `SORT: ${SORT_LABEL[sort]}`, () => (sort = nextSort(sort)))}
        {@render heads(Object.values(cols), HALL.headY, SORT_COLUMN[sort], COLUMN_SORT, HALL.pad)}
        <div class="pg-head" style:left="{HALL.pad + slots.promote}px" style:top="{HALL.headY}px" style:width="{rowW - 12 - slots.promote}px" style:text-align="right">ACTIONS</div>
        <Box x={0} y={HALL.listY} w={main.w} h={main.h - HALL.listY} frame="frame_rect" backdrop />

        {#if listed.length === 0}
          <PcEmpty
            x={0} y={HALL.listY} w={main.w} h={main.h - HALL.listY}
            text={roster.length === 0 ? "No members yet." : `No member matches "${query.trim()}".`}
          />
        {:else}
          <ScrollList x={hallList.x} y={hallList.y} w={hallList.w} h={hallList.h} label="Guild members">
            <div class="pg-rows" style:height="{hallRowsHeight(listed.length)}px">
              {#each listed as m, i (m.id)}
                {@const y = hallRowTop(i)}
                {@const own = myAccountId != null && m.id === myAccountId}
                {@const acts = rowActions({ isMine, viewerId: myAccountId, viewerRole: myRole, memberId: m.id, memberRole: m.role })}
                {@const row = rowSlots(acts, m.name, { isMine, visitable: true })}
                <div class="pg-row" data-member={m.id}>
                  <Box x={0} {y} w={rowW} h={HALL.rowH} />
                  {#if i > 0}<div class="pg-rule" style:top="{y}px" style:width="{rowW}px"></div>{/if}
                  <!-- The viewer's own row: lit, and its line the brighter one. -->
                  {#if own}<div class="pg-own" style:top="{y}px" style:width="{rowW}px" style:height="{HALL.rowH}px"></div>{/if}
                  <SocialPic {...PIC} x={cols.member.x} y={y + (HALL.rowH - HALL.avatar) / 2} size={HALL.avatar} src={playerAvatar(m)} />
                  {#if presenceDot(m.presence)}<span class="pg-dot pg-dot-on-pic" class:pg-dot-off={presenceDot(m.presence) === "off"} style:left="{cols.member.x + HALL.avatar - 8}px" style:top="{y + (HALL.rowH + HALL.avatar) / 2 - 8}px"></span>{/if}
                  <div class="pg-who" style:left="{cols.member.x + HALL.avatar + 12}px" style:top="{y}px" style:width="{cols.member.w - HALL.avatar - 12}px" style:height="{HALL.rowH}px">
                    <b>{m.name}</b>
                    <span>{presenceLine(m.presence, { prefix: false })}</span>
                  </div>
                  {@render cell(cols.role, y, HALL.rowH, RANK_LABEL[m.role], ROLE_COLOR[m.role] ?? MUTED, 700)}
                  {@render cell(cols.level, y, HALL.rowH, `${m.level}`, "var(--ob-ink)", 700)}
                  {@render cell(cols.elo, y, HALL.rowH, m.elo == null ? "—" : fmt(m.elo), "var(--ob-head)", 700)}
                  {#each row as s (s.key)}
                    {@const b = slotBox(s.key)}
                    <Box
                      x={slots[s.key]} y={y + b.y} w={SLOT_W[s.key]} h={b.h}
                      frame="frame_button" tint={GOLD} label={s.label} onclick={() => press(s, m)}
                    >
                      <Label x={SLOT_W[s.key] / 2} y={b.h / 2} text={s.text} size={16} weight="700" color={s.danger ? DANGER : TEXT_UNIFIED} align="center" baseline="middle" />
                    </Box>
                  {/each}
                </div>
              {/each}
            </div>
          </ScrollList>
        {/if}
      </Box>

      {#if isMine}<GuildChat x={HALL.chat.x} y={HALL.chat.y} w={HALL.chat.w} h={HALL.chat.h} />{/if}
    {:else}
    <Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h} frame="frame_rect" backdrop>
      {#if activeTab === "defense"}
        {@render toolTitle("DEFENSE TEAM", `${guildTeam.length} / ${DEFENSE_MAX}`)}
        {#each Array.from({ length: DEFENSE_MAX }, (_, i) => i) as i (i)}
          {@const x = DEF.slotsX + i * (DEF.slot + DEF.gap)}
          {@const slotHero = heroes.find((h) => h.instanceId === guildTeam[i]) ?? null}
          {#if slotHero}
            <HeroTile
              {x} y={DEF.slotsY} size={DEF.slot} hero={slotHero} level={slotHero.level ?? null}
              label="Remove {slotHero.name} from the defense team"
              onclick={() => void toggleGuildDefense(heroes.indexOf(slotHero))}
            />
          {:else}
            <Box {x} y={DEF.slotsY} w={DEF.slot} h={DEF.slot} frame="frame_slot" tint={GOLD} />
          {/if}
        {/each}
        <HeroesBar
          {heroes} selectedIndex={-1} page={defensePage} selectedIds={guildTeam}
          dotFor={(h) => !!(h as { onActiveTeam?: boolean }).onActiveTeam}
          geometry={DEF.bar} firstTut={null}
          onSelectHero={(i) => void toggleGuildDefense(i)}
          onPageChange={(p) => (defensePage = p)}
        />

      {:else if activeTab === "requests"}
        {@const policyX = may("editSettings") ? toolRight - 190 - 16 : toolRight}
        {@render toolTitle("JOIN REQUESTS", `${waiting.length} waiting`)}
        <!-- What the guild does NOW, and the button that changes it (the
             leader's and a deputy's; an officer answers the queue only). -->
        <Label x={policyX} y={T.toolY + T.toolH / 2} text="Anyone can join: {toggle.label}" size={16} weight="600" color={MUTED} align="right" baseline="middle" />
        {#if may("editSettings")}
          {@render button(toolRight - 190, T.toolY, 190, T.toolH, toggle.action, toggle.action, () => {
            const next = toggle.next;
            if (next === "open") pending = { body: ASK.openGuild(waiting.length), yes: () => onSetPolicy?.(next) };
            else onSetPolicy?.(next);
          })}
        {/if}
        {@render heads([PLAYER_COLS.player, PLAYER_COLS.level, { ...PLAYER_COLS.when, head: "ASKED" }], T.headY - 2, null, null)}
        <div class="pg-head" style:left="{T.pad + bSlots.primary}px" style:top="{T.headY - 2}px" style:width="{ROW_W - T.cellPad - bSlots.primary}px" style:text-align="right">ACTIONS</div>
        {#if waiting.length === 0}
          <PcEmpty
            x={view.x} y={view.y} w={view.w} h={view.h}
            text={(guild?.joinPolicy ?? "open") === "request" ? "Nobody is waiting." : "This guild is open - nobody has to ask."}
          />
        {:else}
          <ScrollList x={view.x} y={view.y} w={view.w} h={view.h} label="Join requests">
            <div class="pg-rows" style:height="{rowsHeight(waiting.length)}px">
              {#each waiting as r, i (r.accountId)}
                {@const y = rowTop(i)}
                {#if i > 0}<div class="pg-rule" style:top="{y}px" style:width="{ROW_W}px"></div>{/if}
                {@render who(PLAYER_COLS.player, y, { id: r.accountId, avatarUrl: r.avatarUrl }, r.name)}
                {@render cell(PLAYER_COLS.level, y, T.rowH, `${r.level}`, "var(--ob-ink)", 700)}
                {@render cell(PLAYER_COLS.when, y, T.rowH, waitedLabel(Date.now() - r.at), MUTED)}
                <!-- Neither can be taken back from here, so both ask first. -->
                {@render button(bSlots.primary, y + (T.rowH - T.btnH) / 2, BROWSE_SLOT_W.primary, T.btnH, "ACCEPT", `Accept ${r.name}`,
                  () => (pending = { body: ASK.acceptMember(r.name), yes: () => onAcceptRequest?.(r.accountId) }), TEXT_UNIFIED, guild ? fullGuildLock(guild) : null, GOLD_ACTIVE)}
                {@render button(bSlots.show, y + (T.rowH - T.btnH) / 2, BROWSE_SLOT_W.show, T.btnH, "DECLINE", `Decline ${r.name}`,
                  () => (pending = { body: ASK.declineMember(r.name), yes: () => onDeclineRequest?.(r.accountId) }), DANGER)}
              {/each}
            </div>
          </ScrollList>
        {/if}

      {:else if activeTab === "invites"}
        {@const fieldX = toolRight - BROWSE_SLOT_W.show - 12 - SEARCH_W}
        {@render toolTitle("INVITE PLAYERS", `${invited.length} open`)}
        <TextField
          x={fieldX} y={T.toolY} w={SEARCH_W} h={T.toolH} fontSize={16}
          bind:value={inviteName} placeholder="Player name" maxlength={24} label="Name of the player to invite" onEnter={askInvite}
        />
        {@render button(toolRight - BROWSE_SLOT_W.show, T.toolY, BROWSE_SLOT_W.show, T.toolH, "INVITE", "Invite", askInvite, TEXT_UNIFIED, null, GOLD_ACTIVE)}
        {#if inviteNote}
          <Label x={fieldX - 16} y={T.toolY + T.toolH / 2} text={inviteNote.text} size={16} color={inviteNote.ok ? MUTED : DANGER} align="right" baseline="middle" />
        {/if}
        {@render heads([PLAYER_COLS.player, PLAYER_COLS.level, { ...PLAYER_COLS.when, head: "INVITED" }], T.headY - 2, null, null)}
        {#if invited.length === 0}
          <PcEmpty
            x={view.x} y={view.y} w={view.w} h={view.h}
            text="No invitations are waiting. An invited player can join even a request-only guild."
          />
        {:else}
          <ScrollList x={view.x} y={view.y} w={view.w} h={view.h} label="Invitations">
            <div class="pg-rows" style:height="{rowsHeight(invited.length)}px">
              {#each invited as r, i (r.accountId)}
                {@const y = rowTop(i)}
                {#if i > 0}<div class="pg-rule" style:top="{y}px" style:width="{ROW_W}px"></div>{/if}
                {@render who(PLAYER_COLS.player, y, { id: r.accountId, avatarUrl: r.avatarUrl }, r.name)}
                {@render cell(PLAYER_COLS.level, y, T.rowH, `${r.level}`, "var(--ob-ink)", 700)}
                {@render cell(PLAYER_COLS.when, y, T.rowH, waitedLabel(Date.now() - r.at), MUTED)}
                {@render button(bSlots.show, y + (T.rowH - T.btnH) / 2, BROWSE_SLOT_W.show, T.btnH, "CANCEL", `Cancel the invitation to ${r.name}`,
                  () => onCancelInvite?.(r.accountId), MUTED)}
              {/each}
            </div>
          </ScrollList>
        {/if}
      {/if}
    </Box>
    {/if}
    <!-- The kit's Confirm is a see-through panel: under it the window is veiled, or its rows read through the words. -->
    {#if pending}<div class="pc-confirm-veil"></div>{/if}
  </PcWindow>
</Stage>

{#if pending}
  <Confirm
    kit title={CONFIRM_TITLE} body={pending.body} confirmLabel={CONFIRM_YES} cancelLabel={CONFIRM_NO}
    onConfirm={() => { const p = pending; pending = null; p?.yes(); }}
    onCancel={() => (pending = null)}
    area={PC_WINDOW_INSETS}
  />
{/if}

<style>
  .pc-confirm-veil { position: absolute; inset: 0; z-index: 4; background: rgba(3, 6, 14, 0.86); pointer-events: none; }
  .pg-rows { position: relative; }
  .pg-tooltitle { position: absolute; display: flex; align-items: center; gap: 16px; white-space: nowrap; pointer-events: none; will-change: opacity; }
  .pg-tt { font: 700 20px Cinzel, Georgia, serif; letter-spacing: 1px; color: var(--ob-head); }
  .pg-tc { font: 700 16px Manrope, sans-serif; color: var(--ob-muted); }
  .pg-row { display: contents; }
  .pg-head {
    position: absolute; height: 20px; padding: 0; margin: 0; border: 0; background: none;
    font: 600 16px/20px Manrope, sans-serif; color: var(--ob-muted);
    white-space: nowrap; pointer-events: none;
  }
  .pg-head-btn { pointer-events: auto; cursor: var(--cursor-pointer); }
  .pg-head-btn:hover, .pg-head-on { color: var(--ob-title); }
  .pg-cell {
    position: absolute; display: flex; align-items: center;
    font-family: Manrope, sans-serif; font-size: 17px; line-height: 1;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; will-change: opacity;
  }
  .pg-rule { position: absolute; left: 0; height: 1px; background: var(--ob-line); pointer-events: none; }
  .pg-own { position: absolute; left: 0; background: var(--ob-hover); box-shadow: inset 0 0 0 1px var(--ob-line2); pointer-events: none; }
  .pg-who { position: absolute; display: flex; flex-direction: column; justify-content: center; gap: 3px; min-width: 0; pointer-events: none; will-change: opacity; }
  .pg-who b { font: 700 18px/1.2 Manrope, sans-serif; color: var(--ob-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pg-who span { font: 600 16px/1.2 Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pg-dot-on-pic { position: absolute; margin: 0; width: 12px; height: 12px; box-shadow: 0 0 0 2px #081224; pointer-events: none; }
  .pg-name { color: var(--ob-ink); font-weight: 700; font-size: 18px; display: block; }
  .pg-dot { display: inline-block; flex: none; width: 8px; height: 8px; border-radius: 50%; background: #6fc28b; margin-right: 8px; }
  .pg-dot-off { background: #5c6a80; }
  .pg-note { position: absolute; font: 600 16px/22px Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  .pg-note-bad { color: #e05555; }
</style>
