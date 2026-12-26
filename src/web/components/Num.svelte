<script lang="ts">
  /** A number, or nothing: what's typed is taken on Enter or leaving, and anything that isn't a number goes back. */
  let { value, onset, min = 0, step = "any", label, width = "", placeholder = "" }: { value: number | undefined; onset: (v: number | undefined) => void; min?: number; step?: string; label?: string; width?: string; placeholder?: string } = $props();
</script>

<input
  type="number"
  {min}
  {step}
  {placeholder}
  aria-label={label}
  style:width
  class="n"
  value={value ?? ""}
  onchange={(e) => {
    const t = e.currentTarget.value.trim();
    const v = t === "" ? undefined : Number(t);
    if (v !== undefined && (!Number.isFinite(v) || v < min)) e.currentTarget.value = String(value ?? "");
    else onset(v);
  }}
  onwheel={(e) => e.currentTarget.blur()}
/>

<style>
  .n { text-align: right; }
</style>
