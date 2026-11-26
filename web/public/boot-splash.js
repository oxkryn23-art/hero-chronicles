// index.html's boot splash: what moves on it before the game's script has come.
// A file of its own because the CSP allows no inline script (no onload attribute either), and async so it never
// holds up the first paint. Without it the splash still shows its blurred picture, its mist and an empty line.
//
//  - the sharp plate fades in over the blurred copy once it has arrived (at once if cached); the title (text in
//    Cinzel) and the line's words once the face has (at once if it was already there);
//  - the line: the app tells it the stage of the load it is in (floor, ceiling) and it creeps toward the stage's end
//    as loadingRing.ts's ringProgress does, never past CREEP_SHARE of it, never backwards. Before the app has said
//    anything the stage is the game's own script, 0 to SCRIPT_END;
//  - the end: finish() runs the line to 100 %, holds, fades the splash and removes it (loadingRing.ts FINISH).
//
// window.__boot is its whole interface (src/lib/boot/bootSplash.ts types it and queues calls made before it is here).
(function () {
  var el = document.getElementById("boot-splash");
  if (!el || window.__boot) return;
  // loadingRing.ts's numbers - src/lib/boot/bootSplash.test.ts holds them equal
  var EASE_MS = 220, CREEP_MS = 2500, CREEP_SHARE = 0.85;
  var FILL_MS = 320, MIN_FILL_MS = 90, HOLD_MS = 160, FADE_MS = 450;
  var SCRIPT_END = 0.5;

  function reveal(img) {
    if (!img) return;
    var on = function () { img.classList.add("in"); };
    // already decoded (a cached visit): up at once, a fade would read as a blink
    if (img.complete && img.naturalWidth) { img.classList.add("now"); on(); }
    else img.addEventListener("load", on);
  }
  reveal(el.querySelector(".bl-plate"));
  // the line's words and the title wait for their face (index.html declares Cinzel inline); 3 s at most, by CSS alone
  var title = el.querySelector(".bl-title");
  var askedAt = Date.now();
  var fontsIn = function () {
    el.classList.add("bl-fonts");
    if (!title) return;
    // already there (a cached visit): up at once, a fade would read as a blink
    if (Date.now() - askedAt < 60) title.classList.add("now");
    title.classList.add("in");
  };
  try {
    if (document.fonts && document.fonts.load) document.fonts.load("600 15px Cinzel", "LOADING 0% HERO CHRONICLES").then(fontsIn, fontsIn);
    else fontsIn();
  } catch (e) { fontsIn(); }

  var msg = el.querySelector(".bl-msg");
  var pct = el.querySelector(".bl-pct");
  var shown = 0, floor = 0, ceiling = SCRIPT_END, last = 0, raf = 0;
  var finishing = false, finishFrom = 0, finishT0 = 0, fadeCbs = [], gone = false;

  function draw() {
    el.style.setProperty("--p", shown.toFixed(4));
    if (pct) pct.textContent = Math.round(shown * 100) + "%";
  }
  function fillMs(from) { return Math.max(MIN_FILL_MS, Math.round(FILL_MS * (1 - Math.min(1, Math.max(0, from))))); }
  function tick(now) {
    raf = 0;
    if (gone) return;
    var dt = last ? Math.min(100, now - last) : 16;
    last = now;
    if (finishing) {
      var t = Math.min(1, (now - finishT0) / fillMs(finishFrom));
      shown = finishFrom + (1 - finishFrom) * (1 - Math.pow(1 - t, 3));
    } else {
      if (floor > shown) {
        var next = shown + (floor - shown) * (1 - Math.exp(-dt / EASE_MS));
        shown = floor - next < 0.002 ? floor : next;
      }
      if (ceiling > floor) {
        var cap = floor + (ceiling - floor) * CREEP_SHARE;
        if (shown < cap) shown = Math.min(cap, shown + (cap - shown) * (1 - Math.exp(-dt / CREEP_MS)));
      }
    }
    draw();
    raf = requestAnimationFrame(tick);
  }
  function kick() { if (!raf && !gone) raf = requestAnimationFrame(tick); }

  window.__boot = {
    el: el,
    /** The stage the load is in: what is done (floor, 0..1), where the stage ends (ceiling), what to say. */
    set: function (f, c, text) {
      if (gone || finishing) return;
      if (typeof f === "number") floor = Math.max(floor, Math.min(1, f));
      if (typeof c === "number") ceiling = Math.max(floor, Math.min(1, c));
      if (text && msg && msg.textContent !== text) msg.textContent = text;
      kick();
    },
    shown: function () { return shown; },
    gone: function () { return gone; },
    /** Called as the fade starts - the screen under it takes over there (the landing adopts the mist). */
    onFade: function (cb) { if (gone) cb(); else fadeCbs.push(cb); },
    /**
     * What it covered is ready: the line runs to 100 %, holds, and the splash fades and goes. `bare` (or a function
     * asked as the fade starts): the screen under it already draws the same picture and mist (the landing), so they
     * are taken away at once and only the shade and the words fade - a fade of two identical pictures would only
     * thin the mist on the way. The end runs on timers, not frames, so a tab in the background still gets there.
     */
    finish: function (bare) {
      if (finishing || gone) return;
      finishing = true;
      el.classList.add("bl-free"); // what it covers can be pressed from here on
      finishFrom = shown;
      finishT0 = performance.now();
      kick();
      setTimeout(function () {
        var b = typeof bare === "function" ? bare() : bare;
        var cbs = fadeCbs; fadeCbs = [];
        for (var i = 0; i < cbs.length; i++) { try { cbs[i](); } catch (e) { console.error(e); } }
        if (b) el.classList.add("bl-bare");
        el.classList.add("bl-out");
        setTimeout(function () {
          gone = true;
          if (raf) cancelAnimationFrame(raf);
          shown = 1; draw();
          el.remove();
        }, FADE_MS);
      }, fillMs(finishFrom) + HOLD_MS);
    },
  };
  draw();
  kick();
})();
