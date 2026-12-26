/**
 * Starting Riser while one is running, after Ferrule: the console asks. *Enter* closes the one that's running, once its
 * open pages have saved, and starts this one in its place; *O* opens the one that's running; *Esc* leaves it. Where no one
 * can answer (`--no-open`, or a console that isn't a terminal) it never waits for a key: it opens the other and stops.
 */
export interface Running {
  version: string;
  address: string;
  projects: string;
}
type Answer = "replace" | "open" | "leave";

export async function riserAt(address: string): Promise<Running | null> {
  const get = async (path: string) => (await fetch(`${address}${path}`, { signal: AbortSignal.timeout(1500) })).json();
  try {
    const b = await get("/api/health");
    if (b?.app !== "riser") return null;
    const s = await get("/api/status").catch(() => ({}));
    return { version: String(b.version), address, projects: String(s.projects ?? "") };
  } catch {
    return null;
  }
}
/** Which of the ports are taken: found by trying to listen, which is quicker than calling each. */
export function takenPorts(from: number, count: number, hostname: string): number[] {
  return Array.from({ length: count }, (_, i) => from + i).filter((port) => {
    try {
      Bun.listen({ port, hostname, socket: { data() {} } }).stop(true);
      return false;
    } catch {
      return true;
    }
  });
}

/** A key pressed at the question, as the answer it gives; null to wait on. */
export function answerOf(key: string): Answer | null {
  if (key === "\r" || key === "\n") return "replace";
  if (key === "o" || key === "O") return "open";
  if (key === "\u001b" || key === "\u0003") return "leave";
  return null;
}
export function question(running: Running[], self: string, projects: string): string {
  const one = running.length === 1;
  return [
    `Riser ${self}`,
    "",
    one ? "Riser is already running on this computer:" : `${running.length} Risers are already running on this computer:`,
    ...running.flatMap((r) => [`  version   ${r.version}${r.version === self ? "" : `  (this one is ${self})`}`, `  address   ${r.address}/`, ...(r.projects ? [`  projects  ${r.projects}${r.projects === projects ? "" : `  (this one's are in ${projects})`}`] : []), ""]),
    `Enter  close ${one ? "it" : "them"} and start this one. Anything not saved yet is saved first`,
    `O      open the one that's running, and close this window`,
    "Esc    leave it running, and close this window",
  ].join("\n");
}
export function readAnswer(stdin: NodeJS.ReadStream): Promise<Answer> {
  return new Promise((done) => {
    stdin.setRawMode?.(true);
    stdin.resume();
    const on = (chunk: Buffer) => {
      const a = answerOf(chunk.toString("utf8").slice(0, 1));
      if (!a) return;
      stdin.off("data", on);
      stdin.setRawMode?.(false);
      stdin.pause();
      done(a);
    };
    stdin.on("data", on);
  });
}
/** Ask one to close: "" once it has, or why it hasn't. */
export async function close(r: Running): Promise<string> {
  try {
    const res = await fetch(`${r.address}/api/quit`, { method: "POST", signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return String(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `it answered ${res.status}`);
  } catch {
    // Gone already, or going.
  }
  for (const until = Date.now() + 8000; Date.now() < until; await Bun.sleep(150)) if (!(await riserAt(r.address))) return "";
  return "it's still running. Close its window first";
}
