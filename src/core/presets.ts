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
const NAMES: Record<string, string> = { AHU: "Air handling unit", CAV: "Constant air volume box", EF: "Extract fan", FCU: "Fan coil unit", LDP: "Leak detection panel", LDZ: "Leak detection zone", OS: "BMS outstation", SF: "Supply fan", TEF: "Toilet extract fan", VAV: "VAV box" };
export const usualName = (code: string): string => NAMES[code] ?? "";

/** BS 5308's usual sizes, to 20 pair. */
const PAIRS = [1, 2, 5, 10, 15, 20];
/** Cables usual in controls work, to start a project's own from. Generic names, but for Belden's numbers, as they're specified: "or equivalent". */
export const CABLES: { group: string; names: string[] }[] = [
  { group: "YY, unscreened", names: ["YY control cable, 2-core 0.75 mm²", "YY control cable, 2-core 1.0 mm²", "YY control cable, 2-core 1.5 mm²", "YY control cable, 2-core 2.5 mm²", "YY control cable, 3-core 1.0 mm²", "YY control cable, 3-core 1.5 mm²", "YY control cable, 3-core 2.5 mm²", "YY control cable, 4-core 1.0 mm²", "YY control cable, 5-core 1.0 mm²", "YY control cable, 7-core 1.0 mm²", "YY control cable, 12-core 1.0 mm²"] },
  { group: "CY, copper screened", names: ["CY screened cable, 2-core 0.75 mm²", "CY screened cable, 2-core 1.0 mm²", "CY screened cable, 3-core 1.0 mm²", "CY screened cable, 4-core 1.0 mm²", "CY screened cable, 7-core 1.0 mm²", "CY screened cable, 12-core 1.0 mm²"] },
  { group: "SY, steel braided", names: ["SY cable, 3-core 1.5 mm²", "SY cable, 4-core 1.5 mm²", "SY cable, 5-core 1.5 mm²"] },
  { group: "Screened control and signal", names: ["Screened control cable, 2-core", "Screened control cable, 3-core", "Screened control cable, 4-core", "Screened control cable, 6-core", "Screened control cable, 8-core", "Screened twisted pair, 1 pair", "Screened twisted pair, 2 pair", "Screened twisted pair, 4 pair"] },
  { group: "Belden, or equivalent", names: ["Belden 9841 or equivalent, RS-485 1 pair 24 AWG", "Belden 9842 or equivalent, RS-485 2 pair 24 AWG", "Belden 8723 or equivalent, 2 pair 22 AWG individually screened"] },
  { group: "BS 5308 instrumentation", names: [...PAIRS.map((n) => `BS 5308 instrumentation cable, ${n} pair 0.5 mm², overall screen`), ...PAIRS.slice(1).map((n) => `BS 5308 instrumentation cable, ${n} pair 0.5 mm², individual and overall screens`), ...PAIRS.map((n) => `BS 5308 armoured instrumentation cable, ${n} pair 0.5 mm², overall screen`)] },
  { group: "Network", names: ["RS-485 bus cable", "KNX bus cable", "M-Bus cable", "DALI cable, 2-core 1.5 mm²", "Cat 6 data cable", "Cat 6A data cable", "Fibre, 4-core"] },
  { group: "Mains power", names: ["Twin and earth, 1.5 mm²", "Twin and earth, 2.5 mm²", "Flex, 3-core 1.0 mm²", "Flex, 3-core 1.5 mm²", "Armoured cable, 3-core 1.5 mm²", "Armoured cable, 3-core 2.5 mm²", "Armoured cable, 4-core 2.5 mm²"] },
  { group: "Fire resistant", names: ["Fire-resistant cable, 2-core and earth 1.5 mm²", "Fire-resistant cable, 2-core and earth 2.5 mm²", "Fire-resistant cable, 4-core and earth 1.5 mm²"] },
];
/** What one of those starts with: an RS-485 segment takes 32 devices. */
export const cableMax = (name: string): number => (/\bRS-?485\b/i.test(name) ? 32 : 0);
