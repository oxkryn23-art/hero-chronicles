import { mount } from "svelte";
import App from "./App.svelte";
import NoWebgl from "./lib/NoWebgl.svelte";
import { webglAvailable } from "./lib/webglSupport";
import "./app.css";
import "./lib/ui/pcKit.css";
import { loadSettings } from "./lib/settingsStore";
import { initAudio } from "./lib/audio";
import { installNoDrag } from "./lib/noDrag";
import { installLandscapeStage } from "./lib/landscapeStage";
import { installPcLayout } from "./lib/pcLayout";
import { probeWebp } from "./lib/sheetFormat";
import RotateDevice from "./lib/RotateDevice.svelte";
import { APP_STAGE, splashStage } from "./lib/boot/bootSplash";
import { splashPicked } from "./lib/boot/bootLook";
import "./lib/landscapeStage.css";
import "./lib/combat/battlePort.css";

start();

function start(): void {
  // whether the packed sheets may come as WebP (sheetFormat.ts): a 1x1 decode, answered long before a battle
  void probeWebp();
  loadSettings(); // read persisted settings BEFORE the app (and any Phaser scene) mounts
  // Attaches two listeners and reads the two volume settings. No AudioContext,
  // no fetch, no decode — all of that waits for a first gesture and a first
  // play, so this cannot slow the boot down.
  initAudio();
  installNoDrag(); // no picture or text is dragged out of the game (noDrag.ts)

  // A phone or tablet plays the desktop's 1920x1080 screen, scaled down whole,
  // and only in landscape (landscapeStage.ts). Before the app mounts, so the
  // first layout any screen measures is already the stage's. Its "rotate"
  // overlay lives beside #app, so it covers the whole screen.
  if (installLandscapeStage()) {
    const rotate = document.createElement("div");
    document.body.appendChild(rotate);
    mount(RotateDevice, { target: rotate });
  }

  // A desktop with a mouse and room for it gets the PC layout (pcLayout.ts):
  // after the stage, whose answer it reads - never both.
  installPcLayout();

  // Every screen of the game is drawn with WebGL: without it, say so and how
  // to turn it on, instead of starting a game whose scenes cannot run
  // (webglSupport.ts).
  // index.html's boot splash stays over the app until its first screen is drawn
  // (the landing with its picture, or the village: App.svelte finishes it, and
  // NoWebgl.svelte at once), so nothing in between ever shows. This script is
  // in: the next stage of its line.
  splashStage(APP_STAGE.floor, APP_STAGE.ceiling, APP_STAGE.text);
  splashPicked(); // read the splash's pictures while it is here: every later screen draws the same files
  mount(webglAvailable() ? App : NoWebgl, { target: document.getElementById("app")! });
}
