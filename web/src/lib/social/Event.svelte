<script lang="ts">
  /**
   * The EVENT window, in DOM: the launch event, the Champion's Trial
   * (src/game/trial.ts). It replaced the placeholder "Arena Clash", which had
   * no server behind it.
   *
   * Left: what the event is and its countdown, your standing (points, rank,
   * won-lost, streak), FIND OPPONENT (the event's own queue; CANCEL while it
   * searches) and the Agent's three levels, then one line for whatever needs
   * saying - why nothing can start, the search, the final result, today's
   * rewarded matches. Right: the event's ladder with your row under it, or
   * what the end pays and how points are made. Everything is the server's
   * view (`loadTrial`, GET /api/trial), fetched on open and every 10 s; the
   * countdown runs from the server's clock between fetches.
   *
   * Every way into a match asks the Arena's gate first (arenaGate.ts
   * isArenaOpen, `pvpOpen`), as JOIN PVP EVENT did: shut, the buttons press
   * nothing and say why.
   *
   * "Redeem a code" is real and stays one small row under it: `onRedeem(code)`,
   * which App.svelte wires to `api.redeemCode()` (POST /api/redeem).
   */
  import { onMount } from "svelte";
  import {
    GOLD, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY,
  } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TextField from "../ui/TextField.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import PcTabs from "../ui/PcTabs.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import SocialPic from "./SocialPic.svelte";
  import { playerAvatar } from "./socialArt";
  import type { AgentDifficulty, TrialView } from "../api";
  import {
    WINDOW, EVENT_SECTION, REDEEM_SECTION, PAD, EVENT_BODY, REDEEM_BODY, LEFT, RIGHT, LADDER,
    redeemRow, statBox, findButtons, agentButton, tabButton, formatWait,
    EVENT_PC, statBoxPc, findRowPc, agentButtonPc, redeemRowPc,
  } from "./eventLayout";
  import {
    EVENT_DESCRIPTION, countdownText, blockedReason, noteText, myStats, statCaption, pinnedRow, agentChoices, ladderRows, prizeLines, pointsRules,
  } from "./trialEvent";
  import { canSubmit, afterRedeem } from "./eventRedeem";

  let {
    onNavigate = () => {},
    onRedeem = async () => ({ ok: false, message: "Redeeming codes isn't available right now." }),
    loadTrial = async () => { throw new Error("no event"); },
    pvpOpen = true,
    myId = null,
    queue = null,
    error = "",
    agentAfterMs = 30_000,
    onFindOpponent = () => {},
    onCancelSearch = () => {},
    onChallengeAgent = () => {},
  }: {
    onNavigate?: (target: "village") => void;
    /** Real POST /api/redeem round-trip, wired by App.svelte. */
    onRedeem?: (code: string) => Promise<{ ok: boolean; message: string }>;
    /** GET /api/trial: the event, its ladder and your standing. */
    loadTrial?: () => Promise<TrialView>;
    /** The Arena is open (arenaGate.ts isArenaOpen). Shut, nothing here starts a match. */
    pvpOpen?: boolean;
    /** Your account id: your own ladder row is lit. */
    myId?: string | null;
    /** The live queue while it searches, and when that poll arrived (performance.now()); null otherwise. */
    queue?: { status: "idle" | "queued" | "matched"; mode?: "ranked" | "trial"; waitedMs?: number; at: number } | null;
    /** The last thing a press here was refused for. */
    error?: string;
    /** How long a search waits before the Agent steps in (config.trial.queueAgentAfterMs). */
    agentAfterMs?: number;
    onFindOpponent?: () => void;
    onCancelSearch?: () => void;
    onChallengeAgent?: (difficulty: AgentDifficulty) => void;
  } = $props();

  /** The developer's own palette for this batch. */
  const MUTED_TEXT = "#5c6a80";
  const ACTIVE_GOLD = 0xf5d696;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const MINE_TEXT = "#ffe9a8";
  /** A button nobody can press yet — the same dark tint the kit uses elsewhere. */
  const DISABLED_FILL = 0x2a3550;
  const HOME_SIZE = 52;
  const TABS = [{ id: "ladder", text: "LADDER", label: "Show the ladder" }, { id: "prizes", text: "PRIZES", label: "Show the prizes" }] as const;

  let view = $state<TrialView | null>(null);
  /** performance.now() when `view` arrived: the countdown runs on from the server's clock. */
  let viewAt = $state(0);
  let loadError = $state("");
  let tab = $state<"ladder" | "prizes">("ladder");
  let tick = $state(performance.now());

  let code = $state("");
  let message = $state<string | null>(null);
  let busy = $state(false);
  let resolution = $state(1);

  const canRedeem = $derived(canSubmit(code, busy));
  const panel = $derived($pcLayout ? PC_FULL_WINDOW : modalRect(WINDOW.width, WINDOW.height));
  const row = redeemRow();
  const btn = findButtons();
  /** On the kit's line: the portrait a hair inside it, square. */
  const PIC = { tint: GOLD, inset: 3, radius: 0 };
  const pcFind = $derived(findRowPc(searching));
  /** With no event running the redeem row is as wide as the panel over it. */
  const redeemW = $derived(view?.phase === "none" ? EVENT_PC.none.w : EVENT_PC.redeem.w);
  const pcRedeem = $derived(redeemRowPc(!!message, redeemW));
  const pinned = $derived(pinnedRow(view, myId));
  const live = $derived(view?.phase === "running");

  const serverNow = $derived(view ? view.serverNow + (tick - viewAt) : 0);
  const searching = $derived(queue?.status === "queued" && queue.mode === "trial");
  const blocked = $derived(blockedReason(view, pvpOpen));
  const canPlay = $derived(!blocked && !searching);
  const note = $derived(noteText(view, { error: error || loadError, searching, blocked, agentAfterS: Math.round(agentAfterMs / 1000) }));
  const stats = $derived(myStats(view));
  const agents = $derived(agentChoices(view));
  const ladder = $derived(ladderRows(view, myId));
  const prizes = $derived(prizeLines(view));
  const rules = $derived(pointsRules(view));
  const waited = $derived(searching ? (queue?.waitedMs ?? 0) + (tick - (queue?.at ?? tick)) : 0);

  async function refresh() {
    try {
      const v = await loadTrial();
      view = v;
      viewAt = performance.now();
      loadError = "";
    } catch {
      loadError = "The event could not be loaded - try again in a moment.";
    }
  }

  onMount(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), 10_000);
    const clock = setInterval(() => (tick = performance.now()), 1000);
    return () => { clearInterval(poll); clearInterval(clock); };
  });

  async function redeem() {
    if (!canSubmit(code, busy)) return;
    const trimmed = code.trim();
    busy = true;
    message = null;
    let result: { ok: boolean; message: string };
    try {
      result = await onRedeem(trimmed);
    } catch {
      result = { ok: false, message: "Redeeming codes isn't available right now." };
    }
    ({ code, message, busy } = afterRedeem({ code, message, busy }, result));
  }

  async function paint(res: number) {
    // The PC window's frames are the kit's CSS lines: nothing to bake.
    if ($pcLayout) return;
    const F = frameSrc;
    const b = (w: number, h: number, tint: number) => ({ src: F("frame_button"), tint, w, h });
    const s = (w: number, h: number) => ({ src: F("frame_slot"), tint: GOLD, w, h });
    const st = statBox(0);
    const ag = agentButton(0);
    const tb = tabButton(0);
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_button", GOLD],
      ["frame_button", ACTIVE_GOLD],
      ["frame_button", DISABLED_FILL],
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: WINDOW.width, h: WINDOW.height },
        s(HOME_SIZE, HOME_SIZE),
        s(EVENT_SECTION.w, EVENT_SECTION.h),
        s(REDEEM_SECTION.w, REDEEM_SECTION.h),
        s(st.w, st.h),
        ...[ACTIVE_GOLD, DISABLED_FILL].flatMap((t) => [
          b(btn.find.w, btn.find.h, t), b(btn.cancel.w, btn.cancel.h, t), b(ag.w, ag.h, t), b(tb.w, tb.h, t),
        ]),
        b(tb.w, tb.h, GOLD),
        b(row.fieldW, row.h, GOLD),
        b(row.buttonW, row.h, GOLD),
        b(row.buttonW, row.h, DISABLED_FILL),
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
  {#if $pcLayout}
    {@const P = EVENT_PC}
    {@const B = P.playBody}
    {@const R = P.redeem}
    <PcWindow title="Event" rect={PC_FULL_WINDOW} onClose={() => onNavigate("village")}>
      {#if view && view.phase === "none"}
        <PcPanel x={P.none.x} y={P.none.y} w={P.none.w} h={P.none.h}>
          <PcEmpty x={0} y={0} w={P.none.w} h={P.none.h} text="No event running right now - check back soon." />
        </PcPanel>
      {:else}
        <!-- The event: what it is and how long it has left. -->
        <Box x={P.banner.x} y={P.banner.y} w={P.banner.w} h={P.banner.h} frame="frame_slot" tint={GOLD}>
          <div class="evp-art" aria-hidden="true"></div>
          <img class="evp-icon" src="/hud/event.png" alt="" style:left="{P.banner.iconX}px" style:top="{(P.banner.h - P.banner.iconSize) / 2}px" style:width="{P.banner.iconSize}px" style:height="{P.banner.iconSize}px" />
          <Label x={P.banner.textX} y={P.banner.kindY} text="PVP EVENT" size={16} family="cinzel" weight="700" spacing={2} color="var(--ob-head)" />
          <div class="evp-time">
            {#if live}<span class="evp-live">LIVE</span>{/if}
            {#if view}<span>{countdownText(view, serverNow)}</span>{/if}
          </div>
          <Label x={P.banner.textX} y={P.banner.nameY} text={view?.name ?? "Champion's Trial"} size={38} family="cinzel" weight="700" color="var(--ob-title)" />
          <div class="evp-desc" style:left="{P.banner.textX}px" style:top="{P.banner.descY}px" style:width="{P.banner.descW}px">{EVENT_DESCRIPTION}</div>
        </Box>

        <!-- Your four numbers. -->
        {#each stats as s, i (s.label)}
          {@const r = statBoxPc(i)}
          <Box x={r.x} y={r.y} w={r.w} h={r.h} frame="frame_slot" tint={GOLD}>
            <div class="evp-stat"><b>{s.value}</b><span>{statCaption(s.label)}</span></div>
          </Box>
        {/each}

        <!-- The two ways to play. -->
        <PcPanel x={P.play.x} y={P.play.y} w={P.play.w} h={P.play.h} title="Play">
          <Box
            x={pcFind.find.x} y={pcFind.find.y} w={pcFind.find.w} h={pcFind.find.h} frame="frame_button"
            tint={canPlay ? ACTIVE_GOLD : DISABLED_FILL}
            label={!pvpOpen ? blocked : searching ? "Searching for an opponent" : "Find opponent"}
            onclick={canPlay ? () => onFindOpponent() : null}
          >
            <Label
              x={pcFind.find.w / 2} y={pcFind.find.h / 2} text={searching ? `SEARCHING ${formatWait(waited)}` : "FIND OPPONENT"}
              size={20} family="cinzel" weight="700" spacing={2} color={canPlay ? "var(--obsidian-ink)" : "var(--ob-muted)"} align="center" baseline="middle"
            />
          </Box>
          {#if searching}
            <Box
              x={pcFind.cancel.x} y={pcFind.cancel.y} w={pcFind.cancel.w} h={pcFind.cancel.h} frame="frame_button" tint={ACTIVE_GOLD}
              label="Cancel the search" onclick={() => onCancelSearch()}
            >
              <Label x={pcFind.cancel.w / 2} y={pcFind.cancel.h / 2} text="CANCEL" size={17} family="cinzel" weight="700" spacing={1} color="var(--obsidian-ink)" align="center" baseline="middle" />
            </Box>
          {/if}
          <div class="evp-line" style:top="{B.sepY}px"></div>
          <Label x={P.play.w / 2} y={B.agentLabelY} text="CHALLENGE THE AGENT" size={16} family="cinzel" weight="700" spacing={2} color="var(--ob-head)" align="center" baseline="middle" />
          {#each agents as a, i (a.difficulty)}
            {@const r = agentButtonPc(i)}
            <Box
              x={r.x} y={r.y} w={r.w} h={r.h} frame="frame_button" tint={canPlay ? GOLD : DISABLED_FILL}
              label={!pvpOpen ? blocked : `Challenge the Agent: ${a.difficulty}${a.name ? `, ${a.name}` : ""}`}
              onclick={canPlay ? () => onChallengeAgent(a.difficulty) : null}
            >
              <Label x={r.w / 2} y={24} text={a.label} size={16} family="cinzel" weight="700" spacing={1} color={canPlay ? "var(--obsidian-ink)" : "var(--ob-muted)"} align="center" baseline="middle" />
              <Label x={r.w / 2} y={47} text={a.points} size={16} weight="600" color="var(--ob-muted)" align="center" baseline="middle" />
            </Box>
          {/each}
          {#if note}
            <div class="evp-note" style:left="{(P.play.w - B.noteW) / 2}px" style:top="{B.noteY}px" style:width="{B.noteW}px" style:color={error ? "#e8a33b" : "var(--ob-muted)"}>{note}</div>
          {/if}
        </PcPanel>

        <!-- The ladder or the prizes, and your own row whichever is open. -->
        <div class="evp-tabs" style:left="{P.tabs.x}px" style:top="{P.tabs.y}px">
          <PcTabs tabs={TABS.map((t) => ({ key: t.id, label: t.text }))} active={tab} onSelect={(k) => (tab = k as typeof tab)} />
        </div>
        <Box x={P.list.x} y={P.list.y} w={P.list.w} h={P.list.h} frame="frame_slot" tint={GOLD}>
          {#if tab === "ladder" && ladder.rows.length === 0}
            <PcEmpty x={0} y={0} w={P.list.w} h={P.list.h} text="Nobody has scored yet - be the first." />
          {/if}
        </Box>
        <ScrollList
          x={P.list.x + P.list.pad} y={P.list.y + P.list.pad} w={P.list.w - P.list.pad * 2} h={P.list.h - P.list.pad * 2}
          label={tab === "ladder" ? "The event's ladder" : "What the event pays"}
        >
          {#if tab === "ladder"}
            {#each ladder.rows as r (r.id)}
              <div class="evp-row" class:mine={r.mine} style:height="{P.rowH}px">
                <span class="evp-rank">{r.rank}</span>
                <div class="evp-pic" style:width="{P.avatar}px" style:height="{P.avatar}px">
                  <SocialPic {...PIC} x={0} y={0} size={P.avatar} src={playerAvatar({ id: r.id })} />
                </div>
                <span class="evp-name">{r.name}</span>
                <b class="evp-pts">{Number(r.points).toLocaleString("en-US")}</b><span class="evp-unit">pts</span>
              </div>
            {/each}
          {:else}
            {#each prizes as p (p.ranks)}
              <div class="evp-prize">
                <span class="evp-rank wide">{p.ranks}</span>
                <span class="evp-prize-text">{p.prize}</span>
              </div>
            {/each}
            {#each rules as line (line)}
              <div class="evp-rule">{line}</div>
            {/each}
          {/if}
        </ScrollList>
        <Box x={P.mine.x} y={P.mine.y} w={P.mine.w} h={P.mine.h} frame="frame_slot" tint={GOLD}>
          <div class="evp-mine-fill"></div>
          <div class="evp-row pinned" data-pinned style:height="{P.mine.h}px">
            <span class="evp-rank">{pinned.rank}</span>
            <div class="evp-pic" style:width="{P.avatar}px" style:height="{P.avatar}px">
              <SocialPic {...PIC} x={0} y={0} size={P.avatar} src={playerAvatar({ id: myId ?? "you" })} />
            </div>
            <span class="evp-name">{pinned.name}</span>
            {#if pinned.points === null}
              <span class="evp-unit">Not ranked yet</span>
            {:else}
              <b class="evp-pts">{pinned.points}</b><span class="evp-unit">pts</span>
            {/if}
          </div>
        </Box>
      {/if}

      <!-- REDEEM A CODE: the same real row, under the event. -->
      <Box x={R.x} y={R.y} w={redeemW} h={R.h} frame="frame_slot" tint={GOLD}>
        <Label x={R.labelX} y={R.h / 2} text="REDEEM A CODE" size={16} family="cinzel" weight="700" color="var(--ob-head)" spacing={1} baseline="middle" />
        <TextField
          x={R.fieldX} y={R.fieldY} w={pcRedeem.fieldW} h={R.fieldH}
          bind:value={code} placeholder="ENTER CODE" maxlength={24} uppercase fontSize={16}
          label="Redeem code" onEnter={redeem}
        />
        {#if message}
          <div class="evp-msg" style:left="{pcRedeem.messageX}px" style:width="{R.messageW}px">{message}</div>
        {/if}
        <Box
          x={pcRedeem.buttonX} y={R.fieldY} w={R.buttonW} h={R.fieldH} frame="frame_button"
          tint={canRedeem ? GOLD : DISABLED_FILL} label="Redeem" onclick={canRedeem ? redeem : null}
        >
          <Label
            x={R.buttonW / 2} y={R.fieldH / 2} text={busy ? "…" : "REDEEM"} size={16} family="cinzel" weight="700" spacing={1}
            color={canRedeem ? "var(--obsidian-ink)" : "var(--ob-muted)"} align="center" baseline="middle"
          />
        </Box>
      </Box>
    </PcWindow>
  {:else}
  <Modal width={WINDOW.width} height={WINDOW.height} title="EVENT" onClose={() => onNavigate("village")}>
    <Box x={EVENT_SECTION.x} y={EVENT_SECTION.y} w={EVENT_SECTION.w} h={EVENT_SECTION.h} frame="frame_slot" tint={GOLD}>
      {#if view && view.phase === "none"}
        <Label
          x={EVENT_SECTION.w / 2} y={EVENT_SECTION.h / 2}
          text="No event running right now - check back soon."
          size={16} color={TEXT_SECONDARY} align="center" baseline="middle"
        />
      {:else}
        <!-- LEFT: the event, your standing, the two ways to play -->
        <Label x={LEFT.x} y={EVENT_BODY.kindY} text="PVP EVENT" size={13} weight="700" spacing={2} color={ACTIVE_GOLD_TEXT} />
        {#if view}
          <Label x={LEFT.x + LEFT.w} y={EVENT_BODY.kindY} text={countdownText(view, serverNow)} size={14} weight="700" color={GOLD_HEX} align="right" />
        {/if}
        <Label x={LEFT.x} y={EVENT_BODY.nameY} text={view?.name ?? "Champion's Trial"} size={30} family="cinzel" weight="700" color={TEXT_PRIMARY} />
        <div class="ev-desc" style:left="{LEFT.x}px" style:top="{EVENT_BODY.descY}px" style:width="{EVENT_BODY.descW}px" style:color={TEXT_SECONDARY}>
          {EVENT_DESCRIPTION}
        </div>

        {#each stats as s, i (s.label)}
          {@const r = statBox(i)}
          <Box x={r.x} y={r.y} w={r.w} h={r.h} frame="frame_slot" tint={GOLD}>
            <Label x={r.w / 2} y={18} text={s.label} size={11} weight="700" spacing={1} color={TEXT_SECONDARY} align="center" baseline="middle" />
            <Label x={r.w / 2} y={39} text={s.value} size={20} family="cinzel" weight="700" color={TEXT_PRIMARY} align="center" baseline="middle" />
          </Box>
        {/each}

        <!-- FIND OPPONENT: the event's queue; CANCEL beside it while it searches -->
        <Box
          x={btn.find.x} y={btn.find.y} w={btn.find.w} h={btn.find.h} frame="frame_button"
          tint={canPlay ? ACTIVE_GOLD : DISABLED_FILL}
          label={!pvpOpen ? blocked : searching ? "Searching for an opponent" : "Find opponent"}
          onclick={canPlay ? () => onFindOpponent() : null}
        >
          <Label
            x={btn.find.w / 2} y={btn.find.h / 2} text={searching ? `SEARCHING ${formatWait(waited)}` : "FIND OPPONENT"}
            size={17} family="cinzel" weight="700" spacing={1} color={canPlay ? ACTIVE_GOLD_TEXT : MUTED_TEXT} align="center" baseline="middle"
          />
        </Box>
        {#if searching}
          <Box
            x={btn.cancel.x} y={btn.cancel.y} w={btn.cancel.w} h={btn.cancel.h} frame="frame_button" tint={ACTIVE_GOLD}
            label="Cancel the search" onclick={() => onCancelSearch()}
          >
            <Label x={btn.cancel.w / 2} y={btn.cancel.h / 2} text="CANCEL" size={16} family="cinzel" weight="700" spacing={1} color={ACTIVE_GOLD_TEXT} align="center" baseline="middle" />
          </Box>
        {/if}

        <!-- the Agent: three levels, a match at once -->
        <Label x={LEFT.x} y={EVENT_BODY.agentLabelY} text="CHALLENGE THE AGENT" size={14} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
        {#each agents as a, i (a.difficulty)}
          {@const r = agentButton(i)}
          <Box
            x={r.x} y={r.y} w={r.w} h={r.h} frame="frame_button" tint={canPlay ? ACTIVE_GOLD : DISABLED_FILL}
            label={!pvpOpen ? blocked : `Challenge the Agent: ${a.difficulty}${a.name ? `, ${a.name}` : ""}`}
            onclick={canPlay ? () => onChallengeAgent(a.difficulty) : null}
          >
            <Label x={r.w / 2} y={20} text={a.label} size={15} family="cinzel" weight="700" spacing={1} color={canPlay ? ACTIVE_GOLD_TEXT : MUTED_TEXT} align="center" baseline="middle" />
            <Label x={r.w / 2} y={40} text={a.points} size={12} weight="700" color={canPlay ? TEXT_SECONDARY : MUTED_TEXT} align="center" baseline="middle" />
          </Box>
        {/each}

        {#if note}
          <div class="ev-note" style:left="{LEFT.x}px" style:top="{EVENT_BODY.noteY}px" style:width="{LEFT.w}px" style:color={error ? "#e8a33b" : TEXT_SECONDARY}>
            {note}
          </div>
        {/if}

        <!-- RIGHT: the ladder, or what the end pays -->
        {#each TABS as t, i (t.id)}
          {@const r = tabButton(i)}
          {@const on = tab === t.id}
          <Box
            x={r.x} y={r.y} w={r.w} h={r.h} frame="frame_button" tint={on ? ACTIVE_GOLD : GOLD}
            label={t.label} onclick={() => (tab = t.id)}
          >
            <Label x={r.w / 2} y={r.h / 2} text={t.text} size={15} family="cinzel" weight="700" spacing={1} color={on ? ACTIVE_GOLD_TEXT : TEXT_SECONDARY} align="center" baseline="middle" />
          </Box>
        {/each}

        <div class="ev-side" style:left="{RIGHT.x}px" style:top="{LADDER.rowsY}px" style:width="{RIGHT.w}px">
          {#if tab === "ladder"}
            {#if ladder.rows.length === 0}
              <div class="ev-empty" style:color={TEXT_SECONDARY}>Nobody has scored yet - be the first.</div>
            {/if}
            {#each ladder.rows as r (r.rank + r.name)}
              <div class="ev-row" class:mine={r.mine} style:height="{LADDER.rowH}px" style:color={r.mine ? MINE_TEXT : TEXT_PRIMARY}>
                <span class="ev-rank" style:color={r.mine ? MINE_TEXT : GOLD_HEX}>{r.rank}</span>
                <span class="ev-name">{r.name}</span>
                <span class="ev-pts">{r.points}</span>
              </div>
            {/each}
            {#if ladder.mine}
              <div class="ev-row mine sep" style:height="{LADDER.rowH}px" style:color={MINE_TEXT}>
                <span class="ev-rank">{ladder.mine.rank}</span>
                <span class="ev-name">{ladder.mine.name}</span>
                <span class="ev-pts">{ladder.mine.points}</span>
              </div>
            {/if}
          {:else}
            {#each prizes as p (p.ranks)}
              <div class="ev-prize" style:color={TEXT_PRIMARY}>
                <span class="ev-rank wide" style:color={GOLD_HEX}>{p.ranks}</span>
                <span class="ev-prize-text">{p.prize}</span>
              </div>
            {/each}
            {#each rules as line (line)}
              <div class="ev-rule" style:color={TEXT_SECONDARY}>{line}</div>
            {/each}
          {/if}
        </div>
      {/if}
    </Box>

    <!-- REDEEM A CODE — the real one, one small row -->
    <Box x={REDEEM_SECTION.x} y={REDEEM_SECTION.y} w={REDEEM_SECTION.w} h={REDEEM_SECTION.h} frame="frame_slot" tint={GOLD}>
      <Label
        x={row.labelX} y={REDEEM_SECTION.h / 2} text="REDEEM A CODE" size={14} family="cinzel"
        weight="700" color={GOLD_HEX} spacing={1} baseline="middle"
      />
      <TextField
        x={row.fieldX} y={row.y} w={row.fieldW} h={row.h}
        bind:value={code} placeholder="ENTER CODE" maxlength={24} uppercase fontSize={14}
        label="Redeem code" onEnter={redeem}
      />
      <Box
        x={row.buttonX} y={row.y} w={row.buttonW} h={row.h} frame="frame_button"
        tint={canRedeem ? GOLD : DISABLED_FILL}
        label="Redeem"
        onclick={canRedeem ? redeem : null}
      >
        <Label
          x={row.buttonW / 2} y={row.h / 2} text={busy ? "…" : "REDEEM"}
          size={14} weight="700" spacing={1}
          color={canRedeem ? TEXT_PRIMARY : MUTED_TEXT}
          align="center" baseline="middle"
        />
      </Box>
      {#if message}
        <div class="ev-msg" style:left="{row.messageX}px" style:width="{REDEEM_BODY.messageW}px" style:color={TEXT_SECONDARY}>
          {message}
        </div>
      {/if}
    </Box>
  </Modal>
  {/if}
</Stage>

<style>
  .ev-desc {
    position: absolute; font: 400 14px/1.45 Manrope, sans-serif; pointer-events: none;
  }
  .ev-note {
    position: absolute; font: 400 13px/1.35 Manrope, sans-serif; pointer-events: none;
  }
  .ev-side { position: absolute; font: 400 14px/1.3 Manrope, sans-serif; pointer-events: none; }
  .ev-row { display: flex; align-items: center; gap: 10px; padding: 0 8px; box-sizing: border-box; }
  .ev-row.mine { background: rgba(245, 214, 150, 0.12); border-radius: 4px; font-weight: 700; }
  .ev-row.sep { margin-top: 4px; }
  .ev-rank { width: 40px; font-weight: 700; flex: none; }
  .ev-rank.wide { width: 84px; }
  .ev-name { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .ev-pts { flex: none; font-weight: 700; }
  .ev-empty { padding: 8px; }
  .ev-prize { display: flex; gap: 10px; padding: 4px 8px; }
  .ev-prize-text { flex: 1; }
  .ev-rule { padding: 6px 8px 0; font-size: 13px; }
  /* The answer to a redeem, beside the button: two short lines at most. */
  .ev-msg {
    position: absolute; top: 50%; transform: translateY(-50%);
    font: 400 13px/1.3 Manrope, sans-serif; pointer-events: none;
  }

  /* ---- the PC window ---- */
  .evp-tabs { position: absolute; }
  /* The Arena's own island, faded into the panel on the left, where the words stand. */
  .evp-art {
    position: absolute; inset: 1px; pointer-events: none;
    background:
      linear-gradient(90deg, rgba(6, 12, 24, 0.97) 52%, rgba(6, 12, 24, 0.45)),
      url("/hud/tapestry/open-arena.webp") right -10px top -470px / 620px auto no-repeat;
  }
  .evp-icon { position: absolute; display: block; object-fit: contain; pointer-events: none; }
  .evp-time { position: absolute; right: 24px; top: 22px; display: flex; align-items: center; gap: 8px; font: 700 16px/22px Manrope, sans-serif; color: var(--ob-ink); white-space: nowrap; pointer-events: none; }
  .evp-live { padding: 0 7px; border-radius: 3px; background: #c9302c; color: #fff; font: 800 16px/22px Manrope, sans-serif; letter-spacing: 0.5px; }
  .evp-desc { position: absolute; font: 500 16px/23px Manrope, sans-serif; color: var(--ob-ink); pointer-events: none; }
  .evp-stat { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; pointer-events: none; }
  .evp-stat b { font: 800 24px/1.1 Manrope, sans-serif; color: var(--ob-ink); font-variant-numeric: tabular-nums; }
  .evp-stat span { font: 600 16px/1.2 Manrope, sans-serif; color: var(--ob-muted); }
  .evp-line { position: absolute; left: 40px; right: 40px; height: 1px; background: linear-gradient(90deg, transparent, var(--ob-line) 15%, var(--ob-line) 85%, transparent); pointer-events: none; }
  .evp-note { position: absolute; text-align: center; font: 500 16px/22px Manrope, sans-serif; pointer-events: none; }
  .evp-row { display: flex; align-items: center; gap: 14px; padding: 0 12px; box-sizing: border-box; font-family: Manrope, sans-serif; color: var(--ob-ink); border-bottom: 1px solid var(--ob-line); }
  .evp-row.mine { background: var(--ob-hover); }
  .evp-row.pinned { position: absolute; inset: 0 0 auto; padding: 0 20px; border-bottom: 0; }
  .evp-mine-fill { position: absolute; inset: 1px; background: var(--ob-hover); pointer-events: none; }
  .evp-rank { flex: none; width: 44px; font: 700 16px Manrope, sans-serif; color: var(--ob-head); font-variant-numeric: tabular-nums; }
  .evp-rank.wide { width: 96px; }
  /* A SocialPic stands absolutely in its own box, as a flex item of the row. */
  .evp-pic { flex: none; position: relative; }
  .evp-name { flex: 1; min-width: 0; font: 700 16px Manrope, sans-serif; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .evp-pts { flex: none; font: 700 16px Manrope, sans-serif; font-variant-numeric: tabular-nums; }
  .evp-unit { flex: none; font: 500 16px Manrope, sans-serif; color: var(--ob-muted); }
  .evp-prize { display: flex; gap: 14px; padding: 14px 12px; font: 600 16px/22px Manrope, sans-serif; color: var(--ob-ink); border-bottom: 1px solid var(--ob-line); }
  .evp-prize-text { flex: 1; }
  .evp-rule { padding: 14px 12px 0; font: 500 16px/22px Manrope, sans-serif; color: var(--ob-muted); }
  .evp-msg { position: absolute; top: 50%; transform: translateY(-50%); font: 500 16px/20px Manrope, sans-serif; color: var(--ob-muted); pointer-events: none; }
</style>
