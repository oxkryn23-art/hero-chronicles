<script lang="ts">
  /** A kit window's tabs: words over a line, in the title row (PcWindow's `tabs`) or on a panel. */
  import { tutTarget, type TutTargetParam } from "../tutorial/targets";
  import { lockHint, type LockParam } from "./lockHint";
  import AlertBadge from "./AlertBadge.svelte";

  let {
    tabs,
    active,
    onSelect,
  }: {
    /** `badge`: something to do behind the tab (above zero) - drawn as the alert badge, never the number. */
    tabs: readonly { key: string; label: string; badge?: number; tut?: TutTargetParam; lock?: LockParam }[];
    active: string;
    onSelect: (key: string) => void;
  } = $props();
</script>

<div class="pc-tabs" role="tablist">
  {#each tabs as t (t.key)}
    <button class="pc-tab" class:on={t.key === active} role="tab" aria-selected={t.key === active}
            use:tutTarget={t.tut ?? null} use:lockHint={t.lock ?? null} onclick={() => onSelect(t.key)}>
      {t.label}
      {#if (t.badge ?? 0) > 0}<AlertBadge class="n" size={15} label="{t.label}: something to do here" />{/if}
    </button>
  {/each}
</div>
