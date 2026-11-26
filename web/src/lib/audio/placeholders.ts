// ===========================================================================
//  placeholders.ts — WHETHER A CUE WITH NO RECORDING MAKES A SOUND.
//
//  Of ~35 cues in cues.ts, three have a real file. The rest are square and saw
//  test tones, written to sound wrong on purpose so nobody has to wonder which
//  ones are finished (see that file's own header). They are also what a player
//  hears: the battle's "music" is a synthetic drone, and it buzzes under every
//  fight.
//
//  So the default is OFF. A cue with no `file` makes no sound at all, and the
//  battle is silent until there is a track to play. The tones are still worth
//  keeping and still worth HEARING — "did that cue fire at all?" is a real
//  question while wiring one up — so they live behind a switch, in the
//  developer's own dev row on the Adventure screen, next to Sprite Lab and
//  Anim Preview. Not in Settings: a player has no use for a control that turns on
//  deliberately-wrong beeps.
//
//  A cue that HAS a file is untouched by any of this. It plays its file, and
//  its tone still covers the gap before the file decodes and the case where
//  the file is missing on a deploy — which is the one place a placeholder
//  being audible is the point (cues.ts's header argues this at length, and it
//  is a different argument from the one above).
//
//  Read at PLAY time, not at boot: flipping the switch has to take effect on
//  the next sound, without reloading.
// ===========================================================================

const KEY = "hc_audio_placeholders";

/** Cached so a play never touches localStorage. `null` = not read yet. */
let cached: boolean | null = null;

/** Are synthetic placeholder tones allowed to make a sound? */
export function placeholderTonesOn(): boolean {
  if (cached === null) {
    try {
      cached = localStorage.getItem(KEY) === "1";
    } catch {
      cached = false; // private mode / blocked storage — off, like the default
    }
  }
  return cached;
}

/** Flip the switch. Persisted, so a session of wiring cues up survives a reload. */
export function setPlaceholderTones(on: boolean): void {
  cached = on;
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* best-effort: the in-memory value still holds for this session */
  }
}

/** Test hook: forget what was read, so a test can set storage and re-read. */
export function _resetPlaceholderCacheForTests(): void {
  cached = null;
}
