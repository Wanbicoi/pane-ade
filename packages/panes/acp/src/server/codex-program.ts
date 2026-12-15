import { chmod, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { errorMessage } from "@pane-ade/sdk";

/** The `codex` release this program downloads: the one the `codex-acp` dependency pins (a test holds them equal). */
export const CODEX_VERSION = "0.177.4";

interface Target {
  /** The release's name for the platform, which names both files. */
  triple: string;
  /** Pinned digests of the release files (`archive`) and of the executables unpacked from them. */
  codex: { archive: string; executable: string };
  codeModeHost: { archive: string; executable: string };
}

// Only the platform that was downloaded and run has a row; any other platform asks for a `codex`
// on the PATH. The digests are of the files that were run.
const TARGETS: Readonly<Record<string, Target>> = {
  "linux-x64": {
    triple: "x86_64-unknown-linux-musl",
    codex: {
      archive: "01baa2e47809f8597be5b2f8abd4e4dfe3fb5bcb6e504c2fbaaad97056c15e8d",
      executable: "b76a027d6b210f9a8da7aaf321dd235c700f0ef7a794d4a5314b9af6c134f0f0",
    },
    codeModeHost: {
      archive: "d78619030c1b8d0a4d9c9c67667c1bfa23ad9d9edc63d87ffeaa86796f3d868c",
      executable: "f49bd4f0c0cc73cf1ec3a719009e07ce5b6e100520d023c760cc203fb37e5c6f",
    },
  },
};

const CODEX_DIR = join(homedir(), ".local", "state", "pane-ade", "codex");
const PRIVATE = 0o700;
/** A release file larger than this is refused: the largest is 123 MB. */
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

interface CodexDownload {
  dir: string;
  platform: string;
  arch: string;
  fetch: (url: string, signal: AbortSignal) => Promise<Response>;
}

const defaults = (): CodexDownload => ({
  dir: CODEX_DIR,
  platform: process.platform,
  arch: process.arch,
  fetch: (url, signal) => fetch(url, { signal }),
});

const pending = new Map<string, Promise<string>>();

// @unit acp.download-codex Download the pinned `codex` once and return where it is
// A compiled program cannot carry `codex` (424 MB with its dependencies), so a Codex chat on a
// machine with no `codex` on the PATH downloads the release the adapter pins: `codex` and the sidecar
// it runs for code mode. Each release file is checked against its pinned digest while it streams to
// disk, and each executable again before every first use, so a missing or changed file is
// downloaded afresh. The files live under a private (0700) state folder by version. Claude is not
// downloaded because its login is the user's own install; Codex has the same login in `~/.codex`,
// which the downloaded program reads too. The SSH helper never reaches this: it runs the host's own `codex`.
/** @public Run by `bundledBackend` for a Codex chat; tested with a stand-in download. */
export function downloadCodex(options: Partial<CodexDownload> = {}): Promise<string> {
  const settings = { ...defaults(), ...options };
  const key = `${settings.dir}:${settings.platform}-${settings.arch}`;
  const running = pending.get(key) ?? fetchCodex(settings).finally(() => pending.delete(key));
  pending.set(key, running);
  return running;
}

async function sha256Of(path: string): Promise<string | null> {
  const file = Bun.file(path);
  if (!(await file.exists())) return null;
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of file.stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

async function fetchCodex(settings: CodexDownload): Promise<string> {
  const target = TARGETS[`${settings.platform}-${settings.arch}`];
  if (target === undefined) {
    throw new Error(
      `codex download is not supported on ${settings.platform}-${settings.arch}: put codex on the PATH`,
    );
  }
  const folder = join(settings.dir, CODEX_VERSION);
  const program = join(folder, "codex");
  const sidecar = join(folder, "codex-code-mode-host");
  if (
    (await sha256Of(program)) === target.codex.executable &&
    (await sha256Of(sidecar)) === target.codeModeHost.executable
  ) {
    return program;
  }

  try {
    await mkdir(folder, { recursive: true, mode: PRIVATE });
    await chmod(settings.dir, PRIVATE);
    await chmod(folder, PRIVATE);
    const scratch = await mkdtemp(join(folder, "unpack-"));
    try {
      // The sidecar is what Codex's code mode runs; it looks for it next to `codex`.
      await unpack(settings, target, "codex", target.codex, scratch);
      await unpack(settings, target, "codex-code-mode-host", target.codeModeHost, scratch);
      await rename(join(scratch, "codex-code-mode-host"), sidecar);
      await rename(join(scratch, "codex"), program);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  } catch (error) {
    throw new Error(
      `could not download codex ${CODEX_VERSION}: ${errorMessage(error)}; put codex on the PATH`,
    );
  }
  return program;
}

/** Streams one release file to `into`, checks it and its executable against the pinned digests, and unpacks it as `name`. */
async function unpack(
  settings: CodexDownload,
  target: Target,
  name: string,
  pinned: { archive: string; executable: string },
  into: string,
): Promise<void> {
  const file = `${name}-${target.triple}`;
  const url = `https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/${file}.tar.gz`;
  console.error(`downloading ${name} ${CODEX_VERSION} from ${url}`);
  const response = await settings.fetch(url, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS));
  if (!response.ok || response.body === null) throw new Error(`${url} answered ${response.status}`);

  const archive = join(into, `${name}.tar.gz`);
  const writer = Bun.file(archive).writer();
  const hasher = new Bun.CryptoHasher("sha256");
  let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_ARCHIVE_BYTES)
        throw new Error(`${url} is larger than ${MAX_ARCHIVE_BYTES} bytes`);
      hasher.update(chunk);
      writer.write(chunk);
    }
  } finally {
    await writer.end();
  }
  const digest = hasher.digest("hex");
  if (digest !== pinned.archive) {
    throw new Error(`${file}.tar.gz has digest ${digest}, not the pinned ${pinned.archive}`);
  }
  await new Bun.Archive(await Bun.file(archive).bytes()).extract(into);
  await rm(archive);
  const executable = join(into, file);
  const unpacked = await sha256Of(executable);
  if (unpacked !== pinned.executable) {
    throw new Error(`${file} has digest ${unpacked}, not the pinned ${pinned.executable}`);
  }
  await chmod(executable, 0o755);
  await rename(executable, join(into, name));
}
