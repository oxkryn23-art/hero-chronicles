<script lang="ts">
  /**
   * The spell window - one look for monsters and heroes (2026-10-09, the
   * developer's spec): the kit's silver line frame on black, the spell's icon
   * in the shared ornate square, its name, AoE / single target with the
   * cooldown, its buff or debuff in one line, and a one-sentence lore line.
   *
   * Everything but the lore and the icon comes from the kit's own data
   * (`skillCard.ts`), so a changed spell changes its window by itself. The
   * lore (`skillLore.ts`) and the icons (`skillIcons.ts`) are placeholders.
   *
   * The icon sits in its socket, with the caster's element as light on the
   * socket's edge (`SpellIconArt`: weaker for a monster).
   *
   * The frame is `time-best-box.png` drawn as a border image: its corners at
   * their own shape, only the plain sides stretched, the transparent margin
   * of the file outside the box (`border-image-outset`). Drawn in place on
   * Heroes (`inline`) the window has NO frame, no black behind it and no icon
   * square - the icon is already in the screen's own gold slot above it, so
   * only the text is left (the developer, 2026-10-12: "the icon only in the
   * gold frame that is already there, the name and description below it as
   * text, no other frame or box").
   *
   * The popup has no Close button: it is a tooltip, opened by hovering or
   * pressing its spell and closed when the pointer leaves or a press lands
   * anywhere else (UnitStats owns that). Its frame hugs its content: as wide
   * as its lines need, up to a cap, at a smaller frame scale than before
   * (2026-10-12).
   *
   * The square is always filled: a spell with no icon of its own still gets
   * its socket (SpellIconArt with no art).
   */
  import type { SkillRef } from "./api";
  import { skillReach, skillCooldown, skillEffectLine } from "./skillCard";
  import { skillLore } from "./skillLore";
  import { skillIconUrl } from "./skillIcons";
  import SpellIconArt from "./SpellIconArt.svelte";
  import { KIT_UNIT_WINDOW } from "./featureFlags";

  let {
    skill,
    inline = false,
  }: {
    skill: SkillRef;
    /** Drawn in place on a screen (Heroes) rather than as a floating popup. */
    inline?: boolean;
  } = $props();

  const icon = $derived(skillIconUrl(skill.id));
  const effect = $derived(skillEffectLine(skill));
  const lore = $derived(skillLore(skill.id));
</script>

<div class="skillinfo" class:inline class:kit={KIT_UNIT_WINDOW} role="tooltip" aria-label="{skill.name} details">
  <div class="sitop">
    {#if !inline}
      <div class="siicon">
        <div class="siart"><SpellIconArt src={icon} /></div>
      </div>
    {/if}
    <div class="sihead">
      <span class="siname">{skill.name}</span>
      <span class="simeta">{skillReach(skill)} · {skillCooldown(skill)}</span>
    </div>
  </div>

  <div class="sirule" aria-hidden="true"></div>

  {#if effect}<p class="sieffect">{effect}</p>{/if}
  {#if lore}<p class="silore">{lore}</p>{/if}
</div>

<style>
  .skillinfo {
    /* --s: the frame art's scale (time-best-box.png's own pixels -> CSS px);
       the file is twice its first size since 2026-10-12, so half the scale;
       0.25 since the window hugs its content (was 0.31) */
    --s: 0.25;
    --edge: calc(120px * var(--s));
    position: relative; isolation: isolate; box-sizing: border-box;
    /* as wide as its lines, never wider than the cap: the frame fits the text */
    width: max-content; max-width: min(330px, 84vw);
    display: flex; flex-direction: column; gap: 8px;
    padding: calc(var(--edge) + 4px) calc(var(--edge) + 6px) calc(var(--edge) + 6px);
    font-family: Manrope, sans-serif; text-align: left;
    filter: drop-shadow(0 10px 22px rgba(0, 0, 0, 0.7));
  }
  .skillinfo.inline { width: 100%; max-width: none; filter: none; padding: 0; }
  .skillinfo.inline::before, .skillinfo.inline::after { content: none; }
  /* the black inside the line */
  .skillinfo::before {
    content: ""; position: absolute; z-index: -1; inset: 5px; border-radius: 10px;
    background: #050506;
  }
  /* the frame, over everything (only its lines are opaque) */
  .skillinfo::after {
    content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none;
    border-style: solid; border-width: var(--edge);
    border-image-source: url("/ui/nelychbo2/time-best-box.png?v=2");
    /* the file: 1154x866 (the 577x433 render upscaled x2 by Leonardo, its
       silver lines evened and brightened and its diamonds deepened, the
       developer's ask of 2026-10-12), the frame's box 78..1078 x 152..626,
       corners 120 px */
    border-image-slice: 272 196 360 198;
    border-image-width: calc(272px * var(--s)) calc(196px * var(--s)) calc(360px * var(--s)) calc(198px * var(--s));
    border-image-outset: calc(152px * var(--s)) calc(76px * var(--s)) calc(240px * var(--s)) calc(78px * var(--s));
    border-image-repeat: stretch;
  }

  .sitop { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .siicon { position: relative; flex: 0 0 auto; width: 58px; height: 58px; }
  /* the spell's tile: its line is SpellIconArt's, as everywhere */
  .siart { position: absolute; inset: 0; }

  .sihead { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .siname {
    font-family: Cinzel, serif; font-weight: 800; font-size: 17px; letter-spacing: 0.03em;
    color: #eef1f6; text-shadow: 0 1px 3px #000;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .simeta { font-weight: 600; font-size: 12px; color: #9fb0c8; white-space: nowrap; }

  /* a thin silver rule, the line the unit window draws between its rows */
  .sirule { height: 1px; background: linear-gradient(90deg, transparent, rgba(205, 218, 232, 0.45), transparent); }

  .sieffect { margin: 0; font-weight: 700; font-size: 13px; line-height: 1.35; color: #dfe7f1; }
  .silore { margin: 0; font-style: italic; font-size: 12px; line-height: 1.4; color: #8e98a6; }

  /* A spell's window on the PC kit: its lines and words, at the kit's floor (it is drawn in a scaled window). */
  :global(html.pc) .skillinfo.kit:not(.inline) { padding: 16px 18px; max-width: 400px; filter: none; }
  :global(html.pc) .skillinfo.kit:not(.inline)::before { inset: 0; border-radius: 0; background: var(--ob-tip-solid); box-shadow: inset 0 0 0 1px var(--ob-line2), 0 10px 22px rgba(0, 0, 0, 0.7); }
  :global(html.pc) .skillinfo.kit:not(.inline)::after { content: none; }
  :global(html.pc) .skillinfo.kit:not(.inline) .siname { font-weight: 700; font-size: 19px; color: var(--ob-title); }
  :global(html.pc) .skillinfo.kit:not(.inline) .simeta { font-size: 16px; color: var(--ob-muted); }
  :global(html.pc) .skillinfo.kit:not(.inline) .sirule { background: var(--ob-line); }
  :global(html.pc) .skillinfo.kit:not(.inline) .sieffect { font-size: 16px; color: var(--ob-ink); }
  :global(html.pc) .skillinfo.kit:not(.inline) .silore { font-size: 16px; color: var(--ob-muted); }

  /* drawn in place on a screen's big panel (Heroes): the same lines, larger */
  .inline { gap: 12px; }
  .inline .siname { font-size: 24px; }
  .inline .simeta { font-size: 15px; }
  .inline .sieffect { font-size: 17px; }
  .inline .silore { font-size: 15px; }
</style>
