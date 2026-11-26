<script lang="ts">
  // A self-contained stylized SVG character (alpha placeholder art — final is 3D).
  // One chibi figure parameterized by a per-name palette + accessory/weapon, so
  // each hero/monster reads distinctly at a glance. No external assets.
  import type { Element } from "./api";

  let {
    name,
    element = null,
    dead = false,
    acting = false,
    size = 82,
  }: { name: string; element?: Element | null; dead?: boolean; acting?: boolean; size?: number } = $props();

  type Pal = { skin: string; robe: string; trim: string };
  const PAL: Record<string, Pal> = {
    Knight: { skin: "#e8c9a0", robe: "#5b7fb6", trim: "#cfe0ff" },
    Cleric: { skin: "#f0d4ad", robe: "#eef2ec", trim: "#7fd6b0" },
    Rogue: { skin: "#d9b894", robe: "#7a2f3a", trim: "#2a2026" },
    Mage: { skin: "#ecd2b4", robe: "#46357d", trim: "#b59bff" },
    Goblin: { skin: "#7bbf63", robe: "#566f3c", trim: "#3d5a2a" },
    Orc: { skin: "#74a25b", robe: "#7a5b39", trim: "#4a3a24" },
    Shaman: { skin: "#86c2b0", robe: "#2f6f7a", trim: "#bfe9df" },
    Ogre: { skin: "#b58767", robe: "#6e4a3a", trim: "#3f2a20" },
  };
  const pal = $derived(PAL[name] ?? { skin: "#cdb", robe: "#7a7a86", trim: "#cccccc" });
  const tusks = $derived(name === "Orc" || name === "Ogre");
  // lightning/light/dark deliberately match heroAnims.ts's own ELEMENT_COLORS
  // (a separate, dev-tool-only tint set) for the 3 elements both happen to
  // cover — no functional link between the two, just a sensible shared choice.
  const elemColor: Record<Element, string> = {
    fire: "#ff6b4a", water: "#4aa8ff", wind: "#5fe0a0", earth: "#8b5a2b",
    ice: "#a8e8ff", lightning: "#ffe14d", light: "#ffe9a8", dark: "#9b6bff",
  };
</script>

