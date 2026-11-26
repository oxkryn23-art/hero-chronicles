<script lang="ts">
  /**
   * The look before an event match (the launch event, src/game/trial.ts):
   * both fours the server drew for this match - yours on the left, your
   * opponent's on the right - each hero with its class, rarity and spells,
   * the opponent (a player, or the Agent with its portrait and level) and the
   * server's countdown. READY tells the server you are done looking; the
   * fight starts when both are, or when the time runs out. There is nothing
   * to pick: the teams are drawn, and neither is anyone's own.
   *
   * The village kit, as the ranked pick (RankedPick.svelte): Stage + Modal,
   * HeroTile at a baked size, frame_slot cards. The house leaves the match
   * after asking - a loss, as a forfeit always is.
   *
   * On the PC layout Enter is READY and Esc asks to leave (Esc again: stay).
   */
  import { onMount } from "svelte";
  import type { LiveMatchView, TrialHeroView } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, FRAME_FILL_INSET, FRAME_FILL_RADIUS,
  } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import SocialPic from "../social/SocialPic.svelte";
  import { playerAvatar } from "../social/socialArt";
  import { confirmFrames, confirmTints, CONFIRM_NO } from "../social/socialConfirm";
  import { avatarOf, avatarMaskOf } from "../heroArt";
  import { tilePortraitUrl } from "../bakedArt";
  import { skillReach, skillCooldown, skillEffectLine } from "../skillCard";
  import { secondsLeft } from "./turnClock";
  import { TRIAL_WINDOW, TRIAL, cardRect, TRIAL_PC, cardRectPc } from "./trialLayout";
  import { pcLayout } from "../pcLayout";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import { showLockTip, hideLockTip } from "../ui/lockHint";

  let {
    view,
    receivedAt,
    onReady,
    onLeave,
    area = null,
  }: {
    /** The match in its preview: `trial` holds both fours, `pick` the clock and who is ready. */
    view: LiveMatchView;
    /** performance.now() when `view` arrived - the countdown runs from the server's number. */
    receivedAt: number;
    onReady: () => void;
    onLeave: () => void;
    area?: { left: number; top: number; right: number; bottom: number } | null;
  } = $props();

  const ACTIVE_GOLD = 0xf5d696;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const DISABLED_FILL = 0x2a3550;
  const MUTED_TEXT = "#5c6a80";
  const WARN_TEXT = "#e8a33b";
  const READY_GREEN = "#6ac87a";
  const HOME_SIZE = 52;
  const PIC = { tint: GOLD, inset: FRAME_FILL_INSET, radius: FRAME_FILL_RADIUS };
  const DIFFICULTY = { apprentice: "Apprentice", veteran: "Veteran", champion: "Champion" } as const;

  const trial = $derived(view.trial!);
  const pick = $derived(view.pick);
  let now = $state(performance.now());
  const left = $derived(Math.max(0, (pick?.endsInMs ?? 0) - (now - receivedAt)));
  const ready = $derived(!!pick?.locked);
  const opponentReady = $derived(!!pick?.opponentLocked);
  let leaving = $state(false);
  let resolution = $state(1);
  const panel = $derived($pcLayout ? PC_FULL_WINDOW : modalRect(TRIAL_WINDOW.width, TRIAL_WINDOW.height));

  onMount(() => {
    const id = setInterval(() => (now = performance.now()), 200);
    return () => clearInterval(id);
  });

  function onKey(e: KeyboardEvent) {
    if (!$pcLayout || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Escape") { e.preventDefault(); leaving = !leaving; }
    else if (e.key === "Enter" && !leaving && !ready) { e.preventDefault(); onReady(); }
  }

  /** What HeroTile draws for a drawn hero: its art by its id (nothing of anyone's own). */
  const tileHero = (h: TrialHeroView) => ({
    heroId: h.heroId, name: h.name, element: h.element,
    portraitUrl: tilePortraitUrl(h.heroId), avatarUrl: avatarOf(h.heroId), avatarMaskUrl: avatarMaskOf(h.heroId),
  });
  const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  /** "Arcane Wave - AoE, 3 turns": the card's one line a spell; its effect is the hover's. */
  const skillLine = (s: TrialHeroView["skills"][number]) => {
    const reach = skillReach(s) === "Single target" ? "1 target" : skillReach(s);
    return `${s.name} - ${reach}${s.cooldown ? `, ${s.cooldown} turns` : ""}`;
  };
  const skillTitle = (s: TrialHeroView["skills"][number]) => [`${s.name} - ${skillReach(s)}, ${skillCooldown(s).toLowerCase()}`, skillEffectLine(s)].filter(Boolean).join(". ");

  async function paint(res: number) {
    // The PC window's frames are the kit's CSS lines: nothing to bake.
    if ($pcLayout) return;
    const F = frameSrc;
    const c = TRIAL.card;
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_button", ACTIVE_GOLD],
      ["frame_button", DISABLED_FILL],
      ...confirmTints(GOLD_ACTIVE),
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: TRIAL_WINDOW.width, h: TRIAL_WINDOW.height },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_slot"), tint: GOLD, w: TRIAL.clock.w, h: TRIAL.clock.h },
        { src: F("frame_slot"), tint: GOLD, w: TRIAL.opponent.w, h: TRIAL.opponent.h },
        { src: F("frame_slot"), tint: GOLD, w: TRIAL.opponent.pic, h: TRIAL.opponent.pic },
        { src: F("frame_slot"), tint: GOLD, w: c.w, h: c.h },
        { src: F("frame_slot"), tint: GOLD, w: TRIAL.tile, h: TRIAL.tile },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: TRIAL.ready.w, h: TRIAL.ready.h },
        { src: F("frame_button"), tint: DISABLED_FILL, w: TRIAL.ready.w, h: TRIAL.ready.h },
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

