/** The interface's own state: messages, and the theme. */
type Tone = "plain" | "good" | "error";
export const toasts = $state<{ id: number; text: string; tone: Tone }[]>([]);
let n = 0;
export function say(text: string, tone: Tone = "plain") {
  const id = ++n;
  if (toasts.length > 2) toasts.shift();
  toasts.push({ id, text, tone });
  setTimeout(() => drop(id), tone === "error" ? 9000 : 4500);
}
export function drop(id: number) {
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}
/** Run something that can fail, and say so if it does. */
export async function trying<T>(job: () => Promise<T>): Promise<T | undefined> {
  try {
    return await job();
  } catch (e) {
    say((e as Error).message || String(e), "error");
    return undefined;
  }
}
export const THEMES = [["light", "Light"], ["dark", "Dark"], ["solarized-light", "Solarized light"], ["solarized-dark", "Solarized dark"]] as const;
export const theme = $state({ name: localStorage.getItem("riser-theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") });
export function applyTheme(name = theme.name) {
  theme.name = THEMES.some(([k]) => k === name) ? name : "light";
  localStorage.setItem("riser-theme", theme.name);
  document.documentElement.dataset.theme = theme.name;
}
/** Ferrule's fonts, papers and ways to show a button. The paper is the screen's alone: PDFs stay white. */
export const FONTS = ["Segoe UI", "Verdana", "Tahoma", "Calibri", "Arial"];
export const PAPERS = [["white", "White", "#ffffff"], ["warm", "Warm", "#faf8f3"], ["soft", "Soft", "#efece4"], ["grey", "Grey", "#dededd"], ["dim", "Dim", "#bcbcb7"]] as const;
export const BUTTONS = [["both", "Icons and names"], ["labels", "Names"], ["icons", "Icons"]] as const;
interface Looks { font: string; paper: string; buttons: string; overview: boolean; hideInfo: boolean; /** Told of beta releases too. */ beta: boolean }
export const looks = $state<Looks>({ font: "", paper: "warm", buttons: "both", overview: true, hideInfo: false, beta: false, ...kept() });
function kept(): Partial<Looks> {
  try {
    return JSON.parse(localStorage.getItem("riser-looks") ?? "{}");
  } catch {
    return {};
  }
}
export function look(more: Partial<Looks> = {}) {
  Object.assign(looks, more);
  localStorage.setItem("riser-looks", JSON.stringify(looks));
  const r = document.documentElement;
  if (FONTS.includes(looks.font)) r.style.setProperty("--ui-font", `"${looks.font}"`);
  else r.style.removeProperty("--ui-font");
  r.style.setProperty("--paper", (PAPERS.find((x) => x[0] === looks.paper) ?? PAPERS[1])[2]);
  r.dataset.buttons = looks.buttons;
}

/** Where floating panels were put, and what's folded, until the page is loaded again. */
export const places = new Map<string, { pos: { x: number; y: number } | null; size: { w: number; h: number } | null; min: boolean }>();

/** What's typed in a number's box: a number, a sum (12*2.5), or nothing. NaN where it's neither. */
export function num(s: string): number | undefined {
  const t = s.replace(/[£,\s%]/g, "").replace(/^=/, "").replace(/×/g, "*").replace(/÷/g, "/");
  if (!t) return undefined;
  let i = 0;
  const atom = (): number => {
    if (t[i] === "-") return i++, -atom();
    if (t[i] === "(") {
      i++;
      const v = sum();
      return t[i++] === ")" ? v : NaN;
    }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(t.slice(i));
    if (!m) return NaN;
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number => {
    let v = atom();
    while (t[i] === "*" || t[i] === "/") v = t[i++] === "*" ? v * atom() : v / atom();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (t[i] === "+" || t[i] === "-") v = t[i++] === "+" ? v + product() : v - product();
    return v;
  };
  const v = sum();
  return i === t.length && Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : NaN;
}
export const money = (x: number | undefined): string => (x === undefined ? "" : x.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** A newer Riser, asked of Riser once a page opens: the newest full release, or any where betas are wanted too. */
type Release = { version: string; url: string };
const known = $state<{ any: Release | null; full: Release | null }>({ any: null, full: null });
let asked = false;
export function newerRiser(): Release | null {
  if (!asked) {
    asked = true;
    void fetch("/api/updates").then((r) => (r.ok ? r.json() : null)).then((u) => u && Object.assign(known, u), () => {});
  }
  return looks.beta ? known.any : known.full;
}
