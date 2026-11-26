<script lang="ts">
  // ── SPRITESHEET + FLIP TEST — a throwaway scene to confirm a Blender
  // spritesheet loads/animates AND that setFlipX mirrors it correctly both
  // ways, before building the rest of the fight. Two instances side by side on
  // a dark bg: LEFT normal (faces right), RIGHT flipped (setFlipX true). Both
  // origin on the FEET + an ellipse ground shadow + a label.
  //
  // Open directly at:  http://localhost:5173/?fliptest=1
  let { onClose = () => {} }: { onClose?: () => void } = $props();

  // ── tunables ──
  const SHEET = "/sprites/mage_hit.png";
  const FRAME_W = 212;
  const FRAME_H = 440;
  const FRAME_COUNT = 30;
  const FRAME_RATE = 24;

  let stageEl = $state<HTMLDivElement | null>(null);
  let status = $state("loading…");

  $effect(() => {
    const container = stageEl;
    if (!container) return;
    let game: any = null;
    let disposed = false;

    (async () => {
      const probe = document.createElement("canvas");
      if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) { status = "WebGL unavailable."; return; }
      const Phaser = (await import("phaser")).default;
      if (disposed || !container) return;

      class Test extends Phaser.Scene {
        preload() {
          this.load.spritesheet("mage_hit", SHEET, { frameWidth: FRAME_W, frameHeight: FRAME_H });
          this.load.on("loaderror", () => { status = `Failed to load ${SHEET}`; });
        }
        create() {
          const W = this.scale.width, H = this.scale.height;
          const groundY = H * 0.86; // both stand here

          // "hit" animation: frames 0..29, 24 fps, looping so it's easy to watch
          this.anims.create({
            key: "hit",
            frames: this.anims.generateFrameNumbers("mage_hit", { start: 0, end: FRAME_COUNT - 1 }),
            frameRate: FRAME_RATE,
            repeat: -1,
          });

          const scale = Math.min(1, (H * 0.62) / FRAME_H);
          const leftX = W * 0.32, rightX = W * 0.68;

          const shadow = (x: number) => {
            const s = this.add.ellipse(x, groundY + 2, FRAME_W * scale * 0.55, FRAME_W * scale * 0.2, 0x000000, 0.45);
            s.setDepth(0);
          };
          shadow(leftX);
          shadow(rightX);

          // LEFT — normal (faces right)
          const normal = this.add.sprite(leftX, groundY, "mage_hit").setOrigin(0.5, 1).setScale(scale).setDepth(1);
          normal.play("hit");

          // RIGHT — same sheet, MIRRORED via setFlipX(true)
          const flipped = this.add.sprite(rightX, groundY, "mage_hit").setOrigin(0.5, 1).setScale(scale).setDepth(1);
          flipped.setFlipX(true);
          flipped.play("hit");

          // labels under the feet
          const label = (x: number, text: string) =>
            this.add.text(x, groundY + 24, text, { color: "#f3e2bf", fontFamily: "Manrope, sans-serif", fontSize: "18px", fontStyle: "700" }).setOrigin(0.5, 0);
          label(leftX, "normal");
          label(rightX, "flipped");

          (window as any).__flipTest = { normalFlipX: () => normal.flipX, flippedFlipX: () => flipped.flipX, anim: () => normal.anims.currentAnim?.key, originY: () => normal.originY };
          status = `Playing "hit" — ${FRAME_COUNT} frames @ ${FRAME_RATE}fps · normal + flipped.`;
        }
      }

      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: container,
        width: container.clientWidth || 900,
        height: container.clientHeight || 600,
        backgroundColor: "#14141c",
        scene: Test,
        scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
      });
    })().catch((e) => { status = "Failed: " + (e as Error).message; console.error("[fliptest]", e); });

    return () => {
      disposed = true;
      try { game?.destroy(true); } catch { /* noop */ }
      delete (window as any).__flipTest;
    };
  });
</script>

<div class="wrap">
  <button class="close" onclick={onClose} aria-label="Close">✕</button>
  <div class="title">🧪 Spritesheet + Flip Test — mage_hit</div>
  <div class="stage" bind:this={stageEl}></div>
  <div class="status">{status}</div>
</div>

<style>
  .wrap { position: fixed; inset: 0; z-index: 970; background: #0b0b12; color: #e8e2d0; display: flex; flex-direction: column; padding: 12px; }
  .close { position: absolute; right: 14px; top: 12px; width: 32px; height: 32px; border-radius: 50%; border: 1px solid rgba(232,196,118,0.5); background: rgba(10,10,10,0.7); color: #f3e2bf; cursor: var(--cursor-pointer); z-index: 2; }
  .title { font: 800 15px Manrope, sans-serif; color: #ffd982; margin: 2px 0 10px; }
  .stage { flex: 1; min-height: 0; background: #14141c; border-radius: 10px; overflow: hidden; }
  .status { margin-top: 8px; font: 600 12px Manrope, sans-serif; color: #9fe0a0; }
</style>