<svelte:window onkeydown={onKey} />

<div class="tp-layer" role="dialog" aria-label="Your drawn team">
<Stage {panel} scrim="rgba(3, 6, 14, 0.55)" onresolution={(r) => (resolution = r)} {area} modal>
  {#if $pcLayout}
    {@const P = TRIAL_PC}
    <PcWindow title="Champion's Trial" onClose={() => (leaving = true)}>
      <Box x={P.hint.x} y={P.hint.y} w={P.hint.w} h={P.hint.h} frame="frame_slot" tint={GOLD}>
        <div class="tpc-hint">Both fours were drawn for this match - level 20, legendary gear. The fight starts when both of you are ready or the time runs out.</div>
      </Box>

      <!-- the countdown: the server's number, counted down between polls -->
      <Box x={P.clock.x} y={P.clock.y} w={P.clock.w} h={P.clock.h} frame="frame_slot" tint={GOLD} label="Seconds left">
        <Label x={P.clock.w / 2} y={44} text={`${secondsLeft(left)}`} size={44} family="cinzel" weight="700" color={left < 5000 ? WARN_TEXT : "var(--ob-title)"} align="center" baseline="middle" />
        <Label x={P.clock.w / 2} y={88} text="SECONDS" size={16} weight="700" spacing={1} color="var(--ob-muted)" align="center" baseline="middle" />
      </Box>

      <!-- the opponent: a player's picture, or the Agent's portrait and level -->
      <Box x={P.opponent.x} y={P.opponent.y} w={P.opponent.w} h={P.opponent.h} frame="frame_slot" tint={GOLD}>
        {#if trial.mode === "agent" && trial.portrait}
          <HeroTile x={14} y={(P.opponent.h - P.opponent.tile) / 2} size={P.opponent.tile} hero={{ heroId: trial.portrait, name: view.opponentName, portraitUrl: tilePortraitUrl(trial.portrait), avatarUrl: avatarOf(trial.portrait), avatarMaskUrl: avatarMaskOf(trial.portrait) }} label={view.opponentName} />
        {:else}
          <SocialPic tint={GOLD} inset={3} radius={0} x={14} y={(P.opponent.h - P.opponent.tile) / 2} size={P.opponent.tile} src={playerAvatar({ id: view.opponentId, avatarUrl: view.opponentAvatarUrl })} />
        {/if}
        <Label x={P.opponent.textX} y={32} text={view.opponentName} size={22} weight="700" color="var(--ob-ink)" />
        <Label
          x={P.opponent.textX} y={64}
          text={trial.mode === "agent" ? `The Agent - ${DIFFICULTY[trial.difficulty ?? "veteran"]}` : "Player"}
          size={16} color="var(--ob-muted)"
        />
        <Label
          x={P.opponent.w - 24} y={P.opponent.h / 2} text={opponentReady ? "Ready" : "Looking..."}
          size={18} weight="700" color={opponentReady ? READY_GREEN : "var(--ob-head)"} align="right" baseline="middle"
        />
      </Box>

      {#each [[0, "Your four", trial.yours], [1, "Their four", trial.theirs]] as [col, heading, heroes] (col)}
        <PcPanel x={P.panels[col as 0 | 1]} y={P.panel.y} w={P.panel.w} h={P.panel.h} title={heading as string}>
          {#each heroes as TrialHeroView[] as h, i (h.heroId)}
            {@const r = cardRectPc(i)}
            {@const c = P.card}
            <Box x={r.x} y={r.y} w={r.w} h={r.h} frame="frame_slot" tint={GOLD}>
              <HeroTile x={c.tilePad} y={c.tilePad} size={c.tile} hero={tileHero(h)} level={h.level} label={h.name} />
              <Label x={c.textX} y={20} text={h.name} size={20} weight="700" color="var(--ob-ink)" />
              <Label x={c.textX} y={52} text={`${cap(h.cls)} - ${cap(h.rarity)}`} size={16} color="var(--ob-muted)" />
              <Label x={c.textX} y={78} text={`${cap(h.element)} - HP ${h.stats.hp}`} size={16} color="var(--ob-muted)" />
              <div class="tpc-skills" style:top="{c.skillsY}px">
                {#each h.skills as s (s.id)}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <div class="tpc-skill" style:height="{c.skillH}px" onpointerenter={(e) => showLockTip(e.currentTarget, skillTitle(s))} onpointerleave={(e) => hideLockTip(e.currentTarget)}>{skillLine(s)}</div>
                {/each}
              </div>
            </Box>
          {/each}
        </PcPanel>
      {/each}

      <Box
        x={P.ready.x} y={P.ready.y} w={P.ready.w} h={P.ready.h} frame="frame_button"
        tint={ready ? DISABLED_FILL : ACTIVE_GOLD} label="Ready" onclick={ready ? null : () => onReady()} disabled={ready}
      >
        <Label
          x={P.ready.w / 2} y={P.ready.h / 2} text={ready ? "WAITING..." : "READY"} size={20} family="cinzel" weight="700"
          spacing={2} color={ready ? "var(--ob-muted)" : "var(--obsidian-ink)"} align="center" baseline="middle"
        />
      </Box>
    </PcWindow>
  {:else}
  <Modal width={TRIAL_WINDOW.width} height={TRIAL_WINDOW.height} title="CHAMPION'S TRIAL" onClose={() => (leaving = true)}>
    <!-- the countdown: the server's number, counted down between polls -->
    <Box x={TRIAL.clock.x} y={TRIAL.clock.y} w={TRIAL.clock.w} h={TRIAL.clock.h} frame="frame_slot" tint={GOLD} label="Seconds left">
      <Label x={TRIAL.clock.w / 2} y={38} text={`${secondsLeft(left)}`} size={36} family="cinzel" weight="700" color={left < 5000 ? WARN_TEXT : ACTIVE_GOLD_TEXT} align="center" baseline="middle" />
      <Label x={TRIAL.clock.w / 2} y={72} text="SECONDS" size={11} weight="700" spacing={1} color={TEXT_SECONDARY} align="center" baseline="middle" />
    </Box>

    <!-- the opponent: a player's picture, or the Agent's portrait and level -->
    <Box x={TRIAL.opponent.x} y={TRIAL.opponent.y} w={TRIAL.opponent.w} h={TRIAL.opponent.h} frame="frame_slot" tint={GOLD}>
      {#if trial.mode === "agent" && trial.portrait}
        <HeroTile x={10} y={(TRIAL.opponent.h - TRIAL.tile) / 2} size={TRIAL.tile} hero={{ heroId: trial.portrait, name: view.opponentName, portraitUrl: tilePortraitUrl(trial.portrait), avatarUrl: avatarOf(trial.portrait), avatarMaskUrl: avatarMaskOf(trial.portrait) }} label={view.opponentName} />
      {:else}
        <SocialPic {...PIC} x={10} y={(TRIAL.opponent.h - TRIAL.opponent.pic) / 2} size={TRIAL.opponent.pic} src={playerAvatar({ id: view.opponentId, avatarUrl: view.opponentAvatarUrl })} />
      {/if}
      <Label x={TRIAL.opponent.textX + 12} y={32} text={view.opponentName} size={17} weight="700" color={TEXT_PRIMARY} />
      <Label
        x={TRIAL.opponent.textX + 12} y={58}
        text={trial.mode === "agent" ? `The Agent - ${DIFFICULTY[trial.difficulty ?? "veteran"]}` : "Player"}
        size={13} color={TEXT_SECONDARY}
      />
      <Label
        x={TRIAL.opponent.w - 18} y={TRIAL.opponent.h / 2} text={opponentReady ? "Ready" : "Looking..."}
        size={15} weight="700" color={opponentReady ? READY_GREEN : ACTIVE_GOLD_TEXT} align="right" baseline="middle"
      />
    </Box>

    {#each [[0, "YOUR FOUR", trial.yours], [1, "THEIR FOUR", trial.theirs]] as [col, heading, heroes] (col)}
      <Label x={TRIAL.columns[col as 0 | 1]} y={TRIAL.labelY} text={heading as string} size={14} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
      {#each heroes as TrialHeroView[] as h, i (h.heroId)}
        {@const r = cardRect(col as 0 | 1, i)}
        <Box x={r.x} y={r.y} w={r.w} h={r.h} frame="frame_slot" tint={GOLD}>
          <HeroTile x={TRIAL.tilePad} y={TRIAL.tilePad} size={TRIAL.tile} hero={tileHero(h)} level={h.level} label={h.name} />
          <Label x={TRIAL.tile + TRIAL.tilePad * 2} y={22} text={h.name} size={15} weight="700" color={TEXT_PRIMARY} />
          <Label x={TRIAL.tile + TRIAL.tilePad * 2} y={42} text={`${cap(h.cls)} - ${cap(h.rarity)}`} size={12} color={TEXT_SECONDARY} />
          <Label x={TRIAL.tile + TRIAL.tilePad * 2} y={60} text={`${cap(h.element)} - HP ${h.stats.hp}`} size={12} color={TEXT_SECONDARY} />
          <div class="tp-skills" style:top="{TRIAL.tile + TRIAL.tilePad + 8}px" style:color={TEXT_SECONDARY}>
            {#each h.skills as s (s.id)}
              <div class="tp-skill" title={skillTitle(s)}>{skillLine(s)}</div>
            {/each}
          </div>
        </Box>
      {/each}
    {/each}

    <div class="tp-hint" style:left="{TRIAL.hint.x}px" style:top="{TRIAL.ready.y + 6}px" style:width="{TRIAL.hint.w}px" style:color={TEXT_SECONDARY}>
      Both fours were drawn for this match - level 20, legendary gear. The fight starts when both of you are ready or the time runs out.
    </div>
    <Box
      x={TRIAL.ready.x} y={TRIAL.ready.y} w={TRIAL.ready.w} h={TRIAL.ready.h} frame="frame_button"
      tint={ready ? DISABLED_FILL : ACTIVE_GOLD} label="Ready" onclick={ready ? null : () => onReady()} disabled={ready}
    >
      <Label
        x={TRIAL.ready.w / 2} y={TRIAL.ready.h / 2} text={ready ? "WAITING..." : "READY"} size={17} family="cinzel" weight="700"
        spacing={1} color={ready ? MUTED_TEXT : ACTIVE_GOLD_TEXT} align="center" baseline="middle"
      />
    </Box>
  </Modal>
  {/if}
</Stage>

<!-- In the layer: beside it this confirm stood under the layer's z-index, and neither the X nor Esc showed anything. -->
{#if leaving}
  <Confirm
    kit={$pcLayout} {area} title="LEAVE THE MATCH" body="Leaving now counts as a loss." confirmLabel="LEAVE" cancelLabel={CONFIRM_NO}
    onConfirm={() => { leaving = false; onLeave(); }}
    onCancel={() => (leaving = false)}
  />
{/if}
</div>

<style>
  .tp-layer { position: fixed; inset: 0; z-index: 95; }
  .tp-skills { position: absolute; left: 10px; right: 10px; font: 400 12px/1.45 Manrope, sans-serif; pointer-events: auto; }
  .tp-skill { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tp-hint { position: absolute; font: 400 13px/1.4 Manrope, sans-serif; pointer-events: none; }
  .tpc-hint { position: absolute; inset: 0 24px; display: flex; align-items: center; font: 500 17px/1.45 Manrope, sans-serif; color: var(--ob-muted); pointer-events: none; }
  .tpc-skills { position: absolute; left: 12px; right: 12px; pointer-events: auto; }
  .tpc-skill { display: flex; align-items: center; font: 500 16px/1 Manrope, sans-serif; color: var(--ob-ink); white-space: nowrap; overflow: hidden; box-shadow: inset 0 1px 0 var(--ob-line); }
  .tpc-skill:hover { background: var(--ob-hover); }
</style>
