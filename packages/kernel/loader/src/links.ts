import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { embeddedHost } from "./embedded.ts";
import { hostPackageDir } from "./host-packages.ts";

const LINKED = ["sdk", "ui", "core"] as const;

/** A directory link: a junction on Windows, which needs no symlink privilege. */
export function directoryLinkType(platform: NodeJS.Platform): "dir" | "junction" {
  return platform === "win32" ? "junction" : "dir";
}

// @unit loader.link-host-packages Make `@pane-ade/*` resolvable from the config folder
// A pane's shared and server code is imported from the config
// directory, where there is no `node_modules`. Symlinking the host's own
// packages into `<config>/node_modules/@pane-ade/` lets Node-style resolution (and
// the editor's type checker) find the exact copies the app runs. `kysely`
// links plain, resolved from the SDK's folder: the SDK returns the host's
// `Kysely` from `openDatabase`, so a pane's own copy is a second declaration
// the type checker cannot accept where the host's is expected. A compiled program has
// nothing to link: `writeHostSources` writes their sources and `kysely`'s types instead.
export function linkHostPackages(configDir: string): void {
  const sources = embeddedHost()?.sources;
  if (sources) {
    writeHostSources(configDir, sources);
    return;
  }
  const scope = join(configDir, "node_modules", "@pane-ade");
  const links: { readonly link: string; readonly target: string }[] = [];
  for (const name of LINKED) {
    try {
      links.push({ link: join(scope, name), target: hostPackageDir(name) });
    } catch {}
  }
  try {
    const sdkDir = hostPackageDir("sdk");
    links.push({
      link: join(configDir, "node_modules", "kysely"),
      target: dirname(Bun.resolveSync("kysely/package.json", sdkDir)),
    });
  } catch {
    // The SDK always declares kysely; a missing copy means no host link.
  }
  for (const { link, target } of links) {
    mkdirSync(dirname(link), { recursive: true });
    if (existsSync(link) || isSymlink(link)) {
      if (isLinkTo(link, target)) continue;
      if (isSymlink(link)) removeLink(link);
      else rmSync(link, { recursive: true, force: true });
    }
    symlinkSync(target, link, directoryLinkType(process.platform));
  }
}

// A compiled program has no packages to link, so it writes their sources out for the type
// checker, each under `<config>/node_modules/`. A link a source run made is replaced first, not
// written through into its checkout. What it wrote is listed in `WRITTEN`, so a file that is no
// longer embedded is pruned, and a package folder that is a real install (not written by this
// program) is left alone.
/** @public Run by `linkHostPackages` for a compiled program; a test calls it directly. */
export function writeHostSources(
  configDir: string,
  sources: Readonly<Record<string, string>>,
): void {
  const modules = join(configDir, "node_modules");
  const listFile = join(modules, WRITTEN);
  const before = readWritten(listFile);
  const previous = new Set(before);
  const written: string[] = [];
  // Decided for every package before a file is written: writing one makes its folder exist.
  const ours = new Set<string>();
  for (const name of new Set(Object.keys(sources).map(packageOf))) {
    if (isSymlink(join(modules, name))) removeLink(join(modules, name));
    const earlier = before.some((path) => packageOf(path) === name);
    if (earlier || !existsSync(join(modules, name))) ours.add(name);
    else if (sameManifest(join(modules, name), sources[`${name}/package.json`])) ours.add(name);
  }
  for (const [path, file] of Object.entries(sources)) {
    if (!ours.has(packageOf(path))) continue;
    mkdirSync(dirname(join(modules, path)), { recursive: true });
    writeIfChanged(join(modules, path), readFileSync(file, "utf8"));
    written.push(path);
  }
  const kept = new Set(written);
  for (const path of previous) {
    if (!kept.has(path)) pruneFile(modules, path);
  }
  if (written.length > 0 || previous.size > 0) {
    mkdirSync(modules, { recursive: true });
    writeFileSync(listFile, `${JSON.stringify(written.sort(), null, 2)}\n`);
  }
}

/** The list of the files `writeHostSources` wrote, in `node_modules`. */
const WRITTEN = ".pane-ade-written.json";

