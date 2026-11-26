<script lang="ts">
  import AlertBadge from "../ui/AlertBadge.svelte";
  /**
   * The GUILD window, in DOM. Replaces GuildScene.js + its wrapper.
   *
   * Real backend throughout (src/game/guild.ts — api.myGuild / guilds /
   * createGuild / joinGuild / leaveGuild / askToJoin / cancel), and the three
   * guilds on show are a random sample of the REAL full list, not a fixture.
   *
   * A guild MEMBER sees a compact "MY GUILD" section in the same slot the
   * create form occupies for everyone else. The developer's spec only described
   * the no-guild layout and said to move Browse up for members; showing a
   * member nothing about their own guild would have been a regression against
   * the old DOM screen, so the slot is reused instead. Guild-war UI is
   * deliberately out of scope for this window.
   *
   * Invitations (2026-10-11) come first in BROWSE GUILDS for a player with no
   * guild: the row says who invited them, and ACCEPT / DECLINE take the place
   * of JOIN / SHOW GUILD, with SHOW GUILD beside them. Both ask first.
   */
  import type { AccountView, GuildView, GuildListItem, GuildConfigView } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, FRAME_FILL_INSET, FRAME_FILL_RADIUS,
  } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TextField from "../ui/TextField.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import SocialPic from "./SocialPic.svelte";
  import { guildEmblem, playerAvatar } from "./socialArt";
  import { foundCostLabel, formatGold, foundLock } from "./guildCost";
  import { DEFAULT_CONFIG } from "../../../../src/game/config";
  import { ASK, confirmFrames, confirmTints, CONFIRM_TITLE, CONFIRM_YES, CONFIRM_NO, type PendingConfirm } from "./socialConfirm";
  import { browseButton, browseRows, inviteBadge, pendingFor, policyBadge, fullGuildLock, type InviteFacts } from "./guildBrowse";
  import {
    WINDOW, TOP_SECTION, BROWSE_SECTION, PAD, HEADING_Y, CREATE_ROW, createRow,
    MY_BUTTON, myGuildButtons, SEARCH, searchRow, BROWSE_ROW, ROW_BUTTON,
    browseRowY, browseRowButtons, pickSample, findGuild,
    MY_EMBLEM, MY_TEXT_X, MEMBER_STRIP, memberStrip, ROW_EMBLEM, ROW_TEXT_X, SAMPLE_SIZE,
  } from "./guildLayout";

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
    /** Server-sent guild numbers. Null until the fetch lands — the price line
     *  is simply not drawn until then, never a guessed number. */
    guildConfig?: GuildConfigView | null;
    /** This player's own join requests, with when each was sent. */
    pendingRequests?: { guildId: string; requestedAt: number }[];
    /** Invitations waiting for this player (GET /api/guilds/invites/mine). */
    invites?: InviteFacts[];
    onNavigate?: (target: "village") => void;
    onCreate?: (name: string, tag: string) => void;
    onJoin?: (id: string) => void;
    /** Asking to join a "request only" guild — a different call from joining. */
    onAskToJoin?: (id: string) => void;
    onCancelJoinRequest?: (id: string) => void;
    onAcceptInvite?: (guildId: string) => void;
    onDeclineInvite?: (guildId: string) => void;
    onLeave?: () => void;
    /** Opens Guild Detail. MY GUILD, SHOW GUILD and a search hit all come here. */
    /** `tab`: the tab it opens on - a leader's LEAVE sends them to GUILD MEMBERS. */
    onShowDetail?: (guild: GuildView | GuildListItem, isMine: boolean, tab?: "info" | "members") => void;
  } = $props();

  const MUTED_TEXT = "#5c6a80";
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const DANGER_TEXT = "#e05555";
  const DISABLED_FILL = 0x2a3550;
  const ROW_DIVIDER = "#16243a";
  const HOME_SIZE = 52;

  let guildName = $state("");
  let guildTag = $state("");
  let searchQuery = $state("");
  /** Set only by a SEARCH that found nothing; cleared as soon as the query changes. */
  let searchMissed = $state(false);
  /** SocialPic's frame: the kit's gold slot, its fill inset to the printed line. */
  const PIC = { tint: GOLD, inset: FRAME_FILL_INSET, radius: FRAME_FILL_RADIUS };
  let resolution = $state(1);
  /** The "Are you sure?" on screen, if any (socialConfirm.ts). */
  let pending = $state<PendingConfirm | null>(null);

  /**
   * The sample is re-picked only when a genuinely new list arrives. Reshuffling
   * on every render would move a row out from under the player's cursor.
   */
  // `raw`: a deep $state would hold a PROXY of `guilds`, never equal to the
  // prop itself unless the caller's list happens to be a proxy already, and
  // the effect would re-pick forever (state_proxy_equality_mismatch).
  let sampleFor = $state.raw<GuildListItem[] | null>(null);
  let sample = $state<GuildListItem[]>([]);
  $effect(() => {
    if (guilds !== sampleFor) {
      sampleFor = guilds;
      // Never the player's own guild: MY GUILD above already shows it, and its
      // row here could only offer a JOIN that cannot work.
      const ownId = myGuild?.id;
      sample = pickSample(ownId ? guilds.filter((g) => g.id !== ownId) : guilds);
    }
  });

  /** Invited guilds first, then the sample (guildBrowse.ts). */
  const rows = $derived(browseRows(sample, invites, !!myGuild, SAMPLE_SIZE));

  const canCreate = $derived(guildName.trim().length >= 1 && guildTag.trim().length >= 2);
  const cost = $derived(guildConfig ? foundCostLabel(guildConfig.createCostGold, account.gold ?? 0) : null);
  // Too little Gold is a lock on CREATE, not a refusal from the server (lockHint.ts).
  const createLocked = $derived(guildConfig ? foundLock(guildConfig.createCostGold, account.gold ?? 0) : null);
  const panel = modalRect(WINDOW.width, WINDOW.height);
  const create = createRow();
  const mine = myGuildButtons();
  const search = searchRow();

  function askCreate() {
    const name = guildName.trim();
    const tag = guildTag.trim();
    pending = {
      body: ASK.createGuild(name, guildConfig ? `${formatGold(guildConfig.createCostGold)} gold` : null),
      yes: () => onCreate?.(name, tag),
    };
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

  async function paint(res: number) {
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_button", GOLD],
      ["frame_button", DISABLED_FILL],
      ...confirmTints(GOLD_ACTIVE),
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: WINDOW.width, h: WINDOW.height },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_slot"), tint: GOLD, w: TOP_SECTION.w, h: TOP_SECTION.h },
        { src: F("frame_slot"), tint: GOLD, w: BROWSE_SECTION.w, h: BROWSE_SECTION.h },
        { src: F("frame_button"), tint: GOLD, w: create.nameW, h: CREATE_ROW.h },
        { src: F("frame_button"), tint: GOLD, w: create.tagW, h: CREATE_ROW.h },
        { src: F("frame_button"), tint: GOLD, w: create.buttonW, h: CREATE_ROW.h },
        { src: F("frame_button"), tint: DISABLED_FILL, w: create.buttonW, h: CREATE_ROW.h },
        { src: F("frame_button"), tint: GOLD, w: MY_BUTTON.w, h: MY_BUTTON.h },
        { src: F("frame_button"), tint: DISABLED_FILL, w: ROW_BUTTON.w, h: ROW_BUTTON.h },
        { src: F("frame_button"), tint: GOLD, w: ROW_BUTTON.w, h: ROW_BUTTON.h },
        { src: F("frame_button"), tint: GOLD, w: SEARCH.inputW, h: SEARCH.h },
        { src: F("frame_button"), tint: GOLD, w: SEARCH.buttonW, h: SEARCH.h },
        { src: F("frame_slot"), tint: GOLD, w: MY_EMBLEM.size, h: MY_EMBLEM.size },
        { src: F("frame_slot"), tint: GOLD, w: MEMBER_STRIP.size, h: MEMBER_STRIP.size },
        { src: F("frame_slot"), tint: GOLD, w: ROW_EMBLEM.size, h: ROW_EMBLEM.size },
        ...confirmFrames(GOLD_ACTIVE),
      ],
      res,
    );
    bumpPaint();
  }

  $effect(() => {
    const res = resolution;
    void paint(res);
  });
