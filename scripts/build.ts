/**
 * Build the interface, and with `--exe` the portable program with it inside.
 *
 *   bun scripts/build.ts                       dist/web
 *   bun scripts/build.ts --exe                 dist/riser.exe (Windows x64)
 *   bun scripts/build.ts --exe --target linux  dist/riser-linux
 */
import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const root = join(import.meta.dir, "..");
const web = join(root, "dist", "web");
const run = async (cmd: string[]) => {
  if ((await Bun.spawn(cmd, { cwd: root, stdout: "inherit", stderr: "inherit" }).exited) !== 0) throw new Error(`Failed: ${cmd.join(" ")}`);
};

/** What pdf.js fetches as it needs it, so drawings open with no internet. */
export async function pdfjsFiles() {
  const from = join(root, "node_modules", "pdfjs-dist");
  const to = join(root, "src", "web", "public", "pdfjs");
  await rm(to, { recursive: true, force: true });
  await mkdir(to, { recursive: true });
  for (const d of ["cmaps", "standard_fonts", "wasm", "iccs"]) await cp(join(from, d), join(to, d), { recursive: true });
}

if (import.meta.main) {
  await pdfjsFiles();
  await run(["bun", "x", "vite", "build"]);
  if (process.argv.includes("--exe")) {
    const at = process.argv.indexOf("--target");
    const name = at > 0 ? process.argv[at + 1]! : "windows";
    const target = ({ windows: ["bun-windows-x64", "riser.exe"], linux: ["bun-linux-x64", "riser-linux"], mac: ["bun-darwin-arm64", "riser-mac"] } as Record<string, [string, string]>)[name];
    if (!target) throw new Error(`Unknown target ${name}: windows, linux or mac`);
    const files = (await readdir(web, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
    const entry = join(root, "dist", "exe-entry.ts");
    await writeFile(
      entry,
      [
        `import { start } from "../src/server/main";`,
        `import { embeddedAssets } from "../src/server/assets";`,
        ...files.map((f, i) => `import f${i} from ${JSON.stringify("./" + relative(join(root, "dist"), f).split(sep).join("/"))} with { type: "file" };`),
        `await start({ compiled: true, assets: embeddedAssets({`,
        ...files.map((f, i) => `  ${JSON.stringify("/" + relative(web, f).split(sep).join("/"))}: f${i} as unknown as string,`),
        `}) });`,
      ].join("\n") + "\n",
    );
    // The icon can only be set on Windows.
    const icon = name === "windows" && process.platform === "win32" ? [`--windows-icon=${join(root, "src", "web", "public", "riser.ico")}`, "--windows-title=Riser"] : [];
    await run(["bun", "build", "--compile", "--minify", `--target=${target[0]}`, ...icon, entry, "--outfile", join("dist", target[1])]);
    console.log(`Built dist/${target[1]}`);
  }
}
