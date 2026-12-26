import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/web",
  plugins: [svelte()],
  worker: { format: "es" },
  build: { outDir: "../../dist/web", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 2000 },
  server: { port: 5174, proxy: { "/api": { target: "http://127.0.0.1:4820", changeOrigin: true, configure: (p) => void p.on("proxyReq", (r) => r.removeHeader("origin")) } } },
});
