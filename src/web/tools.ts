import type { Tool } from "./editor.svelte";
import type { IconName } from "./icons";

/** The drawing's tools, with their keys and what the foot says while each is in hand. */
export const TOOLS: { tool: Tool; name: string; key: string; icon: IconName; keys: [string, string][] }[] = [
  { tool: "select", name: "Select", key: "V", icon: "select", keys: [["Click", "pick"], ["Ctrl+click", "add"], ["Shift+drag", "box"], ["Drag", "move the sheet"], ["Wheel", "zoom"]] },
  { tool: "scale", name: "Set scale", key: "C", icon: "scale", keys: [["Click", "both ends of a dimension you know"], ["Shift", "keep it straight"]] },
  { tool: "measure", name: "Measure", key: "M", icon: "measure", keys: [["Click", "along it"], ["Esc", "done"]] },
  { tool: "tray", name: "Containment", key: "T", icon: "tray", keys: [["Click", "along the tray, joining others it meets"], ["Double-click", "end it"], ["Backspace", "take back a corner"], ["Esc", "done"]] },
  { tool: "run", name: "Draw run", key: "L", icon: "runs", keys: [["Click", "along the route"], ["Double-click", "end it"], ["Backspace", "take back a corner"], ["Shift", "keep it straight"]] },
];
export const KEYS: Record<string, [string, [string, string][]]> = {
  example: ["Example symbol", [["Drag", "a tight box round one, without its tag"], ["Esc", "stop"]]],
  exclude: ["Leave out", [["Drag", "a box round what to leave out"], ["Esc", "stop"]]],
  area: ["Area", [["Drag", "a box round a part of the sheet, North say"], ["Esc", "stop"]]],
  place: ["Place by hand", [["Click", "where each one goes"], ["Esc", "stop"]]],
};
