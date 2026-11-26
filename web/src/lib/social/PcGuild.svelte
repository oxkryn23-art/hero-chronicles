<script lang="ts">
  import AlertBadge from "../ui/AlertBadge.svelte";
  /**
   * The GUILD window on the PC layout (the developer, 2026-10-18; two columns
   * since his round of 2026-10-31, on the PC kit), in the language of the "Guild
   * Hall" (PcGuildHall.svelte): on the left the player's own guild with MY GUILD
   * and LEAVE - or, with none, the form that founds one in its place - and on the
   * right BROWSE GUILDS as a table, every column under its header and a row's
   * buttons in the row. Off the PC layout Guild.svelte is drawn instead,
   * unchanged; App picks between the two and hands both the same props.
   *
   * The rules are Guild.svelte's own, read from the same helpers: the
   * invitations first, then the random sample (guildBrowse.ts browseRows,
   * guildLayout.ts pickSample, SAMPLE_SIZE), the row's button from
   * browseButton, a search that opens the guild it finds, and every action
   * that cannot be taken back asking first.
   */
  import type { AccountView, GuildView, GuildListItem, GuildConfigView } from "../api";
  import { GOLD, GOLD_ACTIVE, TEXT_UNIFIED } from "../equipment/shared.js";
  import { PC_WINDOW_INSETS } from "../pcLayout";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import Stage from "../ui/Stage.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TextField from "../ui/TextField.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import PcGuildSide from "./PcGuildSide.svelte";
  import { guildEmblem } from "./socialArt";
  import { foundCostLabel, formatGold, foundLock } from "./guildCost";
  import { DEFAULT_CONFIG } from "../../../../src/game/config";
  import type { LockParam } from "../ui/lockHint";
  import { ASK, CONFIRM_TITLE, CONFIRM_YES, CONFIRM_NO, type PendingConfirm } from "./socialConfirm";
  import { browseButton, browseRows, pendingFor, fullGuildLock, type InviteFacts } from "./guildBrowse";
  import { waitedLabel } from "./waited";
  import { pickSample, findGuild, SAMPLE_SIZE } from "./guildLayout";
  import { memberCountLabel } from "./guildDetailLayout";
  import {
    GUILD_SIDE as SIDE, BROWSE, browseRowTop, browseRowsHeight, colLeft, fmt, sideButtonWidths, type Column,
  } from "./pcGuildHall";

  let {
    account,
    myGuild = null,
    guilds = [],
    guildConfig = null,
    pendingRequests = [],
    invites = [],
    onNavigate = () => {},
    onCreate,
    onJoin,
    onAskToJoin,
    onCancelJoinRequest,
    onAcceptInvite,
    onDeclineInvite,
    onLeave,
    onShowDetail,
  }: {
    account: AccountView;
    myGuild?: GuildView | null;
    guilds?: GuildListItem[];
    guildConfig?: GuildConfigView | null;
    pendingRequests?: { guildId: string; requestedAt: number }[];
    invites?: InviteFacts[];
    onNavigate?: (target: "village") => void;
    onCreate?: (name: string, tag: string) => void;
    onJoin?: (id: string) => void;
    onAskToJoin?: (id: string) => void;
    onCancelJoinRequest?: (id: string) => void;
    onAcceptInvite?: (guildId: string) => void;
    onDeclineInvite?: (guildId: string) => void;
    onLeave?: () => void;
    onShowDetail?: (guild: GuildView | GuildListItem, isMine: boolean, tab?: "info" | "members") => void;
  } = $props();

  const MUTED = "#a2adbd";
  /** The way out of a guild stands out in red (the developer, 2026-10-31), as in the hall. */
  const LEAVE_RED = 0xc8403a;
  const LEAVE_TEXT = "#f0776a";
  const ACTIVE_TEXT = "#f5d696";
  const DANGER = "#e05555";
  const DISABLED_LINE = 0x2a3550;
  const B = BROWSE;
  const PANEL = B.main;

  let guildName = $state("");
  let guildTag = $state("");
  let searchQuery = $state("");
  let searchMissed = $state(false);
  let pending = $state<PendingConfirm | null>(null);

  // Re-picked only when a genuinely new list arrives (Guild.svelte's reason).
  let sampleFor = $state.raw<GuildListItem[] | null>(null);
  let sample = $state<GuildListItem[]>([]);
  $effect(() => {
    if (guilds !== sampleFor) {
      sampleFor = guilds;
      const ownId = myGuild?.id;
      sample = pickSample(ownId ? guilds.filter((g) => g.id !== ownId) : guilds);
    }
  });
  const rows = $derived(browseRows(sample, invites, !!myGuild, SAMPLE_SIZE));

  const canCreate = $derived(guildName.trim().length >= 1 && guildTag.trim().length >= 2);
  const cost = $derived(guildConfig ? foundCostLabel(guildConfig.createCostGold, account.gold ?? 0) : null);
  const view = { x: B.pad, y: B.listY + B.pad, w: B.rowW, h: PANEL.h - B.listY - B.pad * 2 };
  const slots = B.slots;
  const SEARCH_W = 340;
  const SEARCH_BTN_W = 124;
  const searchX = PANEL.w - SEARCH_BTN_W - 12 - SEARCH_W;

  /**
   * The found form, top to bottom: the guild hall's sign, the heading, the two
   * fields, and on the column's floor the price over CREATE. No emblem to pick:
   * a guild has none of its own yet (socialArt.ts), so none is offered.
   */
  const FOUND = { iconY: 36, icon: 170, headY: 226, nameY: 280, tagY: 344, h: 50, btnH: 52, btnY: SIDE.h - 20 - 52, costY: SIDE.h - 20 - 52 - 32 };

  /** The viewer's own guild on the column's floor: LEAVE, then MY GUILD with the room left. */
  const MINE_W = sideButtonWidths(["guild", "leave"]);

  function askCreate() {
    const name = guildName.trim();
    const tag = guildTag.trim();
    pending = {
      body: ASK.createGuild(name, guildConfig ? `${formatGold(guildConfig.createCostGold)} gold` : null),
      yes: () => onCreate?.(name, tag),
    };
  }
  function askLeave() {
    const g = myGuild;
    if (!g) return;
    // A leader with others in the guild hands over first (the server refuses
    // otherwise); the way out is the member list.
    if (g.myRole === "leader" && g.memberCount > 1) {
      pending = { body: ASK.leaderLeave(g.name), yes: () => onShowDetail?.(g, true, "members") };
    } else {
      pending = { body: ASK.leaveGuild(g.name, g.memberCount <= 1), yes: () => onLeave?.() };
    }
  }
  function runSearch() {
    const hit = findGuild(guilds, searchQuery);
    if (hit) {
      searchMissed = false;
      onShowDetail?.(hit, false);
    } else if (searchQuery.trim()) {
      searchMissed = true;
    }
  }
  $effect(() => {
    void searchQuery;
    searchMissed = false;
  });