function readWritten(file: string): string[] {
  try {
    return z.array(z.string()).parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return [];
  }
}

/** Whether a folder's `package.json` is the one a program would write: then the folder is its own, written by an older run. */
function sameManifest(folder: string, embedded: string | undefined): boolean {
  if (embedded === undefined) return false;
  try {
    return readFileSync(join(folder, "package.json"), "utf8") === readFileSync(embedded, "utf8");
  } catch {
    return false;
  }
}

/** Removes a file written earlier, and the folders it leaves empty up to `node_modules`. */
function pruneFile(modules: string, path: string): void {
  rmSync(join(modules, path), { force: true });
  for (let folder = dirname(join(modules, path)); folder !== modules; folder = dirname(folder)) {
    try {
      rmdirSync(folder);
    } catch {
      return;
    }
  }
}

/** The package a path under `node_modules` belongs to: `@pane-ade/sdk` for `@pane-ade/sdk/src/a.ts`. */
function packageOf(path: string): string {
  const parts = path.split("/");
  return parts.slice(0, parts[0]?.startsWith("@") ? 2 : 1).join("/");
}

const CONTRACT_SOURCES = "@pane-ade/contract-sources";

/** Where a compiled program writes a built-in contract's source, under `node_modules/`. */
export function contractSourcePath(id: string): string {
  return `${CONTRACT_SOURCES}/${id}.ts`;
}

function contractIdOf(path: string): string | undefined {
  const prefix = `${CONTRACT_SOURCES}/`;
  if (!path.startsWith(prefix) || !path.endsWith(".ts")) return undefined;
  return path.slice(prefix.length, -".ts".length);
}

/** The built-in contracts a compiled program wrote for the type checker, by service id; none from source. */
export function embeddedContractEntries(
  configDir: string,
  sources: Readonly<Record<string, string>> = embeddedHost()?.sources ?? {},
): ContractEntries {
  const entries: Record<string, string> = {};
  for (const path of Object.keys(sources)) {
    const id = contractIdOf(path);
    if (id !== undefined) entries[id] = join(configDir, "node_modules", path);
  }
  return entries;
}

// A link is removed itself, never walked: a recursive remove of a Windows junction would delete
// the files of the folder it points into.
function removeLink(path: string): void {
  if (process.platform === "win32") rmdirSync(path);
  else unlinkSync(path);
}

function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function isLinkTo(path: string, target: string): boolean {
  try {
    return (
      lstatSync(path).isSymbolicLink() &&
      (process.platform === "win32"
        ? realpathSync(path) === realpathSync(target)
        : readlinkSync(path) === target)
    );
  } catch {
    return false;
  }
}

export type ContractEntries = Readonly<Record<string, string>>;

const CONTRACTS_PACKAGE = JSON.stringify(
  { name: "@pane-ade/contracts", private: true, type: "module", exports: { "./*": "./*.ts" } },
  null,
  2,
);

function writeIfChanged(path: string, content: string): void {
  try {
    if (readFileSync(path, "utf8") === content) return;
  } catch {}
  writeFileSync(path, content);
}

// @unit loader.link-contracts Make `@pane-ade/contracts/<id>` resolvable from the config folder
// The host's contracts package is not a symlink target here because user
// panes add contracts of their own to the same namespace. The loader writes
// `<config>/node_modules/@pane-ade/contracts` as a real folder of one-line shims, one
// per service id, each re-exporting the contract entry it names. A user contract
// cannot take a built-in's id; the built-in wins.
export function linkContracts(
  configDir: string,
  builtin: ContractEntries,
  user: ContractEntries,
): void {
  const dir = join(configDir, "node_modules", "@pane-ade", "contracts");
  mkdirSync(dir, { recursive: true });
  writeIfChanged(join(dir, "package.json"), CONTRACTS_PACKAGE);
  const entries: ContractEntries = { ...user, ...builtin };
  for (const [id, entry] of Object.entries(entries)) {
    writeIfChanged(join(dir, `${id}.ts`), `export * from ${JSON.stringify(entry)};\n`);
  }
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".ts")) continue;
    if (!(name.slice(0, -3) in entries)) rmSync(join(dir, name), { force: true });
  }
}
