import { join } from "node:path";
import { HOST_CACHE_DIR, isWindowsPath, type SshHostConfig } from "@pane-ade/core";
import { connectHelper, type HelperConnection } from "./connect.ts";
import { fetchHelperBuild, helperFileName } from "./helper-download.ts";
import {
  CONNECT_TIMEOUT_S,
  PROBE_TIMEOUT_MS,
  SERVER_ALIVE_COUNT_MAX,
  SERVER_ALIVE_INTERVAL_S,
  UPLOAD_TIMEOUT_MS,
} from "./limits.ts";
import {
  type HelperDigest,
  parseWindowsProbe,
  powershellReason,
  sftpPutBatch,
  type WindowsProbe,
  windowsDiscardCommand,
  windowsInstallCommand,
  windowsLaunch,
  windowsPartPath,
  windowsProbeCommand,
  windowsUploadName,
} from "./ssh-windows.ts";

interface SshRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** `timeoutMs` ends a login that does not finish: its `code` is then null and its `stderr` says so. */
type SshRunner = (argv: readonly string[], stdin?: Blob, timeoutMs?: number) => Promise<SshRun>;

/** What a host is, as far as the helper and its commands are concerned. */
type HostKind = "windows" | "posix";

/** The kinds found so far, by what reaches a host: the next connection to it skips the probe that cannot answer. */
const knownKinds = new Map<string, HostKind>();

/** @public What a connection to an SSH host may be told. */
export interface SshOptions {
  ssh?: string;
  /** The `sftp` program that sends the helper to a Windows host. */
  sftp?: string;
  /** The helper build to send and expect; the one `bun run build:host` wrote by default. */
  build?: HelperBuild;
  /** Where a build comes from when this machine has none of its own; the helpers of this version's release by default. */
  releaseBuild?: () => Promise<HelperBuild | null>;
  helloTimeoutMs?: number;
  /** What is already known of each host's kind, by what reaches it; this process's own record by default. */
  kinds?: Map<string, HostKind>;
}

