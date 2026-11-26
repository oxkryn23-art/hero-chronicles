<script lang="ts">
  import { onMount } from "svelte";
  import { finishSplash } from "./boot/bootSplash";
  /**
   * What a browser without WebGL sees instead of the game (main.ts,
   * webglSupport.ts says why). The words are placeholder copy; the
   * browser steps were written from knowledge of those settings pages, not
   * checked against each browser's current version.
   *
   * In the village chat's navy and gold, the game's blue surface, so the
   * first thing such a player sees still looks like this game.
   */
  let { reload = () => window.location.reload() }: { reload?: () => void } = $props();
  // index.html's boot splash goes at once: this is the first and only screen (main.ts)
  onMount(finishSplash);
</script>

<div class="nowebgl">
  <div class="card" role="alert">
    <h1>This game needs WebGL</h1>
    <p class="lead">
      The world, the heroes and every battle are drawn with WebGL, and this
      browser has it switched off or cannot start it.
    </p>
    <p class="how">To turn it on:</p>
    <ul>
      <li><b>Chrome or Edge:</b> open Settings, then System, switch on
        “Use graphics acceleration when available”, and restart the browser.</li>
      <li><b>Firefox:</b> open Settings, then General, and under Performance untick
        “Use recommended performance settings”, tick “Use hardware acceleration
        when available”, and restart Firefox.</li>
      <li><b>Already on?</b> Update your graphics driver, or try another browser.
        get.webgl.org shows whether WebGL works.</li>
    </ul>
    <button class="retry" onclick={() => reload()}>Try again</button>
  </div>
</div>

<style>
  .nowebgl {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: radial-gradient(ellipse at center, #0d1a2e 0%, #050a12 70%);
    overflow: auto;
  }
  /* The village chat's surface: navy gradient, thin gold line. */
  .card {
    width: min(560px, 100%);
    padding: 26px 30px 28px;
    background: var(--ob-win);
    border: 1px solid rgba(214, 176, 108, 0.55);
    border-radius: 12px;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
    color: var(--text);
  }
  :global(html.pc) .card { border-radius: 0; background: var(--ob-win); border-color: var(--ob-line2); }
  h1 {
    margin: 0 0 12px;
    font-family: Cinzel, Georgia, serif;
    font-weight: 700;
    font-size: 24px;
    letter-spacing: 0.3px;
    color: var(--gold);
    text-align: center;
  }
  .lead { margin: 0 0 14px; font-size: 15px; line-height: 1.5; text-align: center; }
  .how { margin: 0 0 6px; font-size: 14px; color: var(--muted); }
  ul { margin: 0 0 20px; padding-left: 20px; font-size: 14px; line-height: 1.5; }
  li { margin-bottom: 8px; }
  b { color: var(--gold); font-weight: 700; }
  .retry {
    display: block;
    margin: 0 auto;
    font-weight: 700;
    font-size: 14px;
    letter-spacing: 0.2px;
    color: var(--gold-ink);
    background: var(--gold-fill);
    border: 1px solid rgba(255, 238, 190, 0.7);
    border-radius: 8px;
    padding: 9px 26px;
    cursor: var(--cursor-pointer);
  }
  .retry:hover { filter: brightness(1.08); }
</style>