<svg viewBox="0 0 100 120" width={size} height={size * 1.2} class="sprite" class:dead class:acting>
  {#if element}
    <ellipse cx="50" cy="60" rx="40" ry="44" fill={elemColor[element]} opacity="0.10" />
  {/if}
  <!-- ground shadow -->
  <ellipse cx="50" cy="112" rx="26" ry="6" fill="#000" opacity="0.25" />

  <!-- legs -->
  <rect x="38" y="86" width="10" height="22" rx="5" fill={pal.trim} />
  <rect x="52" y="86" width="10" height="22" rx="5" fill={pal.trim} />

  <!-- body / robe -->
  <path d="M30 58 Q50 50 70 58 L74 92 Q50 100 26 92 Z" fill={pal.robe} stroke="#0003" stroke-width="1.5" />
  <!-- collar / trim -->
  <path d="M38 60 Q50 56 62 60 L60 70 Q50 66 40 70 Z" fill={pal.trim} opacity="0.9" />

  <!-- arms -->
  <rect x="22" y="60" width="10" height="26" rx="5" fill={pal.robe} />
  <rect x="68" y="60" width="10" height="26" rx="5" fill={pal.robe} />
  <circle cx="27" cy="86" r="5" fill={pal.skin} />
  <circle cx="73" cy="86" r="5" fill={pal.skin} />

  <!-- head -->
  <circle cx="50" cy="40" r="20" fill={pal.skin} stroke="#0002" stroke-width="1.5" />
  <!-- eyes -->
  <circle cx="43" cy="40" r="2.6" fill="#241c22" />
  <circle cx="57" cy="40" r="2.6" fill="#241c22" />

  {#if tusks}
    <path d="M44 50 l-2 6 4 -2 Z" fill="#fff" /><path d="M56 50 l2 6 -4 -2 Z" fill="#fff" />
  {/if}

  {#if name === "Knight"}
    <!-- helmet -->
    <path d="M30 38 Q50 16 70 38 L70 30 Q50 12 30 30 Z" fill={pal.trim} />
    <rect x="46" y="22" width="8" height="14" rx="3" fill="#e25555" />
    <!-- sword -->
    <rect x="78" y="40" width="5" height="44" rx="2" fill="#d7dce6" transform="rotate(18 80 60)" />
    <rect x="74" y="60" width="13" height="5" rx="2" fill="#9aa3b2" transform="rotate(18 80 60)" />
  {:else if name === "Cleric"}
    <path d="M30 34 Q50 18 70 34 L66 30 Q50 16 34 30 Z" fill={pal.trim} />
    <!-- halo -->
    <ellipse cx="50" cy="16" rx="14" ry="4" fill="none" stroke="#f4d35e" stroke-width="2.5" />
    <!-- staff + orb -->
    <rect x="78" y="34" width="4" height="52" rx="2" fill="#caa46a" />
    <circle cx="80" cy="32" r="6" fill="#7fd6b0" />
  {:else if name === "Rogue"}
    <!-- hood -->
    <path d="M28 42 Q50 8 72 42 L66 44 Q50 22 34 44 Z" fill={pal.trim} />
    <path d="M32 40 Q50 26 68 40 L64 46 Q50 36 36 46 Z" fill={pal.robe} />
    <!-- daggers -->
    <path d="M20 64 l8 -8 3 3 -8 8 Z" fill="#cfd6e2" /><path d="M80 64 l-8 -8 -3 3 8 8 Z" fill="#cfd6e2" />
  {:else if name === "Mage"}
    <!-- pointed wizard hat -->
    <path d="M30 36 Q50 30 70 36 L62 34 Q50 -6 38 34 Z" fill={pal.robe} stroke="#0003" stroke-width="1.5" />
    <path d="M28 36 q22 -8 44 0 l0 5 q-22 -7 -44 0 Z" fill={pal.trim} />
    <circle cx="50" cy="6" r="3.5" fill="#f4d35e" />
    <!-- orb staff -->
    <rect x="78" y="40" width="4" height="48" rx="2" fill="#6b5630" />
    <circle cx="80" cy="38" r="7" fill={pal.trim} />
    <circle cx="80" cy="38" r="3" fill="#fff" opacity="0.8" />
  {:else if name === "Goblin"}
    <!-- ears -->
    <path d="M30 40 l-12 -6 6 12 Z" fill={pal.skin} /><path d="M70 40 l12 -6 -6 12 Z" fill={pal.skin} />
    <!-- club -->
    <rect x="76" y="52" width="5" height="32" rx="2" fill="#7a5b39" transform="rotate(20 78 68)" />
    <circle cx="83" cy="50" r="7" fill="#6b4e30" />
  {:else if name === "Shaman"}
    <!-- mask + headdress -->
    <path d="M30 34 Q50 14 70 34 L70 26 Q50 10 30 26 Z" fill={pal.trim} />
    <path d="M44 36 h12 v6 h-12 Z" fill="#234" opacity="0.5" />
    <!-- totem staff -->
    <rect x="78" y="30" width="4" height="56" rx="2" fill="#caa46a" />
    <path d="M74 30 h12 l-6 -10 Z" fill="#bfe9df" />
  {:else if name === "Orc"}
    <!-- mohawk + axe -->
    <path d="M44 22 q6 -14 12 0 Z" fill="#3a2e22" />
    <rect x="78" y="40" width="5" height="44" rx="2" fill="#5a4632" transform="rotate(16 80 60)" />
    <path d="M82 40 q14 4 6 18 q-10 -2 -10 -10 Z" fill="#9aa3b2" transform="rotate(16 80 60)" />
  {:else if name === "Ogre"}
    <!-- horns + big club -->
    <path d="M34 26 q-4 -12 4 -10 q2 6 -1 12 Z" fill="#e9e2d4" />
    <path d="M66 26 q4 -12 -4 -10 q-2 6 1 12 Z" fill="#e9e2d4" />
    <rect x="74" y="46" width="8" height="40" rx="3" fill="#6e4a3a" transform="rotate(22 78 66)" />
    <circle cx="86" cy="44" r="10" fill="#5a3c2e" />
  {/if}
</svg>

<style>
  .sprite { display: block; }
  .sprite.acting { animation: lunge 0.5s ease; }
  /* A defeated hero lies on the ground (faded) — left there for a future revive. */
  .sprite.dead { opacity: 0.5; filter: grayscale(0.85); transform: rotate(82deg) translateY(6px); transform-origin: 50% 70%; }
  @keyframes lunge {
    0%, 100% { transform: translateY(0); }
    40% { transform: translateY(-8px) scale(1.05); }
  }
</style>
