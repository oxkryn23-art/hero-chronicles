import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

export default {
  // Enables <script lang="ts"> in .svelte files.
  preprocess: vitePreprocess(),
};
