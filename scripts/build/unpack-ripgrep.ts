/*
 * Puts an embedded ripgrep where a program can run it. A compiled program cannot run a file
 * inside itself, so the first run copies it to the cache folder of the user and later runs reuse
 * it. Used by the single binary (`embedded-ripgrep.ts`) and by the SSH helper (`host-entry.ts`).
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HOST_CACHE_DIR } from "@pane-ade/core";

const hash = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

/** What a test may change: the user's home, who the user is, and the rename that puts the file in place. */
interface UnpackOptions {
  home?: string;
  /** The user id the folders must belong to (POSIX); this process's own by default, none on Windows. */
  uid?: number | undefined;
  rename?: typeof renameSync;
}

// A folder that already exists keeps the permissions it has (`mkdir` applies its mode only to what
// it creates), so the folders the file is run from are checked: one that belongs to another user is
// refused (that user could replace the program), and one that others can write to is made private.
function requirePrivate(dir: string, uid: number | undefined, mode: number): void {
  if (uid === undefined) return;
  const stat = statSync(dir);
  if (stat.uid !== uid) {
    throw new Error(`${dir} belongs to another user (${stat.uid}), so a program in it is not run`);
  }
  if ((stat.mode & 0o777) !== mode) chmodSync(dir, mode);
}

// @unit build.unpack-ripgrep Copy an embedded ripgrep to the user's cache folder, once
// The file is named by its content (`rg-<first 12 of its SHA-256>`), so two programs that embed
// different versions never replace each other's file (Windows cannot replace a running one). Only
// a file with the hash this build embedded is run: the folder is the user's, and what is in it
// may be anything. The copy is made in a private folder of its own and renamed into place; a
// rename that fails because another start finished first is fine when the file is there and matches.
// The hash is checked here, once per start, not before each run of the program: the folders it
// lives in are the user's own and closed to others (above), so only a process of that user could
// replace it in between, and that process could run anything the user can. The `rg` an earlier build
// left under its old name is removed.
/** @public Used by the programs that embed ripgrep; they are bundled, not imported. */
export function unpackRipgrep(source: string, sha256: string, options: UnpackOptions = {}): string {
  const { home = homedir(), rename = renameSync } = options;
  const uid = "uid" in options ? options.uid : process.getuid?.();
  const cache = join(home, HOST_CACHE_DIR);
  const dir = join(cache, "bin");
  const out = join(dir, `rg-${sha256.slice(0, 12)}${process.platform === "win32" ? ".exe" : ""}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // The cache folder is the user's to share (read access is their choice); it must not be writable by others.
  requirePrivate(cache, uid, statSync(cache).mode & 0o755);
  requirePrivate(dir, uid, 0o700);
  const matches = (): boolean => existsSync(out) && hash(readFileSync(out)) === sha256;
  if (!matches()) {
    const staging = mkdtempSync(join(dir, ".rg-"));
    try {
      const file = join(staging, "rg");
      writeFileSync(file, readFileSync(source), { flag: "wx", mode: 0o755 });
      try {
        rename(file, out);
      } catch (error) {
        if (!matches()) throw error;
      }
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  for (const old of ["rg", "rg.exe"]) rmSync(join(dir, old), { force: true });
  return out;
}
