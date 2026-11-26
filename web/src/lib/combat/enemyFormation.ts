/**
 * WHO IS THE BOSS OF A WAVE, AND WHERE EACH ENEMY STANDS (Battle.svelte enemySlots).
 *
 * The boss is the unit the SERVER marks (`UnitView.boss`, from the dungeon config's
 * `DungeonEnemy.boss` - scene-dungeon.ts gives the mark to the scene's figure of that
 * hero). A wave nobody is marked in keeps the old rule: its unit with the most HP, the
 * first of equals in the server's order (2026-08-31, picked from the whole wave dead or
 * alive since 2026-10-04 so the title never moves).
 *
 * Where they stand: on a PUBLISHED DUNGEON SCENE the wave stands in the server's order,
 * which is the scene's slot order (scene-dungeon.ts sorts the figures by slot), because
 * enemy slot i of the scene is drawn at the i-th enemy - the developer put the boss where
 * he wanted him. Without a scene the boss is moved to the middle of the arc, as ever.
 *
 * Until 2026-11-11 the boss went to the middle on a scene too, and the scene's spot for
 * slot i then went to whoever the reorder had put at i: on nelychbo-8-3 (lich in slot 0,
 * the centre, at 2x; a bone golem in slots 1 and 2) the first bone golem stood in the
 * lich's spot at the lich's size and the lich stood small on the left (the developer:
 * "the Iron Golem boss instead of the Lich King"). Measured with
 * tools/battle_viewport/pve_scenes.cjs.
 */
export type FormationUnit = { maxHp: number; boss?: boolean };

export function enemyFormation<U extends FormationUnit>(
  list: readonly U[],
  o: { lastWave: boolean; scenePlaced: boolean; isBoss?: (u: U) => boolean },
): { ordered: U[]; boss: U | null } {
  if (!o.lastWave) return { ordered: [...list], boss: null };
  const marked = o.isBoss ?? ((u: U) => u.boss === true);
  const boss = list.find(marked) ?? (list.length ? list.reduce((a, b) => (b.maxHp > a.maxHp ? b : a)) : null);
  if (!boss || o.scenePlaced || list.length <= 1) return { ordered: [...list], boss };
  const ordered = list.filter((u) => u !== boss);
  ordered.splice(Math.floor(list.length / 2), 0, boss); // boss -> centre
  return { ordered, boss };
}
