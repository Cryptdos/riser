<script lang="ts">
  /** Which pages of a long document are drawings to take off: a proposal's five floor plans, not its letter and schedules. */
  import { readPages, sayPages } from "../pages";
  import FloatBox from "./FloatBox.svelte";

  let { name, sizes, guess, onpick }: { name: string; /** Each page's, in points. */ sizes: { w: number; h: number }[]; guess: number[]; onpick: (pages: number[] | null) => void } = $props();
  // svelte-ignore state_referenced_locally
  let text = $state(sayPages(guess));
  const pages = $derived(readPages(text, sizes.length));
  const some = $derived(guess.length < sizes.length);
</script>

<FloatBox title="Pages to add" store="pages" width={440} top={180} window onclose={() => onpick(null)}>
  <form class="pages" onsubmit={(ev) => { ev.preventDefault(); if (pages.length) onpick(pages); }}>
    <p><b>{name}</b> has {sizes.length} pages.{some ? ` The ${guess.length === 1 ? "one that's" : `${guess.length} that are`} drawing size ${guess.length === 1 ? "is" : "are"} filled in.` : ""} Each page added is a sheet of this project.</p>
    <!-- svelte-ignore a11y_autofocus -->
    <label>Pages <input autofocus bind:value={text} placeholder="78-82, 90" /></label>
    <p class="foot"><button class="primary" disabled={!pages.length}>{pages.length ? `Add ${pages.length} ${pages.length === 1 ? "page" : "pages"}` : "Add"}</button><button type="button" onclick={() => (text = sayPages(sizes.map((_, i) => i + 1)))}>Every page</button><button type="button" onclick={() => onpick(null)}>Cancel</button></p>
  </form>
</FloatBox>

<style>
  .pages { padding: 12px 14px; }
  .pages p { margin: 0 0 12px; line-height: 1.45; overflow-wrap: anywhere; }
  label { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
  input { flex: 1; }
  .foot { display: flex; gap: 8px; margin: 0 !important; }
</style>
