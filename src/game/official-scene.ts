import { TrackedStore } from "./repository";
import type { Persistable } from "./repository";
import { mergeScenePatch, type ScenePatch } from "./official-scene-patch";

// Server-side store for Sprite Lab "official scenes" (the designer-authored
// battle backdrop + figure positions per `<dungeon>-<location>-<part>` key).
// The scene payload is OPAQUE to the server (a web-shaped JSON blob) — the
// server just persists it keyed by string and hands it back, so every client
// (any port / browser / device) sees the same authored scenes. This replaces
// the per-origin localStorage-only approach that broke when the designer
// published on one port and played on another.
export class OfficialSceneStore extends TrackedStore implements Persistable {
  private scenes = new Map<string, unknown>();

  get(key: string): unknown {
    return this.scenes.get(key);
  }

  all(): Record<string, unknown> {
    return Object.fromEntries(this.scenes);
  }

  set(key: string, scene: unknown): void {
    this.touch();
    this.scenes.set(key, scene);
  }

  /**
   * `patch` applied onto the scene held at `key` (official-scene-patch.ts):
   * the scene it makes, or why it was refused - then nothing is stored.
   */
  patch(key: string, patch: ScenePatch, now: number): Record<string, unknown> | string {
    const out = mergeScenePatch(this.scenes.get(key), patch, now);
    if (typeof out !== "string") this.set(key, out);
    return out;
  }

  remove(key: string): void {
    this.touch();
    this.scenes.delete(key);
  }

  serialize(): unknown {
    return this.all();
  }

  hydrate(data: unknown): void {
    this.touch();
    if (data && typeof data === "object") {
      for (const [k, v] of Object.entries(data as Record<string, unknown>)) this.scenes.set(k, v);
    }
  }
}
