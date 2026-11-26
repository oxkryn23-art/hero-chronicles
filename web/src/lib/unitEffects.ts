/**
 * unitEffects.ts — buff/debuff registry + per-unit effect model.
 *
 * A faithful TS port of the developer's engine-agnostic `Effects.js`
 * (`Effects.phaser.js`, kept as the reference). One source of truth for
 * buffs/debuffs that the bar UI + (demo) combat both read. Wire a bar and the
 * icon row updates itself on every change.
 *
 * NOTE: the real game already has a full buff/debuff ENGINE
 * (`src/engine/effects.ts`) — this is the CLIENT display model for the Sprite
 * Lab (which has no real combat). DoT here is 5% max HP per stack per turn, per
 * the developer's registry.
 */

export type EffectKey =
  | "atk-up" | "def-up" | "spd-up"
  | "atk-down" | "def-down" | "spd-down"
  | "dot-burn" | "dot-poison" | "dot-bleed"
  | "stun";

export interface EffectDef { type: "buff" | "debuff"; stackable?: boolean; dot?: number; control?: boolean; }

export const EFFECTS: Record<EffectKey, EffectDef> = {
  "atk-up": { type: "buff", stackable: false },
  "def-up": { type: "buff", stackable: false },
  "spd-up": { type: "buff", stackable: false },
  "atk-down": { type: "debuff", stackable: false },
  "def-down": { type: "debuff", stackable: false },
  "spd-down": { type: "debuff", stackable: false },
  "dot-burn": { type: "debuff", stackable: true, dot: 0.05 },
  "dot-poison": { type: "debuff", stackable: true, dot: 0.05 },
  "dot-bleed": { type: "debuff", stackable: true, dot: 0.05 },
  "stun": { type: "debuff", stackable: false, control: true },
};

export const isBuff = (k: EffectKey) => EFFECTS[k]?.type === "buff";
export const isDebuff = (k: EffectKey) => EFFECTS[k]?.type === "debuff";

export interface ActiveEffect { key: EffectKey; turns: number; stacks: number; }
/** minimal bar interface the model syncs into */
export interface EffectBar { setEffects(list: ActiveEffect[]): void; }

export class UnitEffects {
  maxHp: number;
  bar: EffectBar | null;
  list: ActiveEffect[] = [];

  constructor(maxHp: number, bar: EffectBar | null = null) {
    this.maxHp = maxHp;
    this.bar = bar;
  }

  attachBar(bar: EffectBar) { this.bar = bar; this._sync(); return this; }

  /** Add/refresh an effect. Debuffs: do the ACC vs RES roll in combat BEFORE this. */
  add(key: EffectKey, turns: number, stacks = 1) {
    const def = EFFECTS[key];
    if (!def) { console.warn("Unknown effect:", key); return this; }
    const ex = this.list.find((e) => e.key === key);
    if (ex) {
      ex.turns = Math.max(ex.turns, turns);
      if (def.stackable) ex.stacks = Math.min((ex.stacks || 1) + stacks, 99);
    } else {
      this.list.push({ key, turns, stacks: def.stackable ? stacks : 1 });
    }
    this._sync();
    return this;
  }

  remove(key: EffectKey) { this.list = this.list.filter((e) => e.key !== key); this._sync(); return this; }
  clear() { this.list = []; this._sync(); return this; }
  has(key: EffectKey) { return this.list.some((e) => e.key === key); }
  get(key: EffectKey) { return this.list.find((e) => e.key === key) || null; }
  removeType(type: "buff" | "debuff") { this.list = this.list.filter((e) => EFFECTS[e.key].type !== type); this._sync(); return this; }
  /** Cleanse: strip all debuffs (a future hero/boss skill). Buffs are kept. */
  cleanse() { return this.removeType("debuff"); }
  isStunned() { return this.list.some((e) => EFFECTS[e.key]?.control); }

  /** Total DoT damage this turn (no state change). */
  dotDamage() {
    let dot = 0;
    for (const e of this.list) { const d = EFFECTS[e.key].dot; if (d) dot += this.maxHp * d * (e.stacks || 1); }
    return Math.round(dot);
  }

  /** Start of the unit's turn: returns DoT to apply AND decrements all durations. */
  tick() { const dot = this.dotDamage(); this.decrement(); return dot; }

  decrement() {
    this.list.forEach((e) => (e.turns -= 1));
    this.list = this.list.filter((e) => e.turns > 0);
    this._sync();
    return this;
  }

  /** buffs first, then debuffs, then insertion order. */
  sorted(): ActiveEffect[] {
    return this.list
      .map((e, i) => ({ e, i }))
      .sort((a, b) => (isBuff(a.e.key) ? 0 : 1) - (isBuff(b.e.key) ? 0 : 1) || a.i - b.i)
      .map((x) => x.e);
  }

  _sync() { this.bar?.setEffects(this.sorted()); }
}