</script>

<Stage {panel} scrim="rgba(3, 6, 14, 0.4)" onOutside={() => onNavigate("village")} onresolution={(r) => (resolution = r)} area={$pcLayout ? PC_WINDOW_INSETS : null}>
  <Modal width={WINDOW.width} height={WINDOW.height} title="GUILD" onClose={() => onNavigate("village")}>
    <Box x={TOP_SECTION.x} y={TOP_SECTION.y} w={TOP_SECTION.w} h={TOP_SECTION.h} frame="frame_slot" tint={GOLD}>
      {#if myGuild}
        {@const strip = memberStrip(myGuild.members ?? [])}
        <SocialPic {...PIC} x={PAD} y={(TOP_SECTION.h - MY_EMBLEM.size) / 2} size={MY_EMBLEM.size} src={guildEmblem(myGuild.id)} kind="emblem" />
        <div class="gd-namerow" style:left="{MY_TEXT_X}px" style:top="14px">
          <span class="gd-name">{myGuild.name}</span>
          <span class="gd-tag">[{myGuild.tag}]</span>
        </div>
        <Label
          x={MY_TEXT_X} y={46} size={15} color={TEXT_SECONDARY}
          text="Lv {myGuild.level} · {myGuild.elo} Elo · Led by {myGuild.leaderName} · {myGuild.memberCount}/{myGuild.memberCap}"
        />
        <!-- Who is in it, at a glance: the full roster is one press away. -->
        {#each strip.shown as m, i (m.id)}
          <SocialPic {...PIC} x={MY_TEXT_X + i * (MEMBER_STRIP.size + MEMBER_STRIP.gap)} y={MEMBER_STRIP.y} size={MEMBER_STRIP.size} src={playerAvatar(m)} />
        {/each}
        {#if strip.more > 0}
          <Label
            x={MY_TEXT_X + strip.shown.length * (MEMBER_STRIP.size + MEMBER_STRIP.gap) + 4}
            y={MEMBER_STRIP.y + MEMBER_STRIP.size / 2} text="+{strip.more}" size={16} weight="700"
            color={TEXT_SECONDARY} baseline="middle"
          />
        {/if}
        <Box
          x={mine.x} y={mine.leaveY} w={MY_BUTTON.w} h={MY_BUTTON.h} frame="frame_button" tint={GOLD}
          label="Leave the guild"
          onclick={() => {
            const g = myGuild;
            if (!g) return;
            // A leader with others in the guild cannot leave (the server
            // refuses, GUILD_LEADER_MUST_TRANSFER): say so, and offer the way
            // out - the member list, where TRANSFER LEADERSHIP is.
            if (g.myRole === "leader" && g.memberCount > 1) {
              pending = { body: ASK.leaderLeave(g.name), yes: () => onShowDetail?.(g, true, "members") };
            } else {
              pending = { body: ASK.leaveGuild(g.name, g.memberCount <= 1), yes: () => onLeave?.() };
            }
          }}
        >
          <Label x={MY_BUTTON.w / 2} y={MY_BUTTON.h / 2} text="LEAVE" size={14} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
        </Box>
        <Box
          x={mine.x} y={mine.detailY} w={MY_BUTTON.w} h={MY_BUTTON.h} frame="frame_button" tint={GOLD}
          label="Open my guild" onclick={() => onShowDetail?.(myGuild, true)}
        >
          <Label x={MY_BUTTON.w / 2} y={MY_BUTTON.h / 2} text="MY GUILD" size={14} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
        </Box>
      {:else}
        <Label x={PAD} y={HEADING_Y} text="FOUND A GUILD" size={15} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
        <!-- The price sits beside the heading, not inside the button: it is
             information about the action, not its label. Red when
             the player cannot pay it — the server refuses that anyway. -->
        {#if cost}
          <Label
            x={TOP_SECTION.w - PAD} y={21} text={cost.text} size={14} weight="600" align="right"
            color={cost.affordable ? TEXT_SECONDARY : DANGER_TEXT}
          />
        {/if}
        <TextField
          x={create.nameX} y={CREATE_ROW.y} w={create.nameW} h={CREATE_ROW.h}
          bind:value={guildName} placeholder="Guild name" maxlength={24} label="Guild name"
        />
        <TextField
          x={create.tagX} y={CREATE_ROW.y} w={create.tagW} h={CREATE_ROW.h}
          bind:value={guildTag} placeholder="TAG" maxlength={5} uppercase label="Guild tag"
        />
        <Box
          x={create.buttonX} y={CREATE_ROW.y} w={create.buttonW} h={CREATE_ROW.h} frame="frame_button"
          tint={canCreate ? GOLD : DISABLED_FILL} label="Create the guild"
          onclick={canCreate ? askCreate : null} lock={createLocked}
        >
          <Label
            x={create.buttonW / 2} y={CREATE_ROW.h / 2} text="CREATE" size={14} weight="700" spacing={1}
            color={canCreate ? TEXT_PRIMARY : MUTED_TEXT} align="center" baseline="middle"
          />
        </Box>
      {/if}
    </Box>

    <Box x={BROWSE_SECTION.x} y={BROWSE_SECTION.y} w={BROWSE_SECTION.w} h={BROWSE_SECTION.h} frame="frame_slot" tint={GOLD}>
      <Label x={PAD} y={HEADING_Y + 4} text="BROWSE GUILDS" size={15} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />

      <TextField
        x={search.inputX} y={SEARCH.y} w={search.inputW} h={SEARCH.h}
        bind:value={searchQuery} placeholder="Name or tag" maxlength={24} fontSize={13}
        label="Search guilds by name or tag" onEnter={runSearch}
      />
      <Box
        x={search.buttonX} y={SEARCH.y} w={search.buttonW} h={SEARCH.h} frame="frame_button" tint={GOLD}
        label="Search" onclick={runSearch}
      >
        <Label x={search.buttonW / 2} y={SEARCH.h / 2} text="SEARCH" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
      </Box>
      {#if searchMissed}
        <Label
          x={BROWSE_SECTION.w - PAD} y={SEARCH.y + SEARCH.h + 6} align="right"
          text={`No guild found matching "${searchQuery.trim()}"`} size={12} color={MUTED_TEXT}
        />
      {/if}

      {#if rows.length === 0}
        <Label
          x={BROWSE_SECTION.w / 2} y={BROWSE_SECTION.h / 2}
          text="No guilds yet — found the first one above." size={16} color={TEXT_SECONDARY}
          align="center" baseline="middle"
        />
      {:else}
        {#each rows as row, i (row.guild.id)}
          {@const g = row.guild}
          {@const invite = row.invite}
          {@const ry = browseRowY(i)}
          {@const btn = browseRowButtons(ry)}
          {@const waiting = pendingFor(pendingRequests, g.id)}
          {@const action = browseButton({
            joinPolicy: g.joinPolicy ?? "open",
            memberCount: g.memberCount,
            memberCap: g.memberCap,
            pending: pendingRequests,
            guildId: g.id,
            inAGuild: !!myGuild,
            requestCap: DEFAULT_CONFIG.guild.joinRequests.perAccount,
          })}
          <SocialPic {...PIC} x={PAD} y={ry} size={ROW_EMBLEM.size} src={guildEmblem(g.id)} kind="emblem" />
          <div class="gd-namerow" style:left="{ROW_TEXT_X}px" style:top="{ry + 4}px">
            <span class="gd-rowname">{g.name}</span>
            <span class="gd-rowtag">[{g.tag}]</span>
          </div>
          <Label
            x={ROW_TEXT_X} y={ry + 30} size={15} color={TEXT_SECONDARY}
            text="Lv {g.level} · {g.elo} Elo · Led by {g.leaderName} · {g.memberCount}/{g.memberCap}"
          />
          <!-- How this guild lets people in, said before anyone presses -
               or, for an invitation, who sent it. -->
          <Label
            x={ROW_TEXT_X} y={ry + 54}
            text={invite ? inviteBadge(invite) : policyBadge(g.joinPolicy ?? "open", waiting)}
            size={12} weight="700" spacing={1}
            color={invite || (g.joinPolicy ?? "open") === "request" ? ACTIVE_GOLD_TEXT : TEXT_SECONDARY}
          />

          {#if invite}
            <!-- An invitation: ACCEPT / DECLINE where JOIN / SHOW GUILD stand,
                 and SHOW GUILD beside them - the player may want to look first. -->
            <Box
              x={btn.x} y={btn.joinY} w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
              label="Accept the invitation to {g.name}"
              lock={fullGuildLock(g)}
              onclick={() => (pending = { body: ASK.acceptInvite(g.name), yes: () => onAcceptInvite?.(g.id) })}
            >
              <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="ACCEPT" size={14} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
              <AlertBadge size={15} label="An invitation is waiting" style="position: absolute; right: -5px; top: -6px;" />
            </Box>
            <Box
              x={btn.x} y={btn.showY} w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
              label="Decline the invitation to {g.name}"
              onclick={() => (pending = { body: ASK.declineInvite(g.name), yes: () => onDeclineInvite?.(g.id) })}
            >
              <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="DECLINE" size={14} weight="700" spacing={1} color={DANGER_TEXT} align="center" baseline="middle" />
            </Box>
            <Box
              x={btn.x - ROW_BUTTON.gap - ROW_BUTTON.w} y={(btn.joinY + btn.showY) / 2} w={ROW_BUTTON.w} h={ROW_BUTTON.h}
              frame="frame_button" tint={GOLD}
              label="Show {g.name}" onclick={() => onShowDetail?.(g as GuildListItem, false)}
            >
              <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="SHOW GUILD" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
            </Box>
          {:else}

          <!-- JOIN is muted when it cannot work; SHOW GUILD stays live either
               way — a full guild can still be looked at, just not joined. -->
          <Box
            x={btn.x} y={btn.joinY} w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button"
            tint={action.disabled ? DISABLED_FILL : GOLD}
            label="{action.label} {g.name}" disabled={action.disabled} lock={action.lock}
            onclick={action.disabled ? null : () => {
              if (action.action === "cancel") pending = { body: ASK.cancelJoinRequest(g.name), yes: () => onCancelJoinRequest?.(g.id) };
              else if (action.action === "request") pending = { body: ASK.askToJoin(g.name), yes: () => onAskToJoin?.(g.id) };
              else pending = { body: ASK.joinGuild(g.name), yes: () => onJoin?.(g.id) };
            }}
          >
            <Label
              x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text={action.label} size={14} weight="700" spacing={1}
              color={action.disabled ? MUTED_TEXT : TEXT_PRIMARY} align="center" baseline="middle"
            />
          </Box>
          <Box
            x={btn.x} y={btn.showY} w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
            label="Show {g.name}" onclick={() => onShowDetail?.(g, false)}
          >
            <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="SHOW GUILD" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
          </Box>
          {/if}

          {#if i < rows.length - 1}
            <div
              class="gd-rule"
              style:left="{PAD}px" style:top="{ry + BROWSE_ROW.spacing - BROWSE_ROW.dividerOffset}px"
              style:width="{BROWSE_SECTION.w - PAD * 2}px" style:background={ROW_DIVIDER}
            ></div>
          {/if}
        {/each}
      {/if}
    </Box>
  </Modal>
</Stage>

{#if pending}
  <Confirm
    title={CONFIRM_TITLE} body={pending.body} confirmLabel={CONFIRM_YES} cancelLabel={CONFIRM_NO}
    onConfirm={() => { const p = pending; pending = null; p?.yes(); }}
    onCancel={() => (pending = null)}
    area={$pcLayout ? PC_WINDOW_INSETS : null}
  />
{/if}

<style>
  /* A name with its tag beside it, so the tag follows the name without the
     window having to measure the text first. */
  .gd-namerow {
    position: absolute;
    display: flex;
    align-items: baseline;
    gap: 10px;
    font-family: Manrope, sans-serif;
    white-space: pre;
    pointer-events: none;
    will-change: opacity; /* grayscale antialiasing, as on the canvas */
  }
  .gd-name { font-weight: 700; font-size: 20px; color: #d7e0ec; }
  .gd-tag { font-weight: 600; font-size: 16px; color: #8c9cb6; }
  .gd-rowname { font-weight: 700; font-size: 16px; color: #d7e0ec; }
  .gd-rowtag { font-weight: 600; font-size: 14px; color: #8c9cb6; }
  .gd-rule { position: absolute; height: 1px; pointer-events: none; }
</style>
