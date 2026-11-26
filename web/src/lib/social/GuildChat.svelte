<script lang="ts">
  /**
   * The guild's own chat, as a column of the PC Guild Hall (the developer's
   * pick F of the UI proposals, 2026-10-31): the panel with its title and lines,
   * the field and SEND under it. The same channel as the village
   * chat's GUILD tab, polled the same way (App.svelte loadChat): the server
   * answers with a delta or with `full`, and either can come at any poll.
   */
  import { onDestroy, onMount, tick } from "svelte";
  import { api, type ChatMessage } from "../api";
  import { playerErrorText } from "../playerError";
  import { GOLD, TEXT_UNIFIED } from "../equipment/shared.js";
  import Box from "../ui/Box.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import TextField from "../ui/TextField.svelte";
  import Label from "../ui/Label.svelte";

  let { x, y, w, h }: { x: number; y: number; w: number; h: number } = $props();

  const POLL_MS = 4000;
  /** The server's own buffer: eviction forces no reload, so the client trims too. */
  const MAX = 80;
  const PAD = 16;
  const HEAD = 46;
  const INPUT_H = 46;
  const INPUT_GAP = 12;
  const SEND_W = 84;
  const ERROR_H = 26;

  let messages = $state<ChatMessage[]>([]);
  let since = 0;
  let rev = -1;
  let draft = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);
  let list = $state<HTMLElement | null>(null);

  async function load() {
    try {
      const d = await api.chatSince("guild", since, rev);
      const merged = d.full ? d.messages : messages.concat(d.messages);
      since = d.cursor;
      rev = d.rev;
      const atEnd = !list || list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      messages = merged.length > MAX ? merged.slice(merged.length - MAX) : merged;
      if (atEnd) {
        await tick();
        if (list) list.scrollTop = list.scrollHeight;
      }
    } catch {
      // Best-effort, as the village chat's poll: the next one tries again.
    }
  }

  async function send() {
    const t = draft.trim();
    if (!t || busy) return;
    busy = true;
    error = null;
    try {
      await api.sendChat(t, "guild");
      draft = "";
      await load();
    } catch (e) {
      error = playerErrorText(e);
    } finally {
      busy = false;
    }
  }

  let timer: ReturnType<typeof setInterval> | null = null;
  onMount(() => {
    void load();
    timer = setInterval(() => void load(), POLL_MS);
  });
  onDestroy(() => {
    if (timer) clearInterval(timer);
  });

  const panelH = $derived(h - INPUT_H - INPUT_GAP);
</script>

<Box {x} {y} {w} {h}>
  <PcPanel x={0} y={0} {w} h={panelH} title="Guild chat">
    <div
      class="gc-list pc-scroll" bind:this={list} role="log" aria-label="Guild chat"
      style:left="{PAD}px" style:top="{HEAD + 12}px" style:width="{w - PAD * 2}px" style:height="{panelH - HEAD - 12 - PAD - (error ? ERROR_H : 0)}px"
    >
      {#each messages as m (m.id)}
        <p class="gc-line"><b>{m.name}:</b> {m.text}</p>
      {:else}
        <p class="gc-none">No messages yet - say hi to your guild!</p>
      {/each}
    </div>
    {#if error}
      <div class="gc-error" style:left="{PAD}px" style:bottom="{PAD - 4}px" style:width="{w - PAD * 2}px">{error}</div>
    {/if}
  </PcPanel>
  <TextField
    x={0} y={h - INPUT_H} w={w - SEND_W - 8} h={INPUT_H}
    bind:value={draft} placeholder="Message the guild" maxlength={200} label="Message the guild" onEnter={() => void send()}
  />
  <Box x={w - SEND_W} y={h - INPUT_H} w={SEND_W} h={INPUT_H} frame="frame_button" tint={GOLD} label="Send to the guild" onclick={() => void send()}>
    <Label x={SEND_W / 2} y={INPUT_H / 2} text="SEND" size={16} weight="700" color={TEXT_UNIFIED} align="center" baseline="middle" />
  </Box>
</Box>

<style>
  .gc-list { position: absolute; overflow-y: auto; overflow-x: hidden; pointer-events: auto; }
  .gc-line { margin: 0 0 8px; font: 500 16px/22px Manrope, sans-serif; color: var(--ob-ink); overflow-wrap: anywhere; user-select: text; }
  .gc-line b { font-weight: 700; color: var(--ob-head); }
  .gc-none { margin: 0; font: 500 16px/22px Manrope, sans-serif; color: var(--ob-muted); }
  .gc-error { position: absolute; font: 600 16px/22px Manrope, sans-serif; color: #e05555; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
