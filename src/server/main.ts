/**
 * Riser: the server and the way in.
 *
 *   riser [--port 4820] [--host 127.0.0.1] [--projects <folder>] [--no-open]
 *
 * Projects live in a `projects` folder beside the program unless told otherwise. One Riser runs at a time: started while
 * another is, it asks whether to close that one (handover.ts).
 */
import { spawn } from "node:child_process";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { VERSION } from "../core/version";
import { ConfigFile, addresses } from "./access";
import { createApp } from "./app";
import { type AssetSource, directoryAssets } from "./assets";
import { close, question, readAnswer, riserAt, takenPorts } from "./handover";
import { Library, Storage } from "./storage";
import { RELEASES, UpdateCheck } from "./updates";

export interface StartOptions {
  assets?: AssetSource;
  compiled?: boolean;
}
function parseArgs(argv: string[]) {
  const a = { port: 4820, host: "", projects: "", open: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${argv[i - 1]} needs a value`);
      return v;
    };
    if (argv[i] === "--port") a.port = Number(next());
    else if (argv[i] === "--host") a.host = next();
    else if (argv[i] === "--projects") a.projects = next();
    else if (argv[i] === "--no-open") a.open = false;
    else if (argv[i] === "--help" || argv[i] === "-h") a.help = true;
    else throw new Error(`Unknown option ${argv[i]}`);
  }
  if (!Number.isInteger(a.port) || a.port < 1 || a.port > 65500) throw new Error("--port needs a number from 1 to 65500");
  return a;
}
function run(cmd: string, args: string[]) {
  const p = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true });
  p.on("error", () => {});
  p.unref();
}
const openBrowser = (url: string) => (process.platform === "win32" ? run("rundll32", ["url.dll,FileProtocolHandler", url]) : run(process.platform === "darwin" ? "open" : "xdg-open", [url]));
const reveal = (path: string) => run(process.platform === "win32" ? "explorer" : process.platform === "darwin" ? "open" : "xdg-open", [path]);

export async function start(opts: StartOptions = {}): Promise<void> {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
  if (args.help) return console.log("riser [--port 4820] [--host 127.0.0.1] [--projects <folder>] [--no-open]");
  const base = opts.compiled ? dirname(process.execPath) : process.cwd();
  const storage = new Storage(resolve(args.projects || join(base, "projects")));
  await storage.init();
  const config = new ConfigFile(join(storage.dir, "..", "riser-settings.json"));
  await config.load();
  const host = args.host || (config.value.network ? "0.0.0.0" : "127.0.0.1");
  const network = !["127.0.0.1", "localhost", "::1"].includes(host);
  if (network && config.value.key.length < 8) {
    console.error("Turn network access on in Riser's settings first, so it has an access key.");
    process.exit(2);
  }
  const names = [hostname().toLowerCase(), ...addresses()];
  let port = args.port;
  // RISER_RELEASES empty asks GitHub nothing (the tests').
  const updates = new UpdateCheck(VERSION, process.env.RISER_RELEASES ?? RELEASES);
  const app = createApp({
    storage, config, network, version: VERSION, library: new Library(join(storage.dir, "..", "riser-library.json")),
    assets: opts.assets ?? directoryAssets(resolve(import.meta.dir, "../../dist/web")), names: () => names, port: () => port, quit: () => process.exit(0), reveal,
    updates: () => updates.updates,
  });
  const others = (await Promise.all(takenPorts(args.port, 20, host).map((n) => riserAt(`http://127.0.0.1:${n}`)))).filter((x) => x !== null);
  if (others.length) {
    const first = others[0]!;
    let answer: Awaited<ReturnType<typeof readAnswer>> = args.open ? "open" : "leave";
    if (args.open && process.stdin.isTTY) {
      console.log(question(others, VERSION, storage.dir));
      answer = await readAnswer(process.stdin);
    } else console.log(`Riser ${first.version} is already running at ${first.address}/`);
    if (answer !== "replace") {
      if (answer === "open") openBrowser(`${first.address}/`);
      await Bun.sleep(answer === "open" ? 1500 : 0);
      return process.exit(0);
    }
    for (const r of others) {
      console.log(`\nClosing Riser ${r.version}…`);
      const why = await close(r);
      if (!why) continue;
      console.error(`Riser ${r.version} at ${r.address}/ wasn't closed: ${why}`);
      openBrowser(`${r.address}/`);
      await Bun.sleep(8000);
      return process.exit(1);
    }
    console.log("");
  }
  let up = false;
  for (; port < args.port + 20 && !up; port++) {
    try {
      Bun.serve({ port, hostname: host, idleTimeout: 120, maxRequestBodySize: 1100 * 1024 * 1024, fetch: (req, server) => app.fetch(req, { address: server.requestIP(req)?.address }) });
      up = true;
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== "EADDRINUSE") throw e;
    }
  }
  if (!up) {
    console.error(`No free port from ${args.port} to ${args.port + 19}`);
    process.exit(1);
  }
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Riser ${VERSION}\nProjects: ${storage.dir}\nOpen ${url} in your browser. Close this window to stop Riser.`);
  if (network) console.log(`On the network: ${addresses().map((a) => `http://${a}:${port}/`).join("  ")} (the access key is in Settings)`);
  if (args.open) openBrowser(url);
  updates.start();
}
if (import.meta.main) await start();
