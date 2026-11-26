<script lang="ts">
  /**
   * The PC quest tracker: today's quests as the Quests window has them (the
   * same `api.quests().daily`, picked and ordered by pcQuests.ts), each with
   * its progress and, once done, its Claim - the Quests window's own claim
   * call. The village draws it beside its side menu (PcHud.svelte); Adventure
   * draws it on its own under the VILLAGE button (the developer, 2026-10-19),
   * where it can be folded down to its header: the "-" folds, "+" unfolds,
   * and the choice is kept in this browser (questPanel.ts).
   */
  import type { QuestView } from "./api";
  import { trackedQuests } from "./pcQuests";
  import { readFolded, writeFolded } from "./questPanel";
  import AlertBadge from "./ui/AlertBadge.svelte";

  let {
    quests,
    onOpen,
    onClaim,
    foldKey = null,
    wrap = false,
  }: {
    quests: readonly QuestView[];
    /** The header and a quest's line open the Quests window. */
    onOpen: () => void;
    onClaim?: (id: string) => void;
    /** Where the folded state is kept; null - the village's - cannot fold. */
    foldKey?: string | null;
    /** A narrow panel: a quest's line takes two lines rather than an ellipsis. */
    wrap?: boolean;
  } = $props();

  const tracked = $derived(trackedQuests(quests));
  /** Done and not yet claimed: what a Claim waits on. */
  const claimable = $derived(quests.filter((q) => q.complete && !q.claimed).length);
  let folded = $state(false);
  $effect(() => { folded = foldKey ? readFolded(foldKey) : false; });
  function toggle() {
    folded = !folded;
    if (foldKey) writeFolded(foldKey, folded);
  }
  const pct = (q: QuestView) => Math.min(100, Math.round((q.progress / Math.max(1, q.target)) * 100));
</script>

{#if tracked.rows.length > 0}
  <section class="pctrack" class:folded class:wrap aria-label="Quests">
    <div class="head">
      <button class="th" onclick={onOpen}>
        <span>Quests</span>
        <!-- the one alert badge, not a count (the developer, 2026-11-09) -->
        {#if claimable > 0}<AlertBadge class="ready" size={15} label="A quest is ready to claim" />{/if}
        <span class="n" title="Done today">{tracked.done} / {tracked.total}</span>
      </button>
      {#if foldKey}
        <!-- a drawn bar, and a cross for "+": no glyph, no emoji -->
        <button class="fold" class:plus={folded} onclick={toggle} aria-expanded={!folded}
          aria-label={folded ? "Show the quests" : "Fold the quests"} title={folded ? "Show the quests" : "Fold the quests"}>
          <i></i>
        </button>
      {/if}
    </div>
    <div class="body" inert={folded}>
      <div class="rows">
        {#each tracked.rows as q (q.id)}
          <div class="q">
            <img src={q.complete ? "/hud/quest-done.png" : "/hud/quests.png"} alt="" />
            <button class="qt" onclick={onOpen}>
              <span class="d">{q.description}</span>
              <span class="pb"><i style="width:{pct(q)}%"></i></span>
            </button>
            {#if q.complete}
              <button class="claim" onclick={() => onClaim?.(q.id)}>Claim</button>
            {:else}
              <span class="cnt">{Math.min(q.progress, q.target)}/{q.target}</span>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </section>
{/if}

<style>
  .pctrack { box-sizing: border-box; width: 100%; padding: 12px 14px; border-radius: 0; color: var(--ob-ink); font-family: Manrope, sans-serif;
    background: var(--ob-glass); border: 1px solid var(--ob-line2); transition: padding 0.25s ease; }
  .pctrack button { cursor: var(--cursor-pointer); }
  .head { display: flex; align-items: center; gap: 8px; }
  .th { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; border: 0; background: none; padding: 0 0 8px;
    font: 700 14px Cinzel, serif; letter-spacing: 0.1em; color: var(--ob-head); text-transform: uppercase; transition: padding 0.25s ease; }
  .th:hover { color: var(--gold-hi); }
  .th .n { margin-left: auto; font: 600 13px Manrope, sans-serif; letter-spacing: 0; color: var(--ob-muted); }
  .fold { position: relative; flex: none; width: 24px; height: 24px; margin-bottom: 8px; padding: 0; border-radius: 0;
    border: 1px solid var(--ob-line2); background: rgba(0, 0, 0, 0.25); transition: margin 0.25s ease, border-color 0.12s; }
  .fold:hover { border-color: var(--gold-hi); }
  .fold i, .fold i::after { position: absolute; left: 50%; top: 50%; width: 10px; height: 2px; translate: -50% -50%; background: #d6b06c; border-radius: 1px; }
  .fold i::after { content: ""; rotate: 90deg; scale: 0 1; transition: scale 0.2s ease; }
  .fold.plus i::after { scale: 1 1; }
  /* the fold: the rows' own height to nothing, smoothly (a grid row from 1fr to 0fr) */
  .body { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 0.25s ease, opacity 0.2s ease; }
  .rows { min-height: 0; overflow: hidden; }
  .folded { padding-bottom: 4px; }
  .folded .th { padding-bottom: 4px; }
  .folded .fold { margin-bottom: 4px; }
  .folded .body { grid-template-rows: 0fr; opacity: 0; }
  @media (prefers-reduced-motion: reduce) {
    .pctrack, .th, .fold, .body, .fold i::after { transition: none; }
  }
  .q { display: flex; gap: 10px; align-items: center; padding: 6px 4px; font-size: 13px; }
  .q:hover { background: rgba(214, 176, 108, 0.08); }
  .q img { width: 28px; height: 28px; object-fit: contain; }
  .qt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; border: 0; background: none; padding: 0; text-align: left; font-size: 13px; color: inherit; }
  .qt .d { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .wrap .qt .d { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.25; }
  .wrap .q { gap: 8px; }
  .wrap .q img { width: 24px; height: 24px; }
  .qt .pb { height: 4px; border-radius: 2px; background: #0b1a33; overflow: hidden; }
  .qt .pb i { display: block; height: 100%; background: linear-gradient(90deg, #8c6222, #eec778); }
  .q .cnt { color: var(--ob-muted); font-size: 13px; }
  .claim { border: 0; border-radius: 0; padding: 3px 8px; font: 800 13px Manrope, sans-serif;
    color: var(--obsidian-ink); background: var(--obsidian-fill); box-shadow: inset 0 0 0 1px var(--obsidian-line); }
  .claim:hover { filter: brightness(1.08); }
</style>
