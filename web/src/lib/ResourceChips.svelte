<script lang="ts">
  // The Gold / energy readout shown in a window's header. Extracted so
  // every screen uses the SAME chips — same frame, same /hud icons, same font
  // size, same alignment — instead of each one growing its own variant.
  // (It lived inline in Window.svelte first; Summon needed the identical thing,
  // so it moved here and Window.svelte now renders this too.)
  import type { AccountView } from "./api";
  import { itemInfoTrigger } from "./itemInfo";

  let {
    account,
    energy = true,
  }: {
    account: AccountView;
    /** Some screens (Summon) only care about the Gold. */
    energy?: boolean;
  } = $props();
</script>

<div class="res">
  <span class="r" use:itemInfoTrigger={{ id: "gold", owner: "chips" }}><img src="/hud/gold.png" alt="" /> {account.gold}</span>
  {#if energy}
    <span class="r" use:itemInfoTrigger={{ id: "energy", owner: "chips" }}><img src="/hud/energy.png" alt="" /> {account.energy}/{account.energyCap}</span>
  {/if}
</div>

<style>
  .res { display: flex; gap: 8px; margin-left: auto; flex-wrap: wrap; }
  .r {
    display: inline-flex; align-items: center; gap: 6px;
    font: 800 12px Cinzel, serif; color: #f6e6c2; padding: 4px 12px 4px 6px; border-radius: 999px;
    border: 1px solid rgba(232, 196, 118, 0.5); background: rgba(0, 0, 0, 0.45);
  }
  .r { cursor: var(--cursor-pointer); }
  .r img { width: 18px; height: 18px; object-fit: contain; }
  @media (max-width: 560px) {
    .res { margin-left: 0; }
  }
</style>
