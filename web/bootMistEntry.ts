/**
 * The boot splash's WebGL mist as a script of its own (src/lib/boot/bootMist.ts).
 *
 * Every `<script type="module">` written in index.html goes into ONE entry chunk with main.ts - the game's 1.4 MB
 * bundle - so a mist written there would start no earlier than the game. This plugin makes bootMist.ts a second
 * entry of the build and puts it on the page as an async module after the splash's markup: it is a few KB (the
 * mist shares its chunk with the landing, which gets the same file), it runs as soon as it has arrived, and the
 * mist starts while the game's bundle is still downloading. In dev the same tag points at the source.
 *
 * Lives outside `src/` because vite.config.ts imports it (devOnlyModules.ts says why).
 */
import { resolve } from "node:path";
import type { Plugin } from "vite";

export const BOOT_MIST_SRC = "src/lib/boot/bootMist.ts";
export const BOOT_MIST_ENTRY = "bootMist";

export function bootMistEntry(): Plugin {
  let root = process.cwd();
  let build = false;
  return {
    name: "hc-boot-mist-entry",
    config(cfg, env) {
      build = env.command === "build";
      if (!build) return;
      const base = resolve(cfg.root ?? process.cwd());
      const input = cfg.build?.rollupOptions?.input;
      const named: Record<string, string> =
        typeof input === "string" ? { index: input } : Array.isArray(input) ? Object.fromEntries(input.map((f, i) => [`entry${i}`, f])) : { ...(input ?? {}) };
      if (!Object.keys(named).length) named.index = resolve(base, "index.html");
      named[BOOT_MIST_ENTRY] = resolve(base, BOOT_MIST_SRC);
      return { build: { rollupOptions: { input: named } } };
    },
    configResolved(c) {
      root = c.root;
    },
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        let src = `/${BOOT_MIST_SRC}`;
        if (ctx.bundle) {
          const chunk = Object.values(ctx.bundle).find((c) => c.type === "chunk" && c.isEntry && c.name === BOOT_MIST_ENTRY);
          if (!chunk) throw new Error(`bootMistEntry: no ${BOOT_MIST_ENTRY} chunk in the build (root ${root})`);
          src = `/${chunk.fileName}`;
        }
        // right after the splash's markup, so the splash is there when it runs
        const tag = `<script type="module" async crossorigin src="${src}"></script>`;
        const marker = "<!-- /boot-splash -->";
        if (!html.includes(marker)) throw new Error("bootMistEntry: index.html has no <!-- /boot-splash --> marker");
        return html.replace(marker, `${tag}\n    ${marker}`);
      },
    },
  };
}

/**
 * The game's CSS after the splash. Vite puts the build's stylesheet link in the head, where it holds back the first
 * paint until ~350 KB of CSS have come - sharing the line with the picture the splash preloads (measured 2026-11-05:
 * the first paint 200 ms later than with the old splash, Fast 4G). The splash needs none of it (its look is inline),
 * and a stylesheet in the body only holds back what follows it: so it goes right before `<div id="app">`. It still
 * holds the game's script back until it has come (a document's scripts wait for its pending stylesheets), so the app
 * never starts unstyled. Build only: in dev Vite injects the CSS from the script.
 */
export function appCssAfterSplash(): Plugin {
  return {
    name: "hc-app-css-after-splash",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const head = html.slice(0, html.indexOf("</head>"));
        const links = head.match(/[ \t]*<link rel="stylesheet"[^>]*href="\/assets\/[^"]+\.css"[^>]*>\r?\n?/g) ?? [];
        if (!links.length) return html;
        const app = '<div id="app">';
        if (!html.includes(app)) throw new Error("appCssAfterSplash: index.html has no <div id=\"app\">");
        let out = html;
        for (const l of links) out = out.replace(l, "");
        return out.replace(app, `${links.map((l) => l.trim()).join("\n    ")}\n    ${app}`);
      },
    },
  };
}
