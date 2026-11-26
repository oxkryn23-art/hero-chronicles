// REFERENCE ONLY (developer's Phaser buff/debuff registry + UnitEffects model).
// Ported to unitEffects.ts (engine-agnostic TS) for the Three.js Sprite Lab.
// Effects.js - the effect registry plus the per-unit effect model.
// One source of truth for buffs/debuffs. The UI (UnitStatusBar) and combat both read it.

// type:       'buff' | 'debuff'
// stackable:  may be held more than once (DoTs) -> shown as xN
// dot:        the share of max HP per round PER STACK (e.g. 0.05 = 5%)
// control:    skips the turn (stun)
export const EFFECTS = {
  'atk-up':     { type: 'buff',   stackable: false },
  'def-up':     { type: 'buff',   stackable: false },
  'spd-up':     { type: 'buff',   stackable: false },

  'atk-down':   { type: 'debuff', stackable: false },
  'def-down':   { type: 'debuff', stackable: false },
  'spd-down':   { type: 'debuff', stackable: false },

  'dot-burn':   { type: 'debuff', stackable: true,  dot: 0.05 },
  'dot-poison': { type: 'debuff', stackable: true,  dot: 0.05 },
  'dot-bleed':  { type: 'debuff', stackable: true,  dot: 0.05 },

  'stun':       { type: 'debuff', stackable: false, control: true },
};

export function isBuff(key)   { return EFFECTS[key]?.type === 'buff'; }
export function isDebuff(key) { return EFFECTS[key]?.type === 'debuff'; }

// The effect model of one unit.
// Attach a bar and the UI updates itself on every change.
export class UnitEffects {
  constructor(maxHp, bar = null) {
    this.maxHp = maxHp;
    this.bar = bar;         // UnitStatusBar (optional)
    this.list = [];         // [{ key, turns, stacks }]
  }

  attachBar(bar) { this.bar = bar; this._sync(); return this; }

  // Adds or refreshes an effect. For debuffs, settle ACC vs RES in combat BEFORE calling add.
  add(key, turns, stacks = 1) {
    const def = EFFECTS[key];
    if (!def) { console.warn('Unknown effect:', key); return this; }
    const ex = this.list.find(e => e.key === key);
    if (ex) {
      ex.turns = Math.max(ex.turns, turns);           // refresh the duration
      if (def.stackable) ex.stacks = Math.min((ex.stacks || 1) + stacks, 99);
    } else {
      this.list.push({ key, turns, stacks: def.stackable ? stacks : 1 });
    }
    this._sync();
    return this;
  }

  remove(key)  { this.list = this.list.filter(e => e.key !== key); this._sync(); return this; }
  clear()      { this.list = []; this._sync(); return this; }
  has(key)     { return this.list.some(e => e.key === key); }
  get(key)     { return this.list.find(e => e.key === key) || null; }

  // Cleanse by type (e.g. strip every debuff):
  removeType(type) { this.list = this.list.filter(e => EFFECTS[e.key].type !== type); this._sync(); return this; }

  isStunned()    { return this.list.some(e => EFFECTS[e.key]?.control); }
  isControlled() { return this.isStunned(); }

  // The DoT damage due this round (leaves state alone) - in case combat wants it separately.
  dotDamage() {
    let dot = 0;
    for (const e of this.list) {
      const def = EFFECTS[e.key];
      if (def.dot) dot += this.maxHp * def.dot * (e.stacks || 1);
    }
    return Math.round(dot);
  }

  // Call at the start of a unit's turn: returns the DoT damage to apply
  // AND ALSO drops every effect's duration by 1 and discards the expired ones.
  // (To separate "the DoT tick" from "the countdown", use dotDamage() + decrement().)
  tick() {
    const dot = this.dotDamage();
    this.decrement();
    return dot;
  }

  decrement() {
    this.list.forEach(e => e.turns -= 1);
    this.list = this.list.filter(e => e.turns > 0);
    this._sync();
    return this;
  }

  // Display order: buffs first, then debuffs, otherwise as added.
  sorted() {
    return this.list
      .map((e, i) => ({ e, i }))
      .sort((a, b) => {
        const ta = isBuff(a.e.key) ? 0 : 1, tb = isBuff(b.e.key) ? 0 : 1;
        return ta - tb || a.i - b.i;
      })
      .map(x => x.e);
  }

  _sync() { if (this.bar) this.bar.setEffects(this.sorted()); }
}
