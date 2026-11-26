<script lang="ts">
  /**
   * The left column of both guild windows on the PC layout (the developer's pick
   * F, 2026-10-31): the crest with the guild's name and tag, Level, Elo and
   * Members, and ABOUT with the guild's own words over who leads it. Level has no
   * bar and Online and the Given column are not here: the view carries neither.
   * What the window offers - EDIT in ABOUT's title, an editor in its place, the
   * buttons on the column's floor - is the window's own.
   */
  import type { Snippet } from "svelte";
  import type { GuildRole, GuildView } from "../api";
  import { GOLD } from "../equipment/shared.js";
  import Box from "../ui/Box.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import { guildEmblem } from "./socialArt";
  import { RANK_LABEL } from "./guildMemberActions";
  import { ROLE_COLOR, memberCountLabel, shown } from "./guildDetailLayout";
  import { GUILD_SIDE as S, aboutHeight } from "./pcGuildHall";

  let {
    guild,
    role = null,
    /** Buttons stand on the column's floor (`children`), so ABOUT stops above them. */
    buttons = false,
    /** Anything in ABOUT's title row. */
    aboutTool,
    /** Drawn in place of the words and the facts: the description's editor. */
    editor = null,
    children,
  }: {
    guild: GuildView;
    role?: GuildRole | null;
    buttons?: boolean;
    aboutTool?: Snippet;
    editor?: Snippet | null;
    children?: Snippet;
  } = $props();

  const FACT_H = 28;
  const tiles = $derived<[string, string][]>([
    ["Level", shown(guild.level)],
    ["Elo", shown(guild.elo)],
    ["Members", memberCountLabel(guild.memberCount, guild.memberCap)],
  ]);
  const facts = $derived.by(() => {
    const out: { k: string; v: string; color?: string }[] = [{ k: "Leader", v: shown(guild.leaderName) }];
    if (guild.createdAt > 0) out.push({ k: "Founded", v: new Date(guild.createdAt).toISOString().slice(0, 10) });
    if (role) out.push({ k: "Your rank", v: RANK_LABEL[role], color: ROLE_COLOR[role] });
    return out;
  });
  const aboutH = $derived(aboutHeight(buttons));
  const factsY = $derived(aboutH - S.pad - facts.length * FACT_H);
  const IN = S.w - S.pad * 2;
</script>

<Box x={S.x} y={S.y} w={S.w} h={S.h}>
  <PcPanel x={0} y={0} w={S.w} h={S.crest.h}>
    <img class="pgs-emblem" src={guildEmblem(guild.id)} alt="" draggable="false"
      style:left="{(S.w - S.crest.emblem) / 2}px" style:top="{S.crest.emblemY}px"
      style:width="{S.crest.emblem}px" style:height="{S.crest.emblem}px" />
    <div class="pgs-name" style:top="{S.crest.nameY}px" style:left="{S.pad}px" style:width="{IN}px">{guild.name}</div>
    <div class="pgs-sub" style:top="{S.crest.subY}px" style:left="{S.pad}px" style:width="{IN}px">
      <b>[{guild.tag}]</b> {(guild.joinPolicy ?? "open") === "request" ? "Request only" : "Open to all"}
    </div>
  </PcPanel>

  {#each tiles as [k, v], i (k)}
    <Box x={i * (S.tile.w + S.tile.gap)} y={S.tile.y} w={S.tile.w} h={S.tile.h} frame="frame_slot" tint={GOLD}>
      <div class="pgs-tile"><b>{v}</b><span>{k}</span></div>
    </Box>
  {/each}

  <PcPanel x={0} y={S.aboutY} w={S.w} h={aboutH} title="About">
    {@render aboutTool?.()}
    {#if editor}
      {@render editor()}
    {:else}
      <!-- The guild's own words, plain text: never markup (guildRoles.ts cleanDescription on the server). -->
      <div
        class="pgs-desc pc-scroll" class:pgs-desc-none={!guild.description}
        style:top="{S.panelHead + 12}px" style:left="{S.pad}px" style:width="{IN}px" style:height="{factsY - S.panelHead - 24}px"
      >{guild.description || "No description yet."}</div>
      <div class="pgs-rule" style:top="{factsY - 6}px" style:left="{S.pad}px" style:width="{IN}px"></div>
      {#each facts as f, i (f.k)}
        <div class="pgs-fact" style:top="{factsY + i * FACT_H}px" style:left="{S.pad}px" style:width="{IN}px" style:height="{FACT_H}px">
          <span>{f.k}</span><b style:color={f.color}>{f.v}</b>
        </div>
      {/each}
    {/if}
  </PcPanel>

  {@render children?.()}
</Box>

<style>
  .pgs-emblem { position: absolute; object-fit: contain; pointer-events: none; }
  .pgs-name { position: absolute; text-align: center; font: 700 28px/36px Cinzel, Georgia, serif; color: var(--ob-title); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  .pgs-sub { position: absolute; text-align: center; font: 600 16px/22px Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; pointer-events: none; }
  .pgs-sub b { font: 700 16px Cinzel, Georgia, serif; color: var(--ob-head); margin-right: 6px; }
  .pgs-tile { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; pointer-events: none; }
  .pgs-tile b { font: 700 22px/1.1 Manrope, sans-serif; color: var(--ob-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pgs-tile span { font: 600 16px/1.1 Manrope, sans-serif; color: var(--ob-muted); }
  .pgs-desc { position: absolute; font: 500 16px/22px Manrope, sans-serif; color: var(--ob-ink); overflow-x: hidden; overflow-y: auto; overflow-wrap: anywhere; white-space: pre-line; pointer-events: auto; }
  .pgs-desc-none { color: var(--ob-muted); }
  .pgs-rule { position: absolute; height: 1px; background: var(--ob-line); pointer-events: none; }
  .pgs-fact { position: absolute; display: flex; align-items: center; justify-content: space-between; gap: 12px; font: 600 16px/22px Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; pointer-events: none; }
  .pgs-fact b { font-weight: 700; color: var(--ob-ink); overflow: hidden; text-overflow: ellipsis; }
</style>
