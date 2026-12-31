import { HOST_CACHE_DIR, type WslHostConfig } from "@pane-ade/core";
import { connectHelper, type HelperConnection } from "./connect.ts";
import { fetchHelperBuild, helperFileName } from "./helper-download.ts";
import { type HelperBuild, readHelperBuild } from "./ssh.ts";

/** What one `wsl.exe` run gave back. */
export interface WslRun {
  code: number;
  stdout: string;
  stderr: string;
}

type WslRunner = (argv: readonly string[], stdin?: Blob) => Promise<WslRun>;

interface WslOptions {
  build?: HelperBuild;
  releaseBuild?: typeof fetchHelperBuild;
  run?: WslRunner;
  helloTimeoutMs?: number;
}

/** The `wsl.exe` argv that runs `command` in the distro, as the configured user. @public Exercised by the tests. */
export function wslArgv(
  config: WslHostConfig,
  command: readonly string[],
  wsl = "wsl.exe",
): string[] {
  return [
    wsl,
    "-d",
    config.distro,
    ...(config.user === undefined ? [] : ["-u", config.user]),
    "--",
    ...command,
  ];
}

// `wsl.exe` writes its own messages as UTF-16, so a NUL byte can sit in its output.
async function runWsl(argv: readonly string[], stdin?: Blob): Promise<WslRun> {
  const child = Bun.spawn({
    cmd: [...argv],
    stdin: stdin ?? "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return {
    code: await child.exited,
    stdout: stdout.replaceAll("\0", ""),
    stderr: stderr.replaceAll("\0", ""),
  };
}

const PLATFORMS: Readonly<Record<string, string>> = {
  x86_64: "linux-x64",
  aarch64: "linux-arm64",
  arm64: "linux-arm64",
};

/**
 * The helper platform of the distro, `linux-x64` and the like, or the reason there is none. The
 * probe has no shell variables: the `sh` that `wsl.exe` starts expands them before the script
 * runs, so a variable set in the script is empty. The mapping mirrors `PLATFORM_VARS` in `ssh.ts (./packages/kernel/host/src/ssh.ts:122)`.
 */
async function distroPlatform(id: string, config: WslHostConfig, run: WslRunner): Promise<string> {
  const probe = await run(wslArgv(config, ["sh", "-c", "uname -s; uname -m"]));
  const [os, machine] = probe.stdout.trim().split("\n");
  if (probe.code !== 0 || os === undefined || os === "") {
    throw new Error(
      `could not reach host ${id}: ${probe.stderr.trim() || `wsl.exe exited ${probe.code}`}`,
    );
  }
  if (os.trim() !== "Linux") throw new Error(`host ${id} is ${os.trim()}, not a Linux distro`);
  return PLATFORMS[(machine ?? "").trim()] ?? `linux-${(machine ?? "").trim()}`;
}

/**
 * The helper of this build, copied into the distro's home when its copy is missing or the
 * wrong size, then the command that runs it. Every connection checks the copy, so a changed
 * build is sent again.
 * @public Exercised by the tests; `connectWsl` runs it.
 */
export async function prepareWslHelper(
  id: string,
  config: WslHostConfig,
  options: WslOptions = {},
): Promise<{ command: string[]; helperId: string }> {
  const run = options.run ?? runWsl;
  const build =
    options.build ??
    (await readHelperBuild()) ??
    (await (options.releaseBuild ?? fetchHelperBuild)());
  if (!build) {
    throw new Error(
      `there is no helper build to send to host ${id}: build it with \`bun run build:host\``,
    );
  }
  const platform = await distroPlatform(id, config, run);
  const artifact = await build.artifactFor(platform);
  const local = artifact ? Bun.file(artifact) : null;
  if (!local || !(await local.exists())) {
    throw new Error(
      `host ${id} is ${platform} and there is no helper for it: build it with \`bun scripts/build/host.ts ${platform}\``,
    );
  }
  const relative = `${HOST_CACHE_DIR}/${helperFileName(platform)}`;
  const size = await run(
    wslArgv(config, ["sh", "-c", `stat -c %s "$HOME/${relative}" 2>/dev/null || echo 0`]),
  );
  if (Number(size.stdout.trim()) !== local.size) {
    const copy = `mkdir -p "$HOME/${HOST_CACHE_DIR}" && cat > "$HOME/${relative}.part" && chmod 700 "$HOME/${relative}.part" && mv -f "$HOME/${relative}.part" "$HOME/${relative}"`;
    const sent = await run(wslArgv(config, ["sh", "-c", copy]), local);
    if (sent.code !== 0) {
      throw new Error(`could not send the helper to host ${id}: ${sent.stderr.trim()}`);
    }
  }
  return {
    command: wslArgv(config, ["sh", "-c", `exec "$HOME/${relative}"`]),
    helperId: build.id,
  };
}

// @unit host.connect-wsl Reach a WSL distro through wsl.exe and the helper it runs
// The helper of this build is copied into the distro, and the connection is one `wsl.exe`
// that stays open and carries the helper's standard input and output, the same as an SSH
// connection. Nothing needs SSH, a key or a network route: the Windows machine runs the distro.
/** @public The configured host lookup connects through it. */
export async function connectWsl(
  id: string,
  config: WslHostConfig,
  options: WslOptions = {},
): Promise<HelperConnection> {
  const { command, helperId } = await prepareWslHelper(id, config, options);
  return connectHelper(id, command, {
    helperId,
    ...(options.helloTimeoutMs === undefined ? {} : { helloTimeoutMs: options.helloTimeoutMs }),
  });
}
