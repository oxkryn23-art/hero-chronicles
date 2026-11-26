<script lang="ts">
  /**
   * WorldMapTest.svelte — standalone harness for the world map (Start.js).
   * Reachable at ?worldmap=1 (like ?fliptest=1 / ?anim=1). Verifies the Phaser
   * scene + its rule-driven progression (UNLOCK_RULES / checkUnlocks) in
   * isolation, simulating a completely fresh account (nothing unlocked yet):
   *   - onReady → scene.checkUnlocks({}) → nelychbo's rule (`() => true`)
   *     unlocks with its reveal animation, exactly like the real app's first
   *     map open
   *   - a "Simulate: beat Nightfallen boss" / "Simulate: reach level 10"
   *     button re-runs checkUnlocks with that fact set, unlocking
   *     hellvorge / arena the same way the real app would after a battle win
   *     or a level-up
   *   - region:enter → toast (no stage-select screen here)
   *   - a locked click does nothing (no denied event — Start.js doesn't emit one)
   */
  import WorldMapScene from "./WorldMapScene.svelte";
  import { REGIONS } from "./world/worldRegions.js";

  const NAMES: Record<string, string> = Object.fromEntries(REGIONS.map((r) => [r.id, r.name]));

  let toast = $state("");
  let toastT: any = null;
  function showToast(msg: string) {
    toast = msg;
    clearTimeout(toastT);
    toastT = setTimeout(() => (toast = ""), 2600);
  }

  // fresh account: nothing unlocked yet — checkUnlocks() below does the rest
  const progress = { unlocked: [] as string[] };
  let api: any = $state();
  let beatBoss = $state(false);
  let level10 = $state(false);

  function onEnter(id: string) {
    console.log("[worldmap] region:enter", id);
    showToast(`▶ Enter ${NAMES[id] ?? id}`);
  }

  async function runChecks() {
    // The shared rules' own facts (src/game/regions.ts): a nelychbo-1 win, level 10.
    const ctx = { dungeonWins: beatBoss ? { "nelychbo-1": 1 } : {}, playerLevel: level10 ? 10 : 1 };
    const unlocked: string[] = await api?.checkUnlocks(ctx);
    if (unlocked?.length) showToast(`🔓 Unlocked: ${unlocked.map((id) => NAMES[id] ?? id).join(", ")}`);
  }

  function onReady() {
    runChecks();
  }
</script>

<div class="wmtest">
  <WorldMapScene {progress} flyInto={[]} {onEnter} {onReady} bind:api />
  <div class="hud">
    <span class="tag">World Map test</span>
    <button class="x" onclick={() => (location.href = "/")} aria-label="Close">✕</button>
  </div>
  <div class="sim">
    <button onclick={() => { beatBoss = true; runChecks(); }} disabled={beatBoss}>Simulate: beat Nightfallen boss</button>
    <button onclick={() => { level10 = true; runChecks(); }} disabled={level10}>Simulate: reach level 10</button>
  </div>
  {#if toast}<div class="toast">{toast}</div>{/if}
</div>

<style>
  .wmtest { position: fixed; inset: 0; z-index: 1000; background: #05070d; }
  .hud { position: absolute; left: 12px; top: 12px; right: 12px; display: flex; justify-content: space-between; align-items: center; pointer-events: none; z-index: 5; }
  .tag { font: 700 11px Manrope, sans-serif; color: rgba(255,217,130,0.8); background: rgba(0,0,0,0.55); padding: 4px 9px; border-radius: 6px; }
  .x { pointer-events: auto; width: 34px; height: 34px; border-radius: 50%; border: 1px solid rgba(232,196,118,0.5); background: rgba(10,10,10,0.7); color: #f3e2bf; font: 700 14px sans-serif; cursor: var(--cursor-pointer); }
  .sim { position: absolute; left: 12px; bottom: 12px; z-index: 5; display: flex; gap: 8px; }
  .sim button {
    pointer-events: auto; font: 700 12px Manrope, sans-serif; color: #f3e2bf;
    background: rgba(10,10,10,0.72); border: 1px solid rgba(232,196,118,0.5);
    border-radius: 8px; padding: 8px 12px; cursor: var(--cursor-pointer);
  }
  .sim button:disabled { opacity: 0.4; cursor: var(--cursor); }
  .toast {
    position: absolute; left: 50%; bottom: 40px; transform: translateX(-50%); z-index: 6;
    font: 700 14px Manrope, sans-serif; color: #f6e3b4; background: rgba(12,11,9,0.92);
    border: 1px solid rgba(232,196,118,0.5); border-radius: 10px; padding: 10px 18px; white-space: nowrap;
  }
</style>
