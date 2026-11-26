<script lang="ts" module>
  /**
   * The window's looks (the developer, 2026-10-12: two or three colours to
   * choose from - the UI's blue, a grey-black). App.svelte's NAME_LOOK picks
   * the one in the game; the others stay so a swap is one word.
   *  blue     - the game's own window: navy panel, frame_rect, frame_button.
   *  graphite - the landing's film: black like its bars, a silver title, the
   *             PLAY buttons' underlined text.
   *  violet   - the same, tinted with the landing's rose-window violet.
   *  kit      - the PC kit (ui/pcKit.css): the window's lines and corners, a black button.
   */
  export type NameLook = "blue" | "graphite" | "violet" | "kit";

  /**
   * What the window says when the server refuses a name, by the refusal's
   * code - short and plain, the way a game says it (the developer, 2026-10-12):
   * never the server's own message, which names the rule's internals.
   */
  export function nameErrorText(code: string | null | undefined): string {
    if (code === "NAME_TAKEN") return "That name is taken";
    if (code === "NAME_INVALID") return "Choose a different name";
    if (code === "NAME_INAPPROPRIATE") return "That name is not allowed";
    if (code === "NAME_RESERVED") return "That name is reserved";
    if (code === "RATE_LIMITED") return "Too many tries, wait a moment";
    return "Something went wrong, try again";
  }
</script>

<script lang="ts">
  // The name a new player chooses on first entry: a small window over the
  // landing page, the way a browser game asks (the developer, 2026-10-12) -
  // only the page around it is dimmed. The title on one line, nothing else
  // to read; a name that cannot be is told so in a few plain words - "No
  // special characters", or its length - never a list of rules.
  // The window closes back to the landing (the developer, 2026-11-03): a press
  // on the dimmed page around it, Esc, and the browser's Back (App). No X since
  // 2026-11-04 (the developer): those three are the way out.
  import NineSliceFrame from "./NineSliceFrame.svelte";
  import PcCorners from "./ui/PcCorners.svelte";

  let {
    busy = false,
    error = null,
    min = 3,
    max = 15,
    look = "graphite",
    onSubmit,
    onClose,
  }: {
    busy?: boolean;
    error?: string | null;
    min?: number;
    max?: number;
    look?: NameLook;
    onSubmit: (name: string) => void;
    /** Back to the landing. Absent: the window has no way out (a test of the old window). */
    onClose?: () => void;
  } = $props();

  const FRAME = "/ui/equipment_v3/frames/frame_rect.png?v=5";
  const BUTTON = "/ui/equipment_v3/frames/frame_button.png?v=3";
  /** The kit's button interior (Summon.svelte's frame_button fill). */
  const BUTTON_FILL = "#101D2F";
  const ALLOWED = /^[A-Za-z0-9 _-]*$/;

  let name = $state("");
  /** The player pressed Enter on a name that is not one yet. */
  let tried = $state(false);
  const trimmed = $derived(name.trim());
  const valid = $derived(trimmed.length >= min && trimmed.length <= max && ALLOWED.test(trimmed));
  /** A character that can never be in a name is told at once; the length
   *  only once the player tries it. */
  const badChar = $derived(!ALLOWED.test(name));
  const rule = $derived(
    badChar ? "No special characters"
      : tried && !valid ? `${min}–${max} characters`
      : null,
  );

  function submit(e: Event) {
    e.preventDefault();
    if (busy) return;
    if (!valid) { tried = true; return; }
    onSubmit(trimmed);
  }

  function close() {
    if (busy || !onClose) return; // a name on its way is not cut off halfway
    onClose();
  }
  // a press that starts AND ends on the dimmed page: a drag out of the field that lets go outside is not a close
  let downOnDim = false;
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); close(); }
  }
