/**
 * The Arena's minigames switched back on, for the tests of the minigames
 * themselves. The game's default is off (config.ts pvp.minigame.enabled, the
 * designer, 2026-11-11); the code stays so one line brings them back, and
 * these tests keep that code honest meanwhile.
 */
import type { GameConfig } from "../../src/game/types";

export function withMinigames(config: GameConfig): GameConfig {
  return { ...config, pvp: { ...config.pvp, minigame: { ...config.pvp.minigame, enabled: true } } };
}
