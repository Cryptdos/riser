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
export const theme = $state<{ dark: boolean }>({ dark: (localStorage.getItem("riser-theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark" });
export function applyTheme() {
  document.documentElement.dataset.theme = theme.dark ? "dark" : "light";
}
export function turnTheme() {
  theme.dark = !theme.dark;
  localStorage.setItem("riser-theme", theme.dark ? "dark" : "light");
  applyTheme();
}