/** @public The helper this server sends to a host and expects of it. */
export interface HelperBuild {
  /** The id of the build: what a helper of it says in its hello and is named by. */
  id: string;
  /** The local file that holds the helper for a platform, or null when there is none; a release's is downloaded first. */
  artifactFor(platform: string): string | null | Promise<string | null>;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** A path on the host as the host's shell should read it: `~` is the home, and the rest is one word. */
function remotePath(path: string): string {
  if (path === "~") return '"$HOME"';
  if (path.startsWith("~/")) return `"$HOME"/${shellQuote(path.slice(2))}`;
  return shellQuote(path);
}

// @unit host.ssh-argv Build the ssh command that runs something on a host
// Logins never ask a question: a password or a passphrase prompt would wait
// forever on a server with no terminal, so a host that needs one fails with its
// reason. The destination follows `--`, so a name that looks like an option is
// not read as one.
/** @public Exercised by the tests. */
export function sshArgv(config: SshHostConfig, remoteCommand: string, ssh = "ssh"): string[] {
  return [ssh, "-T", ...connectionOptions(config, "-p"), "--", config.destination, remoteCommand];
}

/** The options `ssh` and `sftp` share; only the flag that names the port differs. */
function connectionOptions(config: SshHostConfig, portFlag: "-p" | "-P"): string[] {
  return [
    "-o",
    "BatchMode=yes",
    "-o",
    `ConnectTimeout=${CONNECT_TIMEOUT_S}`,
    "-o",
    `ServerAliveInterval=${SERVER_ALIVE_INTERVAL_S}`,
    "-o",
    `ServerAliveCountMax=${SERVER_ALIVE_COUNT_MAX}`,
    ...(config.port === undefined ? [] : [portFlag, String(config.port)]),
    ...(config.identityFile === undefined
      ? []
      : ["-i", config.identityFile, "-o", "IdentitiesOnly=yes"]),
    ...config.sshArgs,
  ];
}

/** The `sftp` command that runs the batch it is given on standard input against the host. */
function sftpArgv(config: SshHostConfig, sftp: string): string[] {
  return [sftp, "-b", "-", ...connectionOptions(config, "-P"), "--", config.destination];
}

function inSh(script: string): string {
  return `sh -c ${shellQuote(script)}`;
}

/*
 * Sets `os`, `arch` and `p`, the path the helper of a build has on this host: the
 * cache folder of the user the login is for, and a name that carries the build id and
 * the platform, so another build or another CPU is another file. A build id is hex.
 */
function where(buildId: string): string {
  return `${PLATFORM_VARS}; dir="$HOME/${HOST_CACHE_DIR}"; p="$dir/pane-ade-host-${buildId}-$os-$arch"`;
}

/** Sets `os` and `arch` to what the host is, named as the build names its platforms. */
const PLATFORM_VARS = `os=$(uname -s | tr 'A-Z' 'a-z'); m=$(uname -m); case "$m" in x86_64|amd64) arch=x64;; aarch64|arm64) arch=arm64;; *) arch="$m";; esac`;

async function runSsh(argv: readonly string[], stdin?: Blob, timeoutMs?: number): Promise<SshRun> {
  const child = Bun.spawn({
    cmd: [...argv],
    stdin: stdin ?? "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer =
    timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          timedOut = true;
          child.kill();
        }, timeoutMs);
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  await child.exited;
  clearTimeout(timer);
  return timedOut
    ? { code: null, stdout, stderr: `${stderr}\ntimed out after ${(timeoutMs ?? 0) / 1000} s` }
    : { code: child.exitCode, stdout, stderr };
}

function lastLine(text: string): string {
  return powershellReason(text).trim().split("\n").at(-1)?.trim() ?? "";
}

// @unit host.read-helper-build Read which helper build this server sends and expects
// `bun run build:host` writes the build's id next to the helpers it builds; that file is
// the one source of the id, so the helpers and this server cannot disagree about it. A
// folder with no readable id has no build.
/** @public Exercised by the tests. */
export async function readHelperBuild(
  dir = process.env.PANE_ADE_HOST_DIR ?? join(import.meta.dir, "../../../../dist/host"),
): Promise<HelperBuild | null> {
  const file = Bun.file(join(dir, "helper-id"));
  if (!(await file.exists())) return null;
  const id = (await file.text()).trim();
  if (!/^[0-9a-f]{8,64}$/.test(id)) return null;
  return {
    id,
    artifactFor: (platform) => join(dir, helperFileName(platform)),
  };
}

/** What one connection attempt needs at every step. */
interface Login {
  id: string;
  config: SshHostConfig;
  build: HelperBuild;
  options: SshOptions;
  run: SshRunner;
}

function ssh(login: Login, command: string, stdin?: Blob, timeoutMs?: number): Promise<SshRun> {
  return login.run(sshArgv(login.config, command, login.options.ssh ?? "ssh"), stdin, timeoutMs);
}

function reachFailure(login: Login, run: SshRun): Error {
  return new Error(`could not reach host ${login.id}: ${lastLine(run.stderr) || "ssh failed"}`);
}

function noHelperToSend(id: string, platform: string): string {
  return `host ${id} is ${platform} and there is no helper for it to send: this release has none to download, so build it with \`bun run build:host\` (\`bun scripts/build/host.ts ${platform}\` for one platform), or set helperPath to a helper installed on the host`;
}

/** The local file to send for the host's platform, or the reason there is none. */
async function helperToSend(login: Login, platform: string): Promise<string> {
  const artifact = await login.build.artifactFor(platform);
  if (!artifact || !(await Bun.file(artifact).exists())) {
    throw new Error(noHelperToSend(login.id, platform));
  }
  return artifact;
}

function sendFailure(login: Login, run: SshRun, program: string): Error {
  return new Error(
    `could not send the helper to host ${login.id}: ${lastLine(run.stderr) || `${program} failed`}`,
  );
}

function hostKey(config: SshHostConfig): string {
  return JSON.stringify([config.destination, config.port, config.identityFile, config.sshArgs]);
}

/** What the Windows probe made of a login: the host's answer, or why it is not a Windows host. */
type WindowsAnswer = { windows: WindowsProbe } | { windows: null; run: SshRun };

/**
 * The first login is asked of a Windows host: PowerShell takes about 14 s to say a program is
 * not found, so a POSIX probe cannot be tried first, while a POSIX shell fails `powershell` at once.
 * It is bounded, since a host that never answers must not hold the connection.
 */
async function askWindows(login: Login): Promise<WindowsAnswer> {
  const run = await ssh(login, windowsProbeCommand(login.build.id), undefined, PROBE_TIMEOUT_MS);
  // 255 is `ssh` itself failing (no route, a refused login) and null a login that never finished.
  if (run.code === 255 || run.code === null) throw reachFailure(login, run);
  const windows = run.code === 0 ? parseWindowsProbe(lastLine(run.stdout)) : null;
  return windows ? { windows } : { windows: null, run };
}

/** The kind of the host, from what is known of it, or by asking. */
async function hostKind(
  login: Login,
): Promise<{ kind: HostKind; windows?: WindowsProbe; unparsed?: string }> {
  const kinds = login.options.kinds ?? knownKinds;
  const key = hostKey(login.config);
  if (kinds.get(key) === "posix") return { kind: "posix" };
  const answer = await askWindows(login);
  kinds.set(key, answer.windows ? "windows" : "posix");
  if (answer.windows) return { kind: "windows", windows: answer.windows };
  // PowerShell that ran and said something else is worth reporting; a POSIX shell's "not found" is not.
  return answer.run.code === 0
    ? { kind: "posix", unparsed: lastLine(answer.run.stdout) || "nothing" }
    : { kind: "posix" };
}

// @unit host.ssh-ensure-helper Make sure the host has the helper of this build
// One login asks the host what it is and whether it already has the helper; only
// a host that does not gets it, sent over the same kind of login (a POSIX host) or by `sftp` (a Windows
// host, whose login PowerShell may be in constrained language and cannot read binary input). The
// file is written under a name of its own and renamed once it is whole, so a login that drops halfway
// never leaves half a program that would be run later. The kind of a host is remembered for the process,
// so a reconnect to a POSIX host does not repeat the Windows probe. Returns the command that runs the helper.
async function ensureHelper(login: Login): Promise<string> {
  const { kind, windows, unparsed } = await hostKind(login);
  if (kind === "windows") {
    // A host that was Windows and was not asked again is asked now, for its path.
    return installWindowsHelper(login, windows ?? (await mustAnswerWindows(login)));
  }
  return installPosixHelper(login, unparsed);
}

async function mustAnswerWindows(login: Login): Promise<WindowsProbe> {
  const answer = await askWindows(login);
  if (!answer.windows) throw new Error(`host ${login.id} no longer answers as a Windows host`);
  return answer.windows;
}

async function installPosixHelper(login: Login, windowsSaid?: string): Promise<string> {
  const WHERE = where(login.build.id);
  const probe = await ssh(
    login,
    inSh(
      `${WHERE}; if [ -x "$p" ]; then echo "present $os-$arch"; else echo "missing $os-$arch"; fi`,
    ),
  );
  if (probe.code !== 0) {
    const failure = reachFailure(login, probe);
    throw windowsSaid === undefined
      ? failure
      : new Error(`${failure.message}; as a Windows host it said: ${windowsSaid}`);
  }
  const [state, platform] = lastLine(probe.stdout).split(" ");
  const launch = inSh(`${WHERE}; exec "$p"`);
  if (state === "present") return launch;
  if (state !== "missing" || !platform) {
    throw new Error(
      `host ${login.id} did not say what it is: ${lastLine(probe.stdout) || "no answer"}`,
    );
  }
  const artifact = await helperToSend(login, platform);
  const sent = await ssh(
    login,
    inSh(
      `${WHERE}; mkdir -p "$dir" && cat > "$p.part" && chmod 755 "$p.part" && mv -f "$p.part" "$p"`,
    ),
    Bun.file(artifact),
  );
  if (sent.code !== 0) throw sendFailure(login, sent, "ssh");
  return launch;
}

async function digestOf(artifact: string): Promise<HelperDigest> {
  const file = Bun.file(artifact);
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of file.stream()) hasher.update(chunk);
  return { size: file.size, sha256: hasher.digest("hex") };
}

