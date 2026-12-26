/** The server and the interface together, each reloading as its code changes: http://localhost:5174 */
import { pdfjsFiles } from "./build";

await pdfjsFiles();
const run = (cmd: string[]) => Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit" });
const both = [run(["bun", "--watch", "src/server/main.ts", "--no-open"]), run(["bun", "x", "vite"])];
process.on("SIGINT", () => both.forEach((p) => p.kill()));
await Promise.race(both.map((p) => p.exited));
both.forEach((p) => p.kill());
