<script lang="ts" module>
  /** Each badge's own gradient ids: two badges on one page must not share a `url(#id)`, or hiding the first blanks the second. */
  let seq = 0;
  /** The smallest the badge is drawn, in real px: under it the mark stops reading as "!". */
  export const MIN_PX = 12;
</script>

<script lang="ts">
  /**
   * The one "you have something to do here" badge (the developer, 2026-11-09):
   * a red disc with a gold exclamation mark, never a number. The menu, a
   * window's tab, a row, the chat's button, PC and phone all draw this one.
   *
   * Drawn as SVG so it is sharp at any size and any zoom (a PC window is
   * scaled by its Stage). A thin dark edge keeps it on a light picture, the
   * red keeps it on the navy kit. It pops once when it appears and then stays
   * still: nothing here blinks for as long as it is shown. With reduced
   * motion it only fades in.
   *
   * It takes no press (`pointer-events: none`): a badge inside a tutorial
   * target never stands between `elementFromPoint` and the target.
   *
   * Never under MIN_PX real px on screen, wherever it is drawn: inside a
   * scaled window (ui/Stage.svelte sets `--stage-scale`) the floor is divided
   * by that scale, so a 16 px badge in a 1280x680 window's 0.72 stage still
   * draws its mark at 12 px. The sizes were made a quarter smaller on
   * 2026-11-09 (the first ones read too big in the game).
   */
  let {
    size = 16,
    label = "Something to do here",
    class: cls = "",
    style = "",
  }: {
    /** The edge of the square, in px (a number) or any CSS length (a string, e.g. `calc(24 * var(--u))`). */
    size?: number | string;
    /** What a screen reader says. */
    label?: string;
    class?: string;
    style?: string;
  } = $props();

  import { alertsHidden } from "../alerts";

  const id = `ab${++seq}`;
  const px = $derived(`max(${typeof size === "number" ? `${size}px` : size}, calc(${MIN_PX}px / var(--stage-scale, 1)))`);
</script>

{#if !$alertsHidden}
<span class="alert-badge {cls}" role="img" aria-label={label} data-alert-badge style:width={px} style:height={px} {style}>
  <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="{id}r" cx="0.4" cy="0.32" r="0.72">
        <stop offset="0" stop-color="#ff7a5c" />
        <stop offset="0.42" stop-color="#e3261b" />
        <stop offset="1" stop-color="#8f0c09" />
      </radialGradient>
      <linearGradient id="{id}g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff6c4" />
        <stop offset="0.45" stop-color="#ffd640" />
        <stop offset="1" stop-color="#e59a12" />
      </linearGradient>
    </defs>
    <!-- the disc and its thin dark edge -->
    <circle cx="16" cy="16" r="14.6" fill="url(#{id}r)" stroke="#2e0604" stroke-width="1.6" />
    <!-- a soft light along its top -->
    <ellipse cx="14.4" cy="9.6" rx="8.2" ry="4.4" fill="#ffffff" opacity="0.22" />
    <!-- the mark: a faint gold halo under a darker outline, then the gold itself -->
    <g fill="#ffd640" opacity="0.35">
      <path d="M12.8 6.1h6.4l-1.25 13.5h-3.9z" transform="translate(16 13) scale(1.18) translate(-16 -13)" />
    </g>
    <g fill="url(#{id}g)" stroke="#4a1500" stroke-width="0.9" stroke-linejoin="round" paint-order="stroke">
      <path d="M12.8 6.1h6.4l-1.25 13.5h-3.9z" />
      <circle cx="16" cy="24.3" r="2.85" />
    </g>
  </svg>
</span>
{/if}

<style>
  .alert-badge {
    display: inline-block;
    flex: none;
    line-height: 0;
    pointer-events: none;
    /* lifts it off any picture without a second outline round it */
    filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.65));
    animation: alert-badge-pop 420ms cubic-bezier(0.2, 0.9, 0.3, 1.35) both;
  }
  .alert-badge svg { display: block; width: 100%; height: 100%; overflow: visible; }
  @keyframes alert-badge-pop {
    0% { transform: scale(0.2); opacity: 0; }
    55% { transform: scale(1.22); opacity: 1; }
    100% { transform: scale(1); opacity: 1; }
  }
  @keyframes alert-badge-fade {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    .alert-badge { animation: alert-badge-fade 240ms ease-out both; }
  }
</style>