</script>

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (Esc is the keyboard's way out) -->
<div class="name {look}"
  onpointerdown={(e) => (downOnDim = e.target === e.currentTarget)}
  onclick={(e) => { if (downOnDim && e.target === e.currentTarget) close(); downOnDim = false; }}>
  <form class="card" class:pc-win-frame={look === "kit"} onsubmit={submit} aria-labelledby="name-title" role="dialog" aria-modal="true">
    {#if look === "kit"}<PcCorners />{/if}
    {#if look === "blue"}
      <div class="panel-fill"></div>
      <NineSliceFrame src={FRAME} slice={26} />
    {/if}

    <h2 id="name-title">Choose your name</h2>

    <input
      class="field"
      bind:value={name}
      oninput={() => (tried = false)}
      maxlength={max}
      disabled={busy}
      autocomplete="off"
      spellcheck="false"
      aria-label="Name"
      aria-invalid={rule !== null}
    />

    {#if error}
      <p class="msg" role="alert">{error}</p>
    {:else if rule}
      <p class="msg" role="alert">{rule}</p>
    {/if}

    <button class="go" disabled={busy}>
      {busy ? "Saving…" : "Enter the game"}
      {#if look === "blue"}<NineSliceFrame src={BUTTON} slice={26} fillColor={BUTTON_FILL} />{/if}
    </button>
  </form>
</div>

<style>
  /* Over the landing page: the page stays, dimmed; only the window is lit. */
  .name {
    position: fixed; inset: 0; z-index: 20;
    display: flex; align-items: center; justify-content: center; padding: 16px;
    background: rgba(0, 0, 0, 0.6);
    font-family: Manrope, sans-serif;
    animation: dim 0.35s ease-out both;
  }
  @keyframes dim { from { background: rgba(0, 0, 0, 0); } }
  .card {
    position: relative; isolation: isolate;
    width: min(380px, 100%); box-sizing: border-box; text-align: center;
    padding: 28px 30px 24px;
    display: flex; flex-direction: column; gap: 14px;
    animation: rise 0.35s ease-out both;
  }
  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  h2 { margin: 0; white-space: nowrap; line-height: 1.2; }
  .field {
    font: inherit; width: 100%; box-sizing: border-box; padding: 11px 14px;
    text-align: center; font-size: 18px; font-weight: 600; color: #fff;
  }
  .field:focus { outline: none; }
  .msg { margin: -4px 0 0; font-size: 12px; line-height: 1.4; }
  .go { align-self: center; cursor: var(--cursor-pointer); }
  .go:disabled { cursor: var(--cursor); }
  /* ── blue: the game's own window (ReportDialog's pieces) ─────────────── */
  .blue .panel-fill {
    position: absolute; inset: 4px; border-radius: 6px; z-index: -2;
    background: radial-gradient(farthest-corner at 50% 50%, rgb(3, 24, 50), rgb(1, 10, 21));
  }
  .blue .card > :global(.ns9frame) { z-index: -1; }
  .blue .card { padding: 32px 32px 26px; }
  .blue h2 { font: 700 22px Cinzel, Georgia, serif; letter-spacing: 1.5px; color: #d6b06c; text-transform: uppercase; }
  .blue .field { border-radius: 6px; background: rgba(6, 10, 20, 0.7); border: 1px solid rgba(214, 176, 108, 0.55); }
  .blue .field:focus { border-color: #ffe9a8; box-shadow: 0 0 0 1px rgba(255, 233, 168, 0.35); }
  .blue .msg { color: #ffb4a8; }
  .blue .go {
    position: relative; isolation: isolate; width: min(260px, 100%); min-height: 56px;
    background: none; border: none; border-radius: 0;
    font: 700 17px Cinzel, Georgia, serif; letter-spacing: 1px; color: #ffe9a8;
  }
  .blue .go > :global(.ns9frame) { z-index: -1; }
  .blue .go:disabled { color: #6b7a92; }
  
  /* ── kit: the PC windows' one look ─────────────────────────────────── */
  .kit .card { width: min(460px, 100%); padding: 34px 36px 26px; }
  .kit h2 { font: 700 24px Cinzel, Georgia, serif; letter-spacing: 0.08em; color: var(--ob-title); text-transform: uppercase; }
  .kit .field { border-radius: 0; background: var(--ob-slot); border: 1px solid var(--ob-line2); }
  .kit .field:focus { border-color: var(--ob-title); }
    .kit .msg { font-size: 14px; color: #e8a33b; }
  .kit .go { width: min(300px, 100%); min-height: 56px; border-radius: 0; border: 1px solid var(--obsidian-line); background: var(--obsidian-fill); font: 700 18px Cinzel, Georgia, serif; letter-spacing: 0.08em; color: var(--obsidian-ink); }
  .kit .go:hover:not(:disabled) { filter: brightness(1.2); }
  .kit .go:disabled { color: var(--ob-muted); border-color: var(--ob-line); }

  /* ── graphite and violet: the landing's film ─────────────────────────── */
  .graphite .card, .violet .card {
    border: 1px solid rgba(207, 201, 218, 0.18);
    background: linear-gradient(180deg, rgba(14, 14, 18, 0.96), rgba(4, 4, 6, 0.96));
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7);
  }
  .graphite h2, .violet h2 {
    font: 700 19px Cinzel, Georgia, serif; letter-spacing: 0.24em; text-transform: uppercase; padding-left: 0.24em;
    background: linear-gradient(180deg, #ffffff 0%, #dfe4ee 38%, #9aa2b3 52%, #e9edf5 70%, #b9c0cd 100%);
    -webkit-background-clip: text; background-clip: text; color: transparent;
  }
  .graphite .field, .violet .field {
    border-radius: 0; background: rgba(0, 0, 0, 0.55);
    border: 0; border-bottom: 1px solid rgba(207, 201, 218, 0.45);
  }
  .graphite .field:focus { border-bottom-color: #fff; }
  .graphite .msg, .violet .msg { color: #e8a9a9; letter-spacing: 0.04em; }
  /* the PLAY buttons' look: spaced capitals over a thin line */
  .graphite .go, .violet .go {
    background: none; border: 0; border-radius: 0; padding: 10px 0 12px; position: relative;
    font: 700 12px Manrope, sans-serif; letter-spacing: 0.42em; padding-left: 0.42em; text-transform: uppercase; color: #fff;
  }
  .graphite .go::after, .violet .go::after {
    content: ""; position: absolute; left: 0.42em; right: 0; bottom: 4px; height: 1px;
    background: rgba(207, 201, 218, 0.45); transition: background 0.3s, box-shadow 0.3s;
  }
  .graphite .go:hover:not(:disabled)::after { background: #fff; box-shadow: 0 0 10px rgba(179, 149, 208, 0.8); }
  .graphite .go:disabled, .violet .go:disabled { opacity: 0.5; }

  .violet .card {
    border-color: rgba(179, 149, 208, 0.35);
    background: linear-gradient(180deg, rgba(26, 18, 38, 0.96), rgba(8, 6, 12, 0.96));
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7), 0 0 40px rgba(179, 149, 208, 0.12);
  }
  .violet .field { border-bottom-color: rgba(179, 149, 208, 0.6); }
  .violet .field:focus { border-bottom-color: #b395d0; }
  .violet .go::after { background: rgba(179, 149, 208, 0.6); }
  .violet .go:hover:not(:disabled)::after { background: #b395d0; box-shadow: 0 0 10px rgba(179, 149, 208, 0.8); }

  @media (max-width: 420px) {
    .graphite h2, .violet h2 { font-size: 16px; letter-spacing: 0.18em; padding-left: 0.18em; }
    .blue h2 { font-size: 19px; }
  }
</style>
