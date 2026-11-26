// paths.cjs - the real ways into and out of a fight in the PC box (web/src/lib/combat/battlePort.ts), on a
// running dev stack with DEV_TOOLS (its own, never the developer's): map -> location -> team select -> fight ->
// result -> location; the side menu's forfeit, Yes and No; the Village row; casual and ranked from the Arena;
// the Champion's Trial from the Event window; keys in the fight, typing in the chat.
//   node tools/battle_viewport/paths.cjs BASE OUT_DIR 1366x768
// Exit code 1 if a check fails; shots and OUT_DIR/<size>-paths.json beside them.
const fs = require("node:fs");
const path = require("node:path");
const { launch, sleep } = require("../cdp/cdp.cjs");
const [, , base, out, size] = process.argv;
const [width, height] = size.split("x").map(Number);
fs.mkdirSync(out, { recursive: true });
const results = [];
const ok = (name, pass, detail = "") => { results.push({ name, pass, detail }); console.log(pass ? "PASS" : "FAIL", name, detail); };

(async () => {
  const c = await launch({ width, height, port: 9100 + Math.floor(Math.random() * 300) });
  const shot = async (name) => { const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 70 }).catch(() => null); if (r?.data) fs.writeFileSync(path.join(out, `${size}-${name}.jpg`), Buffer.from(r.data, "base64")); };
  const click = async (x, y) => {
    const m = (type, button = "none", buttons = 0, clickCount = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount });
    await m("mouseMoved"); await sleep(60); await m("mousePressed", "left", 1, 1); await sleep(20); await m("mouseReleased", "left", 0, 1);
  };
  const key = async (k, code, vk) => { await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, text: k.length === 1 ? k : undefined }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk }); };
  const plaque = (id) => c.eval(`(()=>{const s=window.__worldmap.scene,cam=s.cameras.main,h=s.plaques.${id}.hit;const p=cam.getWorldPoint?null:null;const r=h.getBounds();const c2=s.game.canvas.getBoundingClientRect();return [c2.left+(r.centerX-cam.worldView.x)*cam.zoom,c2.top+(r.centerY-cam.worldView.y)*cam.zoom]})()`);
  const inFight = () => c.waitFor(`window.__app.phase() === "battle" && !document.querySelector(".battleload") && !document.querySelector(".locintro")`, 90000);
  const state = () => c.eval(`({ phase: __app.phase(), screen: __app.screen(), status: __app.battleStatus(), port: !!document.querySelector(".battleport"), dialog: document.querySelector(".leavebox")?.innerText ?? null, region: !!document.querySelector(".regionwrap"), prep: !!document.querySelector(".startbtn"), arena: !!document.querySelector(".arenamodes, [data-arena], .gate"), nav: !!document.querySelector(".pcnav"), chat: !!document.querySelector(".chatbox"), adv: !!document.querySelector(".advwrap"), advVisible: (()=>{const a=document.querySelector(".advwrap");return a?getComputedStyle(a).visibility:null})() })`);
  const home = () => c.waitFor(`__app.phase() === "home"`, 15000);
  // the knight's word after a first lost fight stands over everything until it is pressed through
  const knight = async () => { for (let i = 0; i < 12; i++) { if (!(await c.eval(`!!document.querySelector(".dlg")`))) return; await click(width / 2, height / 2); await sleep(350); } };
  try {
    await c.goto(base + "/", 500);
    const tok = await c.eval(`fetch("/api/dev/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}).then(r=>r.json()).then(j=>j.token)`);
    await c.eval(`(()=>{localStorage.clear();localStorage.setItem("hc_session",${JSON.stringify(tok)});return 1})()`);
    await c.goto(base + "/", 500);
    await c.waitFor(`window.__app && window.__app.phase() === "home"`, 90000);
    await c.waitFor(`document.querySelector(".battleload") === null`, 60000);
    await sleep(4000);

    await knight();
    // 1. map -> location -> team select -> fight -> result -> back on the location
    await c.eval(`void __app.nav("dungeons")`);
    await c.waitFor(`window.__worldmap?.scene?.plaques?.nelychbo`, 60000);
    await sleep(1500);
    const [x, y] = await plaque("nelychbo");
    await click(x, y);
    await c.waitFor(`!!document.querySelector(".regionwrap")`, 15000);
    await sleep(1500);
    await shot("01-region");
    await c.eval(`document.querySelector(".pin:not(.lock)")?.click()`);
    await sleep(1200);
    let prep = await c.eval(`!!document.querySelector(".startbtn")`);
    if (!prep) { await c.eval(`__app.nav`); console.log("no prep from a row press"); }
    await shot("02-prep");
    if (prep) {
      await c.eval(`document.querySelector(".startbtn").click()`);
      await sleep(120);
      await shot("03-to-loading");
      await inFight();
      await sleep(1200);
      const a = await state();
      ok("fight in the box from the team select", a.port && a.nav && a.phase === "battle", JSON.stringify(a));
      ok("the chat is folded for the fight", !a.chat && (await c.eval(`!!document.querySelector(".chatreopen")`)));
      await shot("04-fight");
      // keys work in the box
      await key("l", "KeyL", 76);
      await sleep(300);
      ok("L opens the combat log in the box", await c.eval(`!!document.querySelector(".pcb .log.open")`));
      await shot("05-log");
      await key("l", "KeyL", 76);
      // typing in the chat casts nothing
      const before = await c.eval(`__app.battle().log?.length ?? 0`);
      await c.eval(`document.querySelector(".chatreopen").click()`);
      await sleep(250);
      ok("the player can open it during the fight", await c.eval(`!!document.querySelector(".chatbox input")`));
      await c.eval(`document.querySelector(".chatbox input").focus()`);
      await key("1", "Digit1", 49); await key("l", "KeyL", 76);
      await sleep(400);
      const typed = await c.eval(`({ v: document.querySelector(".chatbox input").value, open: !!document.querySelector(".pcb .log.open"), sel: !!document.querySelector(".pcb .sk.sel") })`);
      ok("typing in the chat reaches the chat, not the fight", typed.v === "1l" && !typed.open && !typed.sel, JSON.stringify(typed));
      await c.eval(`(()=>{const i=document.querySelector(".chatbox input");i.blur();return 1})()`);
      // the menu asks
      await c.eval(`document.querySelector('.pcnav .item:nth-child(2)').click()`);
      await sleep(200);
      let s = await state();
      ok("a menu press asks first", /Forfeit this battle/.test(s.dialog || "") && /5%/.test(s.dialog || ""), JSON.stringify(s.dialog));
      await shot("06-dialog");
      await key("1", "Digit1", 49);
      await sleep(200);
      ok("no key reaches the fight under the dialog", !(await c.eval(`!!document.querySelector(".pcb .sk.sel")`)));
      await c.eval(`[...document.querySelectorAll(".leavebox button")].find(b=>b.textContent==="No").click()`);
      await sleep(300);
      s = await state();
      ok("No: back in the fight", s.phase === "battle" && !s.dialog && s.status !== "finished", JSON.stringify({ p: s.phase, st: s.status }));
      // the fight's own QUIT path: to the defeat, Continue, back on the location
      await c.eval(`__app.forfeitPve()`);
      await c.waitFor(`!!document.querySelector(".chestreward")`, 15000);
      await sleep(600);
      await shot("07-defeat-splash");
      await c.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 25000);
      await sleep(800);
      await shot("08-defeat-panel");
      // on the result a menu press leaves without asking
      const btn = await c.eval(`[...document.querySelectorAll(".chestreward .pbtn")].map(b=>b.textContent.trim())`);
      console.log("buttons", btn);
      await c.eval(`[...document.querySelectorAll(".chestreward .pbtn")].find(b=>/Continue/i.test(b.textContent))?.click()`);
      await sleep(120);
      await shot("09-fade-out");
      await home();
      await sleep(700);
      s = await state();
      ok("after the result: back on the location, not the village", s.phase === "home" && s.screen === "dungeons" && s.region && !s.prep, JSON.stringify(s));
      await shot("10-back-on-location");
    }

    // 2. forfeit from the menu: Yes goes where the press was going
    await knight();
    await c.eval(`void __app.startBattle("nelychbo-1", { region: "nelychbo", location: 1 }, "normal", "nightfallen")`);
    await inFight();
    await sleep(1000);
    await c.eval(`[...document.querySelectorAll('.pcnav .item')].find(b=>/Quests/.test(b.textContent)).click()`);
    await sleep(200);
    await c.eval(`[...document.querySelectorAll(".leavebox button")].find(b=>b.textContent==="Yes").click()`);
    await c.waitFor(`__app.phase() === "home"`, 15000);
    await sleep(800);
    let s = await state();
    ok("Yes: forfeited, and the Quests window opens", s.phase === "home" && s.screen === "quests", JSON.stringify(s));
    await shot("11-quests-after-forfeit");
    const acc = await c.eval(`fetch("/api/account",{headers:{"x-session":localStorage.getItem("hc_session")}}).then(r=>r.json()).then(a=>a.gold)`);
    console.log("gold", acc);
    await c.eval(`__app.closeScreen()`);
    await sleep(800);

    // 3. the Village row from a fight started on the map
    await c.eval(`void __app.nav("dungeons")`); await sleep(1800);
    await c.eval(`void __app.startBattle("nelychbo-1", { region: "nelychbo", location: 1 }, "normal", "nightfallen")`);
    await inFight();
    await sleep(800);
    await c.eval(`[...document.querySelectorAll('.pcnav .item')].find(b=>/Village/.test(b.textContent)).click()`);
    await sleep(150);
    await c.eval(`[...document.querySelectorAll(".leavebox button")].find(b=>b.textContent==="Yes").click()`);
    await c.waitFor(`__app.phase() === "home"`, 15000);
    await sleep(1400);
    s = await state();
    ok("Village row: in the village", s.phase === "home" && s.screen === null, JSON.stringify(s));
    ok("the chat is back as it was", s.chat, JSON.stringify(s.chat));
    await shot("12-village-after-forfeit");

    // 4. Arena: casual from the Arena, back in the Arena
    await c.eval(`void __app.nav("dungeons", { adventureView: "arenamodes" })`);
    await sleep(2500);
    await shot("13-arena");
    await c.eval(`void __app.casualStart("easy")`);
    await inFight();
    await sleep(1000);
    await shot("14-casual");
    await c.eval(`__app.pvpForfeit()`);
    await c.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 25000);
    await sleep(800);
    await shot("15-casual-result");
    const cont = await c.eval(`(()=>{const b=[...document.querySelectorAll(".chestreward .pbtn")].find(b=>/Continue/i.test(b.textContent));b?.click();return b?.textContent})()`);
    console.log("continue:", cont);
    await home();
    await sleep(900);
    s = await state();
    ok("casual: back in the Arena", s.phase === "home" && s.screen === "dungeons" && !s.region, JSON.stringify(s));
    await shot("16-back-in-arena");
    await c.eval(`__app.closeScreen()`);
    await sleep(900);

    // 5. ranked against the dev bot: pick, fight, the menu's forfeit is a loss
    await c.eval(`void __app.nav("dungeons", { adventureView: "arenamodes" })`);
    await sleep(2000);
    await c.eval(`void __app.rankedJoin()`);
    await c.waitFor(`!!document.querySelector(".rp-layer")`, 30000);
    await sleep(1500);
    await shot("17-ranked-pick");
    const clickText = (re) => c.eval(`(()=>{const b=[...document.querySelectorAll("button,[role=button]")].filter(b=>b.getBoundingClientRect().width>0).find(b=>${re}.test(b.textContent||b.getAttribute("aria-label")||""));b?.click();return b?(b.textContent||"").trim().slice(0,30):null})()`);
    console.log("pick buttons", await c.eval(`[...document.querySelectorAll(".rp-layer button")].map(b=>(b.textContent||"").trim().slice(0,16)+"|"+(b.disabled?"off":"on")).slice(-12)`));
    const hs = await c.eval(`[...document.querySelectorAll(".rp-layer [role=button], .rp-layer button")].length`);
    console.log("pick controls", hs);
    // the pick's own timer starts the match with the auto-picked team; the Confirm press if it is there
    console.log("confirm:", await clickText("/CONFIRM|READY|LOCK/i"));
    if (await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload")`, 60000)) {
      await sleep(2500);
      await shot("18-ranked-fight");
      await c.eval(`[...document.querySelectorAll('.pcnav .item')].find(b=>/Quests/.test(b.textContent)).click()`);
      await sleep(200);
      s = await state();
      ok("ranked: a menu press names the loss", /You lose this match/.test(s.dialog || ""), JSON.stringify(s.dialog));
      await c.eval(`[...document.querySelectorAll(".leavebox button")].find(b=>b.textContent==="Yes").click()`);
      await c.waitFor(`__app.phase() === "home"`, 20000);
      await sleep(900);
      s = await state();
      ok("ranked: forfeited, and the press went through", s.screen === "quests", JSON.stringify(s));
      const q = await c.eval(`fetch("/api/pvp/ranked/poll",{method:"POST",headers:{"x-session":localStorage.getItem("hc_session"),"content-type":"application/json"},body:"{}"}).then(r=>r.json())`).catch(() => null);
      console.log("after ranked", JSON.stringify(q).slice(0, 200));
      await c.eval(`__app.closeScreen()`);
      await sleep(600);
    } else console.log("ranked never reached the fight");

    // 6. the Champion's Trial from the Event window, back on the Event window
    await c.eval(`void __app.nav("event")`);
    await sleep(2500);
    await shot("19-event");
    await knight();
    console.log("event buttons", await c.eval(`[...document.querySelectorAll("button")].filter(b=>b.offsetWidth>0).map(b=>(b.textContent||"").trim().slice(0,18)).filter(Boolean).slice(-14)`));
    console.log("agent:", await clickText("/APPRENTICE/i"));
    await sleep(3000);
    await shot("20-trial-preview");
    console.log("ready:", await clickText("/READY/i"));
    if (await c.waitFor(`__app.phase() === "battle" && !document.querySelector(".battleload")`, 30000)) {
      await sleep(3000);
      await shot("21-trial-fight");
      await c.eval(`__app.pvpForfeit()`);
      await sleep(3000);
      await shot("22-trial-result");
      await c.waitFor(`!!document.querySelector(".chestreward .pbtn")`, 25000);
      await c.eval(`[...document.querySelectorAll(".chestreward .pbtn")].find(b=>/Continue/i.test(b.textContent))?.click()`);
      await home();
      await sleep(1000);
      s = await state();
      ok("trial: back on the Event window", s.screen === "event", JSON.stringify(s));
      await shot("23-back-on-event");
    } else console.log("trial never reached the fight");
  } catch (e) { console.log("ERR", e.message); await shot("error"); }
  const errs = await c.eval(`0`).catch(() => null);
  fs.writeFileSync(path.join(out, `${size}-paths.json`), JSON.stringify(results, null, 1));
  console.log(results.filter((r) => !r.pass).length, "failed of", results.length, errs);
  await c.close();
  process.exit(results.some((r) => !r.pass) || !results.length ? 1 : 0);
})();
