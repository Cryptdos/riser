/**
 * Who may use this Riser. By default it answers only this computer. With network access on it answers others too, and each
 * of them needs the access key; this computer never does.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { timingSafeEqual, createHash } from "node:crypto";
import { networkInterfaces } from "node:os";

export interface Config {
  network: boolean;
  key: string;
}
export class ConfigFile {
  value: Config = { network: false, key: "" };
  constructor(private readonly file: string) {}
  async load(): Promise<Config> {
    if (existsSync(this.file)) {
      try {
        const x = JSON.parse(await readFile(this.file, "utf8"));
        this.value = { network: x.network === true, key: typeof x.key === "string" ? x.key : "" };
      } catch {
        console.warn(`${this.file} can't be read, so Riser stays on this computer only`);
      }
    }
    // Never open with no key.
    if (this.value.key.length < 8) this.value.network = false;
    return this.value;
  }
  async save(v: Config): Promise<void> {
    this.value = v;
    await writeFile(this.file, JSON.stringify(v, null, 1), { mode: 0o600 });
  }
}
export const newKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("").replace(/(.{4})(?=.)/g, "$1-");

export const isLocal = (address: string | undefined): boolean => !!address && (address === "::1" || /^(::ffff:)?127\./.test(address));
const digest = (s: string) => createHash("sha256").update(s).digest();
export const sameKey = (given: string, key: string): boolean => key.length >= 8 && timingSafeEqual(digest(given), digest(key));

/** The key as sent: an Authorization header from an app or an agent, a cookie from the browser. */
export function givenKey(req: Request): string {
  const auth = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (auth) return auth.trim();
  const c = /(?:^|;\s*)riser_key=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  try {
    return c ? decodeURIComponent(c) : "";
  } catch {
    return "";
  }
}

const hostName = (h: string) => h.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
/**
 * A page elsewhere can't use this server through someone's browser: the name asked for has to be this computer's (which
 * stops a web address made to point here), and a change has to come from Riser's own page.
 */
export function trustedOrigin(req: Request, network: boolean, names: string[]): boolean {
  const host = req.headers.get("host") ?? "";
  const local = ["127.0.0.1", "localhost", "::1"];
  if (![...local, ...(network ? names : [])].includes(hostName(host))) return false;
  const origin = req.headers.get("origin");
  if (!origin || req.method === "GET" || req.method === "HEAD") return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
export const addresses = (): string[] => Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((a) => !a.internal && a.family === "IPv4").map((a) => a.address);
