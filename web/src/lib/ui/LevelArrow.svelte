<script lang="ts" module>
  let seq = 0;
</script>

<script lang="ts">
  /**
   * The arrow in "Lv. 15 -> Lv. 18": a gold diamond at the tail, a thin line
   * fading in from dark gold, and a head with two curls - the kit's gold, not
   * a keyboard arrow. The "ornate" pick, open to change.
   */
  let { h = 18 }: { h?: number } = $props();
  const id = `lva${++seq}`;
  // drawn in a 60 x 20 box
  const w = $derived(Math.round(h * 3));
</script>

<svg class="lva" width={w} height={h} viewBox="0 0 60 20" aria-hidden="true">
  <defs>
    <!-- user space: a gradient on a zero-height line has no bounding box to use -->
    <linearGradient id="{id}-g" x1="0" y1="0" x2="60" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#8a6a32" />
      <stop offset="1" stop-color="#ffe39a" />
    </linearGradient>
    <linearGradient id="{id}-v" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff0c0" />
      <stop offset="0.5" stop-color="#e2bd72" />
      <stop offset="1" stop-color="#8a6326" />
    </linearGradient>
  </defs>
  <polygon points="2,10 6,6.5 10,10 6,13.5" fill="url(#{id}-v)" stroke="#2a1a06" stroke-width="0.8" />
  <line x1="10" y1="10" x2="52" y2="10" stroke="url(#{id}-g)" stroke-width="1.6" />
  <path d="M44 3 Q 49 10, 57 10 Q 49 10, 44 17" fill="none" stroke="#ffe39a" stroke-width="1.8" stroke-linecap="round" />
  <path d="M44 3 Q 40 4.5, 41.5 7" fill="none" stroke="#d6b06c" stroke-width="1.2" stroke-linecap="round" />
  <path d="M44 17 Q 40 15.5, 41.5 13" fill="none" stroke="#d6b06c" stroke-width="1.2" stroke-linecap="round" />
</svg>

<style>
  .lva { display: block; align-self: center; }
</style>
