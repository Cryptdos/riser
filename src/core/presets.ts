/** Usual points for usual devices: a start to pick and then edit, never filled in unasked. */
import { type Point, newId } from "./model";

type P = [name: string, io: Point["io"], signal: string, net?: boolean];
const list: { name: string; codes: string[]; protocol?: string; points: P[] }[] = [
  { name: "Fan coil unit, networked controller", codes: ["FCU"], protocol: "BACnet MS/TP", points: [["Room temperature", "AI", "", true], ["Supply air temperature", "AI", "", true], ["Fan speed", "AO", "", true], ["Heating valve", "AO", "", true], ["Cooling valve", "AO", "", true], ["Fault", "DI", "", true]] },
  { name: "VAV box, networked controller", codes: ["VAV"], protocol: "BACnet MS/TP", points: [["Air flow", "AI", "", true], ["Damper position", "AO", "", true], ["Flow setpoint", "AO", "", true]] },
  { name: "VAV box, wired", codes: ["VAV"], points: [["Damper control", "AO", "0–10 V"], ["Air flow feedback", "AI", "0–10 V"]] },
  { name: "Extract fan", codes: ["EF", "SEF", "TEF"], points: [["Enable", "DO", "Volt-free"], ["Run status", "DI", "Volt-free"], ["Fault", "DI", "Volt-free"]] },
  { name: "Temperature sensor", codes: ["T", "TS", "TT", "WS", "SAT", "RAT"], points: [["Temperature", "AI", "NTC 10k"]] },
  { name: "Networked wall sensor", codes: ["WS", "T"], protocol: "Modbus RTU", points: [["Temperature", "AI", "", true], ["Setpoint", "AI", "", true]] },
  { name: "CO₂ sensor", codes: ["C02", "CO2"], points: [["CO₂", "AI", "0–10 V"]] },
  { name: "Leak detection panel", codes: ["LDP"], points: [["Leak alarm", "DI", "Volt-free"], ["Fault", "DI", "Volt-free"]] },
  { name: "Leak detection zone", codes: ["LDZ"], points: [["Leak alarm", "DI", "Volt-free"]] },
  { name: "Solenoid valve", codes: ["SV"], points: [["Open", "DO", "24 V AC"]] },
  { name: "Water heater", codes: ["WH"], points: [["Enable", "DO", "Volt-free"], ["Fault", "DI", "Volt-free"]] },
  { name: "Waste pump", codes: ["WP"], points: [["Run status", "DI", "Volt-free"], ["Fault", "DI", "Volt-free"]] },
  { name: "Room cooling unit", codes: ["ACU", "CRAC", "AC"], points: [["Enable", "DO", "Volt-free"], ["Fault", "DI", "Volt-free"]] },
];
export const PRESETS = list.map((p) => ({ name: p.name, codes: p.codes, protocol: p.protocol ?? "" }));
/** Those meant for a code first. */
export const presetsFor = (code: string) => PRESETS.map((p, i) => ({ ...p, i })).sort((a, b) => Number(b.codes.includes(code)) - Number(a.codes.includes(code)));
export const presetPoints = (i: number): Point[] => list[i]!.points.map(([name, io, signal, net]) => ({ id: newId(), name, io, signal, ...(net ? { net: true } : {}) }));

/** What the usual codes stand for, where a drawing's legend doesn't say. */
const NAMES: Record<string, string> = { AHU: "Air handling unit", EF: "Extract fan", FCU: "Fan coil unit", LDP: "Leak detection panel", LDZ: "Leak detection zone", OS: "BMS outstation", SF: "Supply fan", VAV: "VAV box" };
export const usualName = (code: string): string => NAMES[code] ?? "";
