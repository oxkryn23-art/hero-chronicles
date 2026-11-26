<script lang="ts">
  import AlertBadge from "../ui/AlertBadge.svelte";
  /**
   * The GUILD DETAIL window, in DOM. Replaces GuildDetailScene.js.
   *
   * Real backend for the guild's identity and for ANY guild's real member list
   * (GET /api/guilds/:id), each member's rank included, and since 2026-11-12
   * online and last seen (GuildMemberView.presence, src/game/presence.ts).
   * Those, and a "contribution" figure, used to be a hash of the member id
   * (data/placeholderGuildData.js, deleted); there is no contribution counter
   * on the server, so the column is gone rather than invented.
   *
   * RANKS (the developer, 2026-10-17): every row shows its member's rank, and a
   * row's MANAGE opens that member's own buttons under it - promote, demote,
   * hand the leadership over, remove - as the viewer's rank allows
   * (guildMemberActions.ts, the server's own rules). REQUESTS is for whoever
   * may answer them (an officer too), INVITES and the join policy for the
   * leader and a deputy. The description is written on GUILD INFO by the
   * leader or a deputy; DISBAND is the leader's.
   *
   * THE REFETCH IS GONE. The Phaser version wrapped every leader action in an
   * `act()` that re-read the guild and pushed it back into the scene by hand,
   * because fresh props only ever reached the Guild scene and never this one.
   * Here the window renders from `guild`, App's `guildAction` already refreshes
   * after every mutation, and the caller points this at the live `myGuild` — so
   * a kick, an accept or a policy change lands here the way any other prop
   * change does. Its sibling comment about a half-refresh went with it: the
   * sidebar reads the same `guild` the content does, so the two cannot show
   * different guilds.
   *
   * Guild-war UI is deliberately out of scope for this window - except the
   * DEFENSE TEAM tab of the player's OWN guild: the heroes that defend them
   * in a war, picked from a smaller copy of the Heroes screen's bar and saved
   * on the server (POST /api/team/guild-defense) apart from the Arena's team.
   * Nothing there is updated optimistically: a toggle waits for the account.
   *
   * INVITES (the leader's own, 2026-10-11): invite a player by name, see the
   * invitations still open and take one back. Sending one asks nothing (CANCEL
   * undoes it); the invited player answers in their own GUILD window.
   */
  import type { AccountView, GuildRole, GuildView, Presence } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, FRAME_FILL_INSET, FRAME_FILL_RADIUS,
  } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import { seamSlice } from "../ui/backdrop";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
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
  import { guildEmblem, playerAvatar } from "./socialArt";
  import { rowActions, hasAny, rowButtons, RANK_LABEL, type RowButtonKey } from "./guildMemberActions";
  import { mayAct, type GuildAction } from "../../../../src/game/guildRoles";
  import { ASK, confirmFrames, confirmTints, CONFIRM_TITLE, CONFIRM_YES, CONFIRM_NO, type PendingConfirm } from "./socialConfirm";
  import { policyToggle, invitesTabLabel, waitedLabel } from "./guildRequests";
  import { presenceLine } from "./presence";
  import { fullGuildLock } from "./guildBrowse";
  import {
    WINDOW, SIDEBAR_X, SIDEBAR_W, PANEL_TOP, PANEL_H, CONTENT_X, CONTENT_W,
    SIDEBAR_HEADER, SIDEBAR_TABS, SIDEBAR_TAB_W, sidebarTabY, EMBLEM, emblemY,
    CONTENT_HEADER, ROW, ROW_CONTENT, ROW_ACTIONS, ROLE_COLOR, REQUEST_ROW, POLICY_BUTTON, INVITE_FORM, INVITE_LIST_Y,
    INFO_ROW, DESCRIPTION, DISBAND_BUTTON,
    rosterViewport, rosterTops, memberRowButtons, shown, memberCountLabel, DEFENSE_TAB, DEFENSE_BAR,
  } from "./guildDetailLayout";

  let {
    guild = null,
    isMine = false,
    /** The viewer's own account id — picks out their own row wherever it is. */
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
    /** The viewer's own account: the DEFENSE TEAM tab picks from its heroes. */
    account = null,
    onSetGuildDefenseTeam,
  }: {
    guild?: GuildView | null;
    isMine?: boolean;
    myAccountId?: string | null;
    /** The house: always the village (the developer, 2026-10-11). */
    onNavigate?: (target: "village") => void;
    /** The back arrow and a click outside: the window this one was opened
     *  from - the GUILD window, or the Ranking. */
    onBack?: () => void;
    onOpenPlayer?: (accountId: string) => void;
    onKick?: (memberId: string) => void;
    onSetRole?: (memberId: string, role: GuildRole) => void;
    onTransfer?: (memberId: string) => void;
    onDisband?: () => void;
    /** Save the description; resolves to the refusal's text, or null. */
    onSetDescription?: (text: string) => Promise<string | null>;
    /** The server's limit (GET /api/guilds/config), for the field; the server cuts anyway. */
    descriptionMaxLen?: number | null;
    /** The tab the window opens on (a leader's LEAVE sends them to GUILD MEMBERS). */
    initialTab?: "info" | "members";
    onSetPolicy?: (policy: "open" | "request") => void;
    onAcceptRequest?: (accountId: string) => void;
    onDeclineRequest?: (accountId: string) => void;
    /** Invite a player by name; resolves to the refusal's text, or null. */
    onInvite?: (name: string) => Promise<string | null>;
    onCancelInvite?: (accountId: string) => void;
    account?: AccountView | null;
    onSetGuildDefenseTeam?: (instanceIds: string[]) => Promise<unknown>;
  } = $props();

  const MUTED_TEXT = "#5c6a80";
  const ACTIVE_GOLD = 0xf5d696;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const DANGER_TEXT = "#e05555";
  const DIVIDER = "#1a2a44";
  const HOME_SIZE = 52;

  type Tab = "info" | "members" | "defense" | "requests" | "invites";
  // The tab it OPENS on - read once, on purpose.
  // svelte-ignore state_referenced_locally
  let activeTab = $state<Tab>(initialTab);
  let defenseBusy = $state(false);
  let defensePage = $state(0);
  /** The "Are you sure?" on screen, if any (socialConfirm.ts). */
  let pending = $state<PendingConfirm | null>(null);
  /** SocialPic's frame: the kit's gold slot, its fill inset to the printed line. */
  const PIC = { tint: GOLD, inset: FRAME_FILL_INSET, radius: FRAME_FILL_RADIUS };
  let resolution = $state(1);

  /** One roster row: the server's member, nothing added. */
  interface RosterRow {
    id: string; name: string; level: number; isLeader: boolean; avatarUrl: string | null;
    role: GuildRole; presence: Presence | null;
  }
  /** The server's members, or none ("No members yet.") - never a made-up roster. */
  const roster = $derived.by((): RosterRow[] => {
    if (!guild) return [];
    const real = Array.isArray(guild.members) ? guild.members : [];
    return real.map((m) => {
      const role: GuildRole = m.role ?? (m.isLeader ? "leader" : "member");
      return { id: m.id, name: m.name, level: m.level, isLeader: m.isLeader, avatarUrl: m.avatarUrl ?? null, role, presence: m.presence ?? null };
    });
  });

  /** The viewer's rank in THIS guild, as the server sent it - never derived here. */
  const myRole = $derived<GuildRole | null>(isMine ? (guild?.myRole ?? null) : null);
  const may = (action: GuildAction) => !!myRole && mayAct(myRole, action);
  /** REQUESTS is for whoever may answer them: the server sends `joinRequests`
   *  to nobody else, so for anyone else the tab would be an empty room. */
  const waiting = $derived(guild?.joinRequests ?? []);
  const invited = $derived(guild?.invites ?? []);
  const tabs = $derived([
    { key: "info" as const, label: "GUILD INFO" },
    { key: "members" as const, label: "GUILD MEMBERS" },
    // Only in the player's own guild: it is THEIR team, not the guild's.
    ...(isMine && account && onSetGuildDefenseTeam ? [{ key: "defense" as const, label: "DEFENSE TEAM" }] : []),
    // the queue is shown by the alert badge on the tab, not by its size (the developer, 2026-11-09)
    ...(may("reviewRequests") ? [{ key: "requests" as const, label: "REQUESTS" }] : []),
    ...(may("invite") && onInvite ? [{ key: "invites" as const, label: invitesTabLabel(invited.length) }] : []),
  ]);

  /** The member whose MANAGE is open, if any - one at a time. */
  let openRow = $state<string | null>(null);
  const layout = $derived(rosterTops(roster.map((m) => m.id), openRow));
  /** A row's own buttons, pressed. Removing and handing over ask first. */
  function pressRowAction(key: RowButtonKey, member: { id: string; name: string; role: GuildRole }) {
    const a = rowActions({ isMine, viewerId: myAccountId, viewerRole: myRole, memberId: member.id, memberRole: member.role });
    if (key === "kick") pending = { body: ASK.kick(member.name), yes: () => { openRow = null; onKick?.(member.id); } };
    else if (key === "transfer") pending = { body: ASK.transferLeadership(member.name), yes: () => { openRow = null; onTransfer?.(member.id); } };
    else {
      const to = key === "promote" ? a.promote : a.demote;
      if (to) { openRow = null; onSetRole?.(member.id, to); }
    }
  }
  // A row whose member is gone (removed, left) cannot stay open.
  $effect(() => {
    if (openRow && !roster.some((m) => m.id === openRow)) openRow = null;
  });

  // The description, as written on GUILD INFO.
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
  // Someone who loses the right mid-edit (a deputy demoted) stops editing.
  $effect(() => {
    if (editing && !may("editDescription")) editing = false;
  });

  let inviteName = $state("");
  /** The last refusal (or confirmation) of INVITE, under the field. */
  let inviteNote = $state<{ text: string; ok: boolean } | null>(null);
  let inviteBusy = $state(false);
  /** INVITE asks first (socialConfirm.ts); YES sends it. */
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
      // The server's refusal is a lowercase clause; on its own line it is a sentence.
      inviteNote = refused
        ? { text: refused.charAt(0).toUpperCase() + refused.slice(1), ok: false }
        : { text: `${name} has been invited.`, ok: true };
      if (!refused) inviteName = "";
    } finally {
      inviteBusy = false;
    }
  }

  // A tab that stops existing (the viewer is no longer leader) must not leave
  // the window showing nothing.
  $effect(() => {
    if (!tabs.some((t) => t.key === activeTab)) activeTab = "info";
  });

  const toggle = $derived(policyToggle(guild?.joinPolicy ?? "open"));
  const descW = CONTENT_W - CONTENT_HEADER.inset * 2;
  const viewport = rosterViewport();
  const panel = modalRect(WINDOW.width, WINDOW.height);
  const seam = { x: SIDEBAR_X + 4, y: PANEL_TOP + 4, w: WINDOW.width - SIDEBAR_X * 2 - 8, h: PANEL_H - 8 };

  const infoRows = $derived<[string, string][]>(
    guild
      ? [
          ["Name", shown(guild.name)],
          ["Abbreviation", shown(guild.tag)],
          ["Level", shown(guild.level)],
          ["Elo", shown(guild.elo)],
          ["Members", memberCountLabel(guild.memberCount, guild.memberCap)],
          ["Leader", shown(guild.leaderName)],
          // "Founded" is gone (the developer, 2026-10-17); the description
          // has its own block under these rows.
        ]
      : [],
  );

  const heroes = $derived(account ? buildHeroes(account, buildGear(account)) : []);
  const guildTeam = $derived(account?.guildDefenseTeam ?? []);

  /**
   * Add or remove one hero and send the FULL resulting list - the Heroes
   * screen's DEFENSE tab's own rule (toggleDefense): a full team is a silent
   * no-op, never an eviction.
   */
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

  function selectTab(key: Tab) {
    if (activeTab === key) return;
    activeTab = key;
  }

  async function paint(res: number) {
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_slot", ACTIVE_GOLD],
      ["frame_button", GOLD],
      ["frame_button", ACTIVE_GOLD],
      ["frame_slot", GOLD_ACTIVE],
      ...confirmTints(GOLD_ACTIVE),
    ]));
    await warmTints([
      [CHEVRON_SRC, GOLD] as const,
      [frameSrc("divider"), GOLD] as const,
    ]);
    const rowW = viewport.w;
    await warmFrames(
      [
        { src: F("frame_rect"), w: WINDOW.width, h: WINDOW.height },
        { src: F("frame_rect"), w: SIDEBAR_W, h: PANEL_H },
        { src: F("frame_rect"), w: CONTENT_W, h: PANEL_H },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_slot"), tint: GOLD, w: EMBLEM.size, h: EMBLEM.size },
        { src: F("frame_slot"), tint: GOLD, w: rowW, h: ROW.h },
        { src: F("frame_slot"), tint: ACTIVE_GOLD, w: rowW, h: ROW.h },
        { src: F("frame_slot"), tint: GOLD, w: ROW_CONTENT.avatarSize, h: ROW_CONTENT.avatarSize },
        { src: F("frame_button"), tint: GOLD, w: SIDEBAR_TAB_W, h: SIDEBAR_TABS.h },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: SIDEBAR_TAB_W, h: SIDEBAR_TABS.h },
        { src: F("frame_button"), tint: GOLD, w: ROW_CONTENT.btnW, h: ROW_CONTENT.btnH },
        { src: F("frame_button"), tint: GOLD, w: ROW_CONTENT.manageW, h: ROW_CONTENT.btnH },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: ROW_CONTENT.manageW, h: ROW_CONTENT.btnH },
        ...Object.values(ROW_ACTIONS.widths).map((w) => ({ src: F("frame_button"), tint: GOLD, w, h: ROW_ACTIONS.btnH })),
        { src: F("frame_button"), tint: GOLD, w: DESCRIPTION.btnW, h: DESCRIPTION.btnH },
        { src: F("frame_button"), tint: GOLD, w: CONTENT_W - CONTENT_HEADER.inset * 2, h: DESCRIPTION.h },
        { src: F("frame_button"), tint: GOLD, w: DISBAND_BUTTON.w, h: DISBAND_BUTTON.h },
        { src: F("frame_button"), tint: GOLD, w: POLICY_BUTTON.w, h: POLICY_BUTTON.h },
        { src: F("frame_button"), tint: GOLD, w: INVITE_FORM.fieldW, h: INVITE_FORM.h },
        { src: F("frame_button"), tint: GOLD, w: INVITE_FORM.buttonW, h: INVITE_FORM.h },
        { src: F("frame_button"), tint: GOLD, w: REQUEST_ROW.btnW, h: REQUEST_ROW.btnH },
        { src: F("frame_slot"), tint: GOLD, w: CONTENT_W - REQUEST_ROW.marginRight * 2, h: REQUEST_ROW.h },
        { src: F("frame_slot"), tint: GOLD, w: REQUEST_ROW.pic, h: REQUEST_ROW.pic },
        { src: F("frame_slot"), tint: GOLD, w: DEFENSE_TAB.slotSize, h: DEFENSE_TAB.slotSize },
        { src: F("frame_slot"), tint: GOLD, w: DEFENSE_BAR.tileSize, h: DEFENSE_BAR.tileSize },
        { src: F("frame_slot"), tint: GOLD_ACTIVE, w: DEFENSE_BAR.tileSize, h: DEFENSE_BAR.tileSize },
        { src: F("divider"), tint: GOLD, w: DEFENSE_BAR.dividerW, h: DIVIDER_H, inset: DIVIDER_INSET },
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

  // The DEFENSE TEAM tab's avatars: the bar's page and the next, and the four
  // slots - only while the tab is open, never the whole roster up front.
  $effect(() => {
    if (activeTab !== "defense") return;
    const onTeam = heroes.filter((h) => guildTeam.includes(h.instanceId) && h.avatarUrl);
    void warmHeroAvatars([
      ...barAvatarSpecs(heroes, defensePage, DEFENSE_BAR.tileCount, DEFENSE_BAR.tileSize),
      ...barAvatarSpecs(onTeam, 0, DEFENSE_MAX, DEFENSE_TAB.slotSize),
    ], bumpPaint);
  });
