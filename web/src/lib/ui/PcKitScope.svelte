<script lang="ts">
  /** What it wraps takes the PC kit's look (ui/pcKit.ts), for a part drawn outside a PcWindow: a Confirm over one, Settings' measured content. */
  import type { Snippet } from "svelte";
  import { providePcKit } from "./pcKit";

  let { children }: { children?: Snippet } = $props();

  providePcKit();
</script>

{@render children?.()}