async function installWindowsHelper(login: Login, probe: WindowsProbe): Promise<string> {
  const launch = windowsLaunch(probe.path);
  if (probe.present) return launch;
  const artifact = await helperToSend(login, probe.platform);
  const token = crypto.randomUUID().slice(0, 8);
  const part = windowsPartPath(probe.path, token);
  try {
    const upload = await login.run(
      sftpArgv(login.config, login.options.sftp ?? "sftp"),
      new Blob([sftpPutBatch(artifact, windowsUploadName(probe.path, token))]),
      UPLOAD_TIMEOUT_MS,
    );
    if (upload.code !== 0) throw sendFailure(login, upload, "sftp");
    const installed = await ssh(
      login,
      windowsInstallCommand(probe.path, part, await digestOf(artifact)),
      undefined,
      PROBE_TIMEOUT_MS,
    );
    if (installed.code !== 0) {
      throw new Error(
        `could not install the helper on host ${login.id}: ${lastLine(installed.stderr) || "powershell failed"}`,
      );
    }
  } catch (error) {
    // The install removes its own file; an upload that failed halfway leaves one this removes.
    await ssh(login, windowsDiscardCommand(part), undefined, PROBE_TIMEOUT_MS).catch(
      () => undefined,
    );
    throw error;
  }
  return launch;
}

