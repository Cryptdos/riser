import type { PdfFile, Project } from "../core/model";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}
export async function call(path: string, init: RequestInit = {}): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(path, init);
  } catch {
    throw new ApiError("Riser isn't answering. Is its window still open?", 0);
  }
  if (r.ok) return r;
  throw new ApiError((await r.json().catch(() => null))?.error ?? `Riser answered ${r.status}`, r.status);
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
export const send = async <T>(method: string, path: string, body: unknown = {}): Promise<T> => (await call(path, json(method, body))).json();
export const at = (id: string, rest = "") => `/api/projects/${encodeURIComponent(id)}${rest}`;
const tagOf = (r: Response) => (r.headers.get("etag") ?? "").replace(/^(W\/)?"|"$/g, "");

export async function loadProject(id: string): Promise<{ project: Project; version: string }> {
  const r = await call(at(id));
  return { project: await r.json(), version: tagOf(r) };
}
export async function saveProject(id: string, p: Project, version: string): Promise<string> {
  const init = json("PUT", p);
  (init.headers as Record<string, string>)["if-match"] = `"${version}"`;
  return ((await (await call(at(id), init)).json()) as { version: string }).version;
}
export const upload = async (id: string, f: File): Promise<PdfFile> => (await call(at(id, `/drawings?name=${encodeURIComponent(f.name)}`), { method: "POST", body: f })).json();

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
export async function downloadFrom(path: string) {
  const r = await call(path);
  download(await r.blob(), /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "riser.csv");
}
