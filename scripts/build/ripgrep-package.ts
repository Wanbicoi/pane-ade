/*
 * The ripgrep program of a platform, for the builds that embed it: the single binary and the SSH helper.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { runCommand } from "../lib/process.ts";

const ROOT = resolve(import.meta.dir, "../..");
const CACHE_DIR = join(ROOT, "dist", "cache");
const packageSchema = z.object({ version: z.string() });

/** The version of ripgrep the repo pins (`@vscode/ripgrep`'s own): it is part of what a helper build contains. */
export function ripgrepVersion(): string {
  const manifest = Bun.resolveSync(
    "@vscode/ripgrep/package.json",
    join(ROOT, "packages/kernel/search"),
  );
  return packageSchema.parse(JSON.parse(readFileSync(manifest, "utf8"))).version;
}

/** The npm package that carries ripgrep for a platform, at the version `@vscode/ripgrep` pins. */
export function ripgrepPackage(platform: string): { name: string; version: string } {
  const [os, arch] = platform.split("-");
  return {
    name: `@vscode/ripgrep-${os === "windows" ? "win32" : os}-${arch}`,
    version: ripgrepVersion(),
  };
}

/** The hash `bun.lock` pins for a package: the repo, not the registry, says what the download must be. */
function pinnedHash(name: string, version: string): string {
  const lock = readFileSync(join(ROOT, "bun.lock"), "utf8");
  const found = new RegExp(`"${name}@${version}", "", \\{[^}]*\\}, "(sha512-[^"]+)"`).exec(lock);
  if (!found?.[1]) throw new Error(`bun.lock pins no ${name}@${version}`);
  return found[1];
}

const sha512 = (bytes: Uint8Array) =>
  `sha512-${createHash("sha512").update(bytes).digest("base64")}`;

/** The ripgrep program of a platform: the installed package when this machine has it, else npm's tarball, checked against the hash `bun.lock` pins and unpacked afresh each build. */
export async function ripgrepFor(platform: string): Promise<string> {
  const { name, version } = ripgrepPackage(platform);
  const program = platform.startsWith("windows") ? "rg.exe" : "rg";
  const search = Bun.resolveSync(
    "@vscode/ripgrep/package.json",
    join(ROOT, "packages/kernel/search"),
  );
  const installed = join(search, "..", "..", name.split("/")[1] ?? "", "bin", program);
  if (existsSync(installed)) return installed;

  const pin = pinnedHash(name, version);
  const dir = join(CACHE_DIR, `${name.replace("/", "+")}-${version}`);
  const tarball = join(dir, "package.tgz");
  mkdirSync(dir, { recursive: true });
  if (!existsSync(tarball) || sha512(readFileSync(tarball)) !== pin) {
    const url = `https://registry.npmjs.org/${name}/-/${name.split("/")[1]}-${version}.tgz`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    await Bun.write(tarball, response);
    if (sha512(readFileSync(tarball)) !== pin) {
      rmSync(tarball);
      throw new Error(`${name}@${version} does not match the hash in bun.lock`);
    }
  }
  const unpacked = join(dir, "package");
  rmSync(unpacked, { recursive: true, force: true });
  await runCommand(["tar", "-xzf", tarball, "-C", dir]);
  return join(unpacked, "bin", program);
}