</script>

<Stage
  {panel} scrim="rgba(3, 6, 14, 0.4)"
  onOutside={() => onBack()}
  onresolution={(r) => (resolution = r)}
  area={$pcLayout ? PC_WINDOW_INSETS : null}
>
  <Modal width={WINDOW.width} height={WINDOW.height} title={guild ? guild.name : "GUILD DETAIL"} onClose={() => onNavigate("village")} {onBack}>
    <!-- Two complete panels sharing ONE gradient, each clipping its own slice:
         a gradient per panel would centre its own brightness and the two edges
         facing each other would be different colours. -->
    <Box
      x={SIDEBAR_X} y={PANEL_TOP} w={SIDEBAR_W} h={PANEL_H} frame="frame_rect"
      backdrop={seamSlice(seam, { x: SIDEBAR_X + 4, y: PANEL_TOP + 4 })}
    >
      <Label
        x={SIDEBAR_W / 2} y={SIDEBAR_HEADER.labelY} text="SECTIONS" size={16} weight="600"
        spacing={2} color={TEXT_SECONDARY} align="center" baseline="middle"
      />
      <div
        class="gdt-rule"
        style:left="{SIDEBAR_HEADER.lineInset}px" style:top="{SIDEBAR_HEADER.lineY - 0.5}px"
        style:width="{SIDEBAR_W - SIDEBAR_HEADER.lineInset * 2}px" style:background={DIVIDER}
      ></div>

      {#each tabs as tab, i (tab.key)}
        {@const active = activeTab === tab.key}
        <Box
          x={SIDEBAR_TABS.relX} y={sidebarTabY(i)} w={SIDEBAR_TAB_W} h={SIDEBAR_TABS.h}
          frame="frame_button" tint={active ? ACTIVE_GOLD : GOLD}
          label={tab.label} onclick={() => selectTab(tab.key)}
        >
          <Label
            x={SIDEBAR_TAB_W / 2} y={SIDEBAR_TABS.h / 2} text={tab.label} size={15}
            family="cinzel" weight="700" spacing={1}
            color={active ? ACTIVE_GOLD_TEXT : TEXT_SECONDARY} align="center" baseline="middle"
          />
          {#if tab.key === "requests" && waiting.length > 0}
            <AlertBadge size={16} label="A player is asking to join" style="position: absolute; right: -6px; top: -6px;" />
          {/if}
        </Box>
      {/each}

      <!-- Footer: laid out UP from the panel's bottom edge, so the gap under
           the meta line cannot silently vanish when a font or size changes. -->
      {#if guild}
        <SocialPic {...PIC}
          x={SIDEBAR_W / 2 - EMBLEM.size / 2} y={emblemY() - PANEL_TOP} size={EMBLEM.size}
          src={guildEmblem(guild.id)} kind="emblem"
        />
      {:else}
        <Box
          x={SIDEBAR_W / 2 - EMBLEM.size / 2} y={emblemY() - PANEL_TOP} w={EMBLEM.size} h={EMBLEM.size}
          frame="frame_slot" tint={GOLD}
        />
      {/if}
      {#if guild}
        <Label
          x={SIDEBAR_W / 2} y={emblemY() - PANEL_TOP + EMBLEM.size + 18} text={shown(guild.name)}
          size={18} weight="700" color={TEXT_PRIMARY} align="center"
        />
        <Label
          x={SIDEBAR_W / 2} y={emblemY() - PANEL_TOP + EMBLEM.size + EMBLEM.metaGap}
          text="LV {shown(guild.level)} · {shown(guild.elo)} ELO"
          size={14} color={TEXT_SECONDARY} align="center"
        />
      {/if}
    </Box>

    <Box
      x={CONTENT_X} y={PANEL_TOP} w={CONTENT_W} h={PANEL_H} frame="frame_rect"
      backdrop={seamSlice(seam, { x: CONTENT_X + 4, y: PANEL_TOP + 4 })}
    >
      {#if activeTab === "info"}
        <Label x={CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} text="GUILD INFO" size={20} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
        <div class="gdt-rule" style:left="{CONTENT_HEADER.inset}px" style:top="{CONTENT_HEADER.lineY - 0.5}px" style:width="{CONTENT_W - CONTENT_HEADER.inset * 2}px" style:background={DIVIDER}></div>
        {#if !guild}
          <Label x={CONTENT_W / 2} y={CONTENT_HEADER.lineY + 80} text="No guild selected." size={16} color={TEXT_SECONDARY} align="center" />
        {:else}
          {#each infoRows as [label, value], i (label)}
            {@const ry = INFO_ROW.firstY + i * INFO_ROW.step}
            <Label x={CONTENT_HEADER.inset} y={ry} text={label} size={15} weight="600" color={TEXT_SECONDARY} />
            <Label x={CONTENT_W - CONTENT_HEADER.inset} y={ry} text={value} size={16} weight="700" color={TEXT_PRIMARY} align="right" />
          {/each}

          <!-- The description: the guild's own words, plain text. Whoever may
               (leader, deputy) edits it here; everyone reads it. -->
          <Label x={CONTENT_HEADER.inset} y={DESCRIPTION.labelY} text="Description" size={15} weight="600" color={TEXT_SECONDARY} />
          {#if editing}
            <TextField
              x={CONTENT_HEADER.inset} y={DESCRIPTION.textY} w={descW} h={DESCRIPTION.h} multiline
              bind:value={draft} placeholder="What is your guild about?" maxlength={descriptionMaxLen ?? undefined}
              label="Guild description"
            />
            <Label
              x={CONTENT_HEADER.inset} y={DESCRIPTION.textY + DESCRIPTION.h + 12}
              text={descNote ?? (descriptionMaxLen ? `${Array.from(draft).length} / ${descriptionMaxLen}` : "")}
              size={13} color={descNote ? DANGER_TEXT : TEXT_SECONDARY}
            />
            <Box
              x={CONTENT_W - CONTENT_HEADER.inset - DESCRIPTION.btnW} y={DESCRIPTION.textY + DESCRIPTION.h + 10}
              w={DESCRIPTION.btnW} h={DESCRIPTION.btnH} frame="frame_button" tint={GOLD}
              label="Save the description" onclick={() => void saveDescription()}
            >
              <Label x={DESCRIPTION.btnW / 2} y={DESCRIPTION.btnH / 2} text="SAVE" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
            </Box>
            <Box
              x={CONTENT_W - CONTENT_HEADER.inset - DESCRIPTION.btnW * 2 - DESCRIPTION.btnGap} y={DESCRIPTION.textY + DESCRIPTION.h + 10}
              w={DESCRIPTION.btnW} h={DESCRIPTION.btnH} frame="frame_button" tint={GOLD}
              label="Cancel the edit" onclick={() => { editing = false; descNote = null; }}
            >
              <Label x={DESCRIPTION.btnW / 2} y={DESCRIPTION.btnH / 2} text="CANCEL" size={13} weight="700" spacing={1} color={TEXT_SECONDARY} align="center" baseline="middle" />
            </Box>
          {:else}
            {#if may("editDescription") && onSetDescription}
              <Box
                x={CONTENT_W - CONTENT_HEADER.inset - DESCRIPTION.btnW} y={DESCRIPTION.labelY - 12}
                w={DESCRIPTION.btnW} h={DESCRIPTION.btnH} frame="frame_button" tint={GOLD}
                label="Edit the description" onclick={startEdit}
              >
                <Label x={DESCRIPTION.btnW / 2} y={DESCRIPTION.btnH / 2} text="EDIT" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
              </Box>
            {/if}
            <div
              class="gdt-desc" class:gdt-desc-empty={!guild.description}
              style:left="{CONTENT_HEADER.inset}px" style:top="{DESCRIPTION.textY}px"
              style:width="{descW}px" style:max-height="{DESCRIPTION.h}px"
            >{guild.description || "No description yet."}</div>
          {/if}

          {#if may("disband") && onDisband}
            <Box
              x={CONTENT_W - CONTENT_HEADER.inset - DISBAND_BUTTON.w} y={PANEL_H - DISBAND_BUTTON.bottomPad - DISBAND_BUTTON.h}
              w={DISBAND_BUTTON.w} h={DISBAND_BUTTON.h} frame="frame_button" tint={GOLD}
              label="Disband the guild"
              onclick={() => { const name = guild?.name ?? ""; pending = { body: ASK.disband(name), yes: () => onDisband?.() }; }}
            >
              <Label x={DISBAND_BUTTON.w / 2} y={DISBAND_BUTTON.h / 2} text="DISBAND GUILD" size={13} weight="700" spacing={1} color={DANGER_TEXT} align="center" baseline="middle" />
            </Box>
          {/if}
        {/if}

      {:else if activeTab === "members"}
        <Label x={CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} text="GUILD MEMBERS" size={20} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
        <Label
          x={CONTENT_W - CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} align="right"
          text="{guild ? shown(guild.memberCount) : roster.length}/{guild ? shown(guild.memberCap) : roster.length}"
          size={17} weight="700" color={TEXT_SECONDARY}
        />
        <div class="gdt-rule" style:left="{CONTENT_HEADER.inset}px" style:top="{CONTENT_HEADER.lineY - 0.5}px" style:width="{CONTENT_W - CONTENT_HEADER.inset * 2}px" style:background={DIVIDER}></div>

        {#if roster.length === 0}
          <Label x={CONTENT_W / 2} y={viewport.y - PANEL_TOP + viewport.h / 2} text="No members yet." size={16} color={TEXT_SECONDARY} align="center" baseline="middle" />
        {:else}
          <ScrollList x={viewport.x} y={viewport.y - PANEL_TOP} w={viewport.w} h={viewport.h} label="Guild members">
            <div class="gdt-content" style:height="{layout.height}px">
              {#each roster as member, i (member.id)}
                {@const ry = layout.tops[i] ?? i * ROW.spacing}
                {@const own = myAccountId != null && member.id === myAccountId}
                {@const acts = rowActions({ isMine, viewerId: myAccountId, viewerRole: myRole, memberId: member.id, memberRole: member.role })}
                {@const mayManage = hasAny(acts)}
                {@const open = openRow === member.id}
                {@const btn = memberRowButtons(viewport.w, mayManage)}
                <!-- The viewer's own row is picked out by RETINTING the line the
                     frame already has — never a second outline or a glow. -->
                <Box x={0} y={ry} w={viewport.w} h={ROW.h} frame="frame_slot" tint={own ? ACTIVE_GOLD : GOLD} />
                <SocialPic {...PIC}
                  x={ROW_CONTENT.avatarOffset} y={ry + ROW_CONTENT.avatarOffset}
                  size={ROW_CONTENT.avatarSize} src={playerAvatar(member)}
                />
                <Label x={ROW_CONTENT.nameOffsetX} y={ry + ROW_CONTENT.nameOffsetY} text="Lv.{member.level}  {member.name}" size={ROW_CONTENT.nameSize} weight="700" color={TEXT_PRIMARY} />
                <Label
                  x={ROW_CONTENT.lastSeenOffsetX} y={ry + ROW_CONTENT.lastSeenOffsetY}
                  text={presenceLine(member.presence)}
                  size={ROW_CONTENT.lastSeenSize} color={TEXT_SECONDARY}
                />
                <Label
                  x={ROW_CONTENT.roleOffsetX} y={ry + ROW_CONTENT.roleOffsetY} text={RANK_LABEL[member.role] ?? member.role.toUpperCase()}
                  size={ROW_CONTENT.roleSize} weight="700" spacing={1} color={ROLE_COLOR[member.role] ?? MUTED_TEXT}
                />

                {#if mayManage}
                  <!-- Open: the line the frame already has, recoloured. -->
                  <Box
                    x={btn.manageX} y={ry + btn.btnY} w={ROW_CONTENT.manageW} h={ROW_CONTENT.btnH}
                    frame="frame_button" tint={open ? ACTIVE_GOLD : GOLD}
                    label="{open ? 'Close' : 'Manage'} {member.name}"
                    onclick={() => (openRow = open ? null : member.id)}
                  >
                    <Label
                      x={ROW_CONTENT.manageW / 2} y={ROW_CONTENT.btnH / 2} text="MANAGE"
                      size={13} weight="700" spacing={1}
                      color={open ? ACTIVE_GOLD_TEXT : TEXT_SECONDARY} align="center" baseline="middle"
                    />
                  </Box>
                  {#if open}
                    {@const buttons = rowButtons(acts)}
                    {#each buttons as b, k (b.key)}
                      {@const bx = ROW_ACTIONS.x + buttons.slice(0, k).reduce((s, p) => s + ROW_ACTIONS.widths[p.key] + ROW_ACTIONS.btnGap, 0)}
                      <Box
                        x={bx} y={ry + ROW.h + ROW_ACTIONS.gap} w={ROW_ACTIONS.widths[b.key]} h={ROW_ACTIONS.btnH}
                        frame="frame_button" tint={GOLD}
                        label="{b.label} - {member.name}"
                        onclick={() => pressRowAction(b.key, member)}
                      >
                        <Label
                          x={ROW_ACTIONS.widths[b.key] / 2} y={ROW_ACTIONS.btnH / 2} text={b.label}
                          size={13} weight="700" spacing={1}
                          color={b.key === "kick" ? DANGER_TEXT : TEXT_PRIMARY} align="center" baseline="middle"
                        />
                      </Box>
                    {/each}
                  {/if}
                {/if}

                <!-- VISIT (own guild) or PROFILE (a foreign one). Both open the
                     real player profile; only the label differs. -->
                <Box
                  x={btn.actionX} y={ry + btn.btnY} w={ROW_CONTENT.btnW} h={ROW_CONTENT.btnH}
                  frame="frame_button" tint={GOLD} label="{isMine ? 'Visit' : 'Profile of'} {member.name}"
                  onclick={() => onOpenPlayer?.(member.id)}
                >
                  <Label x={ROW_CONTENT.btnW / 2} y={ROW_CONTENT.btnH / 2} text={isMine ? "VISIT" : "PROFILE"} size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
                </Box>
              {/each}
            </div>
          </ScrollList>
        {/if}

      {:else if activeTab === "defense"}
        <Label x={CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} text="DEFENSE TEAM" size={20} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
        <Label
          x={CONTENT_W - CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} align="right"
          text="{guildTeam.length}/{DEFENSE_MAX}" size={17} weight="700" color={TEXT_SECONDARY}
        />
        <div class="gdt-rule" style:left="{CONTENT_HEADER.inset}px" style:top="{CONTENT_HEADER.lineY - 0.5}px" style:width="{CONTENT_W - CONTENT_HEADER.inset * 2}px" style:background={DIVIDER}></div>

        {#each Array.from({ length: DEFENSE_MAX }, (_, i) => i) as i (i)}
          {@const x = DEFENSE_TAB.slotsX + i * (DEFENSE_TAB.slotSize + DEFENSE_TAB.slotGap)}
          {@const slotHero = heroes.find((h) => h.instanceId === guildTeam[i]) ?? null}
          {#if slotHero}
            <!-- A press takes the hero off the team (the developer, 2026-10-12). -->
            <HeroTile
              {x} y={DEFENSE_TAB.slotsY} size={DEFENSE_TAB.slotSize} hero={slotHero} level={slotHero.level ?? null}
              label="Remove {slotHero.name} from the defense team"
              onclick={() => void toggleGuildDefense(heroes.indexOf(slotHero))}
            />
          {:else}
            <Box {x} y={DEFENSE_TAB.slotsY} w={DEFENSE_TAB.slotSize} h={DEFENSE_TAB.slotSize} frame="frame_slot" tint={GOLD} />
          {/if}
        {/each}

        <!-- The Heroes screen's bar in toggle mode, smaller: a lit tile is on
             the team, the dot means "also on your active team". -->
        <HeroesBar
          {heroes}
          selectedIndex={-1}
          page={defensePage}
          selectedIds={guildTeam}
          dotFor={(h) => !!(h as { onActiveTeam?: boolean }).onActiveTeam}
          geometry={DEFENSE_BAR}
          firstTut={null}
          onSelectHero={(i) => void toggleGuildDefense(i)}
          onPageChange={(p) => (defensePage = p)}
        />

      {:else if activeTab === "invites"}
        <Label x={CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} text="INVITE PLAYERS" size={20} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
        <Label
          x={CONTENT_W - CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} align="right"
          text="{invited.length} open" size={17} weight="700" color={TEXT_SECONDARY}
        />
        <div class="gdt-rule" style:left="{CONTENT_HEADER.inset}px" style:top="{CONTENT_HEADER.lineY - 0.5}px" style:width="{CONTENT_W - CONTENT_HEADER.inset * 2}px" style:background={DIVIDER}></div>
        <TextField
          x={REQUEST_ROW.marginRight} y={INVITE_FORM.y} w={INVITE_FORM.fieldW} h={INVITE_FORM.h}
          bind:value={inviteName} placeholder="Player name" maxlength={24} label="Name of the player to invite"
          onEnter={askInvite}
        />
        <Box
          x={REQUEST_ROW.marginRight + INVITE_FORM.fieldW + INVITE_FORM.gap} y={INVITE_FORM.y}
          w={INVITE_FORM.buttonW} h={INVITE_FORM.h} frame="frame_button" tint={GOLD}
          label="Invite" onclick={askInvite}
        >
          <Label x={INVITE_FORM.buttonW / 2} y={INVITE_FORM.h / 2} text="INVITE" size={14} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
        </Box>
        {#if inviteNote}
          <Label
            x={REQUEST_ROW.marginRight} y={INVITE_FORM.y + INVITE_FORM.h + 12} text={inviteNote.text}
            size={13} color={inviteNote.ok ? TEXT_SECONDARY : DANGER_TEXT}
          />
        {/if}

        {#if invited.length === 0}
          <Label
            x={CONTENT_W / 2} y={INVITE_LIST_Y + 40} align="center"
            text="No invitations are waiting. An invited player can join even a request-only guild."
            size={15} color={MUTED_TEXT}
          />
        {:else}
          {#each invited as r, i (r.accountId)}
            {@const ry = INVITE_LIST_Y + i * (REQUEST_ROW.h + REQUEST_ROW.gap)}
            {@const rowW = CONTENT_W - REQUEST_ROW.marginRight * 2}
            {@const cancelX = REQUEST_ROW.marginRight + rowW - REQUEST_ROW.btnW - 16}
            <Box x={REQUEST_ROW.marginRight} y={ry} w={rowW} h={REQUEST_ROW.h} frame="frame_slot" tint={GOLD} />
            <SocialPic {...PIC}
              x={REQUEST_ROW.marginRight + REQUEST_ROW.picInset} y={ry + (REQUEST_ROW.h - REQUEST_ROW.pic) / 2}
              size={REQUEST_ROW.pic} src={playerAvatar({ id: r.accountId, avatarUrl: r.avatarUrl })}
            />
            <Label x={REQUEST_ROW.marginRight + REQUEST_ROW.textX} y={ry + 16} text="Lv.{r.level}  {r.name}" size={17} weight="700" color={TEXT_PRIMARY} />
            <Label x={REQUEST_ROW.marginRight + REQUEST_ROW.textX} y={ry + 42} text="invited {waitedLabel(Date.now() - r.at)}" size={13} color={TEXT_SECONDARY} />
            <Box
              x={cancelX} y={ry + (REQUEST_ROW.h - REQUEST_ROW.btnH) / 2} w={REQUEST_ROW.btnW} h={REQUEST_ROW.btnH}
              frame="frame_button" tint={GOLD} label="Cancel the invitation to {r.name}"
              onclick={() => onCancelInvite?.(r.accountId)}
            >
              <Label x={REQUEST_ROW.btnW / 2} y={REQUEST_ROW.btnH / 2} text="CANCEL" size={13} weight="700" spacing={1} color={TEXT_SECONDARY} align="center" baseline="middle" />
            </Box>
          {/each}
        {/if}

      {:else}
        <Label x={CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY} text="JOIN REQUESTS" size={20} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
        <!-- The line says what the guild does NOW; the button says what
             pressing it would change that to — never both in one word. -->
        <Label x={CONTENT_HEADER.inset} y={CONTENT_HEADER.titleY + 34} text="Anyone can join: {toggle.label}" size={15} color={TEXT_SECONDARY} />
        <!-- The policy is a setting: the leader's and a deputy's. An officer
             answers the queue and sees how the guild lets players in. -->
        {#if may("editSettings")}
        <Box
          x={CONTENT_W - POLICY_BUTTON.w - REQUEST_ROW.marginRight} y={CONTENT_HEADER.titleY + 22}
          w={POLICY_BUTTON.w} h={POLICY_BUTTON.h} frame="frame_button" tint={GOLD}
          label={toggle.action}
          onclick={() => {
            const next = toggle.next;
            if (next === "open") pending = { body: ASK.openGuild(waiting.length), yes: () => onSetPolicy?.(next) };
            else onSetPolicy?.(next);
          }}
        >
          <Label x={POLICY_BUTTON.w / 2} y={POLICY_BUTTON.h / 2} text={toggle.action} size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
        </Box>
        {/if}

        {#if waiting.length === 0}
          <Label
            x={CONTENT_W / 2} y={CONTENT_HEADER.titleY + 136} align="center"
            text={(guild?.joinPolicy ?? "open") === "request" ? "Nobody is waiting." : "This guild is open - nobody has to ask."}
            size={15} color={MUTED_TEXT}
          />
        {:else}
          {#each waiting as r, i (r.accountId)}
            {@const ry = CONTENT_HEADER.titleY + 96 + i * (REQUEST_ROW.h + REQUEST_ROW.gap)}
            {@const rowW = CONTENT_W - REQUEST_ROW.marginRight * 2}
            {@const declineX = REQUEST_ROW.marginRight + rowW - REQUEST_ROW.btnW - 16}
            {@const acceptX = declineX - REQUEST_ROW.btnGap - REQUEST_ROW.btnW}
            {@const btnY = ry + (REQUEST_ROW.h - REQUEST_ROW.btnH) / 2}
            <Box x={REQUEST_ROW.marginRight} y={ry} w={rowW} h={REQUEST_ROW.h} frame="frame_slot" tint={GOLD} />
            <SocialPic {...PIC}
              x={REQUEST_ROW.marginRight + REQUEST_ROW.picInset} y={ry + (REQUEST_ROW.h - REQUEST_ROW.pic) / 2}
              size={REQUEST_ROW.pic} src={playerAvatar({ id: r.accountId, avatarUrl: r.avatarUrl })}
            />
            <Label x={REQUEST_ROW.marginRight + REQUEST_ROW.textX} y={ry + 16} text="Lv.{r.level}  {r.name}" size={17} weight="700" color={TEXT_PRIMARY} />
            <Label x={REQUEST_ROW.marginRight + REQUEST_ROW.textX} y={ry + 42} text="asked {waitedLabel(Date.now() - r.at)}" size={13} color={TEXT_SECONDARY} />
            <!-- Neither can be taken back from here, so both ask first. -->
            <Box x={acceptX} y={btnY} w={REQUEST_ROW.btnW} h={REQUEST_ROW.btnH} frame="frame_button" tint={GOLD} label="Accept {r.name}" lock={guild ? fullGuildLock(guild) : null} onclick={() => (pending = { body: ASK.acceptMember(r.name), yes: () => onAcceptRequest?.(r.accountId) })}>
              <Label x={REQUEST_ROW.btnW / 2} y={REQUEST_ROW.btnH / 2} text="ACCEPT" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
            </Box>
            <Box x={declineX} y={btnY} w={REQUEST_ROW.btnW} h={REQUEST_ROW.btnH} frame="frame_button" tint={GOLD} label="Decline {r.name}" onclick={() => (pending = { body: ASK.declineMember(r.name), yes: () => onDeclineRequest?.(r.accountId) })}>
              <Label x={REQUEST_ROW.btnW / 2} y={REQUEST_ROW.btnH / 2} text="DECLINE" size={13} weight="700" spacing={1} color={DANGER_TEXT} align="center" baseline="middle" />
            </Box>
          {/each}
        {/if}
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
  .gdt-rule { position: absolute; height: 1px; pointer-events: none; }
  .gdt-content { position: relative; }
  /* The description wraps (a Label is one line): the player's own text, as
     text - never markup. */
  .gdt-desc {
    position: absolute;
    font-family: Manrope, sans-serif;
    font-size: 15px;
    line-height: 1.45;
    color: #d7e0ec;
    white-space: normal;
    overflow-wrap: anywhere;
    overflow: hidden;
    pointer-events: none;
  }
  .gdt-desc-empty { color: #5c6a80; }
</style>
