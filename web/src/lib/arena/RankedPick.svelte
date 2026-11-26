<script lang="ts">
  /**
   * The pick before a ranked fight (docs/GAME-DESIGN.md, PvP): up to four of
   * your own heroes within the server's time, favourites first. Your four slots and the countdown on the left of
   * the top row, the opponent - profile picture, name, Elo, "Picking..." or
   * "Ready" - on the right; their heroes are never shown before the fight.
   *
   * Every change goes to the server as it is made (`onChange`), so a pick
   * the deadline cuts off keeps what was chosen; CONFIRM locks it
   * (`onConfirm`). The server completes whatever is missing at the deadline
   * and starts the fight - this window only shows its clock.
   *
   * The village kit throughout: Stage + Modal, the Heroes screen's own hero
   * tiles (baked avatars), frame_slot slots, the profile picture in the
   * frame the Friends rows use. The house leaves the match, after asking.
   *
   * On the PC layout Enter confirms and Esc asks to leave (Esc again: stay),
   * as the house and CONFIRM do; App draws it beside the village HUD when
   * that HUD is on screen (`area`). It is a dialog over whatever screen the
   * queue was joined from, so that screen's own keys leave it alone.
   */
  import { onMount } from "svelte";
  import type { AccountView, LivePickView } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, FRAME_FILL_INSET, FRAME_FILL_RADIUS,
  } from "../equipment/shared.js";
  import { buildHeroes } from "../equipment/heroEntries";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import SmokeBg from "../SmokeBg.svelte";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import SocialPic from "../social/SocialPic.svelte";
  import { playerAvatar } from "../social/socialArt";
  import { confirmFrames, confirmTints, CONFIRM_NO } from "../social/socialConfirm";
  import { PICK_WINDOW, PICK, slotX, rosterPos, rosterHeight, rosterRowsToLoad, ROSTER_COLS } from "./pickLayout";
  import { secondsLeft } from "./turnClock";
  import { togglePick } from "./pickRules";
  import { pcLayout } from "../pcLayout";

  let {
    account,
    pick,
    receivedAt,
    opponent,
    onChange,
    onConfirm,
    onLeave,
    area = null,
  }: {
    account: AccountView;
    pick: LivePickView;
    /** performance.now() when `pick` arrived - the countdown runs from the server's number. */
    receivedAt: number;
    opponent: { id: string; name: string; rating: number; avatarUrl: string | null };
    onChange: (heroIds: string[]) => void;
    onConfirm: (heroIds: string[]) => void;
    onLeave: () => void;
    /** Where the window is drawn (ui/Stage.svelte `area`): beside the PC village HUD. */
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

  const heroes = $derived(buildHeroes(account, []));
  // The window's own choice, seeded from the server's once: a poll arriving
  // mid-tap must not undo a tap the server has not answered yet.
  let chosen = $state<string[]>([]);
  let seeded = false;
  $effect(() => {
    if (!seeded) { chosen = [...pick.yours]; seeded = true; }
  });
  const locked = $derived(pick.locked);
  let now = $state(performance.now());
  const left = $derived(Math.max(0, pick.endsInMs - (now - receivedAt)));
  let leaving = $state(false);
  /** Roster rows whose avatars are asked for: those in view and the next, never fewer once scrolled (pickLayout.ts). */
  let rowsLoaded = $state(rosterRowsToLoad(0));
  let resolution = $state(1);

  const panel = modalRect(PICK_WINDOW.width, PICK_WINDOW.height);
  const canConfirm = $derived(!locked && chosen.length > 0);
  /** The PC kit's window; the smoke stays in it. */
  const kitWindow = $derived($pcLayout);

  onMount(() => {
    const id = setInterval(() => (now = performance.now()), 200);
    return () => clearInterval(id);
  });

  /** The PC layout's keys: Enter is CONFIRM, Esc the house (and Esc again, NO). */
  function onKey(e: KeyboardEvent) {
    if (!$pcLayout || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Escape") { e.preventDefault(); leaving = !leaving; }
    else if (e.key === "Enter" && !leaving && canConfirm) { e.preventDefault(); onConfirm(chosen); }
  }

  function tap(instanceId: string) {
    if (locked) return;
    const next = togglePick(chosen, instanceId, pick.size);
    if (next === chosen) return;
    chosen = next;
    onChange(next);
  }

  async function paint(res: number) {
    // The PC window's frames are the kit's CSS lines: nothing to bake.
    if (kitWindow) return;
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_slot", 0xffe9a8],
      ["frame_button", GOLD],
      ["frame_button", ACTIVE_GOLD],
      ["frame_button", DISABLED_FILL],
      ...confirmTints(GOLD_ACTIVE),
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: PICK_WINDOW.width, h: PICK_WINDOW.height },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_slot"), tint: GOLD, w: PICK.slot, h: PICK.slot },
        { src: F("frame_slot"), tint: 0xffe9a8, w: PICK.slot, h: PICK.slot },
        { src: F("frame_slot"), tint: GOLD, w: PICK.tile, h: PICK.tile },
        { src: F("frame_slot"), tint: 0xffe9a8, w: PICK.tile, h: PICK.tile },
        { src: F("frame_slot"), tint: GOLD, w: PICK.clock.size, h: PICK.clock.size },
        { src: F("frame_slot"), tint: GOLD, w: PICK.opponent.w, h: PICK.opponent.h },
        { src: F("frame_slot"), tint: GOLD, w: PICK.opponent.pic, h: PICK.opponent.pic },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: PICK.confirm.w, h: PICK.confirm.h },
        { src: F("frame_button"), tint: DISABLED_FILL, w: PICK.confirm.w, h: PICK.confirm.h },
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

<div class="rp-layer" role="dialog" aria-label="Pick your team">
<Stage {panel} scrim="rgba(3, 6, 14, 0.55)" onresolution={(r) => (resolution = r)} {area} modal>
  <Modal kit={kitWindow} width={PICK_WINDOW.width} height={PICK_WINDOW.height} title="Pick your team" onClose={() => (leaving = true)}>
    <!-- The team select's living smoke, on the PC layout (the developer, 2026-11-01). -->
    {#if kitWindow}
      <div class="rp-smoke" aria-hidden="true"><SmokeBg showArt={false} width={Math.round(PICK_WINDOW.width / 3)} height={Math.round(PICK_WINDOW.height / 3)} density={1.1} /></div>
    {/if}
    <!-- your team: four slots -->
    <Label x={PICK.slotsX} y={PICK.labelY} text="YOUR TEAM" size={14} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
    {#each Array.from({ length: pick.size }, (_, i) => i) as i (i)}
      {@const h = heroes.find((x) => x.instanceId === chosen[i]) ?? null}
      {#if h}
        <HeroTile
          x={slotX(i)} y={PICK.slotsY} size={PICK.slot} hero={h} level={h.level} selected fit
          label="Remove {h.name}" onclick={locked ? null : () => tap(h.instanceId)}
        />
      {:else}
        <Box x={slotX(i)} y={PICK.slotsY} w={PICK.slot} h={PICK.slot} frame="frame_slot" tint={GOLD} />
      {/if}
    {/each}

    <!-- the countdown: the server's number, counted down between polls -->
    <Box x={PICK.clock.x} y={PICK.slotsY} w={PICK.clock.size} h={PICK.clock.size} frame="frame_slot" tint={GOLD} label="Seconds left">
      <Label
        x={PICK.clock.size / 2} y={PICK.clock.size / 2 - 6} text={`${secondsLeft(left)}`} size={44} family="cinzel" weight="700"
        color={left < 5000 ? WARN_TEXT : ACTIVE_GOLD_TEXT} align="center" baseline="middle"
      />
      <Label x={PICK.clock.size / 2} y={PICK.clock.size - 20} text="SECONDS" size={11} weight="700" spacing={1} color={TEXT_SECONDARY} align="center" baseline="middle" />
    </Box>

    <!-- the opponent: who, never what they picked -->
    <Box x={PICK.opponent.x} y={PICK.opponent.y} w={PICK.opponent.w} h={PICK.opponent.h} frame="frame_slot" tint={GOLD}>
      <SocialPic {...PIC} x={PICK.opponent.pad} y={(PICK.opponent.h - PICK.opponent.pic) / 2} size={PICK.opponent.pic} src={playerAvatar({ id: opponent.id, avatarUrl: opponent.avatarUrl })} />
      <Label x={PICK.opponent.textX} y={PICK.opponent.nameY} text={opponent.name} size={18} weight="700" color={TEXT_PRIMARY} />
      <Label x={PICK.opponent.textX} y={PICK.opponent.eloY} text={`Elo ${opponent.rating}`} size={14} color={TEXT_SECONDARY} />
      <Label
        x={PICK.opponent.textX} y={PICK.opponent.stateY} text={pick.opponentLocked ? "Ready" : "Picking..."}
        size={15} weight="700" color={pick.opponentLocked ? READY_GREEN : ACTIVE_GOLD_TEXT}
      />
    </Box>

    <!-- your heroes, favourites first -->
    <Label x={PICK.slotsX} y={PICK.rosterLabelY} text="YOUR HEROES" size={14} family="cinzel" weight="700" spacing={1} color={GOLD_HEX} />
    <ScrollList
      x={PICK.roster.x} y={PICK.roster.y} w={PICK.roster.w} h={PICK.roster.h} label="Your heroes"
      onscrolled={(top) => { const n = rosterRowsToLoad(top); if (n > rowsLoaded) rowsLoaded = n; }}
    >
      <div class="rp-content" style:height="{rosterHeight(heroes.length)}px">
        {#each heroes as h, i (h.instanceId)}
          {@const p = rosterPos(i)}
          {@const on = chosen.includes(h.instanceId)}
          {@const full = !on && chosen.length >= pick.size}
          <HeroTile
            x={p.x} y={p.y} size={PICK.tile} hero={h} level={h.level} selected={on} dim={locked && !on}
            fit defer={Math.floor(i / ROSTER_COLS) >= rowsLoaded}
            label={on ? `Remove ${h.name}` : `Pick ${h.name}`}
            onclick={locked || full ? null : () => tap(h.instanceId)}
          />
        {/each}
      </div>
    </ScrollList>

    <div class="rp-hint" style:left="{PICK.slotsX}px" style:top="{PICK.hintY}px" style:width="{PICK.hintW}px" style:color={TEXT_SECONDARY}>
      Pick up to {pick.size}. When the time runs out, empty slots fill from your favourites.
    </div>
    <Box
      x={PICK.confirm.x} y={PICK.confirm.y} w={PICK.confirm.w} h={PICK.confirm.h} frame="frame_button"
      tint={canConfirm ? ACTIVE_GOLD : DISABLED_FILL} label="Confirm"
      onclick={() => onConfirm(chosen)} disabled={!canConfirm}
    >
      <Label
        x={PICK.confirm.w / 2} y={PICK.confirm.h / 2} text={locked ? "LOCKED IN" : "CONFIRM"} size={17} family="cinzel" weight="700"
        spacing={1} color={canConfirm ? ACTIVE_GOLD_TEXT : MUTED_TEXT} align="center" baseline="middle"
      />
    </Box>
  </Modal>
</Stage>

<!-- In the layer: beside it this confirm stood under the layer's z-index, and neither the house nor Esc showed anything. -->
{#if leaving}
  <Confirm
    kit={kitWindow} {area} title="LEAVE THE MATCH" body="Leaving now counts as a loss." confirmLabel="LEAVE" cancelLabel={CONFIRM_NO}
    onConfirm={() => { leaving = false; onLeave(); }}
    onCancel={() => (leaving = false)}
  />
{/if}
</div>

<style>
  .rp-layer { position: fixed; inset: 0; z-index: 95; }
  .rp-content { position: relative; }
  .rp-smoke { position: absolute; left: 4px; right: 4px; top: 4px; bottom: 4px; border-radius: 6px; overflow: hidden; pointer-events: none; mix-blend-mode: screen; }
  /* Phaser measures its parent after the window's transform: the canvas fills it by CSS, whatever it measured */
  .rp-smoke :global(canvas) { position: absolute; left: 0 !important; top: 0 !important; width: 100% !important; height: 100% !important; margin: 0 !important; }
  .rp-hint { position: absolute; font: 400 14px/1.4 Manrope, sans-serif; pointer-events: none; }
  :global(html.pc) .rp-hint { font-size: 16px; }
</style>
