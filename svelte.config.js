import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

export default {
  preprocess: vitePreprocess(),
  // `class:` and `{@const}` work in every Svelte 5, Ferrule's included.
  compilerOptions: { warningFilter: (w) => !w.code.endsWith("_deprecated") },
};