</script>

<!-- A button of the kit: its line is a tint, its word gold unless it says otherwise. -->
{#snippet button(x: number, y: number, w: number, h: number, text: string, label: string, onclick: (() => void) | null, color: string = TEXT_UNIFIED, tint: number = GOLD, lock: LockParam = null)}
  <Box {x} {y} {w} {h} frame="frame_button" {tint} {label} {onclick} disabled={!onclick} {lock}>
    <Label x={w / 2} y={h / 2} {text} size={16} weight="700" {color} align="center" baseline="middle" />
  </Box>
{/snippet}

{#snippet cell(c: Column, y: number, text: string, color: string = "var(--ob-ink)", weight: number = 600)}
  <div
    class="pgg-cell" style:left="{colLeft(c)}px" style:top="{y}px" style:width="{c.w}px" style:height="{B.rowH}px"
    style:justify-content={c.align === "right" ? "flex-end" : "flex-start"} style:color style:font-weight={weight}
  >{text}</div>
{/snippet}

<Stage panel={PC_FULL_WINDOW} scrim="rgba(3, 6, 14, 0.4)" onOutside={() => onNavigate("village")} area={PC_WINDOW_INSETS}>
  <PcWindow title="Guild" rect={PC_FULL_WINDOW} closeTut="screen-close" onClose={() => onNavigate("village")}>
    <!-- Left: the viewer's guild, or the form that founds one. -->
    {#if myGuild}
      {@const g = myGuild}
      <PcGuildSide guild={g} role={g.myRole ?? null} buttons>
        {@render button(0, SIDE.h - SIDE.btnH, MINE_W[0] ?? 0, SIDE.btnH, "MY GUILD", "Open my guild", () => onShowDetail?.(g, true), TEXT_UNIFIED, GOLD_ACTIVE)}
        {@render button((MINE_W[0] ?? 0) + SIDE.btnGap, SIDE.h - SIDE.btnH, MINE_W[1] ?? 0, SIDE.btnH, "LEAVE", "Leave the guild", askLeave, LEAVE_TEXT, LEAVE_RED)}
      </PcGuildSide>
    {:else}
      <Box x={SIDE.x} y={SIDE.y} w={SIDE.w} h={SIDE.h} frame="frame_rect" backdrop>
        <img class="pgg-sign" src="/hud/guild.png" alt="" style:left="{(SIDE.w - FOUND.icon) / 2}px" style:top="{FOUND.iconY}px" style:width="{FOUND.icon}px" style:height="{FOUND.icon}px" />
        <Label x={SIDE.w / 2} y={FOUND.headY} text="FOUND A GUILD" size={24} family="cinzel" weight="700" spacing={1} color="var(--ob-title)" align="center" />
        <TextField
          x={B.sidePad} y={FOUND.nameY} w={B.sideIn} h={FOUND.h} fontSize={16}
          bind:value={guildName} placeholder="Guild name" maxlength={24} label="Guild name"
        />
        <TextField
          x={B.sidePad} y={FOUND.tagY} w={B.sideIn} h={FOUND.h} fontSize={16}
          bind:value={guildTag} placeholder="TAG" maxlength={5} uppercase label="Guild tag"
        />
        <!-- The price is information about the action, not its label; red when
             the player cannot pay it (the server refuses that anyway). -->
        {#if cost}
          <Label
            x={SIDE.w / 2} y={FOUND.costY}
            text={cost.text} size={16} weight="600" align="center" color={cost.affordable ? MUTED : DANGER}
          />
        {/if}
        {@render button(
          B.sidePad, FOUND.btnY, B.sideIn, FOUND.btnH,
          "CREATE", "Create the guild", canCreate ? askCreate : null, canCreate ? TEXT_UNIFIED : MUTED, canCreate ? GOLD_ACTIVE : DISABLED_LINE,
          guildConfig ? foundLock(guildConfig.createCostGold, account.gold ?? 0) : null,
        )}
      </Box>
    {/if}

    <Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h}>
      <div class="pgg-tooltitle" style:left="0" style:top="0" style:height="{B.toolH}px">BROWSE GUILDS</div>
      <TextField
        x={searchX} y={0} w={SEARCH_W} h={B.toolH} fontSize={16}
        bind:value={searchQuery} placeholder="Name or tag" maxlength={24}
        label="Search guilds by name or tag" onEnter={runSearch}
      />
      {@render button(PANEL.w - SEARCH_BTN_W, 0, SEARCH_BTN_W, B.toolH, "SEARCH", "Search", runSearch)}
      {#if searchMissed}
        <Label x={searchX - 16} y={B.toolH / 2} align="right" baseline="middle"
          text={`No guild found matching "${searchQuery.trim()}"`} size={16} color={DANGER} />
      {/if}

      {#each Object.values(B.cols) as c (c.key)}
        <div class="pgg-head" style:left="{B.pad + colLeft(c)}px" style:top="{B.headY}px" style:width="{c.w}px" style:text-align={c.align}>{c.head}</div>
      {/each}
      <div class="pgg-head" style:left="{B.pad + slots.accept}px" style:top="{B.headY}px" style:width="{B.rowW - B.cellPad - slots.accept}px" style:text-align="right">ACTIONS</div>
      <Box x={0} y={B.listY} w={PANEL.w} h={PANEL.h - B.listY} frame="frame_rect" backdrop />

      {#if rows.length === 0}
        <PcEmpty x={0} y={B.listY} w={PANEL.w} h={PANEL.h - B.listY} text={myGuild ? "No other guilds yet." : "No guilds yet - found the first one on the left."} />
      {:else}
        <ScrollList x={view.x} y={view.y} w={view.w} h={view.h} label="Guilds">
          <div class="pgg-rows" style:height="{browseRowsHeight(rows.length)}px">
            {#each rows as row, i (row.guild.id)}
              {@const g = row.guild}
              {@const invite = row.invite}
              {@const y = browseRowTop(i)}
              {@const by = y + (B.rowH - B.btnH) / 2}
              {@const asked = pendingFor(pendingRequests, g.id)}
              {@const action = browseButton({
                joinPolicy: g.joinPolicy ?? "open", memberCount: g.memberCount, memberCap: g.memberCap,
                pending: pendingRequests, guildId: g.id, inAGuild: !!myGuild,
                requestCap: DEFAULT_CONFIG.guild.joinRequests.perAccount,
              })}
              {@const join = invite
                ? `Invited ${waitedLabel(Date.now() - invite.invitedAt)}`
                : asked ? `Asked ${waitedLabel(Date.now() - asked.requestedAt)}`
                : (g.joinPolicy ?? "open") === "request" ? "Request only" : "Open"}
              {#if i > 0}<div class="pgg-rule" style:top="{y}px" style:width="{B.rowW}px"></div>{/if}
              <img class="pgg-crest" src={guildEmblem(g.id)} alt="" draggable="false"
                style:left="{B.cols.guild.x}px" style:top="{y + (B.rowH - B.emblem) / 2}px" style:width="{B.emblem}px" style:height="{B.emblem}px" />
              <div class="pgg-gname" style:left="{B.cols.guild.x + B.emblem + 16}px" style:top="{y}px" style:width="{B.cols.guild.w - B.emblem - 16}px" style:height="{B.rowH}px">
                <span class="pgg-n">{g.name}</span><span class="pgg-t">[{g.tag}]</span>
              </div>
              {@render cell(B.cols.level, y, `${g.level}`, "var(--ob-ink)", 700)}
              {@render cell(B.cols.elo, y, fmt(g.elo), "var(--ob-head)", 700)}
              {@render cell(B.cols.members, y, memberCountLabel(g.memberCount, g.memberCap), "var(--ob-ink)", 700)}
              {@render cell(B.cols.leader, y, g.leaderName)}
              {@render cell(B.cols.join, y, join, invite || asked || (g.joinPolicy ?? "open") === "request" ? ACTIVE_TEXT : MUTED)}

              {#if invite}
                <!-- An invitation: ACCEPT and DECLINE, and SHOW to look first. -->
                {@render button(slots.accept, by, B.slotW.accept, B.btnH, "ACCEPT", `Accept the invitation to ${g.name}`,
                  () => (pending = { body: ASK.acceptInvite(g.name), yes: () => onAcceptInvite?.(g.id) }), TEXT_UNIFIED, GOLD_ACTIVE, fullGuildLock(g))}
                <!-- an invitation waits for this player: the alert badge on its ACCEPT -->
                <AlertBadge size={16} label="An invitation is waiting" style="position: absolute; left: {slots.accept + B.slotW.accept - 10}px; top: {by - 6}px; z-index: 1;" />
                {@render button(slots.primary, by, B.slotW.primary, B.btnH, "DECLINE", `Decline the invitation to ${g.name}`,
                  () => (pending = { body: ASK.declineInvite(g.name), yes: () => onDeclineInvite?.(g.id) }), DANGER)}
              {:else}
                <!-- Muted when it cannot work; SHOW stays live either way. -->
                {@render button(slots.primary, by, B.slotW.primary, B.btnH, action.label, `${action.label} ${g.name}`,
                  action.disabled ? null : () => {
                    if (action.action === "cancel") pending = { body: ASK.cancelJoinRequest(g.name), yes: () => onCancelJoinRequest?.(g.id) };
                    else if (action.action === "request") pending = { body: ASK.askToJoin(g.name), yes: () => onAskToJoin?.(g.id) };
                    else pending = { body: ASK.joinGuild(g.name), yes: () => onJoin?.(g.id) };
                  },
                  action.disabled ? MUTED : TEXT_UNIFIED, action.disabled ? DISABLED_LINE : GOLD_ACTIVE, action.lock)}
              {/if}
              {@render button(slots.show, by, B.slotW.show, B.btnH, "SHOW", `Show ${g.name}`,
                () => onShowDetail?.(g as GuildListItem, false))}
            {/each}
          </div>
        </ScrollList>
      {/if}
    </Box>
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
  .pgg-rows { position: relative; }
  .pgg-tooltitle {
    position: absolute; display: flex; align-items: center;
    font: 700 20px Cinzel, Georgia, serif; letter-spacing: 1px; color: var(--ob-head); white-space: nowrap; pointer-events: none; will-change: opacity;
  }
  .pgg-head {
    position: absolute; height: 20px; font: 600 16px/20px Manrope, sans-serif;
    color: var(--ob-muted); white-space: nowrap; pointer-events: none;
  }
  .pgg-cell {
    position: absolute; display: flex; align-items: center;
    font-family: Manrope, sans-serif; font-size: 17px; line-height: 1;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; will-change: opacity;
  }
  .pgg-rule { position: absolute; left: 0; height: 1px; background: var(--ob-line); pointer-events: none; }
  .pgg-crest { position: absolute; object-fit: contain; pointer-events: none; }
  .pgg-gname { position: absolute; display: flex; flex-direction: column; justify-content: center; gap: 4px; min-width: 0; pointer-events: none; will-change: opacity; }
  .pgg-n { font: 700 18px/1.2 Manrope, sans-serif; color: var(--ob-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pgg-t { font: 700 16px/1.2 Cinzel, Georgia, serif; color: var(--ob-head); }
  .pgg-sign { position: absolute; object-fit: contain; pointer-events: none; }
</style>
