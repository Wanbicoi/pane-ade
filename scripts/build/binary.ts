#!/usr/bin/env bun
/*
 * Builds the single binary: pane-ade, its client, its built-in children and its ripgrep in one
 * executable per platform, into `dist/bin/pane-ade-<os>-<arch>` (`.exe` on Windows). It runs on a
 * machine with no repo, no Bun and no `node_modules`.
 *
 *   bun scripts/build/binary.ts [--current] [--reuse-client] [<platform>...]
 *
 * Platforms: linux-x64, linux-arm64, darwin-x64, darwin-arm64, windows-x64 (all by default).
 * `--target` fetches the official Bun runtime of each platform, so any machine builds any of
 * them. `--current` builds for this machine with the `bun` that runs the script: it needs no
 * network, but a patched `bun` (NixOS) makes a program that only runs where its interpreter is.
 *
 * The client is built first; `--reuse-client` keeps the build already in `packages/apps/client/dist`.
 *
 * It is built with `minify` and `bytecode` (Linux x64, measured on 2026-12-14, six runs each):
 * the server listens after 0.95 s instead of 1.85 s and `--version` answers in 85 ms instead of
 * 320 ms, for 149 MB instead of 135 MB. Bytecode skips parsing the program's code on every start,
 * and each of the six built-in children is a start of its own. The two do not stack: `minify`
 * adds no speed to bytecode (it saves 3 MB alone, 4 MB with it), so it is kept for the size. The bytecode is made for the Bun version that builds it, and
 * `--target` embeds that same version's runtime, so the two always match.
 *
 * The program does not read a `bunfig.toml`, `.env`, `package.json` or `tsconfig.json` of the folder
 * it runs in: a pane's workspace is that folder, and its files are not the program's.
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { exportNamesOf, HOST_MODULES } from "../../packages/kernel/loader/src/host-modules.ts";
import { runCommand } from "../lib/process.ts";
import { binaryPlugin } from "./binary-plugins.ts";
import { ripgrepFor } from "./ripgrep-package.ts";

const ROOT = resolve(import.meta.dir, "../..");
const ENTRY = join(ROOT, "packages/apps/cli/bin/compiled.ts");
const OUT_DIR = join(ROOT, "dist", "bin");
const CLIENT_DIST = join(ROOT, "packages/apps/client/dist");

const PLATFORMS = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "windows-x64",
] as const;
type Platform = (typeof PLATFORMS)[number];

function compileTarget(platform: Platform): Bun.Build.CompileTarget {
  return `bun-${platform}`;
}

function currentPlatform(): Platform {
  const name = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
  const found = PLATFORMS.find((platform) => platform === name);
  if (!found) throw new Error(`no binary for ${name}`);
  return found;
}

const args = process.argv.slice(2);
const current = args.includes("--current");
const wanted = args.filter((arg) => !arg.startsWith("--"));
const platforms: readonly Platform[] = current
  ? [currentPlatform()]
  : wanted.length > 0
    ? wanted.map((name) => {
        const found = PLATFORMS.find((platform) => platform === name);
        if (!found) throw new Error(`unknown platform ${name}; one of ${PLATFORMS.join(", ")}`);
        return found;
      })
    : PLATFORMS;

// The built-in themes and the css-hooks pages are generated, and the binary carries them: they
// must exist before the bundle.
await runCommand(["bun", join(ROOT, "scripts/gen/themes.ts")]);
await runCommand(["bun", join(ROOT, "scripts/gen/css-hooks.ts")]);
if (!args.includes("--reuse-client")) {
  console.log("building the client");
  await runCommand(["bun", "run", "--cwd", join(ROOT, "packages/apps/client"), "build"]);
}

const exportNames: Record<string, string[]> = {};
for (const specifier of HOST_MODULES) exportNames[specifier] = await exportNamesOf(specifier);

mkdirSync(OUT_DIR, { recursive: true });
for (const platform of platforms) {
  const outfile = join(OUT_DIR, `pane-ade-${platform}`);
  console.log(`building ${platform}`);
  const result = await Bun.build({
    entrypoints: [ENTRY],
    plugins: [
      binaryPlugin({ clientDist: CLIENT_DIST, ripgrep: await ripgrepFor(platform), exportNames }),
    ],
    minify: true,
    bytecode: true,
    format: "esm",
    compile: {
      outfile,
      ...(current ? {} : { target: compileTarget(platform) }),
      autoloadBunfig: false,
      autoloadDotenv: false,
      autoloadTsconfig: false,
      autoloadPackageJson: false,
    },
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  const built = result.outputs[0]?.path;
  if (built === undefined) throw new Error(`the build of ${platform} produced no output`);
  console.log(`built ${built} (${Math.round(Bun.file(built).size / 1e6)} MB)`);
}
