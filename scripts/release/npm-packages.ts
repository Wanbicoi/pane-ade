#!/usr/bin/env bun
/*
 * Lays out the npm packages of a release, the OpenCode way: `pane-ade` is a Node launcher, and
 * one `@wanbicoi/cli-<os>-<arch>` package per platform carries the compiled binary, chosen by
 * npm through `os` and `cpu`. `npm i -g pane-ade` and `bun add -g pane-ade` then need no Bun.
 *
 *   bun scripts/release/npm-packages.ts [<out-dir>]   (default dist/npm; reads dist/bin)
 *
 * It writes folders only. Publishing is `npm publish <folder> --access public`, one per folder,
 * with the platform packages first. Nothing here publishes.
 */
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const BIN_DIR = join(ROOT, "dist", "bin");
const OUT = resolve(process.argv[2] ?? join(ROOT, "dist", "npm"));
const SCOPE = "@wanbicoi";

const TARGETS = [
  { os: "linux", cpu: "x64" },
  { os: "linux", cpu: "arm64" },
  { os: "darwin", cpu: "x64" },
  { os: "darwin", cpu: "arm64" },
  { os: "windows", cpu: "x64" },
] as const;

const version: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const license = "Apache-2.0";
const repository = { type: "git", url: "git+https://github.com/Wanbicoi/pane-ade.git" };

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const optionalDependencies: Record<string, string> = {};
for (const { os, cpu } of TARGETS) {
  const name = `${SCOPE}/cli-${os}-${cpu}`;
  const exe = os === "windows" ? "pane-ade.exe" : "pane-ade";
  const source = join(BIN_DIR, `pane-ade-${os}-${cpu}${os === "windows" ? ".exe" : ""}`);
  if (!existsSync(source)) {
    console.log(`skipped ${name}: no ${source}`);
    continue;
  }

  const dir = join(OUT, `cli-${os}-${cpu}`);
  mkdirSync(join(dir, "bin"), { recursive: true });
  cpSync(source, join(dir, "bin", exe));
  chmodSync(join(dir, "bin", exe), 0o755);
  writeFileSync(
    join(dir, "package.json"),
    `${JSON.stringify(
      {
        name,
        version,
        description: `pane-ade binary for ${os}-${cpu}`,
        license,
        repository,
        // npm matches `os` against Node's process.platform, which names Windows "win32".
        os: [os === "windows" ? "win32" : os],
        cpu: [cpu],
        files: ["bin"],
      },
      null,
      2,
    )}\n`,
  );
  optionalDependencies[name] = version;
}
if (Object.keys(optionalDependencies).length === 0) {
  throw new Error(`no binary in ${BIN_DIR}; build one with scripts/build/binary.ts`);
}

const main = join(OUT, "pane-ade");
mkdirSync(join(main, "bin"), { recursive: true });
cpSync(join(ROOT, "scripts", "release", "launcher.cjs"), join(main, "bin", "pane-ade.cjs"));
chmodSync(join(main, "bin", "pane-ade.cjs"), 0o755);
writeFileSync(
  join(main, "package.json"),
  `${JSON.stringify(
    {
      name: "pane-ade",
      version,
      description:
        "A personal agentic development environment: panes, terminals and coding agents in one local server",
      license,
      repository,
      bin: { "pane-ade": "bin/pane-ade.cjs" },
      files: ["bin"],
      optionalDependencies,
    },
    null,
    2,
  )}\n`,
);

console.log(
  `wrote ${OUT}: pane-ade ${version} and ${Object.keys(optionalDependencies).length} platform packages`,
);