/** The command that runs the helper a configured `helperPath` names. */
async function configuredLaunch(login: Login, helperPath: string): Promise<string> {
  if (isWindowsPath(helperPath) || helperPath.startsWith("~\\")) return windowsLaunch(helperPath);
  if (helperPath.startsWith("/")) return inSh(`exec ${remotePath(helperPath)}`);
  // `~/x` is the same text on both kinds of host: what the host is decides how it is run.
  return (await hostKind(login)).kind === "windows"
    ? windowsLaunch(helperPath)
    : inSh(`exec ${remotePath(helperPath)}`);
}

// @unit host.connect-ssh Reach a host over ssh and the helper it runs
// A host that names its helper uses it; any other gets the helper of this
// build first. Either way the helper must be the build this server has: one that says
// otherwise is refused. The connection is one `ssh` that stays open and carries the
// helper's standard input and output, so every later call is a message on it,
// not a new login. A failed attempt forgets what it knew of the host's kind.
/** @public The configured host lookup connects through it. */
export async function connectSsh(
  id: string,
  config: SshHostConfig,
  options: SshOptions = {},
  run: SshRunner = runSsh,
): Promise<HelperConnection> {
  // @call host.fetch-helper-build Fetch this release's helper build when this machine has none
  const build =
    options.build ??
    (await readHelperBuild()) ??
    (await (options.releaseBuild ?? fetchHelperBuild)());
  if (!build) {
    throw new Error(
      `there is no helper build to send to host ${id} or to check its helper against: build it with \`bun run build:host\``,
    );
  }
  const login: Login = { id, config, build, options, run };
  let launch: string;
  try {
    launch =
      config.helperPath === undefined
        ? await ensureHelper(login)
        : await configuredLaunch(login, config.helperPath);
  } catch (error) {
    (options.kinds ?? knownKinds).delete(hostKey(config));
    throw error;
  }
  return connectHelper(id, sshArgv(config, launch, options.ssh ?? "ssh"), {
    helperId: build.id,
    ...(options.helloTimeoutMs === undefined ? {} : { helloTimeoutMs: options.helloTimeoutMs }),
  });
}
