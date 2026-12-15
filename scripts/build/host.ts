#!/usr/bin/env bun
/*
 * NOTE: Builds the helper that runs on a host, one program per platform, into
 * `dist/host/pane-ade-host-<os>-<arch>`. A host that does not have the helper
 * is sent the one for its platform the first time it is used.
 *
 * Every program carries the id of the build, a hash of the helper's bundled code, which it
 * says in its hello and which names its file on a host. The id is written to
 * `dist/host/helper-id`, where the server reads the build it sends and expects, so a
 * changed helper is a new file and a stale one is refused. The id is a value of
 * `process.env.PANE_ADE_HELPER_ID` in the helper, defined at compile time.
 *
 * A platform is named as an argument, so `bun scripts/build/host.ts linux-x64` builds one of the list.
 *
 * The program is the helper (with the ripgrep of its platform, which search on the host runs) and, as its `agent-claude` and `agent-codex` commands, the agent adapters
 * (`host-entry.ts`): a host is sent one file.
 *
 * Each program carries the Bun runtime it was built against. The default builds
 * with `--target`, which fetches the official runtime for that platform, so the
 * program runs on any machine of it. `--current` builds for this machine with the
 * `bun` that runs this script instead: it needs no network, but a patched `bun`
 * (the one NixOS provides asks for a program interpreter in the Nix store) makes a
 * program that only runs where that store path exists, so it is for trying the
 * helper here, not for sending to a host.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileSha256, ripgrepPlugin } from "./binary-plugins.ts";
import { bundlingPlugin } from "./helper-bundle.ts";
import { ripgrepFor, ripgrepVersion } from "./ripgrep-package.ts";

const ROOT = resolve(import.meta.dir, "../..");
const ENTRY = join(ROOT, "scripts/build/host-entry.ts");
const OUT_DIR = join(ROOT, "dist", "host");

const PLATFORMS = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "windows-x64",
] as const;

type Platform = (typeof PLATFORMS)[number];

function asPlatform(name: string): Platform {
  const found = PLATFORMS.find((platform) => platform === name);
  if (!found) throw new Error(`unknown platform ${name}; one of ${PLATFORMS.join(", ")}`);
  return found;
}

function currentPlatform(): Platform {
  return asPlatform(
    `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`,
  );
}

const args = process.argv.slice(2);
const current = args.includes("--current");
const wanted = args.filter((arg) => !arg.startsWith("--"));
const platforms: readonly Platform[] = current
  ? [currentPlatform()]
  : wanted.length > 0
    ? wanted.map(asPlatform)
    : PLATFORMS;

/** The id is a hash of the helper's bundled code (the ripgrep it embeds counted by its version, since the file differs by platform). */
async function buildId(): Promise<string> {
  const bundle = await Bun.build({
    entrypoints: [ENTRY],
    root: ROOT,
    target: "bun",
    plugins: [(await bundlingPlugin()).plugin],
  });
  if (!bundle.success) throw new Error(`the helper does not bundle: ${bundle.logs.join("\n")}`);
  const code = (await Promise.all(bundle.outputs.map((output) => output.text()))).join("\n");
  return new Bun.CryptoHasher("sha256")
    .update(`${code}\nripgrep ${ripgrepVersion()}`)
    .digest("hex")
    .slice(0, 16);
}

const id = await buildId();
mkdirSync(OUT_DIR, { recursive: true });
for (const platform of platforms) {
  const outfile = join(OUT_DIR, `pane-ade-host-${platform}`);
  console.log(`building ${outfile}`);
  const ripgrep = await ripgrepFor(current ? currentPlatform() : platform);
  const result = await Bun.build({
    entrypoints: [ENTRY],
    plugins: [ripgrepPlugin(ripgrep, fileSha256(ripgrep))],
    define: { "process.env.PANE_ADE_HELPER_ID": JSON.stringify(id) },
    format: "esm",
    compile: {
      outfile,
      ...(current ? {} : { target: `bun-${platform}` }),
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
}
writeFileSync(join(OUT_DIR, "helper-id"), `${id}\n`);
console.log(`helper build ${id}`);
