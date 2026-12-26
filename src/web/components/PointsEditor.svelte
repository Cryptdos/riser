<script lang="ts">
  import type { Editor } from "../editor.svelte";
  import { type DeviceType, type Io, newId } from "../../core/model";
  import { SIGNALS } from "../../core/points";
  import { presetPoints, presetsFor } from "../../core/presets";

  let { e, t }: { e: Editor; t: DeviceType } = $props();
  const IOS: Io[] = ["AI", "DI", "DO", "AO"];
  const set = (f: (t: DeviceType) => void) => e.editType(t.id, f);
</script>

{#each t.points as q, n (q.id)}
  <div class="pt">
    <input value={q.name} aria-label="Point" onchange={(ev) => set((t) => (t.points[n]!.name = ev.currentTarget.value.trim()))} />
    <select value={q.io} aria-label="Type" onchange={(ev) => set((t) => { const q = t.points[n]!; q.io = ev.currentTarget.value as Io; if (!SIGNALS[q.io].includes(q.signal)) q.signal = q.net ? "" : SIGNALS[q.io][0]!; })}>{#each IOS as io (io)}<option>{io}</option>{/each}</select>
    <select value={q.net ? "net" : q.signal} aria-label="Signal" onchange={(ev) => set((t) => { const q = t.points[n]!; const v = ev.currentTarget.value; if (v === "net") { q.net = true; q.signal = ""; } else { delete q.net; q.signal = v; } })}>
      <option value="net">Network</option>
      {#if !q.net && !SIGNALS[q.io].includes(q.signal)}<option value={q.signal}>{q.signal || "Pick a signal"}</option>{/if}
      {#each SIGNALS[q.io] as s (s)}<option value={s}>{s}</option>{/each}
    </select>
    <button class="quiet small" aria-label="Remove {q.name}" onclick={() => set((t) => t.points.splice(n, 1))}>✕</button>
  </div>
{/each}
{#if t.points.some((q) => q.net)}
  <label class="field">Protocol<input list="protocols" value={t.protocol} onchange={(ev) => set((t) => (t.protocol = ev.currentTarget.value.trim()))} /></label>
  <datalist id="protocols">{#each ["BACnet MS/TP", "BACnet/IP", "Modbus RTU", "Modbus TCP", "KNX", "M-Bus", "DALI", "LonWorks"] as x (x)}<option value={x}></option>{/each}</datalist>
{/if}
<div class="row wrap">
  <button class="small" onclick={() => set((t) => t.points.push({ id: newId(), name: `Point ${t.points.length + 1}`, io: "AI", signal: "0–10 V" }))}>+ Point</button>
  {#if !t.points.length}
    <select value="" aria-label="Start from usual points" onchange={(ev) => { const i = Number(ev.currentTarget.value); const from = presetsFor(t.code).find((x) => x.i === i); set((t) => { t.points = presetPoints(i); t.protocol = from?.protocol ?? ""; }); }}>
      <option value="" disabled>Start from…</option>
      {#each presetsFor(t.code) as x (x.i)}<option value={x.i}>{x.name}</option>{/each}
    </select>
  {/if}
</div>

<style>
  .pt { display: grid; grid-template-columns: minmax(0, 1fr) 56px 96px auto; gap: 4px; margin-bottom: 4px; }
</style>
