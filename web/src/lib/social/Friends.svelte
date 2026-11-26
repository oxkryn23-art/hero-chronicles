<script lang="ts">
  import AlertBadge from "../ui/AlertBadge.svelte";
  /**
   * The FRIENDS window, in DOM. Replaces FriendsScene.js + its wrapper.
   *
   * Real backend throughout (src/game/friend.ts — api.friends / addFriend /
   * acceptFriend / declineFriend / removeFriend / cancel / clear), the same
   * calls the old DOM Friends.svelte used. Online and last seen are the
   * server's too since 2026-11-12 (FriendRow.presence, see statusLine below).
   *
   * Both lists SCROLL now. The scene drew every row it had while five fit, so
   * a player near the 50-friend cap had most of their list painted off the
   * window entirely — see friendsLayout.ts.
   *
   * On the PC layout (2026-10-31, on the PC kit) there are no tabs: the friends
   * on the left with a search over their names, ADD A FRIEND and REQUESTS on the
   * right (friendsLayout.ts PC_FRIENDS). The phone keeps the tabs and
   * the old frame.
   */
  import type { FriendRow, FriendsView } from "../api";
  import { friendStatus, presenceDot } from "./presence";
  import {
    GOLD, GOLD_ACTIVE, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, TEXT_UNIFIED, FRAME_FILL_INSET, FRAME_FILL_RADIUS,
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
  import PcPanel from "../ui/PcPanel.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TabRow from "../ui/TabRow.svelte";
  import TextField from "../ui/TextField.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import SocialPic from "./SocialPic.svelte";
  import { playerAvatar } from "./socialArt";
  import { waitedLabel } from "./waited";
  import { sendRequestLock, friendListFull } from "./friendLocks";
  import { showLockTip, hideLockTip, TOUCH_HINT_MS } from "../ui/lockHint";
  import { DEFAULT_CONFIG } from "../../../../src/game/config";
  import { ASK, confirmFrames, confirmTints, CONFIRM_TITLE, CONFIRM_YES, CONFIRM_NO, type PendingConfirm } from "./socialConfirm";
  import {
    WINDOW, TABS, SEARCH, ROW_SPACING, REQUESTS_HEADER_Y, ROW_BUTTON, GUTTER,
    ROW_DIVIDER, FRIENDS_LIST, REQUESTS_LIST, CLEAR_BUTTON, ROW_PIC, ROW_TEXT_X, searchRow,
    PC_FRIENDS, pcRequestsHeight,
  } from "./friendsLayout";
  import { searchMembers } from "./pcGuildHall";

  let {
    friends = null,
    myName,
    onNavigate = () => {},
    onAdd,
    onAccept,
    onDecline,
    onRemove,
    onMessage,
    onCancel,
    onClearRequests,
  }: {
    friends?: FriendsView | null;
    /** The player's own name: a request to it is locked, never sent. */
    myName: string;
    onNavigate?: (target: "village") => void;
    onAdd?: (name: string) => void;
    onAccept?: (id: string) => void;
    onDecline?: (id: string) => void;
    onRemove?: (id: string) => void;
    /** Open a private conversation with this friend (the chat panel's message tab). */
    onMessage?: (id: string, name: string) => void;
    /** Take back a request you sent. */
    onCancel?: (id: string) => void;
    /** Empty the whole inbox at once. */
    onClearRequests?: () => void;
  } = $props();

  const MUTED_TEXT = "#5c6a80";
  const ONLINE_GREEN = "#6AC87A";
  const DANGER_TEXT = "#e05555";
  const DISABLED_FILL = 0x2a3550;
  const HOME_SIZE = 52;

  /**
   * Online and last seen come from the server (FriendRow.presence,
   * src/game/presence.ts). Until 2026-11-12 a hash of the friend's id said
   * "online" here for half of them, for ever. No presence = no dot, no word.
   */
  const statusLine = (f: FriendRow) => {
    const s = friendStatus(f.presence);
    return s ? `Lv ${f.level} · ${s}` : `Lv ${f.level}`;
  };

  let activeTab = $state<"friends" | "requests">("friends");
  let searchName = $state("");
  /** SocialPic's frame: the kit's gold slot, its fill inset to the printed line. */
  const PIC = { tint: GOLD, inset: FRAME_FILL_INSET, radius: FRAME_FILL_RADIUS };
  /** A portrait in a kit window: square, inside the frame's one line. */
  const KIT_PIC = { tint: GOLD, inset: 3, radius: 0 };
  let resolution = $state(1);
  /** The "Are you sure?" on screen, if any (socialConfirm.ts). */
  let pending = $state<PendingConfirm | null>(null);
  /** Where a row's picture sits: centred in the row's height. */
  const picY = (ry: number) => ry + (ROW_SPACING - ROW_PIC.size) / 2;

  const list = $derived(friends?.friends ?? []);
  const incoming = $derived(friends?.incoming ?? []);
  const outgoing = $derived(friends?.outgoing ?? []);
  const cap = $derived(friends?.maxIncoming ?? 0);
  const canSend = $derived(searchName.trim().length >= 1);
  // A request the server would refuse for a reason this window can see is
  // locked with that reason (friendLocks.ts, lockHint.ts).
  const LIMITS = { maxFriends: DEFAULT_CONFIG.friends.maxFriends, maxPendingOut: DEFAULT_CONFIG.friends.maxPendingOut };
  const sendLocked = $derived(sendRequestLock(searchName, myName, friends, LIMITS));
  const acceptLocked = $derived(friendListFull(friends, LIMITS));
  const panel = $derived($pcLayout ? PC_FULL_WINDOW : modalRect(WINDOW.width, WINDOW.height));
  const row = searchRow();
  // ---- the PC layout: a search over the friends already here ----
  let friendQuery = $state("");
  const listed = $derived(searchMembers(list, friendQuery));
  const P = PC_FRIENDS;
  /** Incoming rows, then the SENT heading and its own rows below them. */
  const requestsHeight = $derived(
    incoming.length * ROW_SPACING
      + (outgoing.length ? (incoming.length ? 18 : 0) + 26 + outgoing.length * ROW_SPACING : 0),
  );

  function send() {
    if (!canSend) return;
    if (sendLocked) {
      // Enter in the field takes no click: show the button's own reason.
      const btn = document.querySelector<HTMLElement>('[aria-label="Send request"]');
      if (btn) { showLockTip(btn, sendLocked); hideLockTip(btn, TOUCH_HINT_MS); }
      return;
    }
    onAdd?.(searchName.trim());
    searchName = "";
  }

  async function paint(res: number) {
    // In a kit window the frames are CSS lines: only the phone's are baked.
    if ($pcLayout) return;
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_button", GOLD],
      ["frame_button", 0xf5d696],
      ["frame_button", DISABLED_FILL],
      ...confirmTints(GOLD_ACTIVE),
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: WINDOW.width, h: WINDOW.height },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_button"), tint: GOLD, w: TABS.w, h: TABS.h },
        { src: F("frame_button"), tint: 0xf5d696, w: TABS.w, h: TABS.h },
        { src: F("frame_button"), tint: GOLD, w: row.fieldW, h: SEARCH.h },
        { src: F("frame_button"), tint: GOLD, w: row.buttonW, h: SEARCH.h },
        { src: F("frame_button"), tint: DISABLED_FILL, w: row.buttonW, h: SEARCH.h },
        { src: F("frame_button"), tint: GOLD, w: ROW_BUTTON.w, h: ROW_BUTTON.h },
        { src: F("frame_button"), tint: GOLD, w: CLEAR_BUTTON.w, h: CLEAR_BUTTON.h },
        { src: F("frame_slot"), tint: GOLD, w: ROW_PIC.size, h: ROW_PIC.size },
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

<!-- A row's button on the PC layout. `primary` lights its line; every button of the kit is obsidian. -->
{#snippet pcButton(x: number, y: number, w: number, h: number, text: string, label: string, onclick: () => void, tone: "plain" | "primary" | "quiet" = "plain", lock: string | null = null)}
  <Box {x} {y} {w} {h} frame="frame_button" tint={tone === "primary" ? GOLD_ACTIVE : GOLD} {label} {onclick} {lock}>
    <Label x={w / 2} y={h / 2} {text} size={16} weight="700" align="center" baseline="middle" color={tone === "quiet" ? "var(--ob-muted)" : TEXT_UNIFIED} />
  </Box>
{/snippet}

<!-- A player in a requests row: portrait, name, one line under it. -->
{#snippet pcRequester(f: { id: string; name: string; avatarUrl?: string | null }, ry: number, note: string, buttonsW: number)}
  <SocialPic {...KIT_PIC} x={0} y={ry + (P.reqRowH - P.reqPic) / 2} size={P.reqPic} src={playerAvatar(f)} />
  <div class="fr-who" style:left="{P.reqPic + 12}px" style:top="{ry}px" style:width="{P.reqRowW - P.reqPic - 12 - buttonsW - 10}px" style:height="{P.reqRowH}px">
    <b>{f.name}</b><span>{note}</span>
  </div>
{/snippet}

<Stage {panel} scrim="rgba(3, 6, 14, 0.4)" onOutside={() => onNavigate("village")} onresolution={(r) => (resolution = r)} area={$pcLayout ? PC_WINDOW_INSETS : null}>
  {#if $pcLayout}
    <PcWindow title="Friends" rect={PC_FULL_WINDOW} closeTut="screen-close" onClose={() => onNavigate("village")}>
      <!-- The friends. -->
      <div class="fr-title" style:left="{P.tool.x}px" style:top="{P.tool.y}px" style:height="{P.tool.h}px">FRIENDS · {list.length}</div>
      <TextField
        x={P.tool.x + P.tool.w - P.searchW} y={P.tool.y} w={P.searchW} h={P.tool.h} fontSize={16}
        bind:value={friendQuery} placeholder="Search friends" maxlength={24} label="Search friends"
      />
      <Box x={P.list.x} y={P.list.y} w={P.list.w} h={P.list.h} frame="frame_rect" backdrop>
        {#if listed.length === 0}
          <PcEmpty
            x={0} y={0} w={P.list.w} h={P.list.h}
            text={list.length === 0 ? "No friends yet - add someone on the right." : `No friend matches "${friendQuery.trim()}".`}
          />
        {:else}
          <ScrollList x={P.inner} y={P.inner} w={P.listRowW} h={P.list.h - P.inner * 2} label="Friends">
            <div class="fr-content" style:height="{listed.length * P.rowH}px">
              {#each listed as f, i (f.id)}
                {@const online = f.presence?.online === true}
                {@const dot = presenceDot(f.presence)}
                {@const ry = i * P.rowH}
                {@const by = ry + (P.rowH - P.btn.h) / 2}
                {#if i > 0}<div class="fr-rule fr-rule-pc" style:top="{ry}px" style:width="{P.listRowW}px"></div>{/if}
                <SocialPic {...KIT_PIC} x={8} y={ry + (P.rowH - P.pic) / 2} size={P.pic} src={playerAvatar(f)} />
                {#if dot}<span class="fr-dot" style:left="{8 + P.pic - 9}px" style:top="{ry + (P.rowH + P.pic) / 2 - 9}px" style:background={online ? ONLINE_GREEN : MUTED_TEXT}></span>{/if}
                <div class="fr-who" style:left="{8 + P.textX}px" style:top="{ry}px" style:width="{P.listRowW - P.textX - 8 - P.btn.w * 2 - P.btn.gap - 24}px" style:height="{P.rowH}px">
                  <b>{f.name}</b><span style:color={online ? ONLINE_GREEN : "var(--ob-muted)"}>{statusLine(f)}</span>
                </div>
                {@render pcButton(P.listRowW - 12 - P.btn.w * 2 - P.btn.gap, by, P.btn.w, P.btn.h, "MESSAGE", `Message ${f.name}`, () => onMessage?.(f.id, f.name))}
                {@render pcButton(P.listRowW - 12 - P.btn.w, by, P.btn.w, P.btn.h, "REMOVE", `Remove ${f.name}`, () => (pending = { body: ASK.removeFriend(f.name), yes: () => onRemove?.(f.id) }))}
              {/each}
            </div>
          </ScrollList>
        {/if}
      </Box>

      <!-- Add a friend. -->
      <PcPanel x={P.add.x} y={P.add.y} w={P.add.w} h={P.add.h} title="Add a friend">
        <TextField
          x={P.pad} y={P.field.y} w={P.reqRowW - P.field.sendW - P.field.gap} h={P.field.h} fontSize={16}
          bind:value={searchName} placeholder="Player name (e.g. Borin)"
          label="Find a player by name" onEnter={send}
        />
        <Box
          x={P.add.w - P.pad - P.field.sendW} y={P.field.y} w={P.field.sendW} h={P.field.h} frame="frame_button"
          tint={canSend ? GOLD_ACTIVE : DISABLED_FILL} label="Send request"
          onclick={canSend ? send : null} lock={sendLocked}
        >
          <Label
            x={P.field.sendW / 2} y={P.field.h / 2} text="SEND REQUEST" size={16} weight="700"
            color={canSend ? TEXT_UNIFIED : "var(--ob-muted)"} align="center" baseline="middle"
          />
        </Box>
      </PcPanel>

      <!-- The inbox, and the requests this player sent under it. -->
      <PcPanel x={P.requests.x} y={P.requests.y} w={P.requests.w} h={P.requests.h} title="Requests">
        <!-- something waits for an answer: the alert badge beside the title, never the count (the developer, 2026-11-09) -->
        {#if incoming.length > 0}
          <AlertBadge class="fr-alert" size={16} label="A friend request is waiting" style="position: absolute; left: calc(50% + 62px); top: 15px;" />
        {/if}
        {#if cap > 0}
          <!-- How full the inbox is: it refuses new requests once it fills up. -->
          <Label
            x={P.pad} y={P.head / 2} text="INBOX {incoming.length}/{cap}" size={16} weight="600" baseline="middle"
            color={incoming.length >= cap ? DANGER_TEXT : "var(--ob-muted)"}
          />
        {/if}
        {#if incoming.length > 0 && onClearRequests}
          {@render pcButton(P.requests.w - 8 - P.clear.w, (P.head - P.clear.h) / 2, P.clear.w, P.clear.h, "DECLINE ALL", "Decline all",
            () => (pending = { body: ASK.declineAllFriends(incoming.length), yes: () => onClearRequests?.() }), "quiet")}
        {/if}
        {#if incoming.length === 0 && outgoing.length === 0}
          <PcEmpty x={0} y={P.head} w={P.requests.w} h={P.requests.h - P.head} text="No friend requests right now." />
        {:else}
          <ScrollList x={P.pad} y={P.head + 4} w={P.reqRowW} h={P.requests.h - P.head - 4 - P.inner} label="Friend requests">
            <div class="fr-content" style:height="{pcRequestsHeight(incoming.length, outgoing.length)}px">
              {#each incoming as f, i (f.id)}
                {@const ry = i * P.reqRowH}
                {@const by = ry + (P.reqRowH - P.reqBtn.h) / 2}
                {#if i > 0}<div class="fr-rule fr-rule-pc" style:top="{ry}px" style:width="{P.reqRowW}px"></div>{/if}
                {@render pcRequester(f, ry, `Lv ${f.level} · asked ${waitedLabel(f.waitingMs ?? 0)}`, P.reqBtn.w * 2 + P.reqBtn.gap)}
                {@render pcButton(P.reqRowW - P.reqBtn.w * 2 - P.reqBtn.gap, by, P.reqBtn.w, P.reqBtn.h, "ACCEPT", `Accept ${f.name}`,
                  () => (pending = { body: ASK.acceptFriend(f.name), yes: () => onAccept?.(f.id) }), "primary", acceptLocked)}
                {@render pcButton(P.reqRowW - P.reqBtn.w, by, P.reqBtn.w, P.reqBtn.h, "DECLINE", `Decline ${f.name}`,
                  () => (pending = { body: ASK.declineFriend(f.name), yes: () => onDecline?.(f.id) }), "quiet")}
              {/each}
              {#if outgoing.length > 0}
                {@const sentTop = incoming.length * P.reqRowH}
                <div class="fr-sent" style:top="{sentTop}px" style:height="{P.sentH}px">SENT</div>
                {#each outgoing as f, i (f.id)}
                  {@const ry = sentTop + P.sentH + i * P.reqRowH}
                  {#if i > 0}<div class="fr-rule fr-rule-pc" style:top="{ry}px" style:width="{P.reqRowW}px"></div>{/if}
                  {@render pcRequester(f, ry, `Lv ${f.level} · waiting since ${waitedLabel(f.waitingMs ?? 0)}`, P.reqBtn.w)}
                  {@render pcButton(P.reqRowW - P.reqBtn.w, ry + (P.reqRowH - P.reqBtn.h) / 2, P.reqBtn.w, P.reqBtn.h, "CANCEL", `Cancel request to ${f.name}`,
                    () => (pending = { body: ASK.cancelFriendRequest(f.name), yes: () => onCancel?.(f.id) }), "quiet")}
                {/each}
              {/if}
            </div>
          </ScrollList>
        {/if}
      </PcPanel>
      <!-- The kit's Confirm is a see-through panel: under it the window is veiled, or its rows read through the words. -->
      {#if pending}<div class="pc-confirm-veil"></div>{/if}
    </PcWindow>
  {:else}
  <Modal width={WINDOW.width} height={WINDOW.height} title="FRIENDS" onClose={() => onNavigate("village")}>
    <TabRow
      x={TABS.x} y={TABS.y} tabW={TABS.w} tabH={TABS.h}
      tabs={[
        { key: "friends", label: `FRIENDS · ${list.length}` },
        { key: "requests", label: "REQUESTS", badge: incoming.length },
      ]}
      activeKey={activeTab}
      onSelect={(k) => (activeTab = k as "friends" | "requests")}
    />

    {#if activeTab === "friends"}
      <TextField
        x={row.fieldX} y={SEARCH.y} w={row.fieldW} h={SEARCH.h}
        bind:value={searchName} placeholder="Player name (e.g. Borin)"
        label="Find a player by name" onEnter={send}
      />
      <Box
        x={row.buttonX} y={SEARCH.y} w={row.buttonW} h={SEARCH.h} frame="frame_button"
        tint={canSend ? GOLD : DISABLED_FILL} label="Send request"
        onclick={canSend ? send : null} lock={sendLocked}
      >
        <Label
          x={row.buttonW / 2} y={SEARCH.h / 2} text="SEND REQUEST" size={14} weight="700"
          spacing={1} color={canSend ? TEXT_PRIMARY : MUTED_TEXT} align="center" baseline="middle"
        />
      </Box>

      {#if list.length === 0}
        <Label
          x={WINDOW.width / 2} y={FRIENDS_LIST.y + FRIENDS_LIST.h / 2}
          text="No friends yet — add someone above." size={16} color={TEXT_SECONDARY}
          align="center" baseline="middle"
        />
      {:else}
        <ScrollList x={FRIENDS_LIST.x} y={FRIENDS_LIST.y} w={FRIENDS_LIST.w} h={FRIENDS_LIST.h} label="Friends">
          <!-- Rows are placed the way the scene placed them, on a block as tall
               as the list really is; the container scrolls it. That keeps every
               coordinate and lets a row's button be the kit's own frame. -->
          <div class="fr-content" style:height="{list.length * ROW_SPACING}px">
            {#each list as f, i (f.id)}
              {@const online = f.presence?.online === true}
              {@const dot = presenceDot(f.presence)}
              {@const ry = i * ROW_SPACING}
              {#if i > 0}
                <div class="fr-rule" style:top="{ry}px" style:width="{FRIENDS_LIST.w}px" style:background={ROW_DIVIDER}></div>
              {/if}
              <SocialPic {...PIC} x={0} y={picY(ry)} size={ROW_PIC.size} src={playerAvatar(f)} />
              <!-- Presence, as a badge on the portrait's corner. -->
              {#if dot}<span class="fr-dot" style:left="{ROW_PIC.size - 13}px" style:top="{picY(ry) + ROW_PIC.size - 13}px" style:background={online ? ONLINE_GREEN : MUTED_TEXT}></span>{/if}
              <Label x={ROW_TEXT_X} y={ry + ROW_SPACING / 2 - 12} text={f.name} size={16} weight="700" color={TEXT_PRIMARY} />
              <Label
                x={ROW_TEXT_X} y={ry + ROW_SPACING / 2 + 8}
                text={statusLine(f)} size={14}
                color={online ? ONLINE_GREEN : TEXT_SECONDARY}
              />
              <!-- No "Are you sure?": opening a conversation changes nothing. -->
              <Box
                x={FRIENDS_LIST.w - ROW_BUTTON.w * 2 - ROW_BUTTON.gap} y={ry + (ROW_SPACING - ROW_BUTTON.h) / 2}
                w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
                label="Message {f.name}" onclick={() => onMessage?.(f.id, f.name)}
              >
                <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="MESSAGE" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
              </Box>
              <Box
                x={FRIENDS_LIST.w - ROW_BUTTON.w} y={ry + (ROW_SPACING - ROW_BUTTON.h) / 2}
                w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
                label="Remove {f.name}" onclick={() => (pending = { body: ASK.removeFriend(f.name), yes: () => onRemove?.(f.id) })}
              >
                <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="REMOVE" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
              </Box>
            {/each}
          </div>
        </ScrollList>
      {/if}
    {:else}
      <!-- How full the inbox is. It refuses new requests once it fills up, so
           this number is what tells a player why people cannot add them. -->
      {#if cap > 0}
        <Label
          x={GUTTER} y={REQUESTS_HEADER_Y} text="INBOX {incoming.length}/{cap}"
          size={13} weight="700" spacing={1} baseline="middle"
          color={incoming.length >= cap ? DANGER_TEXT : TEXT_SECONDARY}
        />
      {/if}
      {#if incoming.length > 0 && onClearRequests}
        <!-- Clearing fifty one at a time is not something anyone does, which is
             what made the cap a wall. -->
        <Box
          x={WINDOW.width - GUTTER - CLEAR_BUTTON.w} y={REQUESTS_HEADER_Y - CLEAR_BUTTON.h / 2}
          w={CLEAR_BUTTON.w} h={CLEAR_BUTTON.h} frame="frame_button" tint={GOLD}
          label="Decline all" onclick={() => (pending = { body: ASK.declineAllFriends(incoming.length), yes: () => onClearRequests?.() })}
        >
          <Label
            x={CLEAR_BUTTON.w / 2} y={CLEAR_BUTTON.h / 2} text="DECLINE ALL"
            size={12} weight="700" spacing={1} color={MUTED_TEXT} align="center" baseline="middle"
          />
        </Box>
      {/if}

      {#if incoming.length === 0 && outgoing.length === 0}
        <Label
          x={WINDOW.width / 2} y={REQUESTS_LIST.y + REQUESTS_LIST.h / 2}
          text="No friend requests right now." size={16} color={TEXT_SECONDARY}
          align="center" baseline="middle"
        />
      {:else}
        <ScrollList x={REQUESTS_LIST.x} y={REQUESTS_LIST.y} w={REQUESTS_LIST.w} h={REQUESTS_LIST.h} label="Friend requests">
          <div class="fr-content" style:height="{requestsHeight}px">
            {#each incoming as f, i (f.id)}
              {@const ry = i * ROW_SPACING}
              {#if i > 0}
                <div class="fr-rule" style:top="{ry}px" style:width="{REQUESTS_LIST.w}px" style:background={ROW_DIVIDER}></div>
              {/if}
              <SocialPic {...PIC} x={0} y={picY(ry)} size={ROW_PIC.size} src={playerAvatar(f)} />
              <Label x={ROW_TEXT_X} y={ry + ROW_SPACING / 2 - 12} text={f.name} size={16} weight="700" color={TEXT_PRIMARY} />
              <Label x={ROW_TEXT_X} y={ry + ROW_SPACING / 2 + 8} text="Lv {f.level} · asked {waitedLabel(f.waitingMs ?? 0)}" size={14} color={TEXT_SECONDARY} />
              <Box
                x={REQUESTS_LIST.w - ROW_BUTTON.w * 2 - ROW_BUTTON.gap} y={ry + (ROW_SPACING - ROW_BUTTON.h) / 2}
                w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
                label="Accept {f.name}" lock={acceptLocked} onclick={() => (pending = { body: ASK.acceptFriend(f.name), yes: () => onAccept?.(f.id) })}
              >
                <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="ACCEPT" size={13} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
              </Box>
              <Box
                x={REQUESTS_LIST.w - ROW_BUTTON.w} y={ry + (ROW_SPACING - ROW_BUTTON.h) / 2}
                w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
                label="Decline {f.name}" onclick={() => (pending = { body: ASK.declineFriend(f.name), yes: () => onDecline?.(f.id) })}
              >
                <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="DECLINE" size={13} weight="700" spacing={1} color={MUTED_TEXT} align="center" baseline="middle" />
              </Box>
            {/each}

            <!-- The requests this player SENT. They were on no screen at all
                 before, so a sender could not see one going stale — and could
                 not take it back either. -->
            {#if outgoing.length > 0}
              {@const sentTop = incoming.length * ROW_SPACING + (incoming.length ? 18 : 0)}
              <Label x={0} y={sentTop} text="SENT" size={14} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
              {#each outgoing as f, i (f.id)}
                {@const ry = sentTop + 26 + i * ROW_SPACING}
                <SocialPic {...PIC} x={0} y={picY(ry)} size={ROW_PIC.size} src={playerAvatar(f)} />
                <Label x={ROW_TEXT_X} y={ry + ROW_SPACING / 2 - 12} text={f.name} size={16} weight="700" color={TEXT_PRIMARY} />
                <Label x={ROW_TEXT_X} y={ry + ROW_SPACING / 2 + 8} text="Lv {f.level} · waiting since {waitedLabel(f.waitingMs ?? 0)}" size={14} color={TEXT_SECONDARY} />
                <Box
                  x={REQUESTS_LIST.w - ROW_BUTTON.w} y={ry + (ROW_SPACING - ROW_BUTTON.h) / 2}
                  w={ROW_BUTTON.w} h={ROW_BUTTON.h} frame="frame_button" tint={GOLD}
                  label="Cancel request to {f.name}" onclick={() => (pending = { body: ASK.cancelFriendRequest(f.name), yes: () => onCancel?.(f.id) })}
                >
                  <Label x={ROW_BUTTON.w / 2} y={ROW_BUTTON.h / 2} text="CANCEL" size={13} weight="700" spacing={1} color={MUTED_TEXT} align="center" baseline="middle" />
                </Box>
              {/each}
            {/if}
          </div>
        </ScrollList>
      {/if}
    {/if}
  </Modal>
  {/if}
</Stage>

{#if pending}
  <Confirm
    kit={$pcLayout} title={CONFIRM_TITLE} body={pending.body} confirmLabel={CONFIRM_YES} cancelLabel={CONFIRM_NO}
    onConfirm={() => { const p = pending; pending = null; p?.yes(); }}
    onCancel={() => (pending = null)}
    area={$pcLayout ? PC_WINDOW_INSETS : null}
  />
{/if}

<style>
  /* The block the list scrolls: rows sit on it at the coordinates the scene
     used, so nothing about their spacing had to be re-derived. */
  .fr-content { position: relative; }
  .fr-rule { position: absolute; left: 0; height: 1px; pointer-events: none; }
  .fr-dot { position: absolute; width: 12px; height: 12px; border-radius: 50%; pointer-events: none;
    box-shadow: 0 0 0 2px var(--ob-deep); }
  .pc-confirm-veil { position: absolute; inset: 0; z-index: 4; background: rgba(3, 6, 14, 0.86); pointer-events: none; }
  .fr-rule-pc { background: var(--ob-line); }
  .fr-title { position: absolute; display: flex; align-items: center; white-space: nowrap; font: 700 20px Cinzel, Georgia, serif; letter-spacing: 1px; color: var(--ob-head); pointer-events: none; will-change: opacity; }
  .fr-who { position: absolute; display: flex; flex-direction: column; justify-content: center; gap: 3px; min-width: 0; pointer-events: none; will-change: opacity; }
  .fr-who b { font: 700 18px/1.2 Manrope, sans-serif; color: var(--ob-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fr-who span { font: 600 16px/1.2 Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fr-sent { position: absolute; left: 6px; display: flex; align-items: center; font: 700 16px Cinzel, Georgia, serif; letter-spacing: 1px; color: var(--ob-head); pointer-events: none; }
</style>
