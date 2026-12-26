/** The interface's files: read from dist/web in development, embedded in the portable exe. */
import { existsSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";

export interface AssetSource {
  get(path: string): Response | null;
}
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  svg: "image/svg+xml", wasm: "application/wasm", json: "application/json", png: "image/png", ico: "image/x-icon",
};
const respond = (file: string, path: string) =>
  new Response(Bun.file(file), { headers: { "content-type": TYPES[path.slice(path.lastIndexOf(".") + 1)] ?? "application/octet-stream", "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" } });

export const directoryAssets = (root: string): AssetSource => ({
  get(path) {
    const full = resolve(join(root, path === "/" ? "index.html" : decodeURIComponent(path)));
    return full.startsWith(resolve(root) + sep) && existsSync(full) && statSync(full).isFile() ? respond(full, path === "/" ? "/index.html" : path) : null;
  },
});
export const embeddedAssets = (files: Record<string, string>): AssetSource => ({
  get(path) {
    const key = path === "/" ? "/index.html" : path;
    return Object.hasOwn(files, key) ? respond(files[key]!, key) : null;
  },
});
